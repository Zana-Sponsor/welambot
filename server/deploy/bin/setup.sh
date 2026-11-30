#!/usr/bin/env bash
# Prepares the server and installs this release's server files. Safe to run again: the one-time part
# (packages, Docker, firewall, fail2ban, updates, database passwords) runs only when SETUP_VERSION changes;
# the files are copied every time.
#
# Run by the deploy (GitHub Actions) as root, from /opt/welambot/incoming.
set -euo pipefail

SETUP_VERSION=1
HOME_DIR=/opt/welambot
INCOMING=$HOME_DIR/incoming
BACKUPS=/var/backups/welambot
MARK=$HOME_DIR/.setup-version

[[ $(id -u) -eq 0 ]] || { echo "::error::setup must run as root"; exit 1; }
[[ -d $INCOMING ]] || { echo "::error::$INCOMING is missing"; exit 1; }

install -d -m 700 "$HOME_DIR" "$HOME_DIR/bin" "$BACKUPS"

if [[ ! -f $MARK || $(cat "$MARK") != "$SETUP_VERSION" ]]; then
  echo "setup: preparing the server (version $SETUP_VERSION)"
  # shellcheck disable=SC1091
  . /etc/os-release
  [[ ${ID:-} == ubuntu ]] || { echo "::error::Ubuntu expected, found ${ID:-unknown}"; exit 1; }
  export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a
  APT_OPTS=(-y -o DPkg::Lock::Timeout=600 -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold)

  # A new server often runs its own first updates: wait for them (up to 10 minutes).
  for _ in $(seq 1 120); do
    pgrep -x 'apt|apt-get|dpkg|unattended-upgr' >/dev/null || break
    sleep 5
  done

  apt-get -o DPkg::Lock::Timeout=600 update -q
  apt-get "${APT_OPTS[@]}" -q upgrade
  apt-get "${APT_OPTS[@]}" -q install ca-certificates curl gnupg ufw fail2ban unattended-upgrades

  # Docker from Docker's own repository (signed).
  if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; then
    install -m 0755 -d /etc/apt/keyrings
    curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
    chmod a+r /etc/apt/keyrings/docker.asc
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${UBUNTU_CODENAME:-$VERSION_CODENAME} stable" >/etc/apt/sources.list.d/docker.list
    apt-get -o DPkg::Lock::Timeout=600 update -q
    apt-get "${APT_OPTS[@]}" -q install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  fi
  install -d /etc/docker
  cat >/etc/docker/daemon.json <<'JSON'
{
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "5" },
  "live-restore": true
}
JSON
  systemctl enable docker >/dev/null
  systemctl restart docker

  # Firewall: SSH (new connections limited per address), HTTP and HTTPS only. The database is never
  # published.
  ufw default deny incoming >/dev/null
  ufw default allow outgoing >/dev/null
  ufw limit 22/tcp >/dev/null
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
  ufw allow 443/udp >/dev/null
  ufw --force enable >/dev/null

  # fail2ban and the SSH settings are written below, on every deploy.
  systemctl enable fail2ban >/dev/null

  # Security updates every day; when one needs a restart, at 04:30 (the containers come back by themselves).
  cat >/etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
EOF
  cat >/etc/apt/apt.conf.d/52welambot-upgrades <<'EOF'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "04:30";
EOF

  # A little swap, used only under pressure.
  if ! swapon --show --noheadings | grep -q .; then
    fallocate -l 2G /swapfile
    chmod 600 /swapfile
    mkswap /swapfile >/dev/null
    swapon /swapfile
    grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
  fi
  echo 'vm.swappiness=10' >/etc/sysctl.d/90-welambot.conf
  sysctl -q -p /etc/sysctl.d/90-welambot.conf

  echo "$SETUP_VERSION" >"$MARK"
  echo "setup: server prepared"
fi

# SSH and its guards, brought up to date on every deploy (each file is replaced only when it changed).
replace_if_changed() { # replace_if_changed <file> <mode>: stdin becomes the file; true when it changed
  local new
  new=$(mktemp)
  cat >"$new"
  if [[ -f $1 ]] && cmp -s "$new" "$1"; then
    rm -f "$new"
    return 1
  fi
  if [[ -f $1 ]]; then cp -p "$1" "$1.previous"; fi
  install -m "$2" "$new" "$1"
  rm -f "$new"
}

# sshd: few tries and a short window per connection, no forwarding, modern cryptography only. Whether a
# password may be used is decided by bin/ssh-keys-only.sh (keys only, once VPS_SSH_KEY is in place).
if replace_if_changed /etc/ssh/sshd_config.d/10-welambot.conf 644 <<'EOF'
# Welambot (bin/setup.sh): SSH hardening.
MaxAuthTries 3
LoginGraceTime 20
MaxStartups 10:30:60
PermitEmptyPasswords no
X11Forwarding no
AllowAgentForwarding no
AllowTcpForwarding no
PermitTunnel no
ClientAliveInterval 300
ClientAliveCountMax 2
KexAlgorithms sntrup761x25519-sha512@openssh.com,curve25519-sha256,curve25519-sha256@libssh.org
Ciphers chacha20-poly1305@openssh.com,aes256-gcm@openssh.com,aes128-gcm@openssh.com
MACs hmac-sha2-512-etm@openssh.com,hmac-sha2-256-etm@openssh.com
HostKeyAlgorithms ssh-ed25519,ssh-ed25519-cert-v01@openssh.com,rsa-sha2-512,rsa-sha2-256
EOF
then
  if problem=$(sshd -t 2>&1); then
    systemctl reload ssh 2>/dev/null || systemctl reload sshd 2>/dev/null || true
    echo "setup: SSH settings updated"
  else
    mv /etc/ssh/sshd_config.d/10-welambot.conf.previous /etc/ssh/sshd_config.d/10-welambot.conf 2>/dev/null || rm -f /etc/ssh/sshd_config.d/10-welambot.conf
    echo "::warning::sshd refused the new SSH settings ($(head -n 2 <<<"$problem" | tr '\n' ' ')); the previous ones stay"
  fi
