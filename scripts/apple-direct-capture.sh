#!/usr/bin/env bash
set -euo pipefail
mkdir -p apple-listing-screenshots
python3 - <<'PRE'
import os,json
from pathlib import Path
p=Path('/tmp/nearry-review-login.json');p.write_text(json.dumps({'email':'nearry.play.personal@example.invalid','password':os.environ['NEARRY_REVIEW_PASSWORD']}));p.chmod(0o600)
PRE
status=$(curl --silent --show-error --max-time 40 -w '%{http_code}' -o /tmp/nearry-review-session.json -H "apikey: $EXPO_PUBLIC_SUPABASE_ANON_KEY" -H 'Content-Type: application/json' --data-binary @/tmp/nearry-review-login.json "$EXPO_PUBLIC_SUPABASE_URL/auth/v1/token?grant_type=password")
if [ "$status" != 200 ]; then
  python3 - <<'PRE'
import json
from pathlib import Path
try: print('Reviewer access check failed:',json.loads(Path('/tmp/nearry-review-session.json').read_text()).get('error_code','unknown'))
except Exception: print('Reviewer access response unavailable')
PRE
  exit 1
fi
chmod 600 /tmp/nearry-review-session.json
echo 'Reviewer access verified; starting iPhone simulator'
udid=$(xcrun simctl list devices available -j | python3 -c '
import json,sys
rs=json.load(sys.stdin)["devices"]
for r in sorted(rs,key=lambda r:("iOS-18" not in r,r)):
 if "iOS" not in r:continue
 for name in ["iPhone 16 Pro","iPhone 17 Pro","iPhone 16","iPhone 15 Pro"]:
  for d in rs[r]:
   if d["name"]==name:print(d["udid"]);sys.exit()
sys.exit("No medium iPhone")')
xcrun simctl boot "$udid" || true
xcrun simctl bootstatus "$udid" -b
trap 'xcrun simctl shutdown "$udid" >/dev/null 2>&1 || true' EXIT
xcrun simctl status_bar "$udid" override --time 9:41 --dataNetwork wifi --wifiMode active --wifiBars 3 --batteryState charged --batteryLevel 100
xcrun simctl install "$udid" "$1"
container=$(xcrun simctl get_app_container "$udid" com.nearry.app data)
python3 - "$container" <<'PY'
import urllib.request,json,os,sys,time
from pathlib import Path
url=os.environ['EXPO_PUBLIC_SUPABASE_URL'];key=os.environ['EXPO_PUBLIC_SUPABASE_ANON_KEY']
headers={'apikey':key,'Content-Type':'application/json'}
body=json.dumps({'email':'nearry.play.personal@example.invalid','password':os.environ['NEARRY_REVIEW_PASSWORD']}).encode()
session=json.loads(Path('/tmp/nearry-review-session.json').read_text())
assert session.get('access_token') and session.get('user'),'Reviewer sign-in incomplete'
session.setdefault('expires_at',int(time.time())+session['expires_in'])
storage=Path(sys.argv[1])/'Library/Application Support/com.nearry.app/RCTAsyncLocalStorage_V1'
storage.mkdir(parents=True,exist_ok=True)
manifest={f'sb-{url.split("//")[1].split(".")[0]}-auth-token':json.dumps(session)}
(storage/'manifest.json').write_text(json.dumps(manifest));(storage/'manifest.json').chmod(0o600)
headers['Authorization']='Bearer '+session['access_token']
try:
 req=urllib.request.Request(url+'/rest/v1/post_cards?select=id&status=eq.open&order=starts_at.desc&limit=1',headers=headers)
 with urllib.request.urlopen(req,timeout=30) as r:posts=json.load(r)
 if posts:Path('/tmp/nearry-capture-plan-id').write_text(posts[0]['id'])
except Exception:pass
print('Restricted reviewer session prepared in simulator; no app code changed')
PY
xcrun simctl launch "$udid" com.nearry.app
sleep 60
xcrun simctl io "$udid" screenshot apple-listing-screenshots/01-discover.png
if [ -s /tmp/nearry-capture-plan-id ]; then
 xcrun simctl openurl "$udid" "nearry://plan/$(cat /tmp/nearry-capture-plan-id)"
 sleep 25
 xcrun simctl io "$udid" screenshot apple-listing-screenshots/02-plan.png
fi
echo 'Direct iPhone capture finished'
