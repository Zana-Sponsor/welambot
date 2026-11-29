#!/usr/bin/env bash
# Keeps the Facebook app secret in /opt/welambot/.env (readable by root only). The secret comes on stdin from
# the deploy (GitHub's FB_APP_SECRET secret), never as an argument, and is never printed.
# shellcheck source=common.sh
. /opt/welambot/bin/common.sh
secret=$(head -c 200 | tr -d '\r\n[:space:]')
if [[ ! $secret =~ ^[0-9a-fA-F]{32}$ ]]; then
  echo "::error title=Facebook::FB_APP_SECRET does not look like an app secret (32 letters and digits, from Meta: Settings, Basic, App secret)"
  exit 1
fi
current=$(grep -E '^FB_APP_SECRET=' .env | head -n 1 | cut -d= -f2- || true)
if [[ $current == "$secret" ]]; then
  echo "facebook: app secret unchanged"
  exit 0
fi
umask 077
grep -vE '^FB_APP_SECRET=' .env >.env.next || true
echo "FB_APP_SECRET=$secret" >>.env.next
chmod 600 .env.next
mv -f .env.next .env
echo "facebook: app secret saved"
