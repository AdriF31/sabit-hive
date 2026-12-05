# Workflow 04: verify

**Goal:** evidence, not claims. Run before saying "done" and before opening a PR.

## Steps
1. `make verify`. Paste the final 30 lines. If it fails, fix the cause and rerun; do not skip a check.
2. **Drift.** `make gen` then `git diff --exit-code` (generated code and `schema.d.ts` must be clean). `make db-ddl` then `git diff docs/database/schema.sql` must show no unexpected change.
3. **Docs.** `make docs-lint` passes. Open `make docs-serve` and confirm each new operation renders with examples.
4. **Traceability.** For each `REQ-###` in the change: list its `MK-###`, `operationId`s, migration file, tests. Any gap is a failure.
5. **UI.** Screenshots at 360 / 768 / 1280 px beside the mockup. Antislop Delivery Gate report and `antislop-extended-ux` report attached. Reject a report without a copy inventory.
6. **Not run.** List what you could not run (for example e2e without a browser) and why. Do not imply it passed.
7. Fill in the PR template from `workflow.md`.

## Failure policy
Three failed attempts at the same check: stop, state what you tried, ask the user.
