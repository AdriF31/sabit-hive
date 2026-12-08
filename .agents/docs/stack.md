# Stack

Versions below are what the template was scaffolded with (2026-12). Pin exact versions in `go.mod` and `package-lock.json`. Do not add a dependency without a one-line justification in the PR.

| Area | Choice | Notes |
|---|---|---|
| Backend language | Go (version in `backend/go.mod`) | stdlib `net/http` `ServeMux` with method patterns. No web framework. |
| Database | PostgreSQL | `docker-compose.yml` for local. |
| DB access | `pgx/v5` + `sqlc` | SQL in `backend/db/queries/`, generated code in `backend/internal/<module>/store/`. |
| Migrations | `goose` | SQL files in `backend/db/migrations/`. |
| Logging | `log/slog` | JSON in prod, text in dev. |
| Process manager (UAT/prod) | pm2, `ecosystem.config.cjs`, goose for migrations; `adapter-node` for the web app. Docker files kept as an alternative. | Dev runs on the host. See `deployment.md`. |
| Backend tests | `testing` + `testcontainers-go` for repository tests | Table-driven. |
| Backend lint | `golangci-lint` | Config: `backend/.golangci.yml`. |
| Frontend | SvelteKit 3, Svelte 5 (runes), TypeScript | Scaffolded with `sv create`. |
| API client | `openapi-fetch` + types from `openapi-typescript` | Generated into `frontend/src/lib/api/schema.d.ts`. |
| Frontend tests | Vitest (unit + browser component), Playwright (e2e) | |
| Styling | Tailwind CSS v4 (`@tailwindcss/vite`) | ADR 0001. Tokens in `frontend/src/lib/shared/ui/tokens.css` (`@theme`). |
| Frontend lint | ESLint + Prettier + `svelte-check` | |
| API docs | OpenAPI 3.1 + Stoplight Elements (web component) | `docs/api/index.html`. Lint with Spectral. |
| Diagrams | Mermaid in Markdown | No binary diagram files. |

Auth: server-side sessions, username/password + Google OIDC, single-tenant (ADR 0002, REQ-001). Go libraries are TBD-important; pick when implementing and note them here.

## Commands

All commands go through `make`. See `Makefile`. If a command you need is not there, add it to the Makefile first.

| Command | Does |
|---|---|
| `make setup` | `go mod download`, `npm ci`, installs goose, sqlc, golangci-lint, enables git hooks |
| `make dev` | API and web with reload |
| `make gen` | `sqlc generate` + `openapi-typescript` |
| `make lint` / `make test` | Both sides |
| `make docs-lint` | Spectral on `openapi.yaml` |
| `make verify` | `gen` drift check + `lint` + `test` + `docs-lint` + schema drift |

## Environment variables

Names live in `.env.example`. Do not add a variable without adding it there and in `backend/internal/platform/config`.
