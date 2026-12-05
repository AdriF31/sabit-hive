# Deployment (UAT and production)

Development is unchanged: the API runs on the host (`make dev`), PostgreSQL runs from `docker-compose.yml` with its port published. UAT and production use a separate file, `docker-compose.prod.yml`, and never read the dev `.env`.

## Files

| File | Purpose |
|---|---|
| `backend/Dockerfile` | Stages: `build`, `goose`, `migrate` (goose + baked-in migrations), `api` (distroless, non-root). |
| `frontend/Dockerfile` | Stages: `build`, `deps` (production dependencies), `web` (distroless Node 22, non-root). Uses `@sveltejs/adapter-node`. |
| `docker-compose.prod.yml` | `api`, `migrate` (profile `tools`), optional `web` (profile `web`), optional `db` (profile `bundled-db`). |
| `.env.prod.example` | Variable names. Copy to `.env.uat` or `.env.prod`. Both are git-ignored. |
| `scripts/compose-prod.sh` | Runs compose with a clean environment so dev variables cannot override the env file. |

## Commands

```bash
cp .env.prod.example .env.prod        # fill in DATABASE_URL and the rest
make prod-migrate ENV_FILE=.env.prod  # apply migrations first
make prod-build ENV_FILE=.env.prod WITH_WEB=1   # WITH_WEB=1 also builds the SvelteKit image
make prod-up ENV_FILE=.env.prod       # add WITH_DB=1 (bundled database) and/or WITH_WEB=1 (web app)
make prod-ps | prod-logs | prod-down
```

UAT is the same recipe with `ENV_FILE=.env.uat`. Use a different `COMPOSE_PROJECT`, `API_PORT` and database for each environment on one host. `APP_ENV` accepts only `dev` or `prod`; UAT runs as `prod`.

## Web app (SvelteKit)
- Opt in with `WITH_WEB=1` on `prod-build` and `prod-up`. Listens on `127.0.0.1:WEB_PORT` (default 3000).
- `ORIGIN` must equal the public URL users type (scheme, host, port). SvelteKit rejects form POSTs otherwise.
- Two API URLs: the browser uses `PUBLIC_API_BASE_URL` (empty means same origin, with a reverse proxy sending `/v1` to the API and everything else to the web app, which also avoids CORS). Server-side code inside the web container uses `API_INTERNAL_URL` (`http://api:8080`). Read them through `$env/dynamic/public` and `$env/dynamic/private` so one image works in every environment. The first feature that fetches data wires them in `lib/api/client.ts` callers.
- Health: `GET /healthz` returns `ok` and drives the container healthcheck.
- The adapter is `adapter-node`. Dev (`vite dev`) is not affected. For a static or edge host, swap the adapter and drop this container.

## Release order
1. Build (or pull) images with a version tag in `API_TAG`. Do not deploy `latest`.
2. Run `prod-migrate`. Migrations must be backward compatible with the previous API version, because the old API keeps serving until step 3 completes.
3. `prod-up` replaces the API (and web) containers. Check `prod-ps` shows `healthy`.
4. Roll back by setting the previous `API_TAG` and running `prod-up`. A schema rollback is a new forward migration, not `down`, unless the user decides otherwise.

## Runtime hardening already in the compose file
Non-root, read-only root filesystem, all capabilities dropped, `no-new-privileges`, healthcheck (`/api healthcheck`), log rotation, restart policy, port bound to `127.0.0.1` by default. Put a reverse proxy with TLS in front, or set `API_BIND=0.0.0.0` deliberately.

## Not covered (TBD-important, decide per project)
Registry and CI pipeline, TLS and reverse proxy, secrets store (env files are the minimum), database backups and managed-database choice, zero-downtime rollout, metrics and log shipping. Record each decision in an ADR when it is made.
