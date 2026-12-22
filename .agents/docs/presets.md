# Presets

A preset is a kind of work the hive can run. It decides what a project is made from, which agents it has, the stages an item moves through, and what is held for the user. The scheduler has no stage or role names of its own: it reads them from the project's preset.

Presets live in `presets/<name>/preset.json`. Five exist:
- `software-engineering`: everything this repository was before presets existed (the Go + SvelteKit template at the repository root, the `swarm-*` agents in `.kiro/agents`, the spec-first lifecycle).
- `content-studio`: sourced research, market analysis and video made with Remotion. See below.
- `thesis`: write, import, edit and format a thesis as a Microsoft Word document. See below.
- `software-engineering-fde`: `software-engineering` plus forward-deployed engineering (discovery questions, recon, integration rules, live verification, handoff). See below.
- `legacy-migration`: move a legacy system to newer technology and keep it the same, measured by pixel, API and traceability checks. See below.

New kinds of work are a new folder in `presets/`.

## preset.json

| Field | Meaning |
|---|---|
| `name`, `title`, `description` | `name` must equal the folder name. |
| `template` | Folder copied into a new project, relative to the hive. `.` is the hive itself, with the hive-only folders (`tools`, `infra`, `presets`, ...) left out. Any other folder is copied whole, except `.git` and `node_modules`. |
| `kiroAgents` | Folder linked as the project's `.kiro/agents`, relative to the hive. |
| `database` | `true`: the project gets a database and role in the shared Postgres and a `.env`. |
| `setup` | Commands run in order in a new project (`[["make","setup"],["make","db-up"]]`). Empty is allowed. |
| `router` | The agent that plans goals, answers questions and approves. |
| `executor` | The agent that carries out the user's reply to an escalation. May be empty. |
| `reviewGate` | `{stage, role, check}`: finished batches at `stage` wait for the user (E8) and return to `role`. `check: "design-research"` also requires the design research file. Optional. |
| `blockersFrom` | `blocked_by` is enforced from this stage of the default pipeline on. Optional. |
| `defaultPipeline` | Pipeline a goal or item uses when it names none. |
| `pipelines` | The ways through the work. See below. |
| `media` | Optional. Folders whose screenshots and media stay out of git and are listed in `docs/media-index.md` at each checkpoint commit. The template's `.gitignore` must ignore them. |
| `uploads` | Optional. File slots the monitor shows in a **Files** tab: `name`, `title`, `hint`, `dir` (inside the project, never a path from the request), `accept` (`.docx`, `.pdf`, `.md`, `.txt`), `maxMB` (default 25, per file), `text` (also accept pasted text, saved as Markdown), `multi` (several files at once). `uploadGoal` (`mode`, `text`) is the goal the tab offers after an upload. An upload never replaces a file: a name that exists gets `-2`. A file is checked against its extension (a `.docx` must be a Word package, a `.pdf` must be a PDF, text must be UTF-8); a PDF with no text layer or with encryption is saved with a warning. |
| `outputs` | Optional. Folders the monitor lists in an **Output** tab: `name`, `title`, `hint`, `dir`, `accept` (same rules as an upload slot). Each file can be downloaded; a `.docx` is drawn in a preview, `.md` and `.txt` as text, a `.pdf` is download only. The preview is `/docxview`: docx-preview and JSZip (vendored in `tools/swarm/vendor/`, Apache-2.0 and MIT) inside a sandboxed iframe with no network and no same-origin rights, fed the file by `postMessage`, so a hostile document cannot reach the monitor. It approximates Word: fields such as the table of contents fill in only in Word. |
| `overlay` | Optional. A folder, relative to the hive, copied over the template after it: a preset that reuses another template and adds or replaces a few files. |
| `routerEscalations` | Optional. Escalation codes (`E9`, ...) whose reply goes to the router instead of the executor, like the mockup review E8 always does. |
| `models` | Optional. `tiers` (cheapest first: `name`, `model` for `kiro-cli --model`, optional `effort`), `use` (map of `role:mode`, `role` or `mode` to a tier name, most specific wins) and `default`. A run that fails or changes nothing is retried one tier up. Without `models` every run uses the CLI's default. |

