#!/usr/bin/env bash
# Goes back to the release before this one (its image is kept on the server). Run it again to come back.
# shellcheck source=common.sh
. /opt/welambot/bin/common.sh
PREV=$(cat /opt/welambot/release.previous 2>/dev/null || true)
[[ -n $PREV ]] || { echo "::error::there is no earlier release to go back to"; exit 1; }
exec /opt/welambot/bin/deploy.sh "$PREV"
