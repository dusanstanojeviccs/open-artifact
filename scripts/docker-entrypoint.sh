#!/bin/sh
set -eu
# Railway mounts volumes as root. Fix their ownership before dropping privileges.
if [ "$(id -u)" = "0" ]; then
  mkdir -p "${DATA_DIR:-/data}"
  chown -R node:node "${DATA_DIR:-/data}"
  exec gosu node "$0" "$@"
fi
if [ "${TRACEWAY_AGENT_ENABLED:-false}" = true ] && [ "${1:-}" = open-artifact ] && [ "$#" -eq 1 ]; then
  exec node /app/scripts/with-otel-agent.mjs "$@"
fi
exec "$@"
