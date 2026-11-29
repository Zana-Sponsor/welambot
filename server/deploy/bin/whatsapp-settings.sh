#!/usr/bin/env bash
# Keeps the WhatsApp Business settings in /opt/welambot/.env (readable by root only). They come on stdin from
# the deploy (GitHub secrets WHATSAPP_TOKEN, WHATSAPP_PHONE_ID, WHATSAPP_TEMPLATE, WHATSAPP_LANG), one
# KEY=value per line, never as arguments, and are never printed.
# shellcheck source=common.sh
. /opt/welambot/bin/common.sh
declare -A wanted=()
while IFS= read -r line; do
  key=${line%%=*}
  value=${line#*=}
  value=$(printf '%s' "$value" | tr -d '\r\n')
  case $key in
    WHATSAPP_TOKEN) [[ $value =~ ^[A-Za-z0-9_.|-]{20,600}$ ]] || { echo "::error title=WhatsApp::WHATSAPP_TOKEN does not look like an access token"; exit 1; } ;;
    WHATSAPP_PHONE_ID) [[ $value =~ ^[0-9]{5,20}$ ]] || { echo "::error title=WhatsApp::WHATSAPP_PHONE_ID must be the sending number's id (digits)"; exit 1; } ;;
    WHATSAPP_TEMPLATE) [[ $value =~ ^[a-z0-9_]{1,512}$ ]] || { echo "::error title=WhatsApp::WHATSAPP_TEMPLATE must be the approved template's name"; exit 1; } ;;
    WHATSAPP_LANG) [[ $value =~ ^[a-z]{2,3}(_[A-Z]{2})?$ ]] || { echo "::error title=WhatsApp::WHATSAPP_LANG must be a language code (en, ar, en_US)"; exit 1; } ;;
    *) continue ;;
  esac
  wanted[$key]=$value
done
umask 077
cp .env .env.next
for key in "${!wanted[@]}"; do
  grep -vE "^$key=" .env.next >.env.tmp || true
  echo "$key=${wanted[$key]}" >>.env.tmp
  mv -f .env.tmp .env.next
done
chmod 600 .env.next
if cmp -s .env .env.next; then
  rm -f .env.next
  echo "whatsapp: settings unchanged"
else
  mv -f .env.next .env
  echo "whatsapp: settings saved"
fi
