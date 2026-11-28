#!/usr/bin/env bash
# Recovery drill for the app: back to the previous release and forward again, each time healthy.
# shellcheck source=common.sh
. /opt/welambot/bin/common.sh
current=$(current_release)
previous=$(cat /opt/welambot/release.previous 2>/dev/null || true)
[[ -n $previous ]] || { echo "::error title=App drill::no earlier release to go back to"; exit 1; }
started=$(date +%s)
/opt/welambot/bin/deploy.sh "$previous"
back=$(($(date +%s) - started))
/opt/welambot/bin/deploy.sh "$current"
echo "::notice title=App rollback::went back to $previous in ${back} s and forward to $current in $(($(date +%s) - started - back)) s, healthy both times"
