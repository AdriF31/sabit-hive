---
title: Goals and escalations
section: Use it
order: 2
summary: How to write a goal, what makes the team stop and ask you, and how to reply.
---
## Writing a goal

A goal is plain text in the **New goal** dialog (or `/goal` in Telegram). The product owner plans it into items of size L or smaller. Goals land in `docs/backlog/goals/` with a `status` (`new` then `planned`) and the list of items they produced.

- Say who the user is, what they get and any hard constraint (a payment method, a language, a tone).
- Do not describe screens or tables. The designer and the architect decide those.
- A goal can be a **spec** (the full lifecycle) or a **patch** (a small fix, see [The software team](software-team.html#patch-goals)). Other presets offer their own pipelines.

If the product owner cannot plan the goal, the monitor shows "Goal ... was not planned" with a **Retry** button. Read the feed first: the reason is there.

## When the team stops for you

By default (`"autonomy": "full"`) you are not asked for approvals. Agents stop for you only in these cases:

| Code | Case |
|---|---|
| E1 | Irreversible or production-affecting action: deploy, real-data migration, delete, force-push, publish |
| E2 | Something agents cannot get: credentials, API keys, accounts, paid services |
| E3 | Legal, security or privacy exposure the docs do not settle |
| E4 | A business fact that cannot be inferred and is costly to get wrong: pricing, money, contract terms |
| E5 | Three runs in a row on one item with no progress (raised by the scheduler) |
| E6 | The credit budget is reached (the scheduler pauses) |
| E7 | The environment is broken: toolchain, Docker, database, network |
| E8 | Mockup review: every finished mockup batch waits for you before the item leaves the mockup stage, in any autonomy mode |
| E9 | `software-engineering-fde` only: discovery questions. Fewer than three core facts about a goal are known, so the PO asks up to five questions, once per goal, each with a recommended answer |

An escalation's card states the one decision it needs and a recommended answer.

## Replying

Reply in the card under **Needs you** on the Board. Your reply is written to the item's handoff log, and `swarm-master` carries it out (a deploy, a migration, an environment fix, applying a credential). Then `swarm-po` continues the item. A destructive step such as a force-push, `rm -rf`, dropping data or `sudo` needs your reply to name it.

E5, E6 and E7 are not decisions, they are things to fix. For E5 read the item's last handoff row and the feed, fix the cause, then reply. For E6 raise `maxCredits` or approve the spend. For E7 repair the environment (for example `make db-up migrate-up` when the database is down).

## Mockup review (E8)

When the designer finishes a batch of mockups, the item waits for you. The card has three controls:

- **Open mockups** opens the mockup gallery in the Docs tab.
- **Approve** releases the item to the next stage.
- A text box for the changes you want. As soon as you type, **Approve** becomes **Request changes** and the item goes back to the designer.

The reply goes to `swarm-po`, which releases the item or returns it to `swarm-ux`. The designer must first write sourced design research, and the scheduler sends a batch back without it. Turn the gate off with `"mockupReview": false`. See [Configuration](configuration.html).

## Gated autonomy

Set `"autonomy": "gated"` in the project's `swarm.config.json` to make every approval wait for you. It suits a first run, or a project where each finished piece must be signed off by a person.

## Email and Telegram

You do not have to watch the monitor. The hive can email people when a project needs a decision, and you can drive it from Telegram. See [Notifications](notifications.html).
