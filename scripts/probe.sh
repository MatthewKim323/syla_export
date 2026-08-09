#!/bin/bash
# Retrieval probe. Runs realistic student questions against the real corpus and
# prints what comes back, so noise is visible rather than inferred.
TOK=$(cat /tmp/atk)
M="${BASE:-http://localhost:3000}/api/mcp/$TOK"

# A course on the account under test, named the way a student would say it.
# Overridable so this file carries no real student's timetable.
EXAM_COURSE="${PROBE_EXAM_COURSE:-econ 101}"

ask(){
  local q="$1"; local scope="${2:-}"
  local args
  if [ -n "$scope" ]; then
    args=$(python3 -c "import json,sys;print(json.dumps({'query':sys.argv[1],'course':sys.argv[2],'limit':5}))" "$q" "$scope")
  else
    args=$(python3 -c "import json,sys;print(json.dumps({'query':sys.argv[1],'limit':5}))" "$q")
  fi
  echo "── $q ${scope:+[$scope]}"
  curl -s -m 40 -X POST "$M" -H 'Content-Type: application/json' \
    -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"search_course_materials\",\"arguments\":$args}}" \
  | python3 -c "
import sys,json,re
raw=sys.stdin.read()
try:
    d=json.load(io) if False else json.loads(raw)
except Exception:
    print('   PARSE FAIL'); raise SystemExit
t=d.get('result',{}).get('content',[{}])[0].get('text','')
m=re.search(r'--- BEGIN COURSE DATA ---\n(.*)\n--- END COURSE DATA ---', t, re.S)
body=json.loads(m.group(1)) if m else json.loads(t)
ps=body.get('passages',[])
if 'error' in body: print('   ERROR:',body['error']); raise SystemExit
if not ps: print('   (no passages)'); raise SystemExit
for p in ps:
    c=p['citation']
    txt=' '.join(p['text'].split())[:64]
    print(f\"   {p['score']:>6.3f} {c['kind'][:9]:<10}p{str(c['page'] or '-'):<4}{c['artifact'][:38]:<40}| {txt}\")
"
  echo
}
echo "════ CONCEPTUAL ════"
ask "what is price elasticity of demand"
ask "explain the substitution effect and income effect"
ask "what is an interaction term in regression"
echo "════ EXAM PREP ════"
ask "what should I study for my final in $EXAM_COURSE"
ask "what topics are on the midterm"

# Scenarios that exposed real defects. Keep them: each one is a regression test
# for a bug that shipped.
echo "════ CONCEPTUAL (lectures must beat past exams) ════"
ask "what is price elasticity of demand"
ask "explain the substitution effect and income effect"
ask "what is an interaction term in regression"
echo "════ LOCATE ════"
ask "where did the professor explain giffen goods"
echo "════ EXAM PREP (past exams must win here) ════"
ask "what should I study for my final in $EXAM_COURSE"
ask "what topics are on the midterm"
echo "════ POLICY ════"
ask "how is my grade calculated"
ask "what is the late work policy"
echo "════ FORMULA ════"
ask "what is the formula for adjusted r squared"
echo "════ NO ANSWER (must return nothing) ════"
ask "what is the capital of France"
