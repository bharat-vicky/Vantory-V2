#!/usr/bin/env bash
# Read-only preflight; never reboots, resizes, installs, or starts services.
set -euo pipefail
[[ $(uname -m) == x86_64 ]] || { echo 'Judge0 image requires the reviewed x86_64 host.' >&2; exit 1; }
[[ $(stat -fc %T /sys/fs/cgroup) != cgroup2fs ]] || {
  echo 'Judge0 1.13.1 needs cgroup v1. Review the upstream Ubuntu 22.04 procedure and schedule a reboot first.' >&2
  exit 1
}
memory_kib=$(awk '/MemTotal/ {print $2}' /proc/meminfo)
(( memory_kib >= 7000000 )) || { echo 'Use at least 8 GiB RAM for this combined stack; the old 2 GiB Judge0 host is insufficient.' >&2; exit 1; }
docker info >/dev/null
docker compose version --short | python3 -c 'import re,sys; v=tuple(map(int,re.findall(r"\d+",sys.stdin.read())[:2])); sys.exit(0 if v>=(2,30) else "Docker Compose 2.30+ is required.")'
free_kib=$(df -Pk /var/lib/docker | awk 'NR==2 {print $4}')
(( free_kib >= 20000000 )) || { echo 'Free at least 20 GiB for images and initial data, in addition to a reviewed backup/data-growth allowance.' >&2; exit 1; }
echo 'Host preflight passed. Verify AWS credits/plan, encrypted storage, IMDS disabled and security-group rules separately.'
