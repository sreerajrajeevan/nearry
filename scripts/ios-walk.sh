#!/usr/bin/env bash
# Taps through the demo screens in an iPhone Simulator with Maestro. Each file
# in .maestro/ is one journey; a failure does not stop the others.
# Usage: scripts/ios-walk.sh path/to/Nearry.app out-dir
set -euo pipefail
app="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
mkdir -p "$2"
out="$(cd "$2" && pwd)"
flows="$(pwd)/.maestro"

udid=$(xcrun simctl list devices available -j | python3 -c '
import json, sys
devices = json.load(sys.stdin)["devices"]
ios = sorted((r for r in devices if "iOS" in r), key=lambda r: [int(x) for x in r.rsplit("iOS-", 1)[1].split("-")])
for runtime in reversed(ios):
    phones = [d for d in devices[runtime] if d["name"].startswith("iPhone") and "SE" not in d["name"]]
    if phones:
        print(phones[0]["udid"]); sys.exit()
sys.exit("No iPhone simulator found")
')
xcrun simctl boot "$udid" || true
xcrun simctl bootstatus "$udid" -b
xcrun simctl install "$udid" "$app"

failed=0
(cd "$out" && maestro --device "$udid" test "$flows" \
  --format junit --output report.xml --debug-output debug) || failed=1

# One GitHub annotation per journey, readable without downloading anything.
python3 - "$out/report.xml" <<'PY'
import sys, xml.etree.ElementTree as ET
for case in ET.parse(sys.argv[1]).iter("testcase"):
    bad = case.find("failure")
    if bad is None:
        print(f"::notice::PASS {case.get('name')}")
    else:
        text = " ".join((bad.text or bad.get("message") or "failed").split())
        print(f"::error::FAIL {case.get('name')}: {text[:400]}")
PY
exit $failed
