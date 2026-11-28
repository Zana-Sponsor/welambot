#!/usr/bin/env bash
# Sourced by the server workflows: `remote <command>` runs a command on the server as root over SSH, with
# the key from GitHub's encrypted secrets (VPS_SSH_KEY) and, while the server still allows it, the
# password (VPS_PASSWORD, passed in as SSHPASS). Once server/deploy/known_hosts holds the server's key, a
# server with any other key is refused. All commands of one job share one connection.
set -euo pipefail
: "${VPS_HOST:?the VPS_HOST secret is missing}"
[[ -n ${SSHPASS:-} || -n ${VPS_SSH_KEY:-} ]] || { echo "::error::Add the VPS_SSH_KEY (or VPS_PASSWORD) secret."; exit 1; }
export SSHPASS=${SSHPASS:-}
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
  -o NumberOfPasswordPrompts=1
  -o ConnectTimeout=20
  -o ServerAliveInterval=15
  -o ServerAliveCountMax=8
  -o LogLevel=ERROR
  # One connection for the whole job (the firewall allows few new ones per address).
  -o ControlMaster=auto
  -o "ControlPath=$HOME/.ssh/welambot-%C"
  -o ControlPersist=15m
)
if [[ -n ${VPS_SSH_KEY:-} ]]; then
  WELAMBOT_KEY="$HOME/.ssh/welambot_key"
  (umask 077 && printf '%s\n' "${VPS_SSH_KEY//$'\r'/}" >"$WELAMBOT_KEY")
  WELAMBOT_SSH+=(-i "$WELAMBOT_KEY" -o IdentitiesOnly=yes -o PubkeyAuthentication=yes -o PreferredAuthentications=publickey,password,keyboard-interactive)
else
  WELAMBOT_SSH+=(-o PubkeyAuthentication=no -o PreferredAuthentications=password,keyboard-interactive)
fi

remote() {
  if [[ -n $SSHPASS ]]; then
    sshpass -e ssh "${WELAMBOT_SSH[@]}" "root@$VPS_HOST" "$@"
  else
    ssh -o BatchMode=yes "${WELAMBOT_SSH[@]}" "root@$VPS_HOST" "$@"
  fi
}

# remote_fresh <command>: the same over a new sign-in of its own, not the shared connection (to check that
# signing in still works). The first value of an option wins, so these two come first.
remote_fresh() {
  local opts=(-o ControlMaster=no -o ControlPath=none "${WELAMBOT_SSH[@]}")
  if [[ -n $SSHPASS ]]; then
    sshpass -e ssh "${opts[@]}" "root@$VPS_HOST" "$@"
  else
    ssh -o BatchMode=yes "${opts[@]}" "root@$VPS_HOST" "$@"
  fi
}

# remote_close: ends the shared connection, before the server restarts (so no command waits on a dead one).
remote_close() {
  ssh -o "ControlPath=$HOME/.ssh/welambot-%C" -O exit "root@$VPS_HOST" >/dev/null 2>&1 || true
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
