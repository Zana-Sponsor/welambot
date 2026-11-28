#!/usr/bin/env bash
# Starts every service of the current release that is not running, and makes again any container that is
# missing. Runs at every boot (welambot.service), so the server comes back by itself after a reboot or a
# restore from a full image, even if the image caught a container half-replaced.
# shellcheck source=common.sh
. /opt/welambot/bin/common.sh
if [[ -z $RELEASE ]]; then
  echo "up: no release deployed yet"
  exit 0
fi
if ! docker image inspect "welambot-server:$RELEASE" >/dev/null 2>&1; then
  # The release file may name an image that was removed; the newest one on the server is the best guess.
  newest=$(docker image ls welambot-server --format '{{.CreatedAt}}|{{.Tag}}' | sort -r | head -n 1 | cut -d'|' -f2)
  [[ -n $newest ]] || { echo "up: no welambot-server image on the server"; exit 1; }
  echo "up: image $RELEASE missing; starting $newest instead"
  export RELEASE=$newest
  echo "$newest" >/opt/welambot/release
fi
for attempt in 1 2 3; do
  if compose up -d --remove-orphans --wait --wait-timeout 240; then
    echo "up: release $RELEASE is running"
    exit 0
  fi
  echo "up: not healthy yet (attempt $attempt); trying again"
  sleep 15
done
echo "up: release $RELEASE did not become healthy"
exit 1
