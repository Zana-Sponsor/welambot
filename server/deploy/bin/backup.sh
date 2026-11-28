#!/usr/bin/env bash
# Copies the whole database to /var/backups/welambot (compressed). Kinds: daily (kept 14), pre-deploy,
# pre-restore and manual (kept 10 each).
# shellcheck source=common.sh
. /opt/welambot/bin/common.sh
KIND=${1:-manual}
case $KIND in daily | pre-deploy | pre-restore | manual) ;; *) echo "usage: backup.sh daily|pre-deploy|pre-restore|manual" >&2; exit 2 ;; esac
running mongo || { echo "::error::the database is not running"; exit 1; }
umask 077
FILE="$BACKUPS/$KIND-$(date -u +%Y%m%d-%H%M%S).archive.gz"
compose exec -T mongo sh -c 'exec mongodump --quiet --username "$MONGO_INITDB_ROOT_USERNAME" --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --db welambot --archive --gzip' >"$FILE.part"
[[ -s $FILE.part ]] || { rm -f "$FILE.part"; echo "::error::the backup came out empty"; exit 1; }
mv "$FILE.part" "$FILE"
keep=10
[[ $KIND == daily ]] && keep=14
ls -1t "$BACKUPS/$KIND"-*.archive.gz 2>/dev/null | tail -n +$((keep + 1)) | xargs -r rm -f
echo "backup: $(basename "$FILE") ($(du -h "$FILE" | cut -f1))"
