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

  # Firewall: SSH, HTTP and HTTPS only (fail2ban below stops password guessing). The database is never
  # published.
  ufw default deny incoming >/dev/null
  ufw default allow outgoing >/dev/null
  ufw allow 22/tcp >/dev/null
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
  ufw allow 443/udp >/dev/null
  ufw --force enable >/dev/null

  # fail2ban: 5 wrong SSH logins in 10 minutes = banned for an hour; repeat offenders for a week.
  cat >/etc/fail2ban/jail.d/welambot.local <<'EOF'
[sshd]
enabled = true
maxretry = 5
findtime = 10m
bantime = 1h

[recidive]
enabled = true
logpath = /var/log/fail2ban.log
backend = auto
bantime = 1w
findtime = 1d
maxretry = 5
EOF
  systemctl enable fail2ban >/dev/null
  systemctl restart fail2ban

  # SSH: fewer tries per connection, short login window, no forwarding. Password login stays on for root:
  # GitHub uses it to deploy (the password lives only in GitHub's encrypted secrets).
  cat >/etc/ssh/sshd_config.d/10-welambot.conf <<'EOF'
MaxAuthTries 3
LoginGraceTime 30
PermitEmptyPasswords no
X11Forwarding no
AllowAgentForwarding no
AllowTcpForwarding no
ClientAliveInterval 300
ClientAliveCountMax 2
EOF
  sshd -t
  systemctl reload ssh 2>/dev/null || systemctl reload sshd 2>/dev/null || true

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

# The database passwords: made here once, readable only by root.
if [[ ! -f $HOME_DIR/.env ]]; then
  umask 077
  {
    echo "MONGO_ROOT_PASSWORD=$(openssl rand -hex 32)"
    echo "MONGO_APP_PASSWORD=$(openssl rand -hex 32)"
  } >"$HOME_DIR/.env"
  echo "setup: database passwords created"
fi
chmod 600 "$HOME_DIR/.env"

# This release's files.
install -m 600 "$INCOMING/docker-compose.yml" "$HOME_DIR/docker-compose.yml"
install -m 644 "$INCOMING/Caddyfile" "$HOME_DIR/Caddyfile"
install -m 644 "$INCOMING/mongo-init.js" "$HOME_DIR/mongo-init.js"
install -m 700 "$INCOMING"/bin/*.sh "$HOME_DIR/bin/"
install -m 644 "$INCOMING"/systemd/welambot-backup.service "$INCOMING"/systemd/welambot-backup.timer "$INCOMING"/systemd/welambot.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now welambot-backup.timer >/dev/null
# At every boot (also after a restore from a full image), whatever is not running is started again.
systemctl enable welambot.service >/dev/null 2>&1
echo "setup: files installed"
