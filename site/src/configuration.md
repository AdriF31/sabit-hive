---
title: Configuration
section: Reference
order: 1
summary: Every setting in swarm.config.json, the environment variables, and where files live.
---
## swarm.config.json

In the hive's repository root. Missing fields use these defaults. Each new project gets its own copy of the per-project fields in its own `swarm.config.json`, so a project can differ.

| Field | Default | Meaning |
|---|---|---|
| `autonomy` | `full` | `full`: the PO approves for you. `gated`: every approval waits for you |
| `mockupReview` | `true` | Hold every finished mockup batch for your review (E8). The designer must first write sourced design research; the scheduler returns a batch without it |
| `maxAttempts` | `3` | Runs without progress before an item escalates (E5) |
| `parallel` | `1` | Runs at once. Above 1, different items share one working tree and git operations can collide |
| `maxCredits` | `0` | Credit cap for the session. `0` means no cap. At the cap the swarm pauses (E6) |
| `pollSeconds` | `5` | How often the scheduler looks for work |
| `runTimeoutMinutes` | `45` | A single run is stopped after this long |
| `idleMinutes` | `8` | A run is ended when its agent has been silent this long with no tool running (a leftover background job can keep a finished run open). Negative turns it off |
| `projectsDir` | `~/sabit-hive-project` | Hive only. Where projects are created. `~`, absolute and repository-relative paths work |
| `maxCreditsTotal` | `0` | Hive only. Credit cap across all projects. `0` means no cap |

> **Limit** `parallel` above 1 is untested.

## Environment

| Variable | Meaning |
|---|---|
| `SWARM_RUNNER` | `auto`, `agy` or `kiro` |
| `SWARM_AGY_BIN`, `SWARM_KIRO_BIN` | Path to the agent CLI when it is not on `PATH` |
| `SWARM_TOKEN` | Access token. Required to listen on a non-loopback address |
| `SWARM_SMTP_HOST`, `_PORT`, `_USER`, `_PASS`, `_FROM`, `_SECURITY` | Email login |
| `SWARM_PUBLIC_URL` | The link in notification mail |
| `SWARM_EMAIL_TO` | Imported once into the email list, then ignored |
| `SWARM_NOTIFY_DB` | The database that holds the email list, default `sabit_hive` |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ALLOWED_CHAT_IDS` | The Telegram bot |
| `PW_CHROMIUM_PATH` | In a project's `.env`: the Chromium its Playwright tests use |
| `BROWSER_MCP_*` | The headless browser, see [Headless browser](browser.html) |

## Files and folders

```
~/sabit-hive-project/<name>/        a project (outside the repository)
  swarm.project.json                name, ports, database, preset
  swarm.config.json                 the project's own settings
  docs/backlog/BL-###-*.md          backlog items
  docs/backlog/goals/               your goals
  docs/decisions/                   what the team assumed
  .swarm/events.jsonl               the event log (git-ignored)
  .kiro/agents                      the agents (a link to the hive's definitions)
  .kiro/settings/mcp.json           MCP servers, including the hive's browser

~/.config/sabit-hive/env            the service's settings
~/.config/sabit-hive/subscribers.json  the saved copy of the email list
~/.local/state/sabit-hive/hive.log  the service log (Linux)
```

In the repository:

```
.kiro/agents/             the nine Kiro agents (v3 JSON) and their prompts
.agents/agents/           the nine Antigravity agents (agent.md)
.agents/docs/             roles, lifecycle, autonomy, presets, browser
presets/                  software-engineering, -fde, thesis, legacy-migration, content-studio
tools/swarm/              the scheduler and monitor (Go, no dependencies)
tools/browser-mcp/        the headless browser MCP server (Node)
infra/postgres/           one shared PostgreSQL for every project
infra/nginx/              the monitor behind nginx with a login
site/                     these pages
```

## Shared PostgreSQL

One container, `sabit-hive-postgres`, defined in `infra/postgres/docker-compose.yml`. Its admin password and host port (first free from 5433) are in `infra/postgres/.env`, written when the first project is created. Each project gets a database and a role named after it (hyphens become underscores). Other projects' roles cannot connect to it. In a project, `SHARED_DB=1` in `.env` makes `make db-up`, `db-down`, `db-ddl` and the `make verify` database check use the shared server. `make db-down` leaves it running.

## Removing a project

**Manage**, then **Remove** or **Purge**, and type the project name.

- **Remove** takes the project off the monitor. The folder and the database stay. The scheduler renames `swarm.project.json` to `swarm.project.json.removed`. To bring the project back, rename it and restart the hive.
- **Purge** drops the project's database and role, then deletes the folder, including its git history. This cannot be undone. If the shared database is stopped the purge is refused and nothing changes.
