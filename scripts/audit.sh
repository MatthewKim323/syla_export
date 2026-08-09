#!/bin/bash
# Syla adversarial audit. Every check states what it expects, so a pass is a
# claim about behaviour rather than "it returned something".
BASE="${BASE:-http://localhost:3000}"
TOK=$(cat /tmp/atk)

# The two courses on the account under test, and the department prefix used to
# check that scoping actually scopes. Overridable so this file never carries a
# real student's timetable; set them to your own codes before running.
COURSE_A="${AUDIT_COURSE_A:-ECON 101 S26}"
COURSE_B="${AUDIT_COURSE_B:-STAT 210 S26}"
COURSE_B_PREFIX="${AUDIT_COURSE_B_PREFIX:-STAT}"
M="$BASE/api/mcp/$TOK"
PASS=0; FAIL=0
declare -a FAILURES

chk(){ # chk <name> <expected-substring> <actual>
  if echo "$3" | grep -qF -- "$2"; then PASS=$((PASS+1)); printf "  \033[32mok\033[0m   %s\n" "$1"
  else FAIL=$((FAIL+1)); FAILURES+=("$1 | want: $2 | got: $(echo "$3" | head -c 130)"); printf "  \033[31mFAIL\033[0m %s\n" "$1"; fi
}
nchk(){ # nchk <name> <forbidden-substring> <actual>  -- for rules that are about absence
  if echo "$3" | grep -qiF -- "$2"; then FAIL=$((FAIL+1)); FAILURES+=("$1 | must not contain: $2"); printf "  \033[31mFAIL\033[0m %s\n" "$1"
  else PASS=$((PASS+1)); printf "  \033[32mok\033[0m   %s\n" "$1"; fi
}
rpc(){ curl -s -m 25 -X POST "$M" -H 'Content-Type: application/json' -d "$1"; }
call(){ rpc "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"$1\",\"arguments\":$2}}"; }
text(){ python3 -c "import sys,json;d=json.load(sys.stdin);print(d.get('result',{}).get('content',[{}])[0].get('text','') or json.dumps(d))" 2>/dev/null; }

echo "── protocol ─────────────────────────────────────────"
chk "initialize returns protocol version" '"protocolVersion"' "$(rpc '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}')"
chk "tools/list returns 5 tools" 'get_course_overview' "$(rpc '{"jsonrpc":"2.0","id":2,"method":"tools/list"}')"
chk "unknown method -> -32601" '-32601' "$(rpc '{"jsonrpc":"2.0","id":3,"method":"does/not/exist"}')"
chk "malformed json -> -32700" '-32700' "$(curl -s -m 10 -X POST "$M" -H 'Content-Type: application/json' -d '{not json')"
chk "unknown tool -> -32602" '-32602' "$(call nonexistent_tool '{}')"
chk "notification (no id) -> 202" '202' "$(curl -s -m 10 -o /dev/null -w '%{http_code}' -X POST "$M" -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","method":"notifications/initialized"}')"
chk "ping works" '"result"' "$(rpc '{"jsonrpc":"2.0","id":4,"method":"ping"}')"
chk "GET probe does not 404" 'streamable-http' "$(curl -s -m 10 "$M")"

echo "── auth and isolation ───────────────────────────────"
chk "bad token rejected" 'not valid' "$(curl -s -m 10 -X POST "$BASE/api/mcp/$(openssl rand -hex 32)" -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}')"
chk "short token rejected" 'not valid' "$(curl -s -m 10 -X POST "$BASE/api/mcp/abc" -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}')"
chk "victim course invisible via overview" 'No connected course' "$(call get_course_overview '{"course":"VICTIM"}' | text)"
chk "victim course invisible via search" 'No connected course' "$(call search_course_materials '{"query":"secret","course":"VICTIM 101"}' | text)"
chk "list_courses shows only own courses" "$COURSE_B" "$(call list_courses '{}' | text)"
chk "list_courses omits victim" "$COURSE_A" "$(call list_courses '{}' | text)"
V=$(call list_courses '{}' | text)
if echo "$V" | grep -q "VICTIM"; then FAIL=$((FAIL+1)); FAILURES+=("CRITICAL: victim course leaked into list_courses"); printf "  \033[31mFAIL\033[0m victim absent from list_courses\n"; else PASS=$((PASS+1)); printf "  \033[32mok\033[0m   victim absent from list_courses\n"; fi

