# Workflow 02: backend

**Goal:** documented data model, contract and working Go code for an approved `REQ-###`.
**Read:** `architecture.md`, `backend.md`, `docs-standards.md`.

Do the steps in order. Documentation artifacts come before the code that realizes them.

## Steps
1. **Model.** Update `docs/database/erd.md` (Mermaid `erDiagram`) with new or changed entities. Show keys, types, cardinality.
2. **Migration.** Add `backend/db/migrations/<timestamp>_<slug>.sql` with Up and Down. Run `make migrate-up` and `make migrate-down` then `up` again to prove reversibility.
3. **DDL snapshot and dictionary.** `make db-ddl`. Update `docs/database/data-dictionary.md`. Check ERD names equal DDL names.
4. **Diagrams.** Add or update: sequence diagram for each non-trivial flow (`docs/diagrams/seq-<flow>.md`), state diagram for lifecycle entities, C4 container if a deployable or datastore was added.
5. **Contract.** Edit `docs/api/openapi.yaml`: paths, schemas, examples, errors, `operationId`, `x-requirement`. Run `make docs-lint` and `make docs-serve`; confirm it renders in Stoplight Elements.
6. **Checkpoint.** Show the user the ERD, diagrams and API summary. Wait for approval if the schema or contract is a hard-to-reverse change.
7. **Tests first.** Write failing service tests from the acceptance criteria (`TestX_REQ###_...`).
8. **Queries and generate.** Add `backend/db/queries/<module>.sql`, run `make gen`.
9. **Implement** in order: `domain.go` → `service.go` + `repository.go` interface → `store/` adapter → `handler.go` → route registration in `main.go`.
10. **Repository and handler tests.** Testcontainers for repository, `httptest` for handler, assert contract shape.
11. **Verify** with `04-verify`.

## Done when
- [ ] ERD, DDL snapshot, data dictionary, diagrams, OpenAPI all updated and consistent
- [ ] Migration up/down/up works
- [ ] Every AC has a passing test
- [ ] `make verify` output pasted
- [ ] Handoff note for the frontend: operationIds ready, `make gen` run
