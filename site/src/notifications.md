---
title: Email and Telegram
section: Use it
order: 3
summary: Get told when a project needs a decision. Manage who gets email in the monitor and drive the hive from Telegram.
---
## Email

The hive emails people when a project needs a decision: an escalation, or a pause with an E-code. Who gets the mail is managed in the monitor, not in a file.

![The Notifications dialog: three addresses, each with a switch and a scope](assets/img/dialog-notifications.png)

Open **Notifications** in the header. For each address you can **Edit**, switch it on or off, **Send test** and **Remove**. When you add an address, choose its scope:

- **All projects** (the default), including projects you create later.
- **Only these projects**, which you tick.

The list is stored in the shared PostgreSQL, in the database `sabit_hive` next to the projects' databases. A saved copy (`~/.config/sabit-hive/subscribers.json`) means mail still goes out while the database is down. If the database is unreachable the dialog says so, and the list is read-only until it is back (use **Check database** to retry).

### Turning sending on

The dialog shows a warning, "Email sending is not set up", until the hive has an SMTP login. Put these in `~/.config/sabit-hive/env` (for the service) or in the environment, then restart:

| Variable | Meaning |
|---|---|
| `SWARM_SMTP_HOST` | SMTP server |
| `SWARM_SMTP_PORT` | `587` (STARTTLS) by default; `465` means implicit TLS |
| `SWARM_SMTP_SECURITY` | `starttls` or implicit TLS |
| `SWARM_SMTP_USER`, `SWARM_SMTP_PASS` | The login |
| `SWARM_SMTP_FROM` | `"Sabit Hive <hive@example.com>"` or a bare address |
| `SWARM_PUBLIC_URL` | The link in the mail, for example `https://hive.example.com` |

Check the settings with `cd tools/swarm && go run . --email-test`.

> **Note** `SWARM_EMAIL_TO` is only imported once, the first time the list is set up. After that it is ignored. Manage addresses in the monitor.

> **Limit** The database for the list is created on the shared Postgres. A second hive on the same Postgres must set `SWARM_NOTIFY_DB` to its own database name, or both share one list.

## Telegram

The Telegram adapter runs inside `make hive` (not standalone, and not under `make hive-monitor`). It uses long-polling against `api.telegram.org`.

1. Copy `.env.example` to `.env` and set `TELEGRAM_BOT_TOKEN` (from `@BotFather`) and `TELEGRAM_ALLOWED_CHAT_IDS` (comma-separated; supergroups use the `-100…` prefix).
2. For group chats, disable Group Privacy in `@BotFather` (`/setprivacy`, then `Disable`) or make the bot a group admin, so plain-text messages can create goals without `/goal`.
3. Start with `make hive`.

| Command | Does |
|---|---|
| `/projects` | List projects |
| `/use <name>` | Pick a project and bind it to this chat topic |
| `/newproject <name> [preset]` | Create a project (default preset `software-engineering`) and bind it to this topic |
| `/goal [pipeline] <text>` | Add a goal. Plain text is a goal in the project's default pipeline; `patch` is for a small fix |
| `/status` | Items and agents of the current project |
| `/reply <BL-###> <answer>` | Answer an escalation |
| `/retry <GOAL-…>` | Retry a goal that is stuck |
| `/pause`, `/resume` | Pause or resume the scheduler |
| `/settopic <reports\|escalations\|off> [global]` | Make this topic the channel for reports or escalations |
| `/topicinfo` | Show this topic's project binding and report role |

The bot's own help text (`/help`) is in Indonesian. Project deletion (`remove` and `purge`) is only in the web monitor.