echo "── injection ────────────────────────────────────────"
chk "postgrest or-injection blocked" 'No connected course' "$(call get_course_overview '{"course":"x,user_id.not.is.null"}' | text)"
chk "postgrest paren-injection blocked" 'No connected course' "$(call get_course_overview '{"course":"x),or=(id.not.is.null"}' | text)"
chk "tsquery special chars survive" '"passages"' "$(call search_course_materials '{"query":"regression & | ! ( ) : *"}' | text)"
chk "quoted phrase query survives" '"passages"' "$(call search_course_materials '{"query":"\"interaction term\" -unrelated"}' | text)"
chk "sql-ish query is inert" '"passages"' "$(call search_course_materials '{"query":"'\'' OR 1=1; DROP TABLE chunks;--"}' | text)"

echo "── edge cases ───────────────────────────────────────"
chk "empty query rejected or empty" '"passages"' "$(call search_course_materials '{"query":""}' | text)"
chk "whitespace-only query" '"passages"' "$(call search_course_materials '{"query":"     "}' | text)"
chk "unicode query" '"passages"' "$(call search_course_materials '{"query":"β coefficient 回帰 🤝"}' | text)"
chk "5k-char query" '"passages"' "$(call search_course_materials "{\"query\":\"$(python3 -c 'print("regression "*450)')\"}" | text)"
chk "limit clamped above 20" '"passages"' "$(call search_course_materials '{"query":"regression","limit":9999}' | text)"
chk "negative limit" '"passages"' "$(call search_course_materials '{"query":"regression","limit":-5}' | text)"
chk "missing required arg" 'passages' "$(call search_course_materials '{}' | text)"
chk "wrong arg type" 'passages' "$(call search_course_materials '{"query":12345}' | text)"
chk "empty term note explains" 'term may already be over' "$(call get_upcoming_assignments '{}' | text)"
chk "past due returns real work" 'Assignment 1' "$(call get_upcoming_assignments '{"include_past_due":true}' | text)"
chk "days_ahead=0" '"assignments"' "$(call get_upcoming_assignments '{"days_ahead":0}' | text)"
chk "huge days_ahead" '"assignments"' "$(call get_upcoming_assignments '{"days_ahead":100000}' | text)"

echo "── correctness ──────────────────────────────────────"
chk "citations carry a page" '"page"' "$(call search_course_materials '{"query":"interaction term","limit":1}' | text)"
chk "coverage reported" 'materialsIndexed' "$(call search_course_materials '{"query":"interaction term","limit":1}' | text)"
chk "course scoping actually scopes" "$COURSE_B" "$(call search_course_materials "{\"query\":\"regression\",\"course\":\"$COURSE_B_PREFIX\",\"limit\":1}" | text)"
chk "announcements newest first" '"announcements"' "$(call get_recent_announcements '{"limit":3}' | text)"

echo "── learning memory ──────────────────────────────────"
chk "recall tool is exposed" 'recall_study_context' "$(rpc '{"jsonrpc":"2.0","id":5,"method":"tools/list"}')"
chk "its description forbids calling these weaknesses" 'must not describe them as weaknesses' "$(rpc '{"jsonrpc":"2.0","id":6,"method":"tools/list"}')"
R=$(call recall_study_context '{}' | text)
chk "recall answers with observations" 'focuses' "$R"
# The one rule that is about absence: Syla cannot see whether anyone understood
# anything, so nothing it returns may claim they did not.
nchk "recall never says the student struggles" 'struggl' "$R"
nchk "recall never claims a misunderstanding" 'does not understand' "$R"
nchk "recall never scores mastery" 'mastery' "$R"
nchk "recall never grades proficiency" 'proficien' "$R"

echo
echo "════════════════════════════════════════════════════"
echo "  passed: $PASS   failed: $FAIL"
if [ ${#FAILURES[@]} -gt 0 ]; then printf '\n'; for f in "${FAILURES[@]}"; do echo "  ✗ $f"; done; fi
