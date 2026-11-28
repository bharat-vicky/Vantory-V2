#!/usr/bin/env bash
# EC2 user data: prepare a NEW Ubuntu 22.04 host without CloudShell.
# Contains no keys, database credentials or IAM role. Does not publish the site.
set -euo pipefail
umask 077
export DEBIAN_FRONTEND=noninteractive
[[ $(id -u) == 0 ]] || { echo 'Run as root.' >&2; exit 1; }
source /etc/os-release
[[ ${ID:-} == ubuntu && ${VERSION_ID:-} == 22.04 && $(uname -m) == x86_64 ]] || {
  echo 'This bootstrap is reviewed only for Ubuntu 22.04 x86_64.' >&2; exit 1;
}
memory_kib=$(awk '/MemTotal/ {print $2}' /proc/meminfo)
(( memory_kib >= 7000000 )) || { echo 'An 8 GiB host is required for the combined stack.' >&2; exit 1; }
install -d -m 700 /opt/vantory-bootstrap
if [[ $(readlink -f "$0") != /opt/vantory-bootstrap/bootstrap-host.sh ]]; then
  install -m 700 "$0" /opt/vantory-bootstrap/bootstrap-host.sh
fi
[[ ! -f /opt/vantory-bootstrap/complete ]] || exit 0

# Resume automatically after the one required cgroup-compatibility reboot.
cat >/etc/systemd/system/vantory-host-bootstrap.service <<'UNIT'
[Unit]
Description=Prepare Vantory single-host infrastructure
Wants=network-online.target
After=network-online.target
ConditionPathExists=!/opt/vantory-bootstrap/complete
[Service]
Type=oneshot
ExecStart=/opt/vantory-bootstrap/bootstrap-host.sh
TimeoutStartSec=1800
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable vantory-host-bootstrap.service

# Root-only Docker access: do not grant ubuntu membership in the docker group.
# A staging shutdown bounds compute uptime; stopped EBS still consumes credits.
if [[ ! -f /opt/vantory-bootstrap/stop-at ]]; then
  date -u -d '+24 hours' '+%Y-%m-%d %H:%M:%S UTC' >/opt/vantory-bootstrap/stop-at
fi
stop_at=$(cat /opt/vantory-bootstrap/stop-at)
cat >/etc/systemd/system/vantory-staging-stop.service <<'UNIT'
[Unit]
Description=Stop the initial Vantory staging instance
[Service]
Type=oneshot
ExecStart=/sbin/shutdown -h now
UNIT
cat >/etc/systemd/system/vantory-staging-stop.timer <<UNIT
[Unit]
Description=Bound initial Vantory staging compute uptime
[Timer]
OnCalendar=$stop_at
Persistent=true
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now vantory-staging-stop.timer


if [[ $(stat -fc %T /sys/fs/cgroup) == cgroup2fs ]]; then
  # Judge0 1.13.1's documented Ubuntu compatibility requirement.
  cat >/etc/default/grub.d/99-vantory-judge0.cfg <<'GRUB'
GRUB_CMDLINE_LINUX="$GRUB_CMDLINE_LINUX systemd.unified_cgroup_hierarchy=0"
GRUB
  update-grub
  shutdown -r +1
  echo 'Scheduled compatibility reboot. Installation resumes automatically.'
  exit 0
fi

apt-get update
apt-get install -y ca-certificates curl gnupg git openssl python3 ec2-instance-connect
install -d -m 755 /etc/apt/keyrings
curl --fail --silent --show-error --location --retry 3 \
  https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod 644 /etc/apt/keyrings/docker.asc
printf '%s\n' 'deb [arch=amd64 signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu jammy stable' \
  >/etc/apt/sources.list.d/docker.list
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
systemctl enable --now docker
docker compose version --short | python3 -c 'import re,sys; v=tuple(map(int,re.findall(r"\d+",sys.stdin.read())[:2])); sys.exit(0 if v>=(2,30) else "Compose 2.30+ required")'

touch /opt/vantory-bootstrap/complete
# This host uses its imported SSH key, not metadata-backed temporary SSH keys.
# Prevent a later metadata lock-down from making cloud-init treat the host as a
# new instance and re-run initialization on a fallback datasource.
touch /etc/cloud/cloud-init.disabled
echo 'Host preparation complete. No application or database has been installed, migrated or exposed.'
echo 'Next: transfer the reviewed release, prepare private configuration and validate the stack before publication.'
