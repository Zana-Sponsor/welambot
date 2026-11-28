#!/usr/bin/env bash
# Puts the database back as it was in a backup: "latest" or a file name from /var/backups/welambot.
# Backs up the current database first (pre-restore), so a restore can itself be undone.
# shellcheck source=common.sh
. /opt/welambot/bin/common.sh
CHOICE=${1:-latest}
if [[ $CHOICE == latest ]]; then
  FILE=$(ls -1t "$BACKUPS"/*.archive.gz 2>/dev/null | grep -v '/pre-restore-' | head -n 1 || true)
else
  FILE="$BACKUPS/$(basename "$CHOICE")"
fi
[[ -n $FILE && -f $FILE ]] || { echo "::error::no backup called '$CHOICE'"; exit 1; }
/opt/welambot/bin/backup.sh pre-restore
compose stop api
compose exec -T mongo sh -c 'exec mongorestore --quiet --username "$MONGO_INITDB_ROOT_USERNAME" --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --nsInclude "welambot.*" --drop --archive --gzip' <"$FILE"
compose up -d --wait --wait-timeout 180 api
echo "restore: the database is back to $(basename "$FILE")"
