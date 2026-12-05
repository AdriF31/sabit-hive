#!/usr/bin/env bash
# Run docker compose for UAT/production with a clean environment.
# Why env -i: the dev `.env` is exported by the Makefile, and shell variables beat --env-file in
# Compose. Without this, a dev DATABASE_URL could override the one in .env.prod.
# Usage: ENV_FILE=.env.prod scripts/compose-prod.sh [compose args...]
set -euo pipefail
env_file="${ENV_FILE:-.env.prod}"
[ -f "$env_file" ] || { echo "missing $env_file (copy .env.prod.example)" >&2; exit 1; }
keep=(PATH="$PATH" HOME="${HOME:-/root}")
for v in DOCKER_HOST DOCKER_CONTEXT DOCKER_CONFIG DOCKER_TLS_VERIFY DOCKER_CERT_PATH XDG_RUNTIME_DIR; do
  [ -n "${!v:-}" ] && keep+=("$v=${!v}")
done
exec env -i "${keep[@]}" docker compose -f docker-compose.prod.yml --env-file "$env_file" "$@"
