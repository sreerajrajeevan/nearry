#!/usr/bin/env bash
set -euo pipefail
mkdir -p apple-listing-screenshots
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
request=urllib.request.Request(url+'/auth/v1/token?grant_type=password',data=body,headers=headers)
try:
 with urllib.request.urlopen(request,timeout=40) as r:session=json.load(r)
except Exception:
 sys.exit('Restricted reviewer sign-in failed')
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
