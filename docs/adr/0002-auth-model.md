# ADR 0002: Server-side sessions, username/password and Google sign-in, single-tenant

- Status: accepted
- Date: 2026-12-01
- Requirement: REQ-001

## Context
The product is a browser app (SvelteKit) calling its own Go API. No non-browser API clients are planned. Users sign in with a username and password, or with Google. The product is single-tenant for now. A multi-tenant version may be requested later.

## Decision
1. **Sessions.** Server-side sessions in Postgres. The browser holds an opaque random session ID in an `HttpOnly; Secure; SameSite=Lax` cookie. The database stores only a SHA-256 hash of the ID. Logout and revocation delete the row.
2. **Password sign-in.** Username plus password. Passwords are hashed with argon2id. Login is rate limited per username and per IP.
3. **Google sign-in.** OpenID Connect authorization code flow with PKCE, `state` and `nonce`. An identity is stored as (`provider`, `subject`) where `subject` is Google's `sub`. Identities are never matched to users by email.
4. **CSRF.** Mutating requests need a CSRF token (double-submit or header token) in addition to SameSite.
5. **Authorization.** Roles on the user (`admin`, `member`). Handlers receive a `Principal` (user id + role) from middleware. Services take the `Principal` as an argument and never read the request.
6. **First admin.** Seeded at startup from `ADMIN_USERNAME` and `ADMIN_PASSWORD`. Create-only and idempotent; an existing user is never modified.
7. **Single-tenant.** No `tenant_id` column now. All data access for user-owned data goes through repositories that take a `Principal`, so a tenant scope can be added in one place.

## Alternatives considered
- JWT access + refresh tokens: needed only for non-browser clients; harder to revoke, and token storage in the browser adds XSS exposure.
- Multi-tenant from day one: costs a column, composite keys and tenant-aware tests on every table for a need nobody has yet.
- Auto-linking Google to an existing account by email: allows account takeover when an email is unverified or reassigned.

## Consequences
- Every authenticated request reads one session row. Add an index on the session id hash and delete expired rows with a scheduled job.
- Becoming multi-tenant later needs a new ADR, a migration adding `tenant_id` to every user-owned table, and a backfill. This is the main cost of the single-tenant choice.
- Adding a mobile or third-party client later means adding token auth beside sessions (new ADR).
- Google credentials become required configuration in any environment that offers Google sign-in.
