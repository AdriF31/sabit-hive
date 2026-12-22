# Migration workflow

The team works without the user by default. Each role decides inside its expertise. The user puts the legacy project in `legacy/`, names the target technology, and answers urgent escalations. Everything else is decided, recorded and reversible.

## Roles

| Agent | Does | Writes only |
|---|---|---|
| `swarm-lead` | Plans goals into items and briefs, routes questions, rules on intended differences, approves for the user | `docs/backlog/**`, `docs/briefs/**`, `docs/decisions/**` |
| `swarm-archaeologist` | Reverse-engineers requirements with evidence, inventory, matrix | `docs/requirements/**`, `docs/migration/legacy/**`, `inventory.json`, `matrix.json` |
| `swarm-recorder` | Records legacy UI and API truth: manifest, API cases, golden answers, design tokens | `parity/manifest.json`, `parity/api-cases.json`, `parity/golden/**`, `docs/design/legacy-ui/**` |
| `swarm-architect` | Target stack ADR, architecture, mapping, slices, data and cutover plan, Makefile | `docs/migration/target/**`, `slices.md`, `docs/adr/**`, `docs/api/**`, `Makefile` |
| `swarm-builder` | Builds a slice test first, reusing legacy CSS and assets | `target/**`, `matrix.json` |
| `swarm-parity` | Independent check; fixes nothing | `docs/backlog/reports/**`, `status` fields of `matrix.json` |

Every role also edits its own backlog item. Writes outside the table are denied by the agent's permission rules. No role may write `legacy/`.

## Item lifecycle

`docs/backlog/BL-###-slug.md` (from `_template.md`) is the only channel between agents. Four fields drive the scheduler: `kind` (the pipeline), `stage`, `owner`, `status` (`ready`, `in-progress`, `blocked`, `needs-review`, `escalated`, `done`).

```
survey : discover ─▶ capture ─▶ design ─▶ verify ─▶ review ─lead─▶ done
migrate: design ─▶ build ─▶ verify ─▶ review ─lead─▶ done
fix    : build ─▶ verify ─▶ done
```

| Stage | Owner | Output |
|---|---|---|
| discover | archaeologist | requirements, inventory, matrix rows, `legacy/` overview and run instructions |
| capture | recorder | `parity/manifest.json`, `api-cases.json`, golden answers, `docs/design/legacy-ui/` |
| design | architect | ADR, architecture, mapping, slices, Makefile; per slice a design note |
| build | builder | `target/` code and tests, matrix rows `built` |
| verify | parity | `docs/backlog/reports/BL-###-parity.md`, rows `verified` |
| review | lead | approval, rulings on intended differences |

A failed verify returns the item to the stage that owns the cause. `fix` skips the lead: a parity PASS sets `stage: done`.

## How to run a migration

1. Put the legacy project in `legacy/`. Add a goal in the `survey` pipeline that names the target technology.
2. When the survey is approved (`docs/migration/slices.md`, inventory, matrix, parity records exist), add a goal in the `migrate` pipeline. Narrow it ("migrate the checkout slice") or leave it to plan every slice.
3. Use `fix` for a single failing parity case.
4. Cutover and any run against real data are yours (E1). The architect's cutover slice says how.

## Handoff protocol

1. Start: read the item, its last handoff row, the brief and the artifacts it links.
2. Work inside your table row.
3. Finish: append one handoff row, link artifacts, set `stage`, `owner`, `status`.
4. Need another role: add a `Questions` row, set `status: blocked`, stop.
5. Need the user (E1-E7 only): `status: escalated` with the reason code.

## Differences from legacy

Every difference needs a requirement of class `defect-fix` or `obsolete`, a decision file in `docs/decisions/` approved by the lead, and appears in the parity report under "intentional differences". The default ruling is no. Differences the tools find that nobody ruled on are failures.

## Escalate to the user only for these

Set `status: escalated` and `escalation: "E<n>: the one decision needed, with your recommended answer"`, then stop.

| Code | Case |
|---|---|
| E1 | Anything that touches the real world: cutover, a run against real or production data, deploying, publishing, sending messages, spending money. |
| E2 | Something agents cannot get: the legacy source is missing or will not start, a database dump or test accounts, credentials, API keys, paid services, third-party approval. |
| E3 | Legal, privacy or security exposure the docs do not settle: personal data in the legacy system or its captures, a security flaw that preserving would keep, licences. |
| E4 | A decision that cannot be inferred and is costly to get wrong: the target technology when the goal does not name it, a behavior change that affects money, legal text or customers. |
| E5 | Same item, three runs in a row without progress. Raised by the runner. |
| E6 | The credit budget is reached. Raised by the runner. |
| E7 | The environment is broken: Node, a browser, Docker, ports, or changes nobody on the team made. |

Anything else is not urgent. Pick the expert answer, record it in `docs/decisions/`, continue. A guess is allowed; a silent guess is not.

## Reaching the user

The monitor shows escalations with a reply box. The reply goes to the item's handoff log and to `swarm-lead`. With `"autonomy": "gated"` in `swarm.config.json`, every `needs-review` waits for the user too. Use it to approve each slice yourself.
