# Forward-deployed engineering additions

This project runs the software-engineering workflow (`AGENTS.md`, `.agents/docs/workflow.md`, `.agents/docs/autonomy.md`) with five additions from the Senior Forward Deployed Engineer method (adapted from github.com/Harrypatria/senior-fde, MIT licence, Harry Patria). Everything in the base workflow still applies. These rules add to it.

| Addition | When | Owner | Output | Gate |
|---|---|---|---|---|
| Discovery | Every goal, at planning | `swarm-po` | `docs/discovery/DISC-###.md` | Fewer than 3 core facts known: up to 5 questions to the user (E9), once per goal |
| Recon | An item touches existing code, data or an outside service | `swarm-architect`, stage `recon` | `docs/recon/BL-###-recon.md` | Every outside service has an integration card |
| Integration rules | Any call to a service this project does not own | `swarm-architect` designs, `swarm-backend` builds, `swarm-qa` proves | `docs/integrations/<service>.md` | `make integration-check` |
| Live verification | Every item whose acceptance criteria an HTTP call can show | `swarm-qa`, stage `verify` | `docs/verification/BL-###.json`, `docs/backlog/reports/BL-###-live.md` | `make live-verify ITEM=BL-###` exits 0 |
| Handoff | Every item that reaches `userdocs` | `swarm-tech-writer` | `docs/handoff/BL-###-handoff.md` | Demo steps taken from the live report; stubs listed |

## Discovery

The PO writes `docs/discovery/DISC-###.md` from `docs/discovery/_template.md` before planning items. Five core facts:
1. **Users and roles**: who uses it and with what permissions.
2. **Problem and its cost**: what goes wrong today, how often, what it costs (time, money, errors). A number, or "unknown".
3. **Inputs and systems**: the data it reads and the systems it talks to (existing code, databases, outside APIs).
4. **Constraints**: deadlines, compliance, hosting, volume, languages, devices.
5. **Definition of done**: the one end-to-end slice that proves the goal works, in observable terms.

A fact is known only if the goal text, an answered question, `docs/decisions/` or the repository states it. A guess does not count. With 3 or more known, plan and mark each guess `assumption: true` as before. With fewer than 3, ask: one item at stage `discover`, owner `swarm-po`, `status: escalated`, `escalation: "E9: Discovery questions. 1) ... 2) ... Recommended answers: ..."`. At most 5 questions, each with the recommended answer. Ask once per goal: after the reply, answer the rest yourself. E9 replies go to `swarm-po`, not to `swarm-master`.

Every requirement cites the discovery file it serves (`discovery: DISC-###` in its front matter). The definition of done becomes acceptance criteria.

## Recon

Before the requirement is written, the architect records what already exists: `node scripts/recon-survey.mjs [dir]` for code (env variable names only, never values), the outside services the item touches, their documentation and limits. `docs/recon/BL-###-recon.md` follows `docs/recon/_template.md` and cites evidence: `path:line`, a documentation URL with the date it was read, or a sandbox response. Unknown limits are `TBD-critical` and a question. No live call to a production service: sandboxes and documentation only.

## Integration rules (`.agents/docs/integrations.md`)

Every outside service gets a card in `docs/integrations/` before code calls it. The rules: timeouts, bounded retries with backoff and jitter, rate limiting under the provider's quota, idempotency keys for every write, a circuit breaker, an audit row per write, secrets in env vars, a fake for tests. `make integration-check` fails on a card with a missing section or a `TBD-critical`.

## Live verification

Unit tests prove functions. Live verification proves the running service. `swarm-qa` writes `docs/verification/BL-###.json` (format in `docs/verification/_example.json`): one case per acceptance criterion that an HTTP call can show. `make live-verify ITEM=BL-###` builds the backend, starts it on a free port with the project's `.env`, waits for `/v1/health`, runs the cases in order, records every request and the real response (secrets redacted) in `docs/backlog/reports/BL-###-live.md` and `.json`, and stops the server. It always ends on its own. An acceptance criterion an HTTP call cannot show (a screen, a scheduled job) is listed as "not live-verified" with the evidence used instead (e2e run, screenshots, test). QA's PASS needs a green live report when the item has API behavior.

## Handoff

`docs/handoff/BL-###-handoff.md` (from `docs/handoff/_template.md`): a demo script of at most 3 minutes with exact clicks and the `curl` commands from the live report, links to every artifact, and an honest list of what is a stub, a fake or a `TBD` against what is production-ready, with the hardening still needed.

## Escalation code E9

| Code | Case |
|---|---|
| E9 | Discovery questions: fewer than 3 core facts are known for a goal. Raised by `swarm-po` once per goal. The reply goes to `swarm-po`. |
