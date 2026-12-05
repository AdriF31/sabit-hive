# Workflow 03: frontend

**Goal:** Svelte implementation that matches the approved mockups and the API contract.
**Read:** `architecture.md`, `frontend.md`. **Load skills:** `svelte-core-bestpractices`, `antislop`, `antislop-ui`, `antislop-human`, `antislop-layoutmobile`, `antislop-copywriting`, `antislop-extended-ux`.

## Preconditions
- Requirement approved, mockups `MK-###` approved, `openapi.yaml` merged (or mocked, flagged in the PR).
- `DESIGN.md` exists. If not, run the `mockup` workflow.

## Steps
1. **Read** the requirement, the mockup `index.html` + `notes.md`, and the operations in `openapi.yaml`.
2. **Generate types.** `make gen`. Never edit `schema.d.ts`.
3. **Tokens.** Make sure the `@theme` block in `frontend/src/lib/shared/ui/tokens.css` defines every token in `DESIGN.md`. Add missing ones there, nowhere else.
4. **Plan the slice.** Name the feature folder. List: components (shared vs feature), service functions, repository functions, state objects. Map each mockup region to a component.
5. **Tests first** for service and repository (`REQ-###` in the name).
6. **Implement bottom-up:** `types.ts` → `*.repository.ts` → `*.service.ts` → `*.store.svelte.ts` (only if state outlives a component) → components → route.
7. **States.** Loading, empty, error, success, and permission states for each async view, as drawn in the mockup.
8. **Compare to mockup** at the declared viewports (default 360, 768, 1280 px). Capture screenshots next to the mockup's.
9. **Quality pass:** keyboard path, focus visible, contrast (`antislop-human`), reflow and tap targets (`antislop-layoutmobile`), copy (`antislop-copywriting`).
    **Copy diff.** Every visible string must exist in the mockup's copy inventory. Text the mockup lacks is removed or sent back to the mockup. Fill the `antislop-extended-ux` inventory for strings added in code (states, errors, toasts).
10. **Delivery Gate.** Run the antislop gate plus the `antislop-extended-ux` supplement. Fix FAILs. Paste both reports.
11. **e2e.** Playwright test for the main path of each requirement plus an axe check.
12. **Verify** with `04-verify`.

## Done when
- [ ] Each screen cites its `MK-###`; visual match checked at three widths
- [ ] No imports that break `routes → features → shared`
- [ ] Only repositories import from `lib/api`
- [ ] Unit, component and e2e tests pass
- [ ] antislop Delivery Gate = PASS, report included
- [ ] `antislop-extended-ux` supplement = PASS, copy inventory included, no text beyond the mockup's
- [ ] `make verify` output pasted
