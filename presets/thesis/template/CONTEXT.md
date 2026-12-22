# Context

Terms this project uses. The chair keeps this file current.

| Term | Meaning |
|---|---|
| Rules | `thesis/rules.json`: page, fonts, spacing, headings, captions, page numbers. The only place formatting is decided |
| Source | A file the user uploaded to `thesis/source/` or `thesis/guidelines/`. Read-only |
| Output | A .docx the tool wrote to `thesis/out/` |
| Check | The tool's integrity check (opens in Word) plus rule compliance |
| Operation | One JSON edit (replace, insert, modify, delete) applied to a .docx by `apply` |
| Front matter | Cover, abstract, table of contents: roman page numbers |
| Body | Chapters and back matter: arabic page numbers from 1 |
