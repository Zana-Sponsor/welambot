#!/usr/bin/env bash
# A short report for the "status" button: release, services, backups, disk and memory. Nothing secret, no
# visitor data.
# shellcheck source=common.sh
. /opt/welambot/bin/common.sh
echo "release: $(current_release) (previous: $(cat /opt/welambot/release.previous 2>/dev/null || echo none))"
echo
compose ps --format 'table {{.Service}}\t{{.Status}}'
echo
if running api; then /opt/welambot/bin/admin.sh check </dev/null || true; fi
echo
if compose exec -T caddy sh -c 'ls /data/caddy/certificates/*/api.welambot.com/api.welambot.com.crt' >/dev/null 2>&1; then
  echo "https: certificate for api.welambot.com in place"
else
  echo "https: no certificate yet (api.welambot.com must point at this server)"
fi
echo
echo "latest backups:"
shopt -s nullglob
backups=("$BACKUPS"/*.archive.gz)
if ((${#backups[@]} == 0)); then
  echo "  none yet (the first is made tonight at 03:30, or with the backup button)"
else
  { ls -1t "${backups[@]}" | head -n 8 | while read -r f; do echo "  $(basename "$f")  $(du -h "$f" | cut -f1)"; done; } || true
fi
echo
df -h / | tail -n 1 | awk '{print "disk: " $3 " used of " $2 " (" $5 ")"}'
free -h | awk '/^Mem:/ {print "memory: " $3 " used of " $2}'
uptime -p | sed 's/^/server: /'
echo "next daily backup: $(systemctl list-timers welambot-backup.timer --no-legend 2>/dev/null | awk '{print $1, $2, $3}')"
