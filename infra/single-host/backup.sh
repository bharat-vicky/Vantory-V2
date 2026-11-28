#!/usr/bin/env bash
set -euo pipefail
umask 077
test -n "${MONGO_BACKUP_URI:-}" || { echo 'Backup configuration missing.' >&2; exit 1; }
free_kib=$(df -Pk /backups | awk 'NR==2 {print $4}')
(( free_kib >= 2097152 )) || { echo 'Backup skipped: less than 2 GiB free. Investigate storage and retention.' >&2; exit 1; }
partial=$(mktemp --suffix=.archive.gz.partial "/backups/vantory-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")
archive="${partial%.partial}"
diagnostics="$archive.log"
# The oplog permits a consistent restore while application writes continue.
# Suppress tool diagnostics that may include connection details.
if ! mongodump --uri="$MONGO_BACKUP_URI" --archive="$partial" --gzip --oplog >"$diagnostics" 2>&1; then
  rm -f -- "$partial"
  echo 'Backup failed. Review its protected .log file in the backup directory locally.' >&2
  exit 1
fi
if ! gzip -t "$partial"; then
  rm -f -- "$partial"
  echo 'Backup archive integrity check failed.' >&2
  exit 1
fi
mv -- "$partial" "$archive"
sha256sum "$archive" >"$archive.sha256"
rm -f -- "$diagnostics"
echo 'MongoDB backup completed. An off-host copy and restore test are still required.'
