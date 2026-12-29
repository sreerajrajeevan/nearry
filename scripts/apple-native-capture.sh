#!/usr/bin/env bash
set -euo pipefail
: "${NEARRY_REVIEW_PASSWORD:?Restricted review login is required}"
mkdir -p apple-listing-screenshots
udid=$(xcrun simctl list devices available -j | python3 -c '
import json,sys
rs=json.load(sys.stdin)["devices"]
for r in sorted(rs,key=lambda r:("iOS-18" not in r,r),reverse=False):
    if "iOS" not in r:continue
    for name in ["iPhone 17 Pro","iPhone 16 Pro","iPhone 16","iPhone 15 Pro"]:
        for d in rs[r]:
            if d["name"]==name:print(d["udid"]);sys.exit()
sys.exit("No supported medium iPhone")')
xcrun simctl boot "$udid" || true
xcrun simctl bootstatus "$udid" -b
trap 'xcrun simctl shutdown "$udid" >/dev/null 2>&1 || true' EXIT
xcrun simctl status_bar "$udid" override --time 9:41 --dataNetwork wifi --wifiMode active --wifiBars 3 --batteryState charged --batteryLevel 100
xcrun simctl install "$udid" "$1"
xcrun simctl launch "$udid" com.nearry.app || { sleep 15; xcrun simctl launch "$udid" com.nearry.app; }
sleep 30
xcrun simctl io "$udid" screenshot apple-listing-screenshots/00-startup.png
echo "Nearry launched; preparing native test runner"
ruby scripts/apple-native-capture/generate.rb
xcodebuild build-for-testing -project scripts/apple-native-capture/NearryCapture.xcodeproj -scheme NearryCapture -configuration Debug -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' -derivedDataPath /tmp/nearry-native-capture CODE_SIGNING_ALLOWED=YES CODE_SIGN_IDENTITY=- CODE_SIGNING_REQUIRED=YES DEVELOPMENT_TEAM=SZZD8M3846 -quiet > /tmp/nearry-native-build.log 2>&1 || { tail -80 /tmp/nearry-native-build.log; exit 1; }
echo "Native test runner built"
python3 - <<'PY'
import plistlib,os
from pathlib import Path
p=next(Path('/tmp/nearry-native-capture/Build/Products').glob('*.xctestrun'))
data=plistlib.loads(p.read_bytes())
def patch(o):
    if isinstance(o,dict):
        if o.get('BlueprintName')=='ScreenshotTests' or o.get('IsUITestBundle'):
            o.setdefault('EnvironmentVariables',{})['NEARRY_REVIEW_PASSWORD']=os.environ['NEARRY_REVIEW_PASSWORD']
        for v in list(o.values()):patch(v)
    elif isinstance(o,list):
        for v in o:patch(v)
patch(data)
p.write_bytes(plistlib.dumps(data));p.chmod(0o600)
Path('/tmp/nearry-native-run-path').write_text(str(p))
PY
set +e
python3 - "$udid" <<'PY'
import subprocess,sys
from pathlib import Path
cmd=['xcodebuild','test-without-building','-xctestrun',Path('/tmp/nearry-native-run-path').read_text(),'-destination','id='+sys.argv[1],'-parallel-testing-enabled','NO','-maximum-concurrent-test-simulator-destinations','1','-resultBundlePath','/tmp/nearry-native-results']
try:
    with open('/tmp/nearry-native-private.log','w') as log:
        r=subprocess.run(cmd,stdout=log,stderr=subprocess.STDOUT,timeout=900)
    sys.exit(r.returncode)
except subprocess.TimeoutExpired:
    print('Native UI capture exceeded its time limit');sys.exit(1)
PY
result=$?
set -e
container=$(xcrun simctl get_app_container "$udid" com.nearry.screenshotstests.xctrunner data 2>/dev/null || true)
if [ -n "$container" ]; then
  python3 - "$container" <<'PY'
from pathlib import Path
import sys,shutil
for p in (Path(sys.argv[1])/'Documents').glob('*.png'):
    if p.name in {'00-failure.png','01-discover.png','02-plan.png','03-create.png','04-welcome.png'}:
        shutil.copy2(p,Path('apple-listing-screenshots')/p.name)
PY
fi
python3 - <<'PY'
from pathlib import Path
import os,re
p=Path('/tmp/nearry-native-private.log')
text=p.read_text(errors='replace') if p.exists() else 'No test log available'
text=text.replace(os.environ['NEARRY_REVIEW_PASSWORD'],'[private]')
text=re.sub(r'(?im)^.*Type .*into.*$', '[private input operation]',text)
Path('apple-listing-screenshots/capture.log').write_text(text)
print(text[-7000:])
PY
if [ "$result" -ne 0 ]; then
  xcrun simctl io "$udid" screenshot apple-listing-screenshots/00-failure.png || true
  exit "$result"
fi
test -f apple-listing-screenshots/01-discover.png