A pipeline has `name`, `title`, `hint`, `stages` (ends with `done`) and `plan`:
- `router`: the router agent plans a goal into items. `planTask` is its instruction; `{{goal}}` and `{{autonomy}}` are filled in.
- `direct`: the scheduler writes one item without running an agent. `start` gives the stage, the size and `owners`. The owner with the most keyword matches in the goal text wins, a tie goes to the one marked `default`.

`guidance` (optional) maps a stage, `work`, or `route` to extra instructions appended to that step's task. The pipeline an item runs in is its `kind` front matter key; an item without one uses the default pipeline. A goal carries its pipeline in `mode`.

The hive checks every preset when it reads it (stages, roles, one default owner, known gate checks) and refuses a bad one by name.

## Using a preset

- Monitor: **New project** shows a preset list when more than one exists. **New goal** shows the pipelines of the project's preset.
- Telegram: `/newproject <name> [preset]`, `/goal [pipeline] <text>`.
- API: `GET /api/presets`; `POST /api/projects` takes `preset`; `POST .../goals` takes `mode`.
- A project records its preset in `swarm.project.json` (`"preset"`). A project without the field was made before presets and is `software-engineering`. The hive never rewrites that file.
- A project whose preset cannot be loaded is skipped at start with a log line. The other projects keep running.

## Adding a preset

1. Create `presets/<name>/preset.json`, a `template/` folder, and an `agents/` folder (the Kiro agent JSON files and prompts). Agent names start with `swarm-`; the project template needs `.agents/agents/swarm-*/agent.md` too if you run the `agy` runner.
2. The template needs `docs/backlog/_template.md` with the stages of your default pipeline, and an `AGENTS.md` for the agents.
3. Add a test with the folder layout in `tools/swarm/swarm_test.go` (see `TestCreateProjectFromAnotherPreset`).
4. `make hive-test`.

## Limits

- Existing projects are frozen on the copy they were made from. Changing a preset's template, workflows or docs does not update them. Pipelines, roles and gates in `preset.json` are read live, so a change there applies to every project of that preset at the next restart.
- The scheduler still ships the software-engineering handling of the E8 mockup review and `design-research` check. Another preset opts in by naming them in `reviewGate`, or leaves `reviewGate` out.

## content-studio

Files: `presets/content-studio/preset.json`, `agents/` (Kiro agent JSON and prompts), `template/` (what a project starts with: `AGENTS.md`, `.agents/docs/content-workflow.md`, workflows, backlog template, antislop skills).

| Pipeline | Stages | Plan |
|---|---|---|
| `video` (default) | research, script, storyboard, build, review, done | `swarm-editor` plans goals and writes briefs |
| `report` | research, analysis, review, done | `swarm-editor` |
| `revise` | build, review, done | direct: one item for `swarm-producer` |

