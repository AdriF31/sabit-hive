---
title: Presets
section: Teams
order: 2
summary: What a preset is, the five that ship, and how to choose.
---
A preset is a kind of work the hive can run. It decides what a project is made from, which agents it has, the stages an item moves through and what is held for you. The scheduler has no stage or role names of its own: it reads them from the project's preset. Pick one in **New project**. A project keeps its preset.

| Preset | For | Team | Pipelines |
|---|---|---|---|
| [`software-engineering`](software-team.html) | Spec-first Go and SvelteKit software | `po`, `ba`, `ux`, `architect`, `backend`, `frontend`, `qa`, `tech-writer`, `master` | `spec`, `patch` |
| [`software-engineering-fde`](fde.html) | The same, plus forward-deployed engineering | The same nine | `spec` (adds `discover`, `recon`), `patch` |
| [`thesis`](thesis.html) | Writing, importing, editing and formatting a thesis as a Word file, and finding and fixing its gaps with sourced research | `chair`, `author`, `typesetter`, `checker`, `auditor`, `researcher` | `import`, `write`, `gaps`, `edit`, `format` |
| [`legacy-migration`](migration.html) | Moving a legacy system to newer technology while keeping it the same | `lead`, `archaeologist`, `recorder`, `architect`, `builder`, `parity` | `survey`, `migrate`, `fix` |
| `content-studio` | Sourced research, market reports and Remotion video | `editor`, `researcher`, `analyst`, `writer`, `producer`, `reviewer` | `video`, `report`, `revise` |

## What a preset can add to the monitor

- **Files tab.** Upload slots the preset declares. The thesis preset takes your `.docx` and your formatting rules. Uploads are checked against their type, never overwrite a file, and show progress.
- **Output tab.** The files the team produced, with a download for each and a preview. A `.docx` is drawn page by page in a sandboxed frame. It approximates Word.
- **A different team.** `routerEscalations` sends the reply to an escalation such as E9 to the router instead of `swarm-master`, and `overlay` lets a preset reuse another preset's template.

## Choosing

| If you want to... | Use |
|---|---|
| Build a new application from a goal | `software-engineering` |
| Build for a client with unknown facts, an existing system or outside services | `software-engineering-fde` |
| Produce or fix an academic document in Word | `thesis` |
| Rebuild an old system on a new stack without changing its behaviour | `legacy-migration` |
| Research a topic, write a report or make a video | `content-studio` |

## content-studio

| Pipeline | Stages | Plan |
|---|---|---|
| `video` (default) | research, script, storyboard, build, review, done | `swarm-editor` plans goals and writes briefs |
| `report` | research, analysis, review, done | `swarm-editor` |
| `revise` | build, review, done | direct: one item for `swarm-producer` |

The editor is the router and your stand-in. There is no database, no executor and no review gate. The reviewer's PASS sets `needs-review` for the editor, which approves. To approve each finished piece yourself, set `"autonomy": "gated"` in the project's `swarm.config.json`. Creating a project runs `npx create-video@latest` (needs Node 22 and network access) and a browser is downloaded on the first render. Remotion is free for individuals and companies of up to 3 people, and sends render-usage telemetry.

## Limits

> **Limit** The presets other than `software-engineering` were tested with their own tool tests (Word files, parity checks, live verification) and with fake runners. No goal has gone through their real agents end to end yet. Start with a small goal.

Existing projects are frozen on the copy they were made from. To make your own preset, see [Extending](extending.html).
