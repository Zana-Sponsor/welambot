#!/usr/bin/env bash
# Checks the live API from outside, the way the site and an attacker would see it: HTTPS and its
# certificate, health, packages, security headers, CORS for welambot.com only, roles (no sign-in, another
# site, a customer-free check of admin routes), body rules, and, with ADMIN_EMAIL and ADMIN_PASSWORD set,
# a real super admin sign-in, an admin call and a sign-out. Each failure is an annotation on the run.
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

status=$(req GET /v1/packages -H "Origin: $SITE")
expect "packages: anyone can read them" "$status" 200
expect "packages: all four" "$(body | grep -o '"id":"[a-z0-9]*"' | tr -d '\n')" '"id":"free""id":"basic""id":"pro""id":"pro3"'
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

status=$(req GET /v1/auth/me -H "Origin: $SITE")
expect "who am I, signed out: 401" "$status" 401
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
