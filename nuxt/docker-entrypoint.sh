#!/bin/sh
set -eu

# Bind mounts are created by Docker/the host and may be owned by root. Make
# sure the unprivileged `node` user can write the fiche technique SQLite file.
mkdir -p /app/data
chown -R node:node /app/data

exec gosu node "$@"
