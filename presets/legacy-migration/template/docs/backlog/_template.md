---
id: BL-###
title: Template. Copy this file to BL-###-slug.md
req: TBD            # REQ ids this item covers, comma separated
size: M             # S | M | L. Larger than L: split before starting
kind: survey        # survey | migrate | fix
stage: discover     # discover | capture | design | build | verify | review | done
owner: swarm-archaeologist # the agent role that acts next
status: ready       # ready | in-progress | blocked | needs-review | escalated | done
escalation: ""      # with status escalated: "E<n>: the one decision the user must make"
blocked_by: []      # BL-### ids
---

## Goal
One or two sentences from the lead. What the user gets, in the user's words.

## Artifacts
Links only. Each agent adds its own line when it finishes.
- Brief: `docs/briefs/BL-###-brief.md`
- Legacy overview and run instructions: `docs/migration/legacy/`
- Requirements: `docs/requirements/<area>.md`
- Records: `parity/manifest.json`, `parity/api-cases.json`, `docs/design/legacy-ui/`
- Design: `docs/migration/target/`, `docs/migration/slices/<slice>-design.md`
- Code: `target/`
- Parity report: `docs/backlog/reports/BL-###-parity.md`

## Handoff log
Append only. One row per handoff. The next agent starts from the last row.

| Date | From | To | Done | Next agent must know |
|---|---|---|---|---|
| | | | | |

## Questions
Agents do not talk during a run. Ask here, set `status: blocked`, and stop. The lead answers or routes each open question, writes the answer in the row, sets the State to `answered`, and hands the item back. Number rows Q1, Q2, ... State is `open` or `answered`.

| # | From | To | Question | Answer | State |
|---|---|---|---|---|---|
| | | | | | |

## Escalation
Normally empty. Only for urgent cases E1-E7 in `.agents/docs/migration-workflow.md`. Set `status: escalated` and fill `escalation:` with the reason code and the one decision the user must make.
