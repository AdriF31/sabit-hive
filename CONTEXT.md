# CONTEXT: project vocabulary

Add a term the moment it is resolved. Use these words exactly in code, docs and UI. Replace the examples.

| Term | Meaning | Not to be confused with |
|---|---|---|
| Requirement (`REQ-###`) | One testable statement in `docs/requirements/`. `REQ-000` is reserved for platform plumbing (health check, config, logging) that has no user-facing requirement | Ticket, task |
| Mockup (`MK-###`) | An approved screen design in `docs/design/mockups/` | Wireframe sketch, screenshot of the finished app |
| Contract | `docs/api/openapi.yaml` | Go structs, TS types (both are generated or derived from it) |
| Module (backend) | A folder under `backend/internal/<name>` with its own handler, service, repository | Go package in general |
| Feature (frontend) | A folder under `frontend/src/lib/features/<name>` | A route |
| Migration | Versioned SQL file in `backend/db/migrations/` | Ad-hoc SQL run by hand |
| Delivery Gate | The antislop PASS/FAIL report | `make verify` (both are required) |
| Backlog item (`BL-###`) | One unit of work in `docs/backlog/` with a stage, owner and status. The only channel between agents | Requirement, ticket |
| Goal | What the user asks for, as a file in `docs/backlog/goals/`. The PO plans it into backlog items | Backlog item |
| Run | One headless agent process started by the scheduler for one step | Session, chat |
| Handoff | The row an agent appends when it passes an item on | Question |
| Escalation | An urgent case (E1-E7) that waits for the user. The only time the swarm asks | Question, review |
| Decision (`DEC-###`) | A record in `docs/decisions/` of a choice the team made for the user, flagged when it is an assumption | ADR (hard-to-reverse, needs its own record) |

## Domain terms

| Term | Meaning | Not to be confused with |
|---|---|---|
| Session | A server-side row identified by a random id held in an HttpOnly cookie | JWT, access token |
| Identity | A (provider, subject) pair proving a user's sign-in, e.g. Google `sub` | User, account email |
| Principal | The authenticated user id and role passed to services | The HTTP request, the user row |
| Single-tenant | One organization's data per deployment; no `tenant_id` column | Multi-tenant (needs a new ADR and migration) |
