# Rules reference: `thesis/rules.json`

Keys you leave out use the defaults. Lengths are centimetres (`_cm`) or points (`_pt`). Line spacing is a multiple (1.5 = one and a half lines).

| Key | Meaning |
|---|---|
| `language` | Document language, for example `id-ID`, `en-US` |
| `metadata.title`, `.author`, `.subject` | Word document properties |
| `page.size` | `A4` or `Letter` |
| `page.margins_cm` | `top`, `bottom`, `left`, `right` |
| `font.name`, `font.size_pt` | One font for the whole document |
| `font.allowed_other` | Extra font names the checker accepts (for example `["Courier New"]` for code) |
| `body` | `align` (`left`, `justify`...), `line_spacing`, `first_line_indent_cm`, `space_before_pt`, `space_after_pt` |
| `headings.1` to `headings.4` | `size_pt`, `bold`, `italic`, `caps`, `align`, `line_spacing`, `space_before_pt`, `space_after_pt`, `page_break_before` |
| `headings.1.prefix` | Chapter label, `BAB {roman}` or `Chapter {n}`. `{roman}` and `{n}` are filled in |
| `headings.1.break_after_prefix` | `true`: the label and the title are on two lines |
| `headings.2.number` ... | Section numbering: `{c}` chapter, `{s}` section, `{ss}` subsection, `{sss}` |
| `front_heading` | Look of unnumbered headings that stay out of the table of contents (for example "DAFTAR ISI") |
| `caption` | `size_pt`, `align`, `line_spacing`, spacing, `table_label` (`Tabel`), `figure_label` (`Gambar`). Tables are captioned above, figures below |
| `table` | `font_size_pt`, `line_spacing`, `style` (`Table Grid`), `header_fill` (hex colour or empty) |
| `quote` | Block quote: indents, `line_spacing`, `italic` |
| `reference` | Bibliography entries: `line_spacing`, `hanging_indent_cm`, `space_after_pt`, `align` |
| `list` | `left_indent_cm`, `hanging_cm`, `line_spacing` |
| `page_numbers` | `front` (`lowerRoman`), `body` (`decimal`), `cover_unnumbered` |
| `toc` | `levels` (1 to 4), `required`, `update_on_open` |
| `structure.required_sections` | Regex per section the gap scan expects in a heading, for example `metode\|method` |
| `structure.min_words_per_section` | A sub-section shorter than this is reported as thin |
| `structure.max_source_age_years` | Reported when most bibliography entries are older than this |
| `structure.bibliography_heading` | Regex for the bibliography heading |

## What the tool does not do

Equations, landscape sections, footnotes and endnotes, a list of tables or figures, running headers with chapter titles, tracked changes, comments, and two-column layouts. The tool never deletes them from an uploaded file: `format` and `apply` leave them as they are. The typesetter lists them under "Not supported" in `docs/format/rules-notes.md` so the user can finish them by hand in Word.

## Heading numbers

Headings carry typed numbers (`BAB I`, `1.1`, `1.1.1`) and no Word list numbering. A thesis numbered with Word's multilevel list, or half converted, shows doubled or `0.1` numbers: `numbering` finds them and `format --numbering typed` repairs them. Bullet, `a.`/`b.` and reference lists keep their Word numbering.

## Table of contents and numbering

The table of contents is a Word field. The file is marked to update fields when opened: Word asks "This document contains fields that may refer to other files. Update the fields?". Answer Yes. Without it, press Ctrl+A then F9.
