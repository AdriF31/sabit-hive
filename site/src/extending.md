---
title: Extending
section: Reference
order: 3
summary: Add a preset, change an agent, and rebuild these pages.
---
## Add a preset

A preset is a folder in `presets/<name>/`. The hive checks every preset when it reads it (stages, roles, one default owner, known gate checks) and refuses a bad one by name.

1. Create `presets/<name>/preset.json`, a `template/` folder and an `agents/` folder (the Kiro agent JSON files and prompts). Agent names start with `swarm-`. The project template needs `.agents/agents/swarm-*/agent.md` too if you run the `agy` runner.
2. The template needs `docs/backlog/_template.md` with the stages of your default pipeline, and an `AGENTS.md` for the agents.
3. Add a test with the folder layout in `tools/swarm/swarm_test.go` (see `TestCreateProjectFromAnotherPreset`).
4. Run `make hive-test`.

### preset.json

| Field | Meaning |
|---|---|
| `name`, `title`, `description` | `name` must equal the folder name |
| `template` | Folder copied into a new project. `.` is the hive itself, minus its own folders. Any other folder is copied whole except `.git` and `node_modules` |
| `kiroAgents` | Folder linked as the project's `.kiro/agents` |
| `database` | `true`: the project gets a database and role in the shared Postgres and a `.env` |
| `setup` | Commands run in order in a new project |
| `router`, `executor` | The agent that plans, answers and approves, and the one that carries out your reply to an escalation (may be empty) |
| `reviewGate` | `{stage, role, check}`: finished batches at `stage` wait for you (E8) and return to `role` |
| `blockersFrom` | `blocked_by` is enforced from this stage on |
| `defaultPipeline`, `pipelines` | The ways through the work |
| `media` | Folders whose screenshots stay out of git and are listed in `docs/media-index.md` |
| `uploads`, `uploadGoal` | File slots for the **Files** tab and the goal it suggests |
| `outputs` | Folders for the **Output** tab |
| `overlay` | A folder copied over the template, to reuse another preset's template |
| `routerEscalations` | Escalation codes whose reply goes to the router |
| `models` | `tiers` (cheapest first), `use` (role or mode to tier) and `default` |

A pipeline has `name`, `title`, `hint`, `stages` (ending in `done`) and `plan`. With `plan: router` the router agent plans a goal into items and `planTask` is its instruction (`{{goal}}` and `{{autonomy}}` are filled in). With `plan: direct` the scheduler writes one item without running an agent. `guidance` adds instructions to a stage's task.

## Change an agent

The software agents are in `.kiro/agents/*.json` and `.kiro/agents/prompts/*.md` (and `.agents/agents/*/agent.md` for `agy`). Edit them there. For the forward-deployed preset, run `python3 presets/software-engineering-fde/sync.py` afterwards, because that preset is generated from the base one. `make hive-test` fails when it is stale.

Give an agent the headless browser by adding `"@browser"` to its `tools` and setting `"includeMcpJson": true`.

## Rebuild these pages

The pages are Markdown in `site/src`, turned into HTML by `site/build.py` (standard library only):

```bash
python3 site/build.py          # builds into site/dist
python3 site/build.py --check  # fails on a broken link or image
```

`make site-publish` checks the links, builds the pages and force-pushes them to the `gh-pages` branch, which GitHub Pages serves (Settings, Pages, deploy from branch `gh-pages`, folder `/`). The branch holds only built files, so never edit it by hand.

### Retake the screenshots

The screenshots come from a demo hive with made-up projects, so no real project appears in them. A fake `kiro-cli` stands in for the real one, so nothing is spent.

```bash
site/demo/run.sh              # seeds /tmp/hive-demo and starts the demo hive on 127.0.0.1:7790
node site/demo/shoot.mjs      # drives it with the hive's browser MCP server
kill $(cat /tmp/hive-demo/pid)
```

`shoot.mjs` starts `tools/browser-mcp/server.mjs` over stdio and calls its tools (`navigate`, `click`, `screenshot` with `save_to`), the same calls an agent makes. Pass shot names to retake only those: `node site/demo/shoot.mjs feed items`. The demo uses a database `hive_demo` in the shared Postgres for its email list.
