#!/bin/bash
# Package the extension for the Chrome Web Store.
#
# Exists because the development tree is not submittable. Two differences matter
# and both are review failures rather than cosmetics:
#
#   1. Development points SYLA_API at http://localhost:3000 and declares a
#      matching host permission. A plaintext HTTP permission is both an
#      over-broad permission and a violation of the requirement that user data
#      travel over secure connections.
#   2. Development files (this script, the README) have no business in a
#      package that reviewers read line by line.
#
# Refuses to build rather than shipping either by accident.
set -euo pipefail
cd "$(dirname "$0")"

OUT="${1:-../../dist}"
mkdir -p "$OUT"
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT

# Copy by pattern, not by an explicit list. The list version silently omitted
# sync.js the day it was added, producing a package that installs and then fails
# at runtime, which is the worst kind of packaging bug: the build passes.
cp manifest.json "$STAGE/"
cp ./*.js ./*.html "$STAGE/"
cp -r icons "$STAGE/"
# Vendored pdf.js for page rendering. The reference checker below fails the
# build if the copies and the importScripts calls ever drift apart.
cp -r vendor "$STAGE/"

fail() { echo "  BLOCKED: $1" >&2; exit 1; }

# Production endpoint only. The commented development line is removed entirely
# rather than left in place, so a reviewer reading config.js sees one URL.
cat > "$STAGE/config.js" <<'JS'
// Where the extension talks to Syla.
globalThis.SYLA_API = "https://usesyla.app";
JS

# Drop every non-https host permission. The development manifest keeps
# http://localhost:3000/* so local testing works; shipping it would be both an
# over-broad permission and a secure-transmission violation.
python3 - "$STAGE/manifest.json" <<'PY' || fail "manifest rewrite failed"
import json, sys
p = sys.argv[1]
m = json.load(open(p))
kept, dropped = [], []
for h in m.get("host_permissions", []):
    (kept if h.startswith("https://") else dropped).append(h)
m["host_permissions"] = kept
json.dump(m, open(p, "w"), indent=2)
for h in dropped:
    print(f"  stripped insecure host permission: {h}")
PY

# Every script the extension actually loads must be in the package. Checked by
# reading the manifest and the HTML rather than by keeping a list in sync.
python3 - "$STAGE" <<'PY' || fail "a referenced script is missing from the package"
import json, os, re, sys
stage = sys.argv[1]
m = json.load(open(os.path.join(stage, "manifest.json")))

needed = set()
sw = m.get("background", {}).get("service_worker")
if sw:
    needed.add(sw)
for html in [f for f in os.listdir(stage) if f.endswith(".html")]:
    src = open(os.path.join(stage, html)).read()
    needed.update(re.findall(r'<script src="([^"]+)"', src))
    for f in re.findall(r'importScripts\(([^)]*)\)', src):
        needed.update(re.findall(r'"([^"]+)"', f))
# The service worker's own importScripts, and any file injected by name.
for js in [f for f in os.listdir(stage) if f.endswith(".js")]:
    src = open(os.path.join(stage, js)).read()
    for call in re.findall(r'importScripts\(([^)]*)\)', src):
        needed.update(re.findall(r'"([^"]+)"', call))
    needed.update(re.findall(r'files:\s*\["([^"]+)"\]', src))

missing = sorted(n for n in needed if not os.path.exists(os.path.join(stage, n)))
if missing:
    print("  missing:", ", ".join(missing))
    raise SystemExit(1)
print(f"  script references ok: {len(needed)} loaded files all present")
PY

# Verify the result rather than trusting the rewrite. Written as `if !` so a
# clean package (grep exits 1) cannot trip `set -e`.
if grep -rq "localhost" "$STAGE"; then fail "localhost reference survived in package"; fi
python3 - "$STAGE/manifest.json" <<'PY' || fail "manifest validation failed"
import json, sys
m = json.load(open(sys.argv[1]))
assert m["manifest_version"] == 3, "must be MV3"
assert m.get("icons", {}).get("128"), "128px icon required for the store listing"
assert "unsafe-eval" not in json.dumps(m), "no unsafe-eval"
assert m.get("host_permissions"), "host permissions were all stripped"
for h in m["host_permissions"]:
    assert h.startswith("https://"), f"insecure host permission: {h}"
assert "<all_urls>" not in json.dumps(m), "no <all_urls>"
print("  manifest ok: MV3, 128px icon, all host permissions https")
PY

VERSION=$(python3 -c "import json;print(json.load(open('$STAGE/manifest.json'))['version'])")
ZIP="$OUT/syla-for-canvas-$VERSION.zip"
rm -f "$ZIP"
(cd "$STAGE" && zip -qr "$OLDPWD/$ZIP" .)

echo "  packaged: $ZIP"
echo "  contents:"
unzip -Z1 "$ZIP" | sed 's/^/    /'
