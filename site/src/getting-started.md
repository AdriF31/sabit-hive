---
title: Getting started
section: Start here
order: 1
summary: What you need, how to start the hive, and how to run your first project and goal.
---
## What you need

- An agent CLI: [Kiro CLI](https://kiro.dev) 3.x (`kiro-cli login`) or [Antigravity CLI](https://antigravity.google) (`agy`, authenticated). Set `SWARM_RUNNER=auto|agy|kiro` (or `--runner`). If the binary is not on `PATH`, set `SWARM_KIRO_BIN` or `SWARM_AGY_BIN`.
- Go 1.23 or newer, for the scheduler.
- For the software presets: Go 1.24, Node.js 22, npm and Docker, because the agents build and test a real application.
- `make`, `git` and `python3`.

> **Note** Agents spend your CLI quota. Set `maxCredits` in `swarm.config.json` before you leave a hive unattended. See [Configuration](configuration.html).

## Start the hive

```bash
git clone https://github.com/Zakcrust/sabit-hive
cd sabit-hive
make hive
```

`make hive` starts the scheduler and the monitor on <http://127.0.0.1:7777>. The hive creates `~/sabit-hive-project` for your projects on first start. Projects live outside the repository, so rebuilding or updating the hive never touches them.

To run the hive in the background and start it at login, see [Run as a service](service.html).

## Create a project

1. Open <http://127.0.0.1:7777>.
2. Choose **New project**, type a name and pick a preset. A name is 3 to 32 characters: lowercase letters, digits and hyphens, starting with a letter.

![The New project dialog with a name and the preset list](assets/img/dialog-new-project.png)

The hive copies the preset's template into `~/sabit-hive-project/<name>`, gives the project its own git repository, ports and (for software presets) a database in a shared PostgreSQL container, and runs the preset's setup commands. The project is paused while it sets up and resumes when setup passes. If a setup step fails, the project stays paused with a **Retry setup** button and the output in the feed.

## Add a goal

Choose **New goal**, pick a pipeline, and describe what you want in plain words. For the software preset:

- **spec** (the default) is for features and anything that changes a contract. The product owner plans it into backlog items that run the whole lifecycle.
- **patch** is for a bug fix or a small change, such as moving a button. It runs build, verify and done, with no requirement or mockup.

Good goals name the user, the outcome and any hard constraint. For example:

> A small web shop for a neighbourhood bakery. Customers browse today's bread, choose a pickup slot and pay by QRIS or bank transfer. The baker sees what to bake for tomorrow. Friendly, warm look.

## Watch, then answer when asked

Open the **Board**. Nothing else is needed until the header pill says **Needs you** and the panel under it asks for a decision. That happens in the cases listed in [Goals and escalations](goals-and-escalations.html). The first one you will meet is the mockup review: every finished set of mockups waits for you before the item moves on.

![The status panel asking for a mockup review, and the card with its reply box](assets/img/monitor-board.png)

Choose **Go to it**, then **Open mockups** to see them at real device sizes. Choose **Approve**, or type the changes you want and choose **Request changes**.

## Where things are

| What | Where |
|---|---|
| The hive's settings | `swarm.config.json` in the repository, and `~/.config/sabit-hive/env` for the service |
| A project | `~/sabit-hive-project/<name>` |
| A project's backlog | `docs/backlog/BL-###-slug.md` |
| Your goals | `docs/backlog/goals/` |
| What the team assumed | `docs/decisions/` |
| The event log | `.swarm/events.jsonl` in the project (git-ignored) |
| The service log (Linux) | `~/.local/state/sabit-hive/hive.log` |

Next: read [How it works](concepts.html), then tour [the monitor](monitor.html).
