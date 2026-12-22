# Context

Terms this project uses. The lead keeps this file current.

| Term | Meaning |
|---|---|
| Legacy | The system in `legacy/`. Read-only. The specification |
| Target | The new system in `target/` |
| Inventory | `docs/migration/inventory.json`: every route, screen, endpoint, table, job, integration, role and config switch of the legacy system |
| Requirement | `REQ-###`: one observable behavior with evidence, in `docs/requirements/` and `docs/migration/matrix.json` |
| Class | `preserve`, `quirk`, `defect-preserve`, `defect-fix`, `obsolete`. The last two change behavior and need a decision |
| Slice | A part of the system migrated as one item, listed in `docs/migration/slices.md` |
| Parity case | A screen state in `parity/manifest.json` or an API call in `parity/api-cases.json` that legacy and target must answer the same way |
| Golden answer | A recorded legacy API answer in `parity/golden/`, so the target can be checked after legacy is retired |
| Mask | A selector hidden before a screenshot because it changes by itself. Masks are small and set only by the recorder |
| Cutover | Switching users from legacy to target. E1, done by the user |
