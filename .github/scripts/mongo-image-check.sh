#!/usr/bin/env bash
# The database image (server/deploy/mongo) against the data the server already has: a database made by the plain
# mongo:8.0 image, started as root the way the server ran until now, must open in the new image started as in
# docker-compose.yml (as the mongodb user, no Linux capabilities); the health check, a backup and a restore must
# work as bin/backup.sh and bin/restore.sh run them. Needs the image built as welambot-mongo:test.
set -euo pipefail
pw=$(openssl rand -hex 16)
net=welambot-test vol=welambot-test-data
cleanup() {
  docker rm -f wb-old wb-new >/dev/null 2>&1 || true
  docker volume rm -f "$vol" >/dev/null 2>&1 || true
  docker network rm "$net" >/dev/null 2>&1 || true
  rm -f /tmp/wb-test.archive.gz
}
trap cleanup EXIT
fail() { echo "::error title=Database image::$*"; exit 1; }
docker network create --internal "$net" >/dev/null
docker volume create "$vol" >/dev/null
env=(-e MONGO_INITDB_ROOT_USERNAME=root -e "MONGO_INITDB_ROOT_PASSWORD=$pw" -e MONGO_INITDB_DATABASE=welambot)
# Signed in as root, so an answer means the root user exists and the database runs with --auth as asked.
ping() { docker exec "$1" mongosh --quiet --norc -u root -p "$pw" --authenticationDatabase admin --eval 'quit(db.adminCommand({ ping: 1 }).ok ? 0 : 1)' >/dev/null 2>&1; }
logs() { docker logs --tail 30 "$1" 2>&1 | sed -E 's/"(user|password)":"[^"]*"/"\1":"-"/g'; }
wait_up() {
  for _ in $(seq 1 60); do
    if ping "$1"; then return 0; fi
    sleep 2
  done
  logs "$1"
  fail "$1 did not answer"
}
# A new database starts twice: first without --auth, only on 127.0.0.1, to make the root user, then for good.
# The first one answers too (it is what a container's own shell reaches), so wait for the second.
wait_first_start() {
  for _ in $(seq 1 60); do
    if docker logs "$1" 2>&1 | grep -q 'MongoDB init process complete; ready for start up.'; then return 0; fi
    sleep 2
  done
  logs "$1"
  fail "$1 did not finish making the database"
}
query() { docker exec "$1" mongosh --quiet --norc -u root -p "$pw" --authenticationDatabase admin welambot --eval "$2"; }

# 1. The way the server ran until now: mongo:8.0, started as root (its entrypoint drops to mongodb with gosu).
docker run -d --name wb-old --network "$net" -v "$vol:/data/db" "${env[@]}" mongo:8.0 --auth >/dev/null
wait_first_start wb-old
wait_up wb-old
query wb-old 'db.check.insertOne({ n: 42 })' >/dev/null
docker stop -t 30 wb-old >/dev/null
docker rm wb-old >/dev/null

# 2. The new image on the same data, started as docker-compose.yml starts it.
docker run -d --name wb-new --network "$net" -v "$vol:/data/db" "${env[@]}" --cap-drop ALL --security-opt no-new-privileges:true welambot-mongo:test --auth >/dev/null
wait_up wb-new
uid=$(docker exec wb-new awk '/^Uid:/ {print $2}' /proc/1/status)
[[ $uid == 999 ]] || fail "the database runs as user $uid, expected 999 (mongodb)"
[[ $(query wb-new 'print(db.check.countDocuments({ n: 42 }))') == 1 ]] || fail "the data made by mongo:8.0 is not there"
docker exec wb-new sh -c 'test ! -e /usr/local/bin/gosu' || fail "gosu is still in the image"

# 3. A backup and a restore, as the server's scripts run them.
docker exec wb-new sh -c 'exec mongodump --quiet --username "$MONGO_INITDB_ROOT_USERNAME" --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --db welambot --archive --gzip' >/tmp/wb-test.archive.gz
[[ -s /tmp/wb-test.archive.gz ]] || fail "the backup is empty"
query wb-new 'db.check.deleteMany({})' >/dev/null
docker exec -i wb-new sh -c 'exec mongorestore --quiet --username "$MONGO_INITDB_ROOT_USERNAME" --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --nsInclude "welambot.*" --drop --archive --gzip' </tmp/wb-test.archive.gz
[[ $(query wb-new 'print(db.check.countDocuments({ n: 42 }))') == 1 ]] || fail "the restore did not bring the data back"

# 4. The health check's shell leaves no log files behind.
logs=$(docker exec wb-new sh -c 'ls -1 "$HOME/.mongodb/mongosh" 2>/dev/null | grep -c "_log" || true')
[[ ${logs:-0} == 0 ]] || fail "the shell still writes log files ($logs)"

echo "::notice title=Database image::data made by mongo:8.0 (started as root) opens in welambot-mongo as user 999 with no capabilities; backup and restore work; no gosu; no shell logs"
