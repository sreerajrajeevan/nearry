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

# One journey at a time, each with its own time limit, so a slow or stuck one
# still leaves results. The two tab journeys go first: they matter most.
failed=0
limit=$((SECONDS + 3600)) # stop starting journeys after 60 minutes
dumped=0
failed_tabs=0
export MAESTRO_DRIVER_STARTUP_TIMEOUT=180000
first="$flows/personal-tabs.yaml $flows/business-tabs.yaml"
rest=$(ls "$flows"/*.yaml | grep -v -- '-tabs.yaml$')
for flow in $first $rest; do
  name=$(basename "$flow" .yaml)
  if [ "$SECONDS" -ge "$limit" ]; then
    echo "::warning::NOT RUN $name: out of time"
    failed=1
    continue
  fi
  if (cd "$out" && perl -e 'alarm shift; exec @ARGV' 420 \
    maestro --device "$udid" test "$flow" --debug-output "debug/$name" >"$name.log" 2>&1); then
    echo "::notice::PASS $name"
    continue
  fi
  failed=1
  case "$name" in *-tabs) failed_tabs=$((failed_tabs + 1)) ;; esac
  echo "::error::FAIL $name: $(grep -iE 'failed|assert|error|exception' "$out/$name.log" | head -3 | tr '\n' ' ' | cut -c1-400)"
  xcrun simctl io "$udid" screenshot "$out/$name-failed.png" >/dev/null || true
  # Artifacts are not always at hand, so put what happened in the job log too
  # (first two failures): the Maestro output, a small screenshot, crash reports.
  if [ "$dumped" -lt 2 ]; then
    dumped=$((dumped + 1))
    echo "---- maestro output for $name ----"
    tail -40 "$out/$name.log" || true
    if sips -Z 640 -s format jpeg -s formatOptions 40 "$out/$name-failed.png" \
      --out "$out/$name-small.jpg" >/dev/null 2>&1; then
      echo "---- screenshot $name (base64 jpeg) ----"
      base64 -i "$out/$name-small.jpg" | fold -w 200
      echo "---- end screenshot $name ----"
    fi
    echo "---- app errors and crash reports after $name ----"
    xcrun simctl spawn "$udid" log show --last 8m --style compact \
      --predicate 'process == "Nearry" AND messageType >= 16' 2>/dev/null |
      tail -30 || true
    for report in "$HOME"/Library/Logs/DiagnosticReports/Nearry*; do
      [ -f "$report" ] && head -60 "$report"
    done
  fi
  # Every journey starts by entering the demo. If neither tab journey got in,
  # the others would only repeat the same failure for 45 minutes.
  if [ "$name" = business-tabs ] && [ "$failed_tabs" -eq 2 ]; then
    echo "::warning::Stopped early: neither tab journey got into the demo"
    break
  fi
done
exit $failed
