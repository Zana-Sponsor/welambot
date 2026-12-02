#!/usr/bin/env bash
# Checks the live API from outside, the way the site and an attacker would see it: HTTPS and its
# certificate, health, packages, security headers, CORS for welambot.com only, roles (no sign-in, another
# site, a customer-free check of admin routes), body rules, and, with ADMIN_EMAIL and ADMIN_PASSWORD set,
# a real super admin sign-in, admin calls, Instagram's connection up to Meta's dialog, a picture and a voice
# recording for private messages kept and fetched, and a sign-out. Each failure is an annotation on the run.
set -uo pipefail

API=${API_URL:-https://api.welambot.com}
HOST=${API#https://}
SITE=https://welambot.com
JAR=$(mktemp)
FAILS=0
PASSES=0

pass() { echo "✓ $1"; PASSES=$((PASSES + 1)); }
fail() { echo "::error title=API check failed::$1"; FAILS=$((FAILS + 1)); }
expect() { if [[ $2 == "$3" ]]; then pass "$1"; else fail "$1 (got: ${2:0:120})"; fi; }
contains() { if [[ $2 == *"$3"* ]]; then pass "$1"; else fail "$1 (got: ${2:0:160})"; fi; }
lacks() { if [[ $2 != *"$3"* ]]; then pass "$1"; else fail "$1"; fi; }

# status and headers and body of a request: req METHOD PATH [curl options...]
req() {
  local method=$1 path=$2
  shift 2
  curl -sS --max-time 20 -X "$method" -D /tmp/h -o /tmp/b -w '%{http_code}' "$@" "$API$path" 2>/dev/null || echo 000
}
header() { tr -d '\r' </tmp/h | grep -i "^$1:" | head -n 1 | cut -d' ' -f2- || true; }
body() { cat /tmp/b 2>/dev/null; }

# HTTPS: a trusted certificate (curl checks it), valid for at least two more weeks.
end=$(echo | openssl s_client -servername "$HOST" -connect "$HOST:443" 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2)
if [[ -n $end ]] && (($(date -d "$end" +%s) - $(date +%s) > 14 * 86400)); then pass "certificate valid until $end"; else fail "certificate missing or ending soon ($end)"; fi
expect "plain HTTP is sent to HTTPS" "$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "http://$HOST/health")" 308

status=$(req GET /health)
expect "health answers 200" "$status" 200
contains "health: database up" "$(body)" '"db":"up"'
# Paying online with FastPay: production, staging, or off (no keys); said, not judged.
fastpay=$(body | grep -o '"fastpay":"[a-z]*"' | cut -d'"' -f4)
echo "::notice title=FastPay::paying online: ${fastpay:-not reported}"

status=$(req GET /v1/packages -H "Origin: $SITE")
expect "packages: anyone can read them" "$status" 200
# The free plan, unlimited posts for 1, 2 and 3 months, and the old Pro (no longer sold) last.
expect "packages: all five, in order" "$(body | grep -o '"id":"[a-z0-9]*"' | tr -d '\n')" '"id":"free""id":"basic""id":"pro2""id":"pro3""id":"pro"'
expect "packages: CORS for the site" "$(header access-control-allow-origin)" "$SITE"
expect "packages: credentials allowed for the site" "$(header access-control-allow-credentials)" true
expect "header: nosniff" "$(header x-content-type-options)" nosniff
expect "header: no framing" "$(header x-frame-options)" DENY
contains "header: CSP default-src none" "$(header content-security-policy)" "default-src 'none'"
contains "header: HSTS" "$(header strict-transport-security)" max-age=
expect "header: no server name" "$(header server)" ""

status=$(req GET /v1/packages -H 'Origin: https://evil.example')
expect "another site gets no CORS headers" "$(header access-control-allow-origin)" ""

status=$(req OPTIONS /v1/admin/packages/pro -H "Origin: $SITE" -H 'Access-Control-Request-Method: PATCH')
expect "preflight from the site: 204" "$status" 204
contains "preflight allows PATCH" "$(header access-control-allow-methods)" PATCH

contains "preflight allows PUT (open and close the app)" "$(header access-control-allow-methods)" PUT

status=$(req GET /v1/status -H "Origin: $SITE")
expect "app status: anyone can read it" "$status" 200
contains "app status: says whether it is open" "$(body)" '"open":'

for path in /v1/admin/overview /v1/admin/orders /v1/admin/pages /v1/admin/sales /v1/admin/logs /v1/admin/audit /v1/admin/notifications /v1/admin/app; do
  expect "admin console $path signed out: 401" "$(req GET "$path" -H "Origin: $SITE")" 401
done
expect "closing the app signed out: 401" "$(req PUT /v1/admin/app -H "Origin: $SITE" -H 'Content-Type: application/json' --data '{"open":false}')" 401
expect "customer routes signed out: 401" "$(req GET /v1/my/pages -H "Origin: $SITE")" 401
expect "the real-time line signed out: 401" "$(req GET /v1/my/live -H "Origin: $SITE")" 401

# Hostile bodies: operators instead of text, a prototype key, wrong types. Refused, never run.
expect "sign-in with query operators: 400" "$(req POST /v1/auth/login -H "Origin: $SITE" -H 'Content-Type: application/json' --data '{"email":{"$ne":null},"password":{"$ne":null}}')" 400
expect "sign-in with a __proto__ key: 400" "$(req POST /v1/auth/login -H "Origin: $SITE" -H 'Content-Type: application/json' --data '{"__proto__":{"role":"super_admin"},"email":"a@b.co","password":"x"}')" 400
expect "sign-in with broken JSON: 400" "$(req POST /v1/auth/login -H "Origin: $SITE" -H 'Content-Type: application/json' --data '{"email":')" 400
code=$(req GET '/v1/admin/users/..%2F..%2Fetc%2Fpasswd' -H "Origin: $SITE")
if [[ $code == 401 || $code == 404 ]]; then pass "path traversal in an id: refused ($code)"; else fail "path traversal in an id (got $code)"; fi

# Facebook: sign-in starts at Facebook's dialog (once the app secret is set), with a short state cookie;
# the webhook refuses a notification without the app's signature and an address check with a wrong token.
status=$(req GET '/v1/auth/facebook/start?next=%2Fhome')
expect "Facebook sign-in starts with a redirect" "$status" 302
location=$(header location)
if [[ $location == https://www.facebook.com/v*/dialog/oauth* ]]; then
  pass "…to Facebook's dialog"
  contains "…with this API as the way back" "$location" 'redirect_uri=https%3A%2F%2Fapi.welambot.com%2Fv1%2Fauth%2Ffacebook%2Fcallback'
  contains "…and a state cookie for the callback only" "$(header set-cookie)" 'Path=/v1/auth/facebook'
  if [[ $location == *config_id=* ]]; then pass "…using the Login for Business configuration"; else echo "::warning title=Facebook::sign-in uses the classic permissions list; set FB_CONFIG_ID in server/deploy/docker-compose.yml once the Login for Business configuration exists"; fi
  expect "webhook without a signature: 401" "$(req POST /v1/facebook/webhook -H 'Content-Type: application/json' --data '{"object":"page","entry":[]}')" 401
  expect "webhook address check with a wrong token: 403" "$(req GET '/v1/facebook/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1')" 403
elif [[ $location == "$SITE/login?error=facebook_unavailable" ]]; then
  echo "::warning title=Facebook is off::sign-in with Facebook waits for the FB_APP_SECRET secret (and the token key made at setup)"
else
  fail "Facebook sign-in goes somewhere unexpected (got: ${location:0:120})"
fi
# Instagram: connecting an account needs a Welambot account first, so a visitor is sent to sign in.
status=$(req GET '/v1/auth/instagram/start?next=%2Fhome')
expect "Instagram's connection signed out: a redirect" "$status" 302
expect "…to sign in first, coming back to the same place" "$(header location)" "$SITE/login?next=%2Fhome"
expect "a picture that does not exist: 404" "$(req GET /v1/media/AAAAAAAAAAAAAAAAAAAAAA.jpg)" 404
expect "a picture address that is not one: 404" "$(req GET /v1/media/..%2F..%2Fetc%2Fpasswd)" 404
status=$(req GET /v1/my/state -H "Origin: $SITE")
expect "the app's first request, signed out: 200" "$status" 200
contains "…with nobody signed in" "$(body)" '"user":null'

status=$(req GET /v1/auth/me -H "Origin: $SITE")
expect "who am I, signed out: 401" "$status" 401
status=$(req GET /v1/auth/session -H "Origin: $SITE")
expect "the session check, signed out: 200" "$status" 200
contains "…with no user" "$(body)" '"user":null'
status=$(req PATCH /v1/admin/packages/pro -H "Origin: $SITE" -H 'Content-Type: application/json' --data '{"price":1}')
expect "changing a price signed out: 401" "$status" 401
status=$(req PATCH /v1/admin/packages/pro -H 'Origin: https://evil.example' -H 'Content-Type: application/json' -H 'Cookie: __Host-wb_session=x' --data '{"price":1}')
expect "changing a price from another site: 403" "$status" 403
status=$(req GET /v1/admin/users -H "Origin: $SITE")
expect "the accounts list signed out: 401" "$status" 401
status=$(req POST /v1/auth/login -H "Origin: $SITE" -H 'Content-Type: application/json' --data "{\"email\":\"check-$RANDOM@example.com\",\"password\":\"not-a-real-password\"}")
expect "a sign-in with a wrong password: 401" "$status" 401
status=$(req POST /v1/auth/login -H "Origin: $SITE" -H 'Content-Type: text/plain' --data 'email=x')
expect "a body that is not JSON: 415" "$status" 415
status=$(req POST /v1/auth/login -H "Origin: $SITE" -H 'Content-Type: application/json' --data "{\"email\":\"$(head -c 20000 /dev/zero | tr '\0' a)\"}")
expect "a body over 16 KB: 413" "$status" 413
status=$(req GET /v1/nothing-here)
expect "an unknown address: 404" "$status" 404

if [[ -n ${ADMIN_EMAIL:-} && -n ${ADMIN_PASSWORD:-} ]]; then
  login=$(jq -cn --arg email "$ADMIN_EMAIL" --arg password "$ADMIN_PASSWORD" '{email: $email, password: $password}')
  status=$(req POST /v1/auth/login -H "Origin: $SITE" -H 'Content-Type: application/json' -c "$JAR" --data "$login")
  expect "super admin signs in" "$status" 200
  # Only the cookie's settings are looked at and printed, never its value (these logs are public).
  settings=$(header set-cookie | sed -E 's/^[^;]*//')
  contains "the sign-in cookie is HttpOnly" "$settings" HttpOnly
  contains "the sign-in cookie is Secure" "$settings" Secure
  contains "the sign-in cookie is SameSite=Strict" "$settings" SameSite=Strict
  status=$(req GET /v1/auth/me -H "Origin: $SITE" -b "$JAR")
  expect "signed in" "$status" 200
  if [[ $(body) == *'"role":"super_admin"'* ]]; then pass "the role is super_admin"; else fail "the role is not super_admin"; fi
  price=$(curl -sS --max-time 20 "$API/v1/packages" | jq '.packages[] | select(.id == "basic") | .price')
  status=$(req PATCH /v1/admin/packages/basic -H "Origin: $SITE" -H 'Content-Type: application/json' -b "$JAR" --data "{\"price\":$price}")
  expect "the super admin may call admin routes (price unchanged)" "$status" 200
  status=$(req GET /v1/admin/users -H "Origin: $SITE" -b "$JAR")
  expect "the super admin sees the accounts" "$status" 200
  status=$(req GET /v1/admin/overview -H "Origin: $SITE" -b "$JAR")
  expect "the console overview" "$status" 200
  contains "the overview: the database is up" "$(body)" '"db":"up"'
  for path in '/v1/admin/sales?days=30' '/v1/admin/pages' '/v1/admin/orders?status=pending' '/v1/admin/logs?kind=security' '/v1/admin/logs?kind=error' '/v1/admin/audit' '/v1/admin/notifications' '/v1/admin/app'; do
    expect "the console: $path" "$(req GET "$path" -H "Origin: $SITE" -b "$JAR")" 200
  done
  # Facebook, as the console's card shows it (the verify token is left out: these logs are public).
  status=$(req GET /v1/admin/facebook -H "Origin: $SITE" -b "$JAR")
  expect "the console: Facebook's status" "$status" 200
  meta=$(body)
  facebook=$(body | jq -r '"ready: \(.ready); webhook: \(if .webhook == null then "not tried yet" elif .webhook.ok then "subscribed" else "NOT subscribed (\(.webhook.error // ""))" end); pages connected: \(.pages.connected) of \(.pages.total); configuration: \(.configId // "none")"' 2>/dev/null)
  echo "::notice title=Facebook::${facebook:-no answer}"
  if [[ $facebook == *"NOT subscribed"* ]]; then echo "::warning title=Facebook webhook::the app is not subscribed to page comments; see the console's Facebook card"; fi
  # The latest comments that reached Welambot and what became of them (Welambot's page id and the outcome only:
  # these logs are public, so no Facebook ids, no text, no person).
  req GET '/v1/admin/logs?kind=activity' -H "Origin: $SITE" -b "$JAR" >/dev/null
  # For each reply: who wrote the comment (own page, another page on Welambot, someone else, unknown), what
  # became of the private message and Facebook's code for it, and whether Facebook said a private reply could go.
  recent=$(body | jq -r '[.events[] | select(.action | startswith("facebook."))][:15][] | .details as $d | "\(.at[5:19]) \(.action) \($d.result // $d.status // "") \($d.error // "") page=\($d.pageId // "-")\(if $d.fromKnown == null then "" else " from=\($d.fromKnown)" end)\(if $d.author then " author=\($d.author)" else "" end)\(if $d.dm then " dm=\($d.dm)" else "" end)\(if $d.dmCode then " code=\($d.dmCode)/\($d.dmSubcode // "-")" else "" end)\(if $d.canReplyPrivately == null then "" else " can_reply_privately=\($d.canReplyPrivately)" end)\(if $d.messagingTask == false then " no_messaging_task" else "" end)"' 2>/dev/null)
  if [[ -n $recent ]]; then
    echo "::notice title=Facebook activity::$(printf '%s' "$recent" | sed -e 's/%/%25/g' | awk 'BEGIN { ORS = "%0A" } { print }')"
  else
    echo "::notice title=Facebook activity::no comment has reached Welambot yet"
  fi
  # Instagram, as the console shows it (counts and yes/no only: these logs are public).
  instagram=$(printf '%s' "$meta" | jq -r '"ready: \(.instagram.ready); configuration: \(.instagram.configId // "none"); accounts connected: \(.instagram.accounts.connected) of \(.instagram.accounts.total); its webhook (comments, messages): \(if .webhook == null then "not tried yet" elif .webhook.instagram == true then "subscribed" elif .webhook.instagram == false then "NOT subscribed" else "not asked" end); Facebook pages sending their messages (the picture button): \(.pages.messages) of \(.pages.connected)"' 2>/dev/null)
  echo "::notice title=Instagram::${instagram:-no answer}"
  expect "Instagram is ready (the Unified Login configuration is set)" "$(printf '%s' "$meta" | jq -r '.instagram.ready' 2>/dev/null)" true
  if [[ $instagram == *"NOT subscribed"* ]]; then echo "::warning title=Instagram webhook::Meta did not subscribe the app to Instagram comments and messages; see the console's Facebook card"; fi
  status=$(req GET /v1/admin/app -H "Origin: $SITE" -b "$JAR")
  if [[ $status == 200 ]]; then
    echo "::notice title=Instagram for customers::$(body | jq -r 'if .app.instagram == true then "on: every customer sees Connect Instagram in the page list" else "off: only the super admin sees Connect Instagram (Admin, App status, or Server operations, instagram-on)" end' 2>/dev/null)"
  else
    fail "reading whether customers are offered Instagram (got: $status)"
  fi
  status=$(req GET /v1/my/state -H "Origin: $SITE" -b "$JAR")
  expect "the app's state for the super admin: 200" "$status" 200
  expect "…offers Connect Instagram to the super admin" "$(body | jq -r '.facebook.instagram' 2>/dev/null)" true
  status=$(req GET '/v1/auth/instagram/start?next=%2Fhome' -b "$JAR")
  expect "Connect Instagram starts with a redirect" "$status" 302
  location=$(header location)
  if [[ $location == https://www.facebook.com/v*/dialog/oauth\?* ]]; then pass "…to Meta's dialog"; else fail "…to Meta's dialog (got: ${location:0:60})"; fi
  contains "…with the Unified Login configuration" "$location" "config_id=$(printf '%s' "$meta" | jq -r '.instagram.configId' 2>/dev/null)&"
  contains "…with this API as the way back" "$location" "redirect_uri=$(jq -rn --arg url "$API/v1/auth/facebook/callback" '$url | @uri')&"
  contains "…asking for a code" "$location" 'response_type=code&override_default_response_type=true'
  contains "…with a state" "$location" '&state='
  contains "…and a state cookie for the callback only" "$(header set-cookie)" 'Path=/v1/auth/facebook'

  # Pictures for private messages: a JPEG the app made is kept, then fetched by anyone (Meta) from its public,
  # unguessable address, as the same bytes; anything else is refused. Unused, it goes with the daily sweep.
  picture=$(mktemp)
  big=$(mktemp)
  printf '%s' '/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAQABADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABgf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCIAqwE/9k=' | base64 -d >"$picture"
  status=$(req POST /v1/my/media -H "Origin: $SITE" -H 'Content-Type: image/jpeg' -b "$JAR" --data-binary "@$picture")
  expect "a picture for a private message is kept: 201" "$status" 201
  url=$(body | jq -r '.image.url // empty' 2>/dev/null)
  if [[ $url == "$API/v1/media/"* && ${url#"$API/v1/media/"} =~ ^[A-Za-z0-9_-]{22}\.jpg$ ]]; then pass "…at an unguessable address"; else fail "…at an unguessable address (got: ${url:0:80})"; fi
  status=$(curl -sS --max-time 20 -D /tmp/h -o /tmp/b -w '%{http_code}' "${url:-$API/v1/media/none}" 2>/dev/null)
  expect "…which anyone (Meta) can fetch: 200" "${status:0:3}" 200
  expect "…as a JPEG" "$(header content-type)" image/jpeg
  contains "…kept in caches for long" "$(header cache-control)" immutable
  expect "…the same bytes that went in" "$(cmp -s /tmp/b "$picture" && echo same)" same
  expect "a file that is not a picture: 415" "$(req POST /v1/my/media -H "Origin: $SITE" -H 'Content-Type: text/plain' -b "$JAR" --data 'hello')" 415
  expect "a picture with broken bytes: 400" "$(req POST /v1/my/media -H "Origin: $SITE" -H 'Content-Type: image/jpeg' -b "$JAR" --data 'not a picture')" 400
  head -c 1100000 /dev/zero >"$big"
  status=$(req POST /v1/my/media -H "Origin: $SITE" -H 'Content-Type: image/jpeg' -H 'Expect:' -b "$JAR" --data-binary "@$big")
  expect "a picture over 1 MB: 413" "${status:0:3}" 413
  expect "a picture from someone signed out: 401" "$(req POST /v1/my/media -H "Origin: $SITE" -H 'Content-Type: image/jpeg' --data-binary "@$picture")" 401
  rm -f "$picture" "$big"

  # A voice recording as the app's encoder writes it (WAV, 16-bit, mono, 22,050 Hz), 30 seconds of silence:
  # 1.3 MB, above the 1 MB every other route keeps, so it also shows that Caddy lets a recording through to
  # the API (up to 8 MB on this route). Meta fetches it as audio/wav. Unused, it goes with the daily sweep.
  voice=$(mktemp)
  { printf '%s' 'UklGRhwwFABXQVZFZm10IBAAAAABAAEAIlYAAESsAAACABAAZGF0YfgvFAA=' | base64 -d; head -c 1323000 /dev/zero; } >"$voice"
  status=$(req POST /v1/my/media -H "Origin: $SITE" -H 'Content-Type: audio/wav' -H 'Expect:' -b "$JAR" --data-binary "@$voice")
  expect "a voice recording of 1.3 MB is kept: 201" "$status" 201
  url=$(body | jq -r '.voice.url // empty' 2>/dev/null)
  expect "…30 seconds long" "$(body | jq -r '.voice.seconds // empty' 2>/dev/null)" 30
  if [[ $url == "$API/v1/media/"* && ${url#"$API/v1/media/"} =~ ^[A-Za-z0-9_-]{22}\.wav$ ]]; then pass "…at an unguessable address"; else fail "…at an unguessable address (got: ${url:0:80})"; fi
  status=$(curl -sS --max-time 20 -D /tmp/h -o /tmp/b -w '%{http_code}' "${url:-$API/v1/media/none}" 2>/dev/null)
  expect "…which anyone (Meta) can fetch: 200" "${status:0:3}" 200
  expect "…as audio/wav" "$(header content-type)" audio/wav
  expect "…the same bytes that went in" "$(cmp -s /tmp/b "$voice" && echo same)" same
  rm -f "$voice"

  # The app's real-time line (server/src/live.ts): a stream of events whose first one comes at once, through
  # Caddy uncompressed and unbuffered (a held-back stream would show nothing in these 3 seconds).
  status=$(curl -sS -N --max-time 3 -D /tmp/h -o /tmp/b -w '%{http_code}' -H "Origin: $SITE" -H 'Accept-Encoding: gzip, zstd' -b "$JAR" "$API/v1/my/live" 2>/dev/null; true)
  expect "the real-time line signed in: 200" "${status:0:3}" 200
  contains "…a stream of events" "$(header content-type)" text/event-stream
  expect "…not compressed (each event goes at once)" "$(header content-encoding)" ""
  expect "…for the site (CORS)" "$(header access-control-allow-origin)" "$SITE"
  contains "…its first event within a moment" "$(body)" 'event: hello'

  expect "a price that is an operator: 400" "$(req PATCH /v1/admin/packages/basic -H "Origin: $SITE" -H 'Content-Type: application/json' -b "$JAR" --data '{"price":{"$gt":0}}')" 400
  expect "a search that is a pattern finds nothing it should not" "$(req GET '/v1/admin/users?q=.%2A' -H "Origin: $SITE" -b "$JAR")" 200
  lacks "…the pattern is searched as text" "$(body)" '"role":"super_admin"'
  status=$(req POST /v1/auth/logout -H "Origin: $SITE" -b "$JAR")
  expect "sign-out" "$status" 204
  status=$(req GET /v1/auth/me -H "Origin: $SITE" -b "$JAR")
  expect "after sign-out the old cookie is refused" "$status" 401
else
  echo "::warning title=Super admin not checked::Add ADMIN_EMAIL and ADMIN_PASSWORD to also check a real sign-in."
fi

rm -f "$JAR" /tmp/h /tmp/b
echo "::notice title=API checks::$PASSES passed, $FAILS failed"
((FAILS == 0))
