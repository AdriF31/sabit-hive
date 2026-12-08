#!/usr/bin/env bash
# Run a command for UAT/production with only the variables from the env file.
# Why: the Makefile exports the dev `.env`, which would otherwise leak a dev DATABASE_URL into pm2 or goose.
# Usage: ENV_FILE=.env.prod scripts/prod-run.sh <command> [args...]
set -euo pipefail
env_file="${ENV_FILE:-.env.prod}"
[ -f "$env_file" ] || { echo "missing $env_file (copy .env.prod.example)" >&2; exit 1; }
keep=(PATH="$PATH" HOME="${HOME:-/root}" ENV_FILE="$env_file")
for v in PM2_HOME PM2_NAME WITH_WEB TAG GOBIN GOPATH; do
  [ -n "${!v:-}" ] && keep+=("$v=${!v}")
done
set -a
# shellcheck disable=SC1090
. "$env_file"
set +a
while IFS='=' read -r name _; do
  case "$name" in ''|\#*) continue ;; esac
  keep+=("$name=${!name-}")
done < <(grep -E '^[A-Za-z_][A-Za-z0-9_]*=' "$env_file")
exec env -i "${keep[@]}" "$@"
