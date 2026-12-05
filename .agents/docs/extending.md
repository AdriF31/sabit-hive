# Extending and changing the template

Every rule in this template is a default, not a law. The user can change any of them. The agent must not work around a rule silently. To change one: get the user's agreement, edit the rule where it is written (`AGENTS.md` or the topic doc), and record an ADR if the change is hard to reverse.

## Escape hatches already built in

| Rule | When it does not fit | What to do |
|---|---|---|
| UI follows a mockup | Backend-only slice, admin tool, throwaway internal page | Say so in the requirement (`Mockups: none, reason`). The user approves. |
| Verify at 360 / 768 / 1280 px | Desktop-only or kiosk product | Declare the supported viewports in `DESIGN.md` and the requirement; verify those. |
| Tailwind tokens only, default palette cleared | Runtime colors (user themes, charts, third-party embeds) | Set a CSS custom property at runtime via `style`, consumed by a token-based class. Add the extra palette to `DESIGN.md` first. No raw hex in components. |
| antislop Delivery Gate = PASS | A FAIL the user knowingly accepts | The user approves in writing; list the waived items and the reason in the PR. |
| `antislop-extended-ux` word budgets | A product that needs more text (education, onboarding, regulated flows) | Set the screen to `persuade` or list the new budgets in `DESIGN.md` under Copy density. The user approves. |
| Postgres, pgx, sqlc, goose | Another database or a different data-access style | ADR, then update `stack.md`, `backend.md`, `Makefile`, `docker-compose.yml`. The layer rules do not change. |
| `net/http` mux | Team prefers chi or another router | ADR; handlers keep the same shape. Only `main.go` and `platform/httpx` change. |
| Single-tenant | Multi-tenant requested | New ADR superseding 0002: `tenant_id` migration on user-owned tables, `Principal` carries the tenant, repository queries scope by it. |
| Sessions in cookies | Mobile or third-party API clients | New ADR adding token auth beside sessions. |
| `REQ-000` | Plumbing without a user story | Reserved for health, config, logging, build. Use it in `x-requirement`. |
| SvelteKit adapter | Deploy target chosen | Replace `adapter-auto` with the adapter for the target. Record in `stack.md`. |

## Not covered yet (add when a requirement needs it)

Write the requirement first, then decide with the user, then add a topic doc or section here.

- **Realtime** (WebSocket, SSE): document the contract in AsyncAPI or an OpenAPI `x-` section, add a sequence diagram, decide the transport in an ADR.
- **Background jobs and scheduled work**: add `backend/cmd/worker/` as a second composition root. Same module layers; jobs call services, never repositories directly. Decide the queue (DB-backed or external) in an ADR.
- **File uploads and object storage**: decide storage and size limits in an ADR; add the upload flow as a sequence diagram.
- **Outbound integrations and webhooks**: wrap each in an interface owned by the service that uses it; document retries and idempotency.
- **Email / notifications**: decide the provider in an ADR; templates go through `antislop-copywriting`.
- **i18n**: decide library and locale strategy before the first user-facing string is written.
- **Caching, search, analytics, feature flags, observability stack**: add when a requirement states the need.
- **Multiple frontends or services**: the monorepo layout allows more folders next to `backend/` and `frontend/`; update `architecture.md` and the C4 container diagram.

## Adding another backend module or frontend feature

Backend: new folder under `backend/internal/<name>` following `architecture.md`; register in `main.go` (or another `cmd/<name>/main.go`). Frontend: new folder under `frontend/src/lib/features/<name>` with an `index.ts`. No change to the template is needed.
