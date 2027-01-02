#!/usr/bin/env bash
# Opens the built iPhone app in a Simulator, waits, takes screenshots and
# fails if the app crashed or hit a fatal JavaScript error.
# Usage: scripts/ios-smoke.sh path/to/Nearry.app out-dir
set -euo pipefail
app="$1"
out="$2"
bundle="com.nearry.app"
mkdir -p "$out"

# Timestamped progress lines, so a slow runner shows which stage took the time.
t0=$(date +%s)
stage() { echo "[$(( $(date +%s) - t0 ))s] $*"; }
# Runs a command with a time limit (macOS has no `timeout`).
limit() { local secs=$1; shift; perl -e 'alarm shift; exec @ARGV' "$secs" "$@"; }

# The newest available iPhone simulator.
udid=$(xcrun simctl list devices available -j | python3 -c '
import json, sys
devices = json.load(sys.stdin)["devices"]
ios = sorted((r for r in devices if "iOS" in r), key=lambda r: [int(x) for x in r.rsplit("iOS-", 1)[1].split("-")])
for runtime in reversed(ios):
    candidates = [d for d in devices[runtime] if d["name"].startswith("iPhone") and "SE" not in d["name"]]
    # Prefer a large iPhone so genuine screenshots suit the primary store slot.
    candidates.sort(key=lambda d: ("Pro Max" not in d["name"], "Plus" not in d["name"]))
    if candidates:
        print(candidates[0]["udid"]); sys.exit()
sys.exit("No iPhone simulator found")
')
echo "Simulator: $(xcrun simctl list devices | grep "$udid" | head -1)"
stage "Booting the Simulator"
xcrun simctl boot "$udid" || true
# A GitHub Mac sometimes never finishes the first boot. Give it 12 minutes,
# then erase and try once more, so the check fails clearly instead of hanging.
if ! limit 720 xcrun simctl bootstatus "$udid" -b; then
  stage "Simulator did not finish booting; erasing and retrying once"
  xcrun simctl shutdown "$udid" || true
  limit 120 xcrun simctl erase "$udid" || true
  xcrun simctl boot "$udid" || true
  if ! limit 720 xcrun simctl bootstatus "$udid" -b; then
    echo "::error::The iPhone Simulator did not start on this runner (not an app problem). Re-run the check."
    exit 1
  fi
fi
stage "Simulator booted"

# Xcode signs this simulator-only app locally (identity "-") and supplies its
# application identity for Keychain. No Apple certificate or private key is used.
codesign -d --entitlements :- "$app" > "$out/simulator-entitlements.plist" 2>/dev/null
stage "Installing Nearry"
limit 300 xcrun simctl install "$udid" "$app"
stage "Installed"
# Everything the app prints, to catch fatal JavaScript errors.
xcrun simctl spawn "$udid" log stream --level info \
  --predicate 'process == "Nearry"' > "$out/app.log" 2>&1 &
logger=$!

stage "Launching Nearry"
start=$(date +%s)
if ! limit 120 xcrun simctl launch "$udid" "$bundle"; then
  # SpringBoard can still be completing its first boot after bootstatus returns.
  # Retry only a failed launch request, never a crashed/running app.
  sleep 15
  if ! limit 120 xcrun simctl launch "$udid" "$bundle"; then
    xcrun simctl spawn "$udid" log show --last 5m --style compact \
      --predicate 'process == "SpringBoard" OR process == "amfid" OR process == "runningboardd"' \
      > "$out/launch-system.log" 2>&1 || true
    kill "$logger" 2>/dev/null || true
    xcrun simctl shutdown "$udid" || true
    exit 1
  fi
fi
for t in 5 15 30 60; do
  sleep $(( t - ($(date +%s) - start) > 0 ? t - ($(date +%s) - start) : 0 ))
  limit 60 xcrun simctl io "$udid" screenshot "$out/after-${t}s.png" >/dev/null
done
kill "$logger" 2>/dev/null || true
stage "Screenshots taken; checking the app"

failed=0
# Read the whole list first: piping it into `grep -q` stops reading early,
# and with pipefail the resulting broken pipe looked like a crash.
running=$(limit 60 xcrun simctl spawn "$udid" launchctl list || true)
if ! grep -q "UIKitApplication:$bundle" <<<"$running"; then
  echo "::error::Nearry is no longer running 30 s after launch (crash on start)."
  failed=1
fi
if grep -m 20 -E "RCTFatal|Unhandled JS Exception|Invariant Violation|TypeError:|ReferenceError:|Terminating app due to uncaught exception" "$out/app.log"; then
  echo "::error::Fatal JavaScript error in the iPhone app log (see app.log)."
  failed=1
fi
if ! grep -Fq '[Nearry startup] Ready' "$out/app.log"; then
  echo "::error::Nearry did not leave the splash screen within 60 s (see screenshots and app.log)."
  failed=1
fi
if grep -m 5 -E 'ERR_KEY_CHAIN|A required entitlement isn.t present' "$out/app.log"; then
  echo "::error::Simulator Keychain access failed."
  failed=1
fi
reports=$(ls ~/Library/Logs/DiagnosticReports/Nearry* 2>/dev/null || true)
if [ -n "$reports" ]; then
  cp $reports "$out/" || true
  echo "::error::iOS wrote a crash report for Nearry (attached)."
  failed=1
fi
limit 120 xcrun simctl shutdown "$udid" || true
stage "Done"
exit $failed
