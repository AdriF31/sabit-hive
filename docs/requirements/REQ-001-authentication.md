---
id: REQ-001
title: Authentication and sessions
status: draft            # draft | approved | implemented. Blocked on TBD-critical items below.
owner: TBD-optional
adr: 0002
---

> Starter requirement shipped with the template. At project start, keep, adapt or delete it with the user. Mockups come from `docs/design/mockups/_briefs/auth.md` after `DESIGN.md` is filled in.

## User story
As a visitor, I want to create an account and sign in with a username and password or with Google, so that I can use the app under my own identity.

## Acceptance criteria
- **AC-1** Given no account, when I register with a unique username and a valid password, then an account exists and I am signed in.
- **AC-2** Given a taken username, when I register, then I see a field-level error and no account is created.
- **AC-3** Given valid credentials, when I sign in, then I get a session cookie and `getMe` returns my user.
- **AC-4** Given invalid credentials, when I sign in, then I see one generic error that does not reveal whether the username exists.
- **AC-5** Given repeated failed sign-ins, when the limit is reached, then further attempts are rejected with 429 until the window passes.
- **AC-6** Given I choose Google, when the callback has a valid `state`, `nonce` and ID token, then I am signed in. A new Google `sub` creates a new user.
- **AC-7** Given an invalid or replayed `state`, `nonce` or code, when the callback runs, then sign-in fails and no session is created.
- **AC-8** Given I am signed in, when I sign out, then the session row is deleted and the cookie is cleared.
- **AC-9** Given an expired or revoked session, when I call a protected operation, then I get 401.
- **AC-10** Given a mutating request without a valid CSRF token, then it is rejected with 403.
- **AC-11** Given a member, when they call an admin-only operation, then they get 403.
- **AC-12** Given `ADMIN_USERNAME` and `ADMIN_PASSWORD` are set and no user has that username, when the API starts, then an admin user is created. If the user already exists, nothing changes (the password is never overwritten). The password is never logged.
- **AC-13** Given a username that differs only by case from an existing one, when I register, then it is rejected as taken.
- **AC-14** Given a password equal to the username, or shorter than 12 characters, when I register, then it is rejected with a field-level error.

## Mockups
- MK-### sign in, TBD-critical
- MK-### register, TBD-critical
- MK-### Google first-time username step, TBD-critical
- States per screen: loading, field error, generic error, rate limited, Google failure.

## API (names only; shapes defined in 02-backend)
`register`, `login`, `logout`, `getMe`, `startGoogleSignIn`, `completeGoogleSignIn`.

## Data (shapes defined in 02-backend, ERD first)
`users`, `credentials` (password hash), `identities` (provider, subject), `sessions` (id hash, user, expiry). Roles on `users`.

## Non-functional
- Password hashing: argon2id. Never log passwords, tokens or session IDs.
- Cookie: `HttpOnly; Secure; SameSite=Lax`. Secure is off only for local HTTP development.
- Configuration (in `.env.example`; add to `platform/config` when implemented): `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URL`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`. Google sign-in is offered only when all three Google variables are set.
- Admin bootstrap: runs at startup, idempotent, creates only. `ADMIN_PASSWORD` must meet the password rules and should be removed from the environment after first start.
- Usernames: 3 to 32 characters, `a-z 0-9 _ . -`, must start with a letter or digit, stored lowercase, unique case-insensitively. Reserved names (`admin`, `root`, `support`, `system`, `api`) are rejected for self-registration.
- Passwords: minimum 12 characters, maximum 128, any characters allowed, no composition rules, hashed with argon2id (OWASP parameters at implementation time). Breached-password check: TBD-optional.
- Sessions: new random id on every sign-in (no fixation), 7 days idle, 30 days absolute, all other sessions of a user revocable.
- Rate limit: 5 failed sign-ins per username per 15 minutes, plus a per-IP limit. Responses and timing do not reveal whether a username exists.
- Google first sign-in: the user chooses a username on a dedicated step (validated by the rules above) before the account is created.
- Accessibility: forms are keyboard-operable, errors are announced (`antislop-human`).

## Open questions
- TBD-critical: mockups for the three screens above (run the `mockup` workflow).
- TBD-important: Go library choices (argon2id, OIDC client, rate limiter). Decide at implementation, note in `stack.md`.
- TBD-optional: sign-up is open to everyone for now. Invite-only can be added later.
- TBD-optional: breached-password check.
- Out of scope: password reset, email verification (no email field), multi-factor, multi-tenant (needs a new ADR).
