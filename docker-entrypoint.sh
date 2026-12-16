#!/bin/sh
set -e

if [ "${AUTO_MIGRATE:-}" != "false" ] && [ "${AUTO_MIGRATE:-}" != "0" ]; then
  node packages/server/dist/db/autoMigrate.js
fi

exec "$@"
