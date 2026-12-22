# AGENTS.md

A thesis project built by Sabit Hive from the Thesis writer preset. The deliverable is a Microsoft Word (.docx) file that follows the university's formatting rules and opens in Word without a repair prompt. The protocol is in `.agents/docs/thesis-workflow.md`; read it first.

## Hard constraints

1. **Word safety.** A .docx is created or changed only with `.venv/bin/python tools/thesis/thesis_docx.py` (build, format, apply). Never unzip a .docx, edit its XML, or write one with another library. Every output must pass `check` with zero errors before an item leaves your hands.
2. **Originals are read-only.** Files in `thesis/source/` and `thesis/guidelines/` are the user's uploads. Never edit, move or delete them. Outputs go to `thesis/out/` under a new name. The tool refuses to write over its input.
3. **Rules live in one file.** Formatting is `thesis/rules.json` and nothing else. Do not fix layout with blank lines, manual indents, hand-typed numbers or per-run fonts. Change the rule or the style.
4. **Wording is the author's.** The typesetter changes no words. The author changes only what the goal asks for. `compare` proves both.
5. **Nothing is invented.** No research data, results, citations, quotes, page numbers, supervisor names or guideline rules that the user or a source did not give. Missing material is a visible `[TODO: ...]` and a Questions row.
6. **Every rule has a source.** Each value set in `thesis/rules.json` from a guideline is recorded in `docs/format/rules-notes.md` with the quoted sentence.
7. **Say what was not tested.** Word itself is not available to the agents. The checks prove structure, not appearance in Word. Every review report says so and asks the user to open the file once and update fields (Ctrl+A, then F9).
8. **Secrets** are env var names only. **Nothing is submitted or sent** by an agent: that is E1.
9. **Hard-to-reverse choices** (which of two conflicting rules to follow, dropping content) are recorded in `docs/decisions/`.
10. **Don't claim done** without the checker's report in `docs/backlog/reports/BL-###-review.md`.

## Pipelines

| Pipeline | Stages | Use for |
|---|---|---|
| `import` (default) | intake, format, review, done | Upload an existing thesis and guidelines, derive the rules, fix the format |
| `gaps` | intake, audit, research, draft, format, review, done | Find the gaps in the thesis, research real sources, fix them |
| `write` | intake, outline, draft, format, review, done | Write chapters from scratch |
| `edit` | draft, review, done | Add, remove or modify content |
| `format` | format, review, done | Re-apply changed rules without touching wording |

## Where your files go (upload)

| Put here | What |
|---|---|
| `thesis/source/` | Your thesis `.docx` |
| `thesis/guidelines/` | Formatting guideline: `.docx`, `.pdf` (with a text layer), `.md` or `.txt` |
| `thesis/img/` | Pictures for Markdown builds |
| Goal text | Any rule you want to state in your own words |

Outputs: `thesis/out/`. Markdown source: `thesis/content/`. Edit operations: `thesis/ops/`.

## Tool

```bash
.venv/bin/python tools/thesis/thesis_docx.py extract thesis/guidelines/guide.pdf
.venv/bin/python tools/thesis/thesis_docx.py outline thesis/source/thesis.docx --all
.venv/bin/python tools/thesis/thesis_docx.py check thesis/source/thesis.docx
.venv/bin/python tools/thesis/thesis_docx.py format thesis/source/thesis.docx --out thesis/out/thesis.formatted.docx
.venv/bin/python tools/thesis/thesis_docx.py apply thesis/out/thesis.formatted.docx --ops thesis/ops/BL-001.json --out thesis/out/thesis.BL-001.docx
.venv/bin/python tools/thesis/thesis_docx.py build
.venv/bin/python tools/thesis/thesis_docx.py numbering thesis/out/thesis.formatted.docx
.venv/bin/python tools/thesis/thesis_docx.py format thesis/out/thesis.formatted.docx --out thesis/out/thesis.renumbered.docx --numbering typed
.venv/bin/python tools/thesis/thesis_docx.py gaps thesis/out/thesis.formatted.docx
.venv/bin/python tools/thesis/thesis_docx.py compare OLD.docx NEW.docx
.venv/bin/python -m unittest discover -s tools/thesis
```
