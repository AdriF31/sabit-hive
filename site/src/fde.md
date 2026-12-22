---
title: Forward-deployed engineering
section: Teams
order: 5
summary: The software team plus discovery questions, recon, integration rules, live verification and a handoff note.
---
`software-engineering-fde` is the software-engineering preset (same template, same nine agents, same gates) plus five additions adapted from the Senior Forward Deployed Engineer method ([senior-fde](https://github.com/Harrypatria/senior-fde), MIT). The rules are in the project's `.agents/docs/fde.md`.

| Addition | Where | Gate |
|---|---|---|
| Discovery | `swarm-po` at planning writes `docs/discovery/DISC-###.md` with five core facts. With fewer than three known, one item at stage `discover` is escalated as **E9** with at most five questions, once per goal. The reply goes to the PO, not to `swarm-master` | Facts cited, guesses marked `assumption: true` |
| Recon | `swarm-architect` at stage `recon`, before `spec`, for items that touch existing code, data or an outside service: `docs/recon/BL-###-recon.md` | Evidence per claim |
| Integration rules | `.agents/docs/integrations.md`: timeouts, bounded retries, a rate limit under the quota, idempotency keys, a circuit breaker, audit and a fake for tests. One card per service in `docs/integrations/` | `make integration-check` |
| Live verification | `swarm-qa` at `verify` writes `docs/verification/BL-###.json`. `make live-verify ITEM=BL-###` builds the backend, starts it on a free port, records real requests and responses with secrets redacted, and stops it | Exit 0 is needed for PASS when the item has API behaviour |
| Handoff | `swarm-tech-writer` at `userdocs`: `docs/handoff/BL-###-handoff.md` with a demo script, deliverables, stubs and hardening | PO checks it before `done` |

The `spec` pipeline becomes `discover, recon, spec, mockup, api, build, verify, uat, userdocs, done`. `patch` is unchanged apart from a live-verify hint.

## Answering discovery questions (E9)

When a goal leaves core facts unknown, the PO asks up to five questions, each with a recommended answer. Reply in the banner. A short reply such as "use the recommended answers" is enough. The questions come once per goal, so a new goal may wait for you once.

> **Limit** Live verification covers the HTTP behaviour of the backend. Screens are still proven by e2e runs and screenshots. A backend that needs the database needs `make db-up` first.

## Keeping it in sync

The agents, `preset.json`, the agy copies and the backlog template of this preset are generated from the base preset. After you change a software-engineering agent, run:

```bash
python3 presets/software-engineering-fde/sync.py
```

A Go test fails when the generated files are stale.
