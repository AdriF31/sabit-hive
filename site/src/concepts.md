---
title: How it works
section: Start here
order: 2
summary: Projects, goals, backlog items, stages, handoffs and the scheduler. The few ideas everything else is built on.
---
## The loop

```
goal ─▶ PO plans backlog items
        │
 item:  spec ─▶ mockup ─▶ api ─▶ build ─▶ verify ─▶ uat ─▶ userdocs ─▶ done
        BA      UX        architect  backend   QA       PO      tech writer
                                     frontend            (signs off for you)
```

1. You create a **project**. It is a copy of the preset's template in `~/sabit-hive-project/<name>` with its own backlog, git repository and ports.
2. You add a **goal** to the project.
3. A small scheduler, plain Go with no model calls, reads the project's `docs/backlog/` and starts the agent that owns the next step as its own `kiro-cli chat` (or `agy -p`) process.
4. The agent reads its backlog item, does its part, appends a handoff row, and sets the item's `stage`, `owner` and `status`. **The backlog file is the only channel between agents.**
5. The product owner (`swarm-po`) approves requirements, mockups, ADRs and UAT on your behalf after reading the actual files. QA (`swarm-qa`) independently runs `make verify STRICT=1`.
6. Decisions the team makes for you are written to `docs/decisions/`. A guess is marked `assumption: true`.

## Projects

Each project has its own scheduler, backlog, event log, ports and credit settings, and projects run at the same time. The URL carries the project (`/?project=name`), so you can watch two in two tabs. A project is frozen on the copy of the template it was made from: changing a template later does not update existing projects. Pipelines, roles and gates in `preset.json` are read live and apply to every project of that preset at the next restart.

## Backlog items

An item is the file `docs/backlog/BL-###-slug.md`. You normally never write one. Its front matter drives everything:

| Field | Values |
|---|---|
| `stage` | `spec`, `mockup`, `api`, `build`, `verify`, `uat`, `userdocs`, `done` (the software preset; other presets define their own) |
| `owner` | the agent that acts next |
| `status` | `ready` (the owner acts), `in-progress`, `blocked` (an open question for the PO), `needs-review` (the PO approves), `escalated` (waits for you), `done` |
| `blocked_by` | other items that must finish first |

Below the front matter: the **Goal**, the **Artifacts** (links only), the append-only **Handoff log**, a **Questions** table and an **Escalation** section. Agents do not talk during a run. They ask in the Questions table, set `status: blocked` and stop. The PO answers or routes it.

![The Board: each backlog item as a card with its stage bar, owner and status](assets/img/monitor-board.png)

## What the scheduler does on each tick

1. `ready` or `in-progress`: start the `owner` agent.
2. `blocked`: start the PO to answer or route the open question.
3. `needs-review`: start the PO to approve or reject. In `gated` autonomy it escalates to you instead.
4. `escalated`: wait for you.

A run that changes nothing counts as no progress. After `maxAttempts` (default 3) runs in a row on one item with no progress, the scheduler escalates it as E5. A run that fails or changes nothing is retried one model tier up when the preset defines tiers.

## Write scopes

Every agent can write only inside its own folders. The product owner writes the backlog and decisions, the architect writes the contract and migrations, QA writes reports and tests but never fixes product code. Writes outside an agent's scope are denied by its permission rules, and force-push, `reset --hard`, `rm -rf` and `sudo` are forbidden to all of them. See [The software team](software-team.html).

## Autonomy

With `"autonomy": "full"` (the default) you are not asked for approvals. With `"gated"` every approval waits for you, which suits a first run. Either way the checks stay: the PO reads the real files and QA verifies independently. Mockup review (E8) holds in both modes. See [Goals and escalations](goals-and-escalations.html).

## Models and cost

A preset may define model tiers, cheapest first. Roles and modes map to a tier. A run that fails or changes nothing is retried one tier up. The thesis and legacy-migration presets use `claude-haiku-5.5` for routing and approvals and the CLI's `auto` choice elsewhere. Credits are counted per run and capped by `maxCredits` (per project) and `maxCreditsTotal` (all projects).
