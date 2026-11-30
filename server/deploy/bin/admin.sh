#!/usr/bin/env bash
# Commands inside the API container (src/cli.ts): accounts (the e-mail and password come on stdin, never as
# arguments), the database's state, and whether FastPay takes the store's keys.
# shellcheck source=common.sh
. /opt/welambot/bin/common.sh
case ${1:-} in ensure-admin | reset-admin-password | check | fastpay-check) ;; *) echo "usage: admin.sh ensure-admin|reset-admin-password|check|fastpay-check" >&2; exit 2 ;; esac
running api || { echo "::error::the API is not running"; exit 1; }
exec docker compose --project-directory /opt/welambot -f /opt/welambot/docker-compose.yml exec -T api node dist/cli.js "$1"
