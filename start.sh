#!/bin/bash
# Map Replit's PG* env vars to the POSTGRES_* names expected by the bot
export POSTGRES_HOST="${POSTGRES_HOST:-$PGHOST}"
export POSTGRES_PORT="${POSTGRES_PORT:-$PGPORT}"
export POSTGRES_DB="${POSTGRES_DB:-$PGDATABASE}"
export POSTGRES_USER="${POSTGRES_USER:-$PGUSER}"
export POSTGRES_PASSWORD="${POSTGRES_PASSWORD:-$PGPASSWORD}"

exec node src/app.js