fi

# fail2ban: 3 wrong SSH sign-ins (or probes) in 10 minutes = banned for an hour, then twice as long each
# time up to four weeks; anyone banned three times in a day, for a week.
if replace_if_changed /etc/fail2ban/jail.d/welambot.local 644 <<'EOF'
[DEFAULT]
bantime.increment = true
bantime.maxtime = 4w

[sshd]
enabled = true
mode = aggressive
maxretry = 3
findtime = 10m
bantime = 1h

[recidive]
enabled = true
logpath = /var/log/fail2ban.log
backend = auto
bantime = 1w
findtime = 1d
maxretry = 3
EOF
then
  if fail2ban-client -t >/dev/null 2>&1; then
    systemctl restart fail2ban && echo "setup: fail2ban updated"
  else
    mv /etc/fail2ban/jail.d/welambot.local.previous /etc/fail2ban/jail.d/welambot.local 2>/dev/null || true
    echo "::warning::fail2ban refused the new settings; the previous ones stay"
  fi
fi

# Firewall: at most 6 new SSH connections per 30 seconds from one address (each GitHub run uses one).
if ! grep -qE '^22/tcp +LIMIT' <<<"$(ufw status)"; then
  ufw limit 22/tcp >/dev/null
  ufw delete allow 22/tcp >/dev/null 2>&1 || true
  echo "setup: new SSH connections limited per address"
fi

# The database passwords: made here once, readable only by root.
if [[ ! -f $HOME_DIR/.env ]]; then
  umask 077
  {
    echo "MONGO_ROOT_PASSWORD=$(openssl rand -hex 32)"
    echo "MONGO_APP_PASSWORD=$(openssl rand -hex 32)"
  } >"$HOME_DIR/.env"
  echo "setup: database passwords created"
fi
# The key that seals Facebook page tokens in the database: made here once, never leaves the server. (Lost,
# the pages are simply connected again with the next Facebook sign-in.)
if ! grep -q '^TOKEN_KEY=' "$HOME_DIR/.env"; then
  echo "TOKEN_KEY=$(openssl rand -hex 32)" >>"$HOME_DIR/.env"
  echo "setup: token key created"
fi
chmod 600 "$HOME_DIR/.env"

# This release's files. The compose file in use until now is kept: a release that does not become healthy goes
# back to it (bin/deploy.sh).
if [[ -f $HOME_DIR/docker-compose.yml ]]; then cp -p "$HOME_DIR/docker-compose.yml" "$HOME_DIR/docker-compose.yml.previous"; fi
install -m 600 "$INCOMING/docker-compose.yml" "$HOME_DIR/docker-compose.yml"
install -d -m 755 "$HOME_DIR/mongo"
install -m 644 "$INCOMING/mongo/Dockerfile" "$HOME_DIR/mongo/Dockerfile"
install -m 644 "$INCOMING/Caddyfile" "$HOME_DIR/Caddyfile"
install -m 644 "$INCOMING/mongo-init.js" "$HOME_DIR/mongo-init.js"
install -m 700 "$INCOMING"/bin/*.sh "$INCOMING"/bin/ops.py "$HOME_DIR/bin/"
install -m 644 "$INCOMING"/systemd/welambot-backup.service "$INCOMING"/systemd/welambot-backup.timer "$INCOMING"/systemd/welambot.service /etc/systemd/system/
# The admin console's backups and full images: the API (user "node", uid 1000, in its container) may only
# leave request files in requests/; bin/ops.py (root) does the work and writes what there is to state/,
# which the API reads. Python comes with Ubuntu; installed here if it is ever missing.
command -v python3 >/dev/null || apt-get -y -q -o DPkg::Lock::Timeout=600 install python3
install -d -m 755 -o root -g root /var/lib/welambot-ops /var/lib/welambot-ops/state
install -d -m 700 -o 1000 -g 1000 /var/lib/welambot-ops/requests
install -m 644 "$INCOMING"/systemd/welambot-ops.path "$INCOMING"/systemd/welambot-ops.service "$INCOMING"/systemd/welambot-ops-refresh.service "$INCOMING"/systemd/welambot-ops-refresh.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now welambot-backup.timer >/dev/null
systemctl enable --now welambot-ops.path welambot-ops-refresh.timer >/dev/null
# The lists are made at once (the timer's first run is a minute after a start).
systemctl start --no-block welambot-ops-refresh.service || true
# At every boot (also after a restore from a full image), whatever is not running is started again.
systemctl enable welambot.service >/dev/null 2>&1
echo "setup: files installed"
