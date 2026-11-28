#!/usr/bin/env bash
# Preserve the upstream startup flow without copying credentials into logs.
set -euo pipefail
for script in /api/scripts/server /api/scripts/workers; do
  if grep -Fqx 'export | sudo tee /api/environment' "$script"; then
    sudo sed -i 's#^export | sudo tee /api/environment$#export | sudo tee /api/environment >/dev/null#' "$script"
  elif ! grep -Fqx 'export | sudo tee /api/environment >/dev/null' "$script"; then
    echo 'Unexpected Judge0 startup script; refusing to risk environment logging.' >&2
    exit 1
  fi
done
# The pinned upstream production config logs SQL and submission parameters at
# debug level. Retain warnings/errors without logging candidates' source code.
sudo sed -i 's/config.log_level = :debug/config.log_level = :warn/' /api/config/environments/production.rb
exec /api/docker-entrypoint.sh "$@"
