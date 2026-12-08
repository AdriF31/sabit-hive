# Deployment (UAT and production)

Development is unchanged: the API runs on the host (`make dev`), PostgreSQL runs from `docker-compose.yml` with its port published. UAT and production run the API (and optionally the SvelteKit server) under **pm2**, from versioned release folders. They read their own env file and never the dev `.env`.

The Docker path (`backend/Dockerfile`, `frontend/Dockerfile`, `docker-compose.prod.yml`, `scripts/compose-prod.sh`) is kept as an alternative but no `make` target uses it.

## Files

| File | Purpose |
|---|---|
| `ecosystem.config.cjs` | pm2 process file: `<PM2_NAME>-api` (compiled Go binary) and, with `WITH_WEB=1`, `<PM2_NAME>-web` (`node build/index.js`). Runs from `dist/current`. |
| `scripts/prod-run.sh` | Runs a command with only the variables from `ENV_FILE`, so dev variables cannot leak into pm2 or goose. |
| `.env.prod.example` | Variable names. Copy to `.env.uat` or `.env.prod` (git-ignored). |
| `dist/releases/<TAG>/` | One release: `api`, `migrations/`, and `web/` (SvelteKit build plus production `node_modules`). `TAG` defaults to the short git SHA. |
| `dist/current` | Symlink to the active release. Git-ignored. |

## Host requirements
Go, Node.js 22 and npm (build host only if you build elsewhere and copy `dist/releases/<TAG>`), `goose` (`make setup` installs it), and `pm2` (`npm i -g pm2`). Run `pm2 startup` once so pm2 restarts after a reboot; `make prod-up` runs `pm2 save`.

## Commands

```bash
cp .env.prod.example .env.prod          # fill in DATABASE_URL and the rest
make prod-build   ENV_FILE=.env.prod WITH_WEB=1   # builds dist/releases/<TAG>; WITH_WEB=1 adds the web server
make prod-migrate ENV_FILE=.env.prod              # goose up with that release's migrations
make prod-up      ENV_FILE=.env.prod WITH_WEB=1   # switch dist/current, pm2 startOrReload, pm2 save
make prod-ps | prod-logs | prod-down
```

UAT is the same recipe with `ENV_FILE=.env.uat`. Use a different `PM2_NAME`, `API_PORT`, `WEB_PORT` and database for each environment on one host. Pass the same `WITH_WEB` to `prod-up` every time; without it the web process is not in the process file and `pm2 startOrReload` leaves it as is. `APP_ENV` accepts only `dev` or `prod`; UAT runs as `prod`.

## Web app (SvelteKit)
- Opt in with `WITH_WEB=1`. pm2 starts it with `PORT=WEB_PORT` and `HOST=WEB_BIND` (default `127.0.0.1:3000`).
- `ORIGIN` must equal the public URL users type (scheme, host, port). SvelteKit rejects form POSTs otherwise.
- Two API URLs: the browser uses `PUBLIC_API_BASE_URL` (empty means same origin, with a reverse proxy sending `/v1` to the API and everything else to the web app, which also avoids CORS). Server-side code uses `API_INTERNAL_URL` (`http://127.0.0.1:<API_PORT>`). Read them through `$env/dynamic/public` and `$env/dynamic/private`. These are read at runtime, so one build works in every environment.
- Health: `GET /healthz` returns `ok`.
- The adapter is `adapter-node`. Dev (`vite dev`) is not affected.

## Release order
1. `prod-build` creates `dist/releases/<TAG>`. Do not reuse a tag for different code.
2. `prod-migrate`. Migrations must be backward compatible with the previous release, because the old API keeps serving until step 3.
3. `prod-up` points `dist/current` at the new release and reloads pm2. Check `make prod-ps` shows `online` and `curl http://127.0.0.1:<API_PORT>/v1/health` returns ok.
4. Roll back with `make prod-up TAG=<previous>` (no rebuild). A schema rollback is a new forward migration, not `down`, unless the user decides otherwise.
5. Delete old releases by hand when no longer needed. Nothing prunes `dist/releases`.

## Limits of this setup
- pm2 `startOrReload` restarts the API process with a short gap. It is not zero-downtime; `exec_mode: cluster` does not apply to a Go binary.
- The API listens on all interfaces (`PORT`). Restrict it with a firewall or a reverse proxy; there is no bind-address variable.
- pm2 does not harden the process (no read-only filesystem, no dropped capabilities). Run it as a non-root user.

## Not covered (TBD-important, decide per project)
CI pipeline and artifact storage, TLS and reverse proxy, secrets store (env files are the minimum), database backups and managed-database choice, metrics and log shipping (pm2 logs are in `~/.pm2/logs`; add `pm2-logrotate`). Record each decision in an ADR when it is made.
