# Architecture

## Repo map

```
backend/            Go API (module root)
frontend/           SvelteKit app
docs/               requirements, design/mockups, database, diagrams, api, adr
.agents/            workflows, topic docs, skills
```

## Backend: modular layers

```
backend/
  cmd/api/main.go                 composition root: wires everything, nothing else
  internal/
    platform/                     config, httpx (server, middleware, error mapping), logging, db pool
    <module>/                     one folder per business capability
      domain.go                   entities, value objects, domain errors. No imports from other layers.
      service.go                  use cases. Depends on repository INTERFACES defined here.
      repository.go               interface owned by the consumer (service)
      handler.go                  HTTP only: decode, validate, call service, encode
      store/                      sqlc-generated code + thin adapter implementing repository
  db/migrations/  db/queries/
```

Rules:
- Direction: `handler → service → repository(interface) ← store`. `domain` imports nothing internal.
- Interfaces are defined where they are used (the service), not where they are implemented.
- A module never imports another module's `store` or `handler`. Cross-module calls go through the other module's service interface, injected in `main.go`.
- Each `cmd/<name>/main.go` (API now, worker or CLI later) is a composition root and the only place that constructs concrete types. No globals, no `init()` wiring.
- Handlers never contain business rules. Services never know about HTTP or SQL.
- Request/response DTOs live in the handler. Domain types do not carry JSON tags unless the contract is identical.

## Frontend: feature slices

```
frontend/src/
  routes/                         thin: load data, compose feature components, no business logic
  lib/
    features/<name>/
      components/                 Svelte components for this feature
      <name>.service.ts           use cases, plain TS, no Svelte imports
      <name>.repository.ts        calls the API client, maps DTO to domain type, maps errors
      <name>.store.svelte.ts      reactive state (runes) when state outlives a component
      types.ts                    domain types
      index.ts                    PUBLIC surface; other code imports only from here
    shared/
      ui/                         dumb, reusable components (no feature knowledge)
      utils/  config/
    api/
      client.ts                   openapi-fetch instance (hand-written)
      schema.d.ts                 GENERATED, never edited
```

Rules:
- Direction: `routes → features → shared`. `shared` imports nothing from `features` or `routes`. A feature may not import another feature's internals; use its `index.ts` or lift the code to `shared`.
- Components render and emit. Services decide. Repositories talk to the network.
- Only repositories import from `api/`. UI code never sees a raw API DTO.
- Dependencies are passed in (function args or Svelte context), so services are testable without mocks of modules.

## Docs-to-code trace

`REQ-###` → `MK-###` → `operationId` in `openapi.yaml` → migration → Go module → Svelte feature → tests. Put the IDs in PR descriptions and test names.

## Diagrams

Keep current: `docs/diagrams/c4-context.md`, `c4-container.md`, one sequence diagram per non-trivial flow, a state diagram for any entity with a lifecycle. Format rules in `docs-standards.md`.
