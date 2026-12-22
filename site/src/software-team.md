---
title: The software team
section: Teams
order: 1
summary: The nine agents of the software-engineering preset, what each may write, and the lifecycle an item follows.
---
The default preset, `software-engineering`, builds a Go and SvelteKit application with nine agents. It is spec-first: every item has a requirement with numbered acceptance criteria before anything is designed or coded, and every criterion is traced to a test.

## The agents

| Agent | Does | Writes only to |
|---|---|---|
| `swarm-po` | Plans goals, routes questions, approves each stage for you, escalates | `docs/backlog/`, `docs/decisions/`, status lines of reviewed docs |
| `swarm-ba` | A requirement with numbered acceptance criteria | `docs/requirements/` |
| `swarm-ux` | `DESIGN.md` direction and HTML mockups at 360, 768 and 1280 px | `DESIGN.md`, `docs/design/` |
| `swarm-architect` | ERD, migrations, diagrams, the OpenAPI contract, ADRs | `docs/api`, `docs/database`, `docs/diagrams`, `docs/adr`, `backend/db/migrations` |
| `swarm-backend` | Go code, tests first | `backend/` (not migrations) |
| `swarm-frontend` | Svelte code from the mockups and the generated API types | `frontend/` (not `schema.d.ts`) |
| `swarm-qa` | Independent verification, traceability, UAT evidence. Never fixes product code | `docs/backlog/reports/`, test files |
| `swarm-tech-writer` | Handbook, tutorials, FAQ, release notes, checked against a running build | `docs/user/` |
| `swarm-master` | Carries out your reply to an escalation: deploy, migration, environment fix, credentials into `.env*`. Never force-pushes or deletes volumes | the backlog item, `docs/decisions/`, `.env`, `.env.uat`, `.env.prod` |

Four of them (`swarm-ux`, `swarm-frontend`, `swarm-qa`, `swarm-tech-writer`) can also use the hive's [headless browser](browser.html) to look at a page.

## The lifecycle of an item

```
spec ─ba─▶ review ─po─▶ mockup ─ux─▶ review ─po─▶ api ─architect─▶ build ─backend─▶ ─frontend─▶
verify ─qa─▶ uat review ─po─▶ userdocs ─tech-writer─▶ review ─po─▶ done
```

| Stage | What is produced | Gate |
|---|---|---|
| spec | `docs/requirements/REQ-###-*.md` with Given/When/Then criteria and named operations | PO reads every criterion |
| mockup | `docs/design/mockups/MK-###-*/index.html` with its states, notes and design research | **You** review it (E8) |
| api | The OpenAPI operation, ERD, migration (up, down, up) and sequence diagram | `make docs-lint` |
| build | Backend then frontend, tests first. Generated API types are never edited by hand | tests, antislop gates |
| verify | QA runs `make verify STRICT=1` and checks traceability and UI evidence | PASS or back to the owner of the cause |
| uat | PO signs off for you after reading the evidence | PO |
| userdocs | `docs/user/` handbook, tutorials, FAQ, release notes, checked against a running build | PO |

`mockup` is skipped when the requirement waives mockups. A failed `verify` sends the item back to the stage that owns the cause. `make trace-check` fails when a requirement is not linked to its mockups, operations and tests.

![The requirement a business analyst wrote, as shown in the Docs tab](assets/img/docs-requirement.png)

## Patch goals

A goal with mode `patch` is for a bug fix or a small tweak. The scheduler writes one item (`kind: patch`, size S, stage `build`) without running an agent. It goes build, then verify, then done.

- The developer is `swarm-frontend` unless the goal text has more backend words (api, endpoint, sql, migration) than frontend words.
- There is no requirement, mockup, ADR, UAT or user doc. The item cites the existing requirement, mockup and operation it touches. A bug fix still gets a failing test first.
- QA still runs `make verify STRICT=1` and closes the item. There is no PO approval.
- A patch must not change `openapi.yaml`, add a migration, change auth, or add a screen or endpoint. If it needs to, the developer sets the item blocked with a question that starts `needs spec mode:` and the PO promotes it to a spec item.

## The template

The preset's template is a spec-first Go and SvelteKit application. A project gets its own PostgreSQL database and role in one shared container (`sabit-hive-postgres`), ports from 8100 (API) and 5200 (web), and a `.env` with a generated password. Run it with `make dev` inside the project folder. The API listens on `PORT` and the web app on `WEB_PORT`, so projects can run side by side.

> **Note** Agents run headless and cannot start a command that does not exit. Verification uses finite `make` targets. A server for a human to look at is started by you.
