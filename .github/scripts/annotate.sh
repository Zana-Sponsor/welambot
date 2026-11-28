#!/usr/bin/env bash
# annotate <title> <command...>: runs the command with its output shown as usual; if it fails, the failed
# QA checks (lines with ✗), or else its last lines, become error annotations on the run, so the reason is
# visible without opening the log.
set -uo pipefail
title=$1
shift
log=$(mktemp)
if "$@" 2>&1 | tee "$log"; then
  rm -f "$log"
  exit 0
fi
if grep -q '✗' "$log"; then
  grep '✗' "$log" | head -n 30 | sed -e 's/%/%25/g' -e 's/^[[:space:]]*✗[[:space:]]*/::error title='"$title"'::/'
else
  lines=$(tail -n 25 "$log" | sed -e 's/%/%25/g' -e 's/\r//g' | awk 'BEGIN { ORS = "%0A" } { print }')
  echo "::error title=$title failed::$lines"
fi
rm -f "$log"
exit 1
