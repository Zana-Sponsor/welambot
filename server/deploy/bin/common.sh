#!/usr/bin/env bash
# Shared by the scripts in /opt/welambot/bin.
set -euo pipefail
cd /opt/welambot
BACKUPS=/var/backups/welambot
current_release() { cat /opt/welambot/release 2>/dev/null || true; }
export RELEASE=${RELEASE:-$(current_release)}
compose() { docker compose --project-directory /opt/welambot -f /opt/welambot/docker-compose.yml "$@"; }
running() { compose ps --status running --services 2>/dev/null | grep -qx "$1"; }
