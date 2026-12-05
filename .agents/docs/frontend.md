# Frontend (SvelteKit + Svelte 5)

Load the `svelte-core-bestpractices` skill when editing components, and `antislop` + `antislop-ui` for anything visual.

## Patterns in use
- **Feature slices + one-way layers** (see `architecture.md`).
- **Repository pattern** for data access: the repository calls `openapi-fetch`, maps DTO to domain type, converts HTTP errors to typed `AppError`s.
- **Service layer** for use cases. Plain TypeScript, no `$state`, no Svelte imports. Unit-testable in Node.
- **Container/presentational split**: a feature's top component wires services and state; child components take props and emit callbacks.
- **Dependency injection** through function arguments and Svelte `setContext`/`getContext`. No module-level singletons holding state.
- **Result at boundaries**: repositories return `Result<T, AppError>` or throw one typed error; pick one per project and record it in an ADR. Never leak `unknown` to the UI.

## Svelte 5
- Runes only: `$state`, `$derived`, `$effect`, `$props`. No legacy `export let`, no `$:`.
- Prefer `$derived` over `$effect`. Use `$effect` only for side effects against the outside world, with cleanup.
- Shared reactive state lives in `*.svelte.ts` files as a class or factory, created per request on the server and provided by context (avoids cross-request leaks under SSR).
- Callback props (`onsave`) instead of `createEventDispatcher`. Snippets instead of slots.
- Keyed `{#each}`. Never mutate props.

## SvelteKit
- `+page.server.ts` / `+layout.server.ts` `load` for data needed at render. Pass `fetch` from `load` to the API client so SSR and cookies work.
- Forms: progressive enhancement with form actions and `use:enhance`; validate on the server, mirror in the client.
- Server-only code stays in `$lib/server` (`#lib/server`). Secrets never reach the browser; only `PUBLIC_` env vars are exposed.
- Every route has `+error.svelte` coverage and a loading and empty state.

## Typing
- `strict` TypeScript. No `any`. API types come from `schema.d.ts`; domain types are separate and mapped in the repository.
- Parse untrusted data (URL params, form data) with a schema (e.g. Valibot or Zod; TBD-optional, decide via ADR).

## UI implementation
- Start from the mockup: `docs/design/mockups/MK-###`. Cite the ID in the component's PR and test.
- Styling is Tailwind v4 (ADR 0001). Tokens from `DESIGN.md` live in `shared/ui/tokens.css` under `@theme`; the default palette is cleared. Use token utilities only. No arbitrary color/font values, no `@apply` for repeated patterns (make a component). Runtime colors go through a CSS custom property (see `extending.md`).
- Mobile first by default. Verify at the viewports declared in `DESIGN.md`/the requirement, default 360, 768, 1280 px (`antislop-layoutmobile`). Keyboard, focus, contrast (`antislop-human`).
- Copy follows `antislop-copywriting` (tone) and `antislop-extended-ux` (amount). No invented stats, logos, testimonials. No explanatory text the mockup does not have. Default to the minimum: title, label, data, action.
- Every async view has loading, empty, error and success states.

## Testing
- Services and repositories: Vitest in Node, API mocked at the `fetch` boundary (MSW or a fake `fetch`).
- Components: Vitest browser mode + `vitest-browser-svelte`, query by role and label.
- E2E: Playwright for the golden path of each requirement. Name tests with `REQ-###`.
- Accessibility: axe check in e2e on each page.

## Performance
- Code-split by route (default). Lazy-load heavy widgets. Images with explicit size, `loading="lazy"` below the fold, modern formats.
- No layout shift: reserve space for async content.
