---
title: Thesis in Word
section: Teams
order: 3
summary: A user manual for the thesis preset. Upload your thesis and the faculty rules, let the team find and fix gaps, and download a Word file that opens without repair.
---
The `thesis` preset writes, imports, edits and formats a thesis as a Microsoft Word document, and finds and fixes its gaps with sourced research. Everything goes through one tool, `thesis_docx.py`, that never writes over its input and deletes any output that fails its structural check.

## The team

| Agent | Does |
|---|---|
| `swarm-chair` | The router and your stand-in. Plans goals, routes questions, approves |
| `swarm-auditor` | Finds gaps and ranks them |
| `swarm-researcher` | Finds and opens real sources. The only role with web search |
| `swarm-author` | Writes and edits the text |
| `swarm-typesetter` | Applies the formatting rules to the Word file |
| `swarm-checker` | Checks the result independently |

## Step by step

### 1. Create the project

Choose **New project**, pick **Thesis**, and name it. Setup creates a Python virtual environment and installs `python-docx`, `lxml` and `pypdf`, so it needs Python 3.8 or newer and network access.

![A thesis project in the monitor with its six agents and the Files and Output tabs](assets/img/thesis-feed.png)

### 2. Upload your thesis and the rules

Open the **Files** tab.

- **Your thesis** takes one Word file (`.docx`, up to 50 MB). An old `.doc` or a password-protected file must be saved as a plain `.docx` in Word first. The team never changes the uploaded file.
- **Formatting rules** take your university guideline: a PDF with selectable text, Markdown, a text file or a Word file, up to 25 MB each. You can also use **Paste text instead**. A scanned PDF cannot be read.

![The Files tab: a thesis upload slot and a formatting rules slot](assets/img/thesis-files.png)

Uploads are checked against their type, never overwrite an existing file, and show progress. When they are in, the tab suggests a goal.

> **Tip** Rules stated in your goal text are used too, so a short note such as "chapter titles in capitals, margins 4 3 3 3 cm" is enough when you have no guideline file.

### 3. Choose a pipeline

| Pipeline | Use it to | Stages |
|---|---|---|
| `import` (default) | Bring an existing thesis in and format it | intake, format, review, done |
| `gaps` | Find what is missing and fix it with sources | intake, audit, research, draft, format, review, done |
| `write` | Write a thesis from an outline | intake, outline, draft, format, review, done |
| `edit` | Change the text of a section | draft, review, done |
| `format` | Re-apply formatting rules only | format, review, done |

### 4. The gaps pipeline

The auditor writes a ranked gap register in `docs/gaps/` and sorts each gap as `research`, `rewrite`, `user-data` or `format`. The researcher records only sources it opened (`verified`) in `docs/research/`. The author fixes with those sources.

> **Warning** The author never fills a `user-data` gap, such as your own survey numbers. It leaves a visible `[TODO]` and the chair escalates E2. Supply the data in your reply.

### 5. Download the result

Open the **Output** tab. It lists the finished documents in `thesis/out/`, your uploaded thesis, and your formatting rules, each with a **Download** button. A `.docx` is previewed page by page.

![The Output tab: the formatted thesis previewed beside the list of files](assets/img/thesis-output.png)

The preview approximates Word and has a zoom control (**Fit width** by default).

## Finish in Word

The agents cannot open Word, so the tool proves structure, not appearance. Open the file in Word once, press `Ctrl+A`, then `F9` to fill in the table of contents and the page numbers, and check it before you submit.

> **Limit** The `.docx` preview approximates Word, and the thesis tools cannot open Word. Always do the Ctrl+A, F9 step before you submit.

## What the tool checks

`thesis_docx.py` has the commands `build`, `format`, `apply`, `check`, `compare`, `extract` and `outline`. Every output passes a structural check of the package, XML, relationships, ids, fields, tables and element order before it is kept.
