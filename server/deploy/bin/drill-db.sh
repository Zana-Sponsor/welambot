#!/usr/bin/env bash
# Recovery drill for the database, safe on the live server:
#   1. a fresh backup;
#   2. that backup restored into a scratch database, every collection counted against the live one, then
#      the scratch database dropped (proves the backup can be restored, without touching live data);
#   3. the live database restored from the same backup (the real restore path: API stopped, restore,
#      API started), and counted again.
# shellcheck source=common.sh
. /opt/welambot/bin/common.sh
mongo_eval() {
  compose exec -T mongo sh -c 'exec mongosh --quiet --norc --username "$MONGO_INITDB_ROOT_USERNAME" --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --eval "$1"' _ "$1"
}
counts() {
  mongo_eval "const d = db.getSiblingDB('$1'); print(d.getCollectionNames().sort().map((c) => c + '=' + d.getCollection(c).countDocuments()).join(' '))"
}
started=$(date +%s)
/opt/welambot/bin/backup.sh manual
FILE=$(ls -1t "$BACKUPS"/manual-*.archive.gz | head -n 1)
live=$(counts welambot)
echo "live:     $live"

# 2. Into a scratch database.
compose exec -T mongo sh -c 'exec mongorestore --quiet --username "$MONGO_INITDB_ROOT_USERNAME" --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --nsInclude "welambot.*" --nsFrom "welambot.*" --nsTo "welambot_drill.*" --drop --archive --gzip' <"$FILE"
scratch=$(counts welambot_drill)
echo "restored: $scratch"
mongo_eval "db.getSiblingDB('welambot_drill').dropDatabase()" >/dev/null
[[ $scratch == "$live" ]] || { echo "::error title=Database drill::the backup restored with different counts"; exit 1; }
echo "::notice title=Backup restores::$(basename "$FILE") restored into a scratch database with the same counts ($live)"

# 3. The real restore path on the live database.
/opt/welambot/bin/restore.sh "$(basename "$FILE")"
after=$(counts welambot)
[[ $after == "$live" ]] || { echo "::error title=Database drill::after the restore the counts differ: $after"; exit 1; }
echo "::notice title=Live restore::the live database was restored from $(basename "$FILE") in $(($(date +%s) - started)) s; same counts after"
