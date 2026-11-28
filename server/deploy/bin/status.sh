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
echo "latest backups:"
ls -1t "$BACKUPS"/*.archive.gz 2>/dev/null | head -n 8 | while read -r f; do echo "  $(basename "$f")  $(du -h "$f" | cut -f1)"; done
echo
df -h / | tail -n 1 | awk '{print "disk: " $3 " used of " $2 " (" $5 ")"}'
free -h | awk '/^Mem:/ {print "memory: " $3 " used of " $2}'
uptime -p | sed 's/^/server: /'
echo "next daily backup: $(systemctl list-timers welambot-backup.timer --no-legend 2>/dev/null | awk '{print $1, $2, $3}')"
