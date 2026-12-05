# Workflow 01: spec

**Goal:** an approved, testable requirement that references mockups. No code.
**Read:** `docs-standards.md`, `CONTEXT.md`.

## Steps
1. **Restate** the request in two sentences. List assumptions. Ask only the questions whose answers change the design (hard-to-reverse or unclear).
2. **Check mockups.** For every screen the feature needs, find an approved `MK-###` in `docs/design/mockups/INDEX.md`. Missing ones: stop and run `.agents/workflows/mockup.md`. Do not continue with `TBD` mockups unless the user explicitly accepts a backend-only slice.
3. **Write** `docs/requirements/REQ-###-slug.md` from `_template.md`. Fill: user story, Given/When/Then criteria, `Mockups:`, expected `API:` operation names (names only, shapes come in 02), `Data:` entities, non-functional needs (auth, performance, audit), `TBD-*` list.
4. **Vocabulary.** Add new domain terms to `CONTEXT.md`. Use them exactly.
5. **ADR check.** If the feature forces a hard-to-reverse choice (auth model, tenancy, async vs sync, new datastore), draft an ADR and ask the user to decide.
6. **Approve.** Present the requirement. On approval set `status: approved`. Any `TBD-critical` must be resolved first.

## Done when
- [ ] Each acceptance criterion is testable and numbered (`AC-1`...)
- [ ] Every UI criterion points to an `MK-###`
- [ ] No `TBD-critical` left
- [ ] User approved
