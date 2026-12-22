---
title: Troubleshooting
section: Reference
order: 4
summary: Symptoms, likely causes and fixes, and the known limits.
---
| Symptom | Likely cause and fix |
|---|---|
| Nothing starts | The agent CLI is not authenticated or not on `PATH`. Run `kiro-cli login` (or `agy`), and set `SWARM_KIRO_BIN` or `SWARM_AGY_BIN` if needed |
| Kiro fails with `Mode 'swarm-*' not found`, or the monitor says the CLI "does not support --output-format and --trust-workspace" | The installed `kiro-cli` is older than 3.x. Run `kiro-cli update`, or switch to `SWARM_RUNNER=agy`. Agents resume by themselves once it is updated |
| An agent says it has no write, edit or shell tools | Check that the agent's definition lists its `tools` |
| An item is escalated with E5 | Three runs changed nothing. Read the item's last handoff row and the feed, fix the cause, then reply in the card on the Board |
| "Goal ... was not planned" | The PO could not plan it. Read the feed, then press **Retry** |
| QA reports `db-ddl-check` failed | The database is down. Run `make db-up migrate-up` in the project |
| Port 7777 is in use | Run the scheduler directly with another `--addr` |
| The monitor shows "Server unreachable" | The scheduler stopped. Restart `make hive`. Items on disk are intact |
| A new project stays paused | Setup failed. Read the output in the feed, fix it, then press **Retry setup** |
| A large upload fails with HTTP 413 | The nginx config is older than the upload location. Copy `infra/nginx/*.conf` again and reload nginx |
| An amber dot on **More**, or "Not ready" next to Check the browser | No Chromium was found or its dependencies are missing. Run `make browser-setup`, then `make browser-check`. Set `BROWSER_MCP_CHROMIUM` to a binary if needed |
| `playwright install` says "does not support chromium on ubuntu20.04" | Playwright refuses that OS. Do not install its browsers. Set `PW_CHROMIUM_PATH` in the project's `.env` to an installed Chromium |
| e2e tests say "Executable doesn't exist ... chromium_headless_shell" | The project's Playwright wants a revision that is not installed. Set `PW_CHROMIUM_PATH` to a binary that is |
| Browsers are killed at random during tests | Memory. Parallel Chromium instances plus a build exhaust small hosts, and the kernel kills one. Use one worker and one retry |
| The email list is read-only | The shared database is unreachable. Start it with `make db-up` in any project, then **Check database** |
| Mail is not sent | `SWARM_SMTP_HOST` and `SWARM_SMTP_FROM` are not set. Check with `go run . --email-test` in `tools/swarm` |

## Known limits

- The scheduler and monitor are tested against fake `agy` and `kiro-cli` runners, and initial real runs were observed. A full goal through every stage on real agents has not been run.
- The presets other than `software-engineering` were tested with their own tool tests and fake runners. No goal has gone through their real agents end to end yet.
- The `.docx` preview approximates Word. Open a finished file in Word and press Ctrl+A, then F9, before you submit it.
- `parallel` above 1 is untested.
- The monitor was checked in Chrome only, with automated accessibility tests (axe-core) and no screen-reader pass.
- The headless browser supports the `kiro` runner only.
- Autonomy removes your approvals, not the checks: the PO reviews files and QA verifies independently. Read `docs/decisions/` for the assumptions the team made.

## Credits and licenses

Sabit colours, fonts and radius come from sabitcommunity.org. Plus Jakarta Sans and Inter are bundled under the SIL Open Font License. The antislop skills in `.agents/skills/` are MIT licensed. The forward-deployed preset adapts [senior-fde](https://github.com/Harrypatria/senior-fde) (MIT).
