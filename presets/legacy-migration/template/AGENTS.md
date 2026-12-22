# AGENTS.md

A migration project built by Sabit Hive from the Legacy migration preset. A legacy system in `legacy/` is rebuilt in newer technology in `target/`, and the users must not notice: same requirements, same URLs, same UI and UX, same data. The protocol is in `.agents/docs/migration-workflow.md`; the file formats and commands are in `.agents/docs/parity-reference.md`. Read both first.

## Hard constraints

1. **The legacy system is the specification.** What it does is correct by definition, including what looks like a bug. Documentation, comments and opinions lose against observed behavior and code. `legacy/` is read-only: never edit, move or delete anything in it.
2. **Preserve by default.** No redesign, no modernizing of copy, no renamed URLs, fields or messages, no "small improvements". A requirement may change legacy behavior only as class `defect-fix` or `obsolete`, with a decision file approved by `swarm-lead`. Anything the user can see counts.
3. **Evidence for every requirement.** Each `REQ-###` cites `legacy/path:line` or a recorded screenshot or answer. Never invent a requirement, endpoint, column, string or color. Unknown is `TBD-critical|important|optional` and a question.
4. **Record before you build.** Screenshots at 360, 768 and 1280 px, visible text, style tokens and API answers of the legacy system are recorded in `parity/` before any target code is written. The target is built against those records.
5. **Measure, don't claim.** Parity means the tools say so: `compare.mjs` (pixels, text, tokens), `api.mjs` (status, headers, body) and `coverage.mjs` (every legacy item traced to a requirement, code, a test and a passing parity case). Nobody loosens a tolerance, adds a mask to hide a difference, or edits a golden answer to make a case pass.
6. **Reuse before rewrite.** Legacy CSS, markup structure, images, fonts and icons are carried into the target byte for byte (`make target-assets`) and restructured only while the UI parity gate stays green.
7. **Slices, not a big bang.** The legacy system stays runnable until the user cuts over. Nothing in it is deleted.
8. **Data is rehearsed on copies.** Never read, change or export real or production data. Use fixtures and anonymized copies. A run against real data and the cutover are E1.
9. **Secrets** are env var names only. Never copy a value from a legacy `.env`, config or database into a file, a report or a screenshot.
10. **Target technology comes from the user.** If the goal does not name it, the architect escalates E4 with a recommendation before designing. Decisions that are hard to reverse get an ADR in `docs/adr/`.
11. **Don't claim done** without the parity report in `docs/backlog/reports/BL-###-parity.md` and a clean `coverage.mjs` run.

## Pipelines

| Pipeline | Stages | Use for |
|---|---|---|
| `survey` (default) | discover, capture, design, verify, review, done | First goal: reverse-engineer, record and plan. Run once, then again for new areas |
| `migrate` | design, build, verify, review, done | One item per slice from `docs/migration/slices.md` |
| `fix` | build, verify, done | A failing parity case or a regression |

## Where your files go

| Put here | What |
|---|---|
| `legacy/` | The legacy project: source, schema, seed data, assets. A copy or a `git clone`. Never real customer data |
| Goal text | The target technology and anything you want kept or changed on purpose |

The monitor has no file upload. Copy the project into `legacy/` in the project folder, then add a goal such as "Survey the legacy project. Target: SvelteKit and Go".

## Commands (from the project root)

```bash
node tools/parity/survey.mjs                         # orientation scan of legacy/ (env variable names only)
make legacy-up | legacy-down | legacy-reset          # start and stop the legacy system (the architect defines them)
make target-up | target-down | target-test | target-build | target-assets
node tools/parity/capture.mjs --side legacy          # record screens: parity/shots/legacy
node tools/parity/capture.mjs --side target          # capture the target
node tools/parity/compare.mjs                        # pixels, text, tokens: parity/report/ui.md
node tools/parity/api.mjs --mode live|record|golden # replay API cases: parity/report/api.json
node tools/parity/coverage.mjs --require verified    # traceability gate
make parity                                          # capture target, compare, api, coverage
cd tools/parity && npm test                          # the tools' own tests
```
