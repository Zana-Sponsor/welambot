#!/usr/bin/env bash
# Starts release $1 (its image is already loaded). Backs up the database first; if the new release does not
# become healthy, goes back to the one before and fails.
# shellcheck source=common.sh
. /opt/welambot/bin/common.sh
NEW=${1:?usage: deploy.sh <release>}
PREV=$(current_release)
docker image inspect "welambot-server:$NEW" >/dev/null 2>&1 || { echo "::error::image welambot-server:$NEW is not on the server"; exit 1; }

if [[ -n $PREV ]] && running mongo; then
  /opt/welambot/bin/backup.sh pre-deploy || echo "::warning::the backup before this deploy failed"
fi

# The database's and Caddy's security fixes: the newest image of the versions in docker-compose.yml and
# mongo/Dockerfile (patches only; a new version is a change to those files). Without the network, the images
# there stay.
compose pull --quiet caddy 2>/dev/null || echo "::warning::could not check for a newer Caddy image"
compose build --pull --quiet mongo >/dev/null 2>&1 || echo "::warning::could not check for a newer database image"

if RELEASE=$NEW compose up -d --wait --wait-timeout 240 --remove-orphans; then
  echo "$NEW" >/opt/welambot/release
  export RELEASE=$NEW
  if [[ -n $PREV && $PREV != "$NEW" ]]; then echo "$PREV" >/opt/welambot/release.previous; fi
  echo "deploy: release $NEW is up"
else
  echo "::error::release $NEW did not become healthy"
  # Warnings and errors only, without visitors' addresses (these logs may be public).
  RELEASE=$NEW compose logs --no-color --tail 200 api mongo 2>/dev/null | grep -E '"level":"(warn|error)"|"s":"(E|F|W)"|Error' | sed -E 's/"ip":"[^"]*"/"ip":"-"/g' | tail -40 || true
  # Back to the last state that worked: the compose file before this deploy, and the release before it.
  settings_back=''
  if [[ -f docker-compose.yml.previous ]] && ! cmp -s docker-compose.yml.previous docker-compose.yml; then
    cp -p docker-compose.yml.previous docker-compose.yml && settings_back=yes
  fi
  if [[ -n $PREV && $PREV != "$NEW" ]]; then
    RELEASE=$PREV compose up -d --wait --wait-timeout 240 && echo "::warning::went back to release $PREV${settings_back:+ and the docker-compose.yml before this deploy}"
  elif [[ -n $settings_back ]]; then
    compose up -d --wait --wait-timeout 240 && echo "::warning::went back to the docker-compose.yml before this deploy"
  fi
  exit 1
fi

# Caddy waits longer and longer between tries for the HTTPS certificate. Until it has one, a restart makes
# it try again at once (useful right after api.welambot.com is pointed at this server).
if ! compose exec -T caddy sh -c 'ls /data/caddy/certificates/*/api.welambot.com/api.welambot.com.crt' >/dev/null 2>&1; then
  compose restart caddy >/dev/null 2>&1 && echo "deploy: no HTTPS certificate yet; Caddy asked for one again"
fi

# Keep the images of the five newest releases (and never the running or previous one).
keep="$NEW $(cat /opt/welambot/release.previous 2>/dev/null || true)"
docker image ls welambot-server --format '{{.CreatedAt}}|{{.Tag}}' | sort -r | tail -n +6 | cut -d'|' -f2 | while read -r tag; do
  [[ " $keep " == *" $tag "* ]] || docker image rm "welambot-server:$tag" >/dev/null 2>&1 || true
done
docker image prune -f >/dev/null 2>&1 || true
