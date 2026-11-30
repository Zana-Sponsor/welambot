#!/usr/bin/env bash
# Changes one of the app's settings through the API, the way the super admin does it from the console
# (Admin, App status), so the change is checked and kept in the audit log like one made there:
#   admin-app.sh instagram on|off    Instagram offered to every customer, or to the super admin only
# Signs in with the ADMIN_EMAIL and ADMIN_PASSWORD secrets, reads the settings, changes that one alone (the app
# stays open or closed with its message, paused screens as they are), reads them back and signs out. Prints
# no cookie and no token (these logs are public).
set -uo pipefail

API=${API_URL:-https://api.welambot.com}
SITE=${SITE_URL:-https://welambot.com}
setting=${1:-}
value=${2:-}
if [[ $setting != instagram || ($value != on && $value != off) ]]; then
  echo "::error::Use: admin-app.sh instagram on|off"
  exit 2
fi
if [[ -z ${ADMIN_EMAIL:-} || -z ${ADMIN_PASSWORD:-} ]]; then
  echo "::error::Add the ADMIN_EMAIL and ADMIN_PASSWORD secrets first."
  exit 1
fi
want=false
[[ $value == on ]] && want=true

JAR=$(mktemp)
OUT=$(mktemp)
trap 'rm -f "$JAR" "$OUT"' EXIT
# status of a request as the signed-in super admin; its body is in $OUT
call() {
  local method=$1 path=$2
  shift 2
  local code
  code=$(curl -sS --max-time 20 -X "$method" -o "$OUT" -w '%{http_code}' -H "Origin: $SITE" -b "$JAR" -c "$JAR" "$@" "$API$path" 2>/dev/null)
  echo "${code:-000}"
}
stop() {
  echo "::error title=Not changed::$1"
  call POST /v1/auth/logout >/dev/null
  exit 1
}

status=$(jq -cn --arg email "$ADMIN_EMAIL" --arg password "$ADMIN_PASSWORD" '{email: $email, password: $password}' | call POST /v1/auth/login -H 'Content-Type: application/json' --data @-)
[[ $status == 200 ]] || stop "the super admin could not sign in ($status)"

status=$(call GET /v1/admin/app)
[[ $status == 200 ]] || stop "reading the app's settings answered $status"
before=$(jq -r '.app.instagram' "$OUT")
# The same open/closed state and message; paused screens left out, so they stay as they are.
change=$(jq -c --argjson instagram "$want" '.app | {open, instagram: $instagram} + (if (.message | type) == "string" then {message} else {} end)' "$OUT")
[[ -n $change ]] || stop "the app's settings could not be read"

status=$(call PUT /v1/admin/app -H 'Content-Type: application/json' --data "$change")
[[ $status == 200 ]] || stop "saving answered $status ($(jq -r '.error // empty' "$OUT" 2>/dev/null))"

status=$(call GET /v1/admin/app)
after=$(jq -r '.app.instagram' "$OUT")
open=$(jq -r '.app.open' "$OUT")
[[ $status == 200 && $after == "$want" ]] || stop "read back: Instagram for customers is $after"

status=$(call POST /v1/auth/logout)
[[ $status == 204 ]] || echo "::warning::signing out answered $status"

if [[ $want == true ]]; then
  words="on: every customer sees Connect Instagram in the page list"
else
  words="off: only the super admin sees Connect Instagram"
fi
echo "Instagram for customers: $words (it was $([[ $before == true ]] && echo on || echo off)); the app is $([[ $open == true ]] && echo open || echo closed)."
echo "::notice title=Instagram for customers::$words"