Agents: `swarm-editor` (router, the user's stand-in), `swarm-researcher`, `swarm-analyst`, `swarm-writer` (script and storyboard), `swarm-producer` (Remotion), `swarm-reviewer`. There is no database, no executor and no review gate. The reviewer's PASS sets `needs-review` for the editor, which approves. To approve each finished piece yourself, set `"autonomy": "gated"` in the project's `swarm.config.json`.

Creating a project runs two setup steps: `npx create-video@latest --yes --blank --skills video` in a temporary folder (it refuses to run inside a git repository), moved to `video/`, then `npm pkg set` adds `render`, `still` and `compositions` scripts. This needs Node 22 and network access, and downloads a browser on the first render. Remotion's agent skills land in `video/.agents/skills/`.

Remotion is free for individuals and companies of up to 3 people. The preset never uses the Remotion MCP server: it only manages licenses, and video creation does not need it. Remotion sends render-usage telemetry (remotion.dev/docs/telemetry).

Stage order in the monitor: a stage only one pipeline has (`analysis`) is placed after the stage that precedes it in that pipeline.

## thesis

Files: `presets/thesis/preset.json`, `agents/` (Kiro agent JSON and prompts), `template/` (what a project starts with: `AGENTS.md`, `.agents/docs/thesis-workflow.md` and `rules-reference.md`, `thesis/rules.json`, the upload folders and `tools/thesis/thesis_docx.py`).

| Pipeline | Stages | Plan |
|---|---|---|
| `import` (default) | intake, format, review, done | `swarm-chair` |
| `gaps` | intake, audit, research, draft, format, review, done | `swarm-chair` |
| `write` | intake, outline, draft, format, review, done | `swarm-chair` |
| `edit` | draft, review, done | direct: one item for `swarm-author` |
| `format` | format, review, done | direct: one item for `swarm-typesetter` |

Agents: `swarm-chair` (router, the user's stand-in), `swarm-auditor` (finds gaps), `swarm-researcher` (finds and opens real sources, the only role with web search), `swarm-author`, `swarm-typesetter`, `swarm-checker`. There is no database and no executor.

The `gaps` pipeline: the auditor writes a ranked gap register (`docs/gaps/`) and sorts each gap as `research`, `rewrite`, `user-data` or `format`. The researcher records only sources it opened (`verified`) in `docs/research/`. The author fixes with those sources and never fills a `user-data` gap: it leaves a visible `[TODO]` and the chair escalates E2. `thesis_docx.py gaps` is the mechanical part of the audit (missing sections, citations against the bibliography, uncited numbers, thin sections, placeholders).

Output: the **Output** tab lists `thesis/out/` (finished documents), `thesis/source/` and `thesis/guidelines/`, with a preview and a download for each file.

Upload: the monitor's **Files** tab (the preset's `uploads`, see below) takes the thesis `.docx` into `thesis/source/` and the formatting guideline (`.docx`, a `.pdf` with a text layer, `.md`, `.txt`, or pasted text) into `thesis/guidelines/`; then add a goal. Copying files into those folders by hand works too. Rules stated in the goal text are used too. Uploaded files are never modified.

Creating a project runs two setup steps: `python3 -m venv .venv` and `pip install` of `python-docx`, `lxml` and `pypdf` (needs Python 3.8 or newer and network access).

All `.docx` work goes through `tools/thesis/thesis_docx.py` (`build`, `format`, `apply`, `check`, `compare`, `extract`, `outline`). The tool never writes over its input and deletes any output that fails its structural check (package, XML, relationships, ids, fields, tables, element order). Word is not available to the agents, so this proves structure, not appearance: open the result in Word once and press Ctrl+A, F9. Not supported: equations (left untouched in uploaded files), footnotes, lists of tables and figures, tracked changes. The tool's tests: `.venv/bin/python -m unittest discover -s tools/thesis` in a project.

## legacy-migration

Files: `presets/legacy-migration/preset.json`, `agents/` (Kiro agent JSON and prompts), `template/` (what a project starts with: `AGENTS.md`, `.agents/docs/migration-workflow.md` and `parity-reference.md`, `Makefile`, the `legacy/`, `target/` and `parity/` folders, and `tools/parity/`).

| Pipeline | Stages | Plan |
|---|---|---|
| `survey` (default) | discover, capture, design, verify, review, done | `swarm-lead` |
| `migrate` | design, build, verify, review, done | `swarm-lead` |
| `fix` | build, verify, done | direct: one item for `swarm-builder` |

Agents: `swarm-lead` (router, the user's stand-in), `swarm-archaeologist` (requirements with evidence), `swarm-recorder` (records legacy UI and API truth), `swarm-architect`, `swarm-builder`, `swarm-parity` (independent checker). There is no database and no executor.

Upload: the monitor has no file upload. Copy the legacy project into `legacy/` in the project folder and name the target technology in the goal. Run a `survey` goal first, then a `migrate` goal. Nothing writes `legacy/`.

How "the same" is enforced: the recorder stores screenshots at 360, 768 and 1280 px, visible text, style tokens and API answers before any target code exists. `tools/parity/compare.mjs` fails a screen on pixel difference above its limit, a different page size, any differing visible text line or HTTP status. `api.mjs` compares status, headers and body (live, or against recorded golden answers once legacy is retired). `coverage.mjs` fails when a legacy route, screen, endpoint, table, job, integration or role has no requirement, or a requirement marked verified has no passing parity case. A difference from legacy needs a requirement of class `defect-fix` or `obsolete` and a lead decision file.

Setup runs `npm install` in `tools/parity` and `playwright install chromium` (about 150 MB the first time on a host that has no matching Chromium). Node 22 is needed. Real cutover and any run against real data are E1 for the user.

Limits: the pixel gate covers states the recorder captured; hover, focus, animation and keyboard behavior are written down and checked by hand. The tools do not compare databases: `make data-parity` is defined per project by the architect. Tests: `cd tools/parity && npm test`.

## software-engineering-fde

The `software-engineering` preset (same Go + SvelteKit template, same nine agents, same gates) plus five additions adapted from the Senior Forward Deployed Engineer method (github.com/Harrypatria/senior-fde, MIT, Harry Patria). The rules are in the project's `.agents/docs/fde.md`.

| Addition | Where | Gate |
|---|---|---|
| Discovery | `swarm-po` at planning: `docs/discovery/DISC-###.md` with five core facts. Fewer than 3 known: one item at stage `discover`, escalated `E9` with at most 5 questions, once per goal. The reply goes to the PO (`routerEscalations: ["E9"]`), not to `swarm-master`. | Facts cited, guesses `assumption: true` |
| Recon | `swarm-architect` at stage `recon` (before `spec`) for items that touch existing code, data or an outside service: `docs/recon/BL-###-recon.md`, `node scripts/recon-survey.mjs`. The architect gets web_fetch to read outside documentation. | Evidence per claim |
| Integration rules | `.agents/docs/integrations.md`: timeouts, bounded retries, rate limit under the quota, idempotency keys, circuit breaker, audit, fake for tests. One card per service in `docs/integrations/`. | `make integration-check` |
| Live verification | `swarm-qa` at `verify`: `docs/verification/BL-###.json`, `make live-verify ITEM=BL-###` builds the backend, starts it on a free port, records real requests and responses (secrets redacted) in `docs/backlog/reports/BL-###-live.md`, stops it. Always finite (`LIVE_TIMEOUT_S`, default 300). | Exit 0 needed for PASS when the item has API behavior |
| Handoff | `swarm-tech-writer` at `userdocs`: `docs/handoff/BL-###-handoff.md` with a demo script, deliverables, stubs and hardening. | PO checks it before `done` |

Pipelines: `spec` gains `discover` and `recon` in front (`discover, recon, spec, mockup, api, build, verify, uat, userdocs, done`); `patch` is unchanged apart from a live-verify hint. Models are the base preset's.

Files: `presets/software-engineering-fde/overlay/` (copied over the template: docs, workflows, templates, `fde.mk`, `scripts/live-verify.mjs`, `recon-survey.mjs`, `integration-check.mjs`), `agents/` and `preset.json`. The agents, `preset.json`, the agy `agent.md` copies and the backlog template are **generated** from the base preset by `python3 presets/software-engineering-fde/sync.py`; run it after changing an SE agent or pipeline. `TestFDEPresetIsInSyncWithTheBase` fails when they are stale. The template's `Makefile` ends with `-include fde.mk`, which does nothing in projects without the file. Script tests: `node --test presets/software-engineering-fde/test/*.test.mjs` (also run by `make hive-test`).

Limits: live verification covers HTTP behavior of the backend; screens are still proven by e2e runs and screenshots. A backend that needs the database needs `make db-up` first. Discovery questions make a new goal wait for the user once when core facts are missing.
