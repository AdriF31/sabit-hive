# Backend (Go)

## Errors
- Return errors, never panic for expected failures. Wrap with `fmt.Errorf("get order %s: %w", id, err)`.
- Domain errors are sentinel or typed values in `domain.go` (`ErrNotFound`, `ErrConflict`, `ValidationError`).
- Only `platform/httpx` maps errors to HTTP status. Handlers return the error; one place translates it into the `Problem` body defined in `openapi.yaml` (RFC 9457 `application/problem+json`).
- Compare with `errors.Is` / `errors.As`. Never match on error strings.

## Context
- First parameter of every function that does I/O is `ctx context.Context`. Pass `r.Context()` from handlers.
- No `context.Background()` below `main.go` except in tests.

## Transactions
- A service use case that touches more than one write runs in one transaction. The repository exposes `WithTx(ctx, func(Repository) error) error`. Services do not see `pgx.Tx`.

## Database
- Write SQL in `db/queries/*.sql`, run `make gen`. Do not build SQL strings with `fmt.Sprintf`.
- Every migration has `-- +goose Up` and `-- +goose Down`. Never edit a merged migration; add a new one.
- Every table: `id` (uuid), `created_at`, `updated_at`, explicit `NOT NULL`, FKs with named constraints, indexes for every FK and every filtered column.
- After a migration: update `docs/database/erd.md` and `data-dictionary.md`, run `make db-ddl`.

## HTTP
- `net/http` `ServeMux` with method patterns (`mux.HandleFunc("GET /v1/orders/{id}", h.Get)`).
- Versioned under `/v1`. Request bodies are decoded with `DisallowUnknownFields` and a size limit.
- Validate at the handler boundary. The service assumes valid shape and enforces business rules.
- Middleware order: request id, recover, logging, timeout, CORS, auth.
- Timeouts set on `http.Server` (read header, read, write, idle). Graceful shutdown on SIGTERM.

## Logging and config
- `slog` with request id. Never log secrets, tokens or full request bodies.
- Config is read once in `platform/config` from env, validated, and passed down as a struct.

## Concurrency
- No goroutine without an owner that waits for it (`errgroup`) and a cancellation path.

## Testing
- Service tests: table-driven, fake repository implementing the interface.
- Repository tests: real Postgres via testcontainers, migrations applied.
- Handler tests: `httptest`, assert against the OpenAPI contract (status, shape).
- Test names reference the requirement: `TestCreateOrder_REQ012_RejectsEmptyCart`.
- Run with `-race`. Coverage is a signal, not a target.

## Style
- `gofmt`, `goimports`, `golangci-lint`. Small interfaces. Accept interfaces, return structs. Exported names get doc comments only when the name does not say it all (see `antislop-code`).
