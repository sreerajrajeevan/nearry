#!/usr/bin/env bash
set -euo pipefail
: "${MAESTRO_REVIEW_PASSWORD:?Temporary restricted review login is required}"
export MAESTRO_DRIVER_STARTUP_TIMEOUT=600000
mkdir -p apple-listing-screenshots
# Use a genuine medium Dynamic Island device; do not stretch another screen.
udid=$(xcrun simctl list devices available -j | python3 -c '
import json,sys
rs=json.load(sys.stdin)["devices"]
for r in sorted(rs, reverse=True):
    if "iOS" not in r: continue
    for n in ["iPhone 17 Pro", "iPhone 16 Pro", "iPhone 16", "iPhone 15 Pro"]:
        for d in rs[r]:
            if d["name"] == n: print(d["udid"]);sys.exit()
sys.exit("No supported medium iPhone simulator")')
xcrun simctl boot "$udid" || true
xcrun simctl bootstatus "$udid" -b
trap 'xcrun simctl shutdown "$udid" >/dev/null 2>&1 || true' EXIT
xcrun simctl status_bar "$udid" override --time 9:41 --dataNetwork wifi --wifiMode active --wifiBars 3 --batteryState charged --batteryLevel 100
xcrun simctl install "$udid" "$1"
xcrun simctl launch "$udid" com.nearry.app || { sleep 15; xcrun simctl launch "$udid" com.nearry.app; }
sleep 30
xcrun simctl io "$udid" screenshot apple-listing-screenshots/00-startup.png
# Capture command output privately because UI test logs can echo inputText.
# Upload only deliberate screenshots captured outside the password screen.
if ! "$HOME/.maestro/bin/maestro" --device "$udid" test scripts/apple-listing-flow.yaml > /tmp/nearry-maestro-private.log 2>&1; then
  python3 - <<'PYLOG'
import os,re
from pathlib import Path
text=Path('/tmp/nearry-maestro-private.log').read_text(errors='replace')
text=text.replace(os.environ['MAESTRO_REVIEW_PASSWORD'],'[private]')
text=re.sub(r'(?im)^.*inputText.*$', '[private input command]', text)
Path('apple-listing-screenshots/capture.log').write_text(text)
print(text[-7000:])
PYLOG
  xcrun simctl io "$udid" screenshot apple-listing-screenshots/00-failure.png || true
  echo '::error::Screenshot flow failed; see sanitized diagnostics.' 
  exit 1
fi
python3 - <<'PY'
from PIL import Image
from pathlib import Path
for p in Path('apple-listing-screenshots').glob('*.png'):
    im=Image.open(p)
    if im.size not in [(1206,2622),(1179,2556)]:
        raise SystemExit(f'Unexpected screenshot dimensions: {im.size}')
    print(p.name, im.size)
PY
