#!/usr/bin/env bash
# Sourced by the server workflows: `remote <command>` runs a command on the server as root over SSH, with
# the password from GitHub's encrypted secrets (VPS_HOST, and VPS_PASSWORD passed in as SSHPASS).
# Once server/deploy/known_hosts holds the server's key, a server with any other key is refused.
set -euo pipefail
: "${VPS_HOST:?the VPS_HOST secret is missing}"
: "${SSHPASS:?the VPS_PASSWORD secret is missing}"
export SSHPASS
if ! command -v sshpass >/dev/null; then
  sudo apt-get update -qq >/dev/null && sudo apt-get install -y -qq sshpass >/dev/null
fi
install -d -m 700 "$HOME/.ssh"
WELAMBOT_KNOWN="$HOME/.ssh/welambot_known_hosts"
if [[ -s server/deploy/known_hosts ]]; then
  cp server/deploy/known_hosts "$WELAMBOT_KNOWN"
  WELAMBOT_STRICT=yes
else
  touch "$WELAMBOT_KNOWN"
  WELAMBOT_STRICT=accept-new
fi
WELAMBOT_SSH=(
  -o "StrictHostKeyChecking=$WELAMBOT_STRICT"
  -o "UserKnownHostsFile=$WELAMBOT_KNOWN"
  -o PubkeyAuthentication=no
  -o PreferredAuthentications=password,keyboard-interactive
  -o NumberOfPasswordPrompts=1
  -o ConnectTimeout=20
  -o ServerAliveInterval=15
  -o ServerAliveCountMax=8
  -o LogLevel=ERROR
)

remote() {
  sshpass -e ssh "${WELAMBOT_SSH[@]}" "root@$VPS_HOST" "$@"
}

# step <title> <command...>: runs the command; if it fails, its last lines become an annotation on the run
# (an error, or a warning with STEP_LEVEL=warning).
step() {
  local title=$1 level=${STEP_LEVEL:-error}
  shift
  local log
  log=$(mktemp)
  if "$@" 2>&1 | tee "$log"; then
    rm -f "$log"
    return 0
  fi
  local lines
  lines=$(tail -n 15 "$log" | sed -e 's/%/%25/g' -e 's/\r//g' | awk 'BEGIN { ORS = "%0A" } { print }')
  echo "::$level title=$title failed::$lines"
  rm -f "$log"
  return 1
}

# Until the key is pinned: show it (it is public) so it can be added to server/deploy/known_hosts.
host_key_notice() {
  if [[ $WELAMBOT_STRICT == accept-new ]]; then
    local line
    line=$(awk '$2 == "ssh-ed25519" { print "* " $2 " " $3; exit }' "$WELAMBOT_KNOWN")
    if [[ -n $line ]]; then echo "::notice title=Server key (pin in server/deploy/known_hosts)::$line"; fi
  fi
}
