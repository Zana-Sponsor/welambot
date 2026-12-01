#!/usr/bin/env bash
# Keeps FastPay's keys (customers paying online) in /opt/welambot/.env (readable by root only), for the API.
# They come on stdin from the deploy (GitHub's FASTPAY_STORE_ID and FASTPAY_STORE_PASSWORD secrets,
# FASTPAY_ENVIRONMENT: production, or staging to test, and FASTPAY_REFUND_SECRET_KEY, for refunds of payments
# made on FastPay's page), never as arguments, and are never printed. Nothing on stdin (the secrets were
# removed): the keys go, and paying online is off.
# shellcheck source=common.sh
. /opt/welambot/bin/common.sh
keys=(FASTPAY_STORE_ID FASTPAY_STORE_PASSWORD FASTPAY_ENVIRONMENT FASTPAY_REFUND_SECRET_KEY)
declare -A given=()
while IFS= read -r line || [[ -n $line ]]; do
  line=${line%$'\r'}
  [[ -z $line ]] && continue
  key=${line%%=*}
  if [[ $line != *=* || " ${keys[*]} " != *" $key "* ]]; then
    echo "::error title=FastPay::an unexpected line came instead of FastPay's keys"
    exit 1
  fi
  given[$key]=${line#*=}
done < <(head -c 4096)

id=${given[FASTPAY_STORE_ID]:-}
password=${given[FASTPAY_STORE_PASSWORD]:-}
environment=${given[FASTPAY_ENVIRONMENT]:-production}
refund=${given[FASTPAY_REFUND_SECRET_KEY]:-}
# Said in the log as on or off (never the key itself).
refunds=off
if [[ -n $refund ]]; then refunds=on; fi
next=""
if [[ -n $id || -n $password ]]; then
  # In single quotes in .env, so Docker Compose takes them as they are (a $ stays a $); a quote cannot be.
  if [[ -z $id || -z $password ]]; then
    echo "::error title=FastPay::both FASTPAY_STORE_ID and FASTPAY_STORE_PASSWORD are needed"
    exit 1
  fi
  if [[ ${#id} -gt 200 || $id =~ [[:space:]\'\"\\] || $id =~ [[:cntrl:]] ]]; then
    echo "::error title=FastPay::FASTPAY_STORE_ID does not look like a store id (FastPay's merchant panel: the store's id, with no spaces or quotes)"
    exit 1
  fi
  if [[ ${#password} -gt 200 || $password == *"'"* || $password =~ [[:cntrl:]] ]]; then
    echo "::error title=FastPay::FASTPAY_STORE_PASSWORD cannot be kept: it is longer than 200 characters or has a single quote (') in it"
    exit 1
  fi
  if [[ $environment != production && $environment != staging ]]; then
    echo "::error title=FastPay::FASTPAY_ENVIRONMENT must be production or staging (or left out: production)"
    exit 1
  fi
  if [[ ${#refund} -gt 200 || $refund == *"'"* || $refund =~ [[:cntrl:]] ]]; then
    echo "::error title=FastPay::FASTPAY_REFUND_SECRET_KEY cannot be kept: it is longer than 200 characters or has a single quote (') in it"
    exit 1
  fi
  next=$(printf "FASTPAY_STORE_ID='%s'\nFASTPAY_STORE_PASSWORD='%s'\nFASTPAY_ENVIRONMENT=%s" "$id" "$password" "$environment")
  if [[ -n $refund ]]; then next+=$(printf "\nFASTPAY_REFUND_SECRET_KEY='%s'" "$refund"); fi
fi

current=$(grep -E '^FASTPAY_' .env || true)
if [[ $current == "$next" ]]; then
  if [[ -n $next ]]; then echo "fastpay: keys unchanged ($environment; refunds of page payments $refunds)"; else echo "fastpay: off (no keys)"; fi
  exit 0
fi
umask 077
grep -vE '^FASTPAY_' .env >.env.next || true
if [[ -n $next ]]; then printf '%s\n' "$next" >>.env.next; fi
chmod 600 .env.next
mv -f .env.next .env
if [[ -n $next ]]; then echo "fastpay: keys saved ($environment; refunds of page payments $refunds)"; else echo "fastpay: keys removed, paying online is off"; fi
