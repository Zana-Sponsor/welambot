#!/usr/bin/env bash
# Keeps Contabo's API keys in /opt/welambot/contabo.env (root only), for the admin console's full images
# (bin/ops.py). They come on stdin from the deploy (GitHub's CONTABO_ secrets and VPS_HOST), never as
# arguments, and are never printed. The API never sees them.
# shellcheck source=common.sh
. /opt/welambot/bin/common.sh
FILE=/opt/welambot/contabo.env
umask 077
next=$(mktemp "$FILE.XXXXXX")
trap 'rm -f "$next"' EXIT
keys=(CONTABO_CLIENT_ID CONTABO_CLIENT_SECRET CONTABO_API_USER CONTABO_API_PASSWORD VPS_HOST)
seen=()
while IFS= read -r line || [[ -n $line ]]; do
  line=${line%$'\r'}
  [[ -z $line ]] && continue
  key=${line%%=*}
  value=${line#*=}
  if [[ ! " ${keys[*]} " == *" $key "* || -z $value || $line != *=* || ${#value} -gt 300 ]]; then
    echo "::error title=Contabo::an unexpected line came instead of Contabo's keys"
    exit 1
  fi
  seen+=("$key")
  printf '%s=%s\n' "$key" "$value" >>"$next"
done < <(head -c 4096)
for key in "${keys[@]}"; do
  [[ " ${seen[*]} " == *" $key "* ]] || { echo "::error title=Contabo::$key is missing"; exit 1; }
done
if [[ -f $FILE ]] && cmp -s "$next" "$FILE"; then
  echo "contabo: keys unchanged"
  exit 0
fi
chmod 600 "$next"
mv -f "$next" "$FILE"
trap - EXIT
echo "contabo: keys saved for the console's full images"
# The console's list of images, made again with the keys (bin/ops.py).
systemctl start --no-block welambot-ops-refresh.service 2>/dev/null || true
