#!/usr/bin/env bash
# SSH with keys only (Server operations, ssh-keys-only; the workflow checks a fresh key-only sign-in before
# and after every change, and undoes the change if the key stops working):
#   add-key   the public key on stdin may sign in as root (added once)
#   lock      passwords off: root signs in with a key only
#   unlock    passwords back on (only reachable with a working key, or from the Contabo console)
set -euo pipefail
LOCK=/etc/ssh/sshd_config.d/05-welambot-keys-only.conf
reload() { systemctl reload ssh 2>/dev/null || systemctl reload sshd 2>/dev/null || true; }

case ${1:-} in
  add-key)
    read -r key || [[ -n $key ]]
    [[ $key =~ ^(ssh-ed25519|ecdsa-sha2-nistp(256|384|521)|ssh-rsa)\ [A-Za-z0-9+/]+=*(\ [A-Za-z0-9@._-]+)?$ ]] || { echo "not a public key"; exit 1; }
    install -d -m 700 /root/.ssh
    touch /root/.ssh/authorized_keys
    chmod 600 /root/.ssh/authorized_keys
    blob=$(cut -d' ' -f2 <<<"$key")
    if grep -qF "$blob" /root/.ssh/authorized_keys; then echo "key already in place"; else echo "$key" >>/root/.ssh/authorized_keys && echo "key added"; fi
    ;;
  lock)
    # Read before every other file in sshd_config.d (the first value of each setting wins), so the
    # cloud image's "PasswordAuthentication yes" no longer counts.
    cat >"$LOCK" <<'CONF'
# Welambot: root signs in with a key only (bin/ssh-keys-only.sh).
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
AuthenticationMethods publickey
CONF
    if ! sshd -t; then
      rm -f "$LOCK"
      echo "sshd refused the settings; nothing changed"
      exit 1
    fi
    reload
    echo "passwords off"
    ;;
  unlock)
    rm -f "$LOCK"
    sshd -t && reload
    echo "passwords on"
    ;;
  status)
    [[ -f $LOCK ]] && echo "keys only" || echo "passwords allowed"
    ;;
  *)
    echo "usage: ssh-keys-only.sh add-key|lock|unlock|status"
    exit 1
    ;;
esac
