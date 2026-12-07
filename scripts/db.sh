#!/usr/bin/env bash
# Database access for the make targets (db-up, db-down, db-ddl, verify).
# Shared mode (SHARED_DB=1 in .env): one Postgres container serves every Sabit Hive project and
# each project owns one database. Otherwise: the project's own docker compose `db` service.
set -euo pipefail

shared=${SHARED_DB:-}
container=${SHARED_DB_CONTAINER:-sabit-hive-postgres}

case "${1:-}" in
  up)
    if [ -z "$shared" ]; then exec docker compose up -d --wait db; fi
    : "${HIVE_DB_DIR:?HIVE_DB_DIR is not set in .env}"
    : "${POSTGRES_USER:?}" "${POSTGRES_PASSWORD:?}" "${POSTGRES_DB:?}"
    if [ ! -f "$HIVE_DB_DIR/.env" ]; then
      echo "HIVE_PG_PASSWORD=$(head -c16 /dev/urandom | od -An -tx1 | tr -d ' \n')" > "$HIVE_DB_DIR/.env"
    fi
    docker compose -f "$HIVE_DB_DIR/docker-compose.yml" --env-file "$HIVE_DB_DIR/.env" up -d --wait
    docker exec -i "$container" psql -v ON_ERROR_STOP=1 -q -U hive -d postgres <<SQL
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '$POSTGRES_USER') THEN
    CREATE ROLE "$POSTGRES_USER" LOGIN PASSWORD '$POSTGRES_PASSWORD';
  END IF;
END \$\$;
SELECT 'CREATE DATABASE "$POSTGRES_DB" OWNER "$POSTGRES_USER"'
  WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = '$POSTGRES_DB')\gexec
REVOKE CONNECT ON DATABASE "$POSTGRES_DB" FROM PUBLIC;
SQL
    ;;
  down)
    if [ -n "$shared" ]; then echo "shared database left running (other projects use it)"; exit 0; fi
    exec docker compose down
    ;;
  running)
    if [ -n "$shared" ]; then
      docker exec "$container" psql -q -U hive -d "$POSTGRES_DB" -c 'select 1' >/dev/null 2>&1
    else
      docker compose ps --status running db 2>/dev/null | grep -q db
    fi
    ;;
  dump)
    # pg_dump 17.6+ emits random \restrict/\unrestrict tokens; drop them so the dump is reproducible.
    if [ -n "$shared" ]; then
      docker exec "$container" pg_dump -U hive -d "$POSTGRES_DB" --schema-only --no-owner --no-privileges
    else
      docker compose exec -T db pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --schema-only --no-owner --no-privileges
    fi | grep -v -E '^\\(un)?restrict '
    ;;
  *)
    echo "usage: scripts/db.sh up|down|running|dump" >&2
    exit 2
    ;;
esac
