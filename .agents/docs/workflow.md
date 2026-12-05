# Workflow

## Branching and commits
- Trunk-based with short branches: `feat/REQ-012-cart`, `fix/REQ-012-rounding`, `docs/...`, `chore/...`.
- Conventional Commits: `feat(orders): reject empty cart (REQ-012)`.
- One logical change per PR. Spec/doc changes may ship in the same PR as the code they describe, never after it.

## Order of work
1. `mockup` workflow if a screen has no `MK-###`.
2. `01-spec`: requirement approved by the user.
3. `02-backend` and `03-frontend` (parallel once `openapi.yaml` is merged).
4. `04-verify`, then PR.

## PR template (copy into the PR body)

```
## Traceability
REQ: REQ-###   Mockups: MK-###   Operations: <operationId>   ADR: NNNN or n/a

## What changed

## Evidence
- make verify: <paste tail of output>
- Swagger renders in Stoplight Elements: yes/no
- UI at 360 / 768 / 1280 px: <screenshots or notes>
- antislop Delivery Gate: PASS/FAIL <paste report>

## Risks and rollbacks
```

## Definition of done
See `AGENTS.md`. Nothing is done until each box is checked with evidence.

## Working with the user
- State assumptions, then proceed. Ask only when the decision is hard to reverse or the requirement is unclear.
- Unknowns are written as `TBD-critical|important|optional` in the relevant doc. `critical` blocks the next step.
- Report what you verified and what you did not run.

## Hooks (installed by `make setup`)
- `pre-commit`: gofmt, prettier, eslint on staged files.
- `pre-push`: `make verify`.
