# Thesis workflow

The team works without the user by default. Each role decides inside its expertise. The user uploads files, gives goals and answers urgent escalations. Everything else is decided, recorded and reversible.

## Roles

| Agent | Does | Writes only |
|---|---|---|
| `swarm-chair` | Plans goals into items and briefs, routes questions, approves finished items for the user | `docs/backlog/**`, `docs/briefs/**`, `docs/decisions/**` |
| `swarm-auditor` | Finds and ranks the gaps in the thesis; fixes nothing | `docs/gaps/BL-*-gaps.md` |
| `swarm-researcher` | Finds and opens real sources that close research gaps | `docs/research/**` |
| `swarm-author` | Outlines, drafts, adds, removes and modifies content | `thesis/content/**`, `thesis/ops/**`, `thesis/img/**`, `docs/outline/**`, `docs/gaps/BL-*-resolution.md`, outputs via the tool |
| `swarm-typesetter` | Turns guidelines into rules, formats .docx files | `thesis/rules.json`, `thesis/ops/**`, `docs/format/**`, outputs via the tool |
| `swarm-checker` | Independent check; fixes nothing | `docs/backlog/reports/**` |

Every role also edits its own backlog item. Writes outside the table are denied by the agent's permission rules.

## Item lifecycle

`docs/backlog/BL-###-slug.md` (from `_template.md`) is the only channel between agents. Four fields drive the scheduler: `kind` (the pipeline), `stage`, `owner`, `status` (`ready`, `in-progress`, `blocked`, `needs-review`, `escalated`, `done`).

```
import: intake ─▶ format ─▶ review ─chair─▶ done
gaps  : (intake) ─▶ audit ─▶ research ─▶ draft ─▶ format ─▶ review ─chair─▶ done
write : intake ─▶ outline ─▶ draft ─▶ format ─▶ review ─chair─▶ done
edit  : draft ─▶ review ─▶ done
format: format ─▶ review ─▶ done
```

A failed review returns the item to the stage that owns the cause. In `edit` the work stage is called `draft`. `edit` and `format` skip the chair: a checker PASS sets `stage: done`.

## Uploading

Use the **Files** tab of the monitor: upload the thesis (`.docx`) and the formatting rules (PDF with selectable text, `.md`, `.txt` or `.docx`, or paste the rules as text). Files land in `thesis/source/` and `thesis/guidelines/`; pasted text is saved there as `pasted-guidelines-<time>.md`. An uploaded file is never overwritten: a second file with the same name gets `-2`. Copying files into those folders by hand works too. Then create a goal such as "Import my thesis and format it to the guideline"; rules you want stated in your own words go in the goal text. The chair names the exact files in the brief and uses the newest thesis when there are several.

## Handoff protocol

1. Start: read the item, its last handoff row, the brief and the artifacts it links.
2. Work inside your table row.
3. Finish: append one handoff row, link artifacts, set `stage`, `owner`, `status`.
4. Need another role: add a `Questions` row, set `status: blocked`, stop.
5. Need the user (E1-E7 only): `status: escalated` with the reason code.

## Escalate to the user only for these

Set `status: escalated` and `escalation: "E<n>: the one decision needed, with your recommended answer"`, then stop.

| Code | Case |
|---|---|
| E1 | Anything that leaves the project: submit, upload, send, or spend money. |
| E2 | Something agents cannot get: the thesis file or guideline is missing, the user's own data or results that a gap needs, a paywalled source only the user can open, a PDF has no text layer, research data or results the thesis needs, supervisor feedback, a password-protected file. |
| E3 | Academic-integrity or licence exposure: text that looks copied, images or data without permission. |
| E4 | A requirement that cannot be inferred and is costly to get wrong: two guideline rules that contradict each other with no tie-breaker, a page limit the content exceeds. |
| E5 | Same item, three runs in a row without progress. Raised by the runner. |
| E6 | The credit budget is reached. Raised by the runner. |
| E7 | The environment is broken: Python, the virtual environment, or changes nobody on the team made. |

Anything else is not urgent. Pick the expert answer, record it in `docs/decisions/`, continue. A guess is allowed; a silent guess is not.

## Reaching the user

The monitor shows escalations with a reply box. The reply goes to the item's handoff log and to `swarm-chair`. With `"autonomy": "gated"` in `swarm.config.json`, every `needs-review` waits for the user too. Use it to approve each result yourself.
