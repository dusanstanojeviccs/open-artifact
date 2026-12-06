#!/bin/sh
set -eu
# Railway mounts volumes as root. Fix their ownership before dropping privileges.
if [ "$(id -u)" = "0" ]; then
  mkdir -p "${DATA_DIR:-/data}"
  chown -R node:node "${DATA_DIR:-/data}"
  exec gosu node "$@"
fi
exec "$@"
