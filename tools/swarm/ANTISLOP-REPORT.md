# Sabit Hive: antislop report

Mode: during (session override). Direction: [DESIGN.md](DESIGN.md). Colors, fonts and radius are taken from sabitcommunity.org's own stylesheet; the name and the text wordmark were chosen with the owner (R-37, R-23). Design Read: internal operations console for the person who runs the hive, in Sabit's visual language, ENERGY 1 / RHYTHM 2 / MOTION 1. Screen mode for extended-ux: operate.

After the rebrand both runs were repeated and ended `RESULT: PASS` (static run: 3 widths, 2 themes, axe on every tab; live run: every write control). Evidence comes from two Playwright runs against real Chrome: `run.js` (static data, light and dark, 1280 / 768 / 360 px, axe-core, tap-target and overflow measurements, keyboard) and `live.js` (a running swarm with a fake `kiro-cli`, every write control). Both ended `RESULT: PASS`. The scripts are not in the repo.

## Block 1: Hard Gate

| Rule | Result | Evidence |
|---|---|---|
| R-02 em dash | PASS | `grep` for the character over `web/` and `DESIGN.md` finds none. The fallback `short()` that returned one now returns an empty string. |
| R-03 mobile | PASS | No horizontal overflow at 1280, 768, 360 in light and dark (measured `scrollWidth - innerWidth = 0` on every tab). At 360 every button, select, input, tab and summary is at least 44 px tall. The three layout states are wide (sidebar 280), middle (220) and narrow (single column, agent grid). |
| R-17 / R-18 / R-36 / R-38 | PASS | No statistics, people, testimonials or claims in the shipped UI. Demo data used for the screenshots lives in `/tmp` only. Credits and counts come from the API. |
| R-23 assets | PASS | No logo, avatar or imagery. The wordmark is text in Sabit's heading font, as agreed. Fonts are Sabit's own, downloaded with permission. |
| R-24 / R-26 navigation and controls | PASS | Four tabs, each switches a real panel. Every button was clicked: New goal, Cancel, Add goal, Escape, Pause, Resume, Send reply, Retry, agent cards, filters, Tool calls, Follow, item and event details. Each did what its label says. |
| R-25 contrast | PASS | Computed with `contrast-check.py`. Light: text 16.2 to 17.1:1, muted 8.9 to 9.4, accent text `#0369a1` 5.6 to 5.9, attention `#8a5a00` on its tint 5.3, alarm 5.7 to 6.5, control edges 4.2 to 4.5 (3:1 needed). Dark: text 15.7 to 17.0, muted 9.6 to 10.4, accent 8.2 to 8.9, attention 7.8, alarm 9.1, edges 5.7 to 6.2. Header band on `#12014e`: white 18.4, soft text 10.8, stage bars 7.5, sky 8.3, amber 8.6, alarm tint 10.9. The site's own sky `#0284c7` is 3.9 to 4.1:1 on light, so it is used for marks only (dots, bars, focus) and the darker `#0369a1` for text. Dividers (1.3 to 1.5:1) carry no meaning. |
| R-27 states | PASS | Feed: loading, empty, filtered-empty, load-failed. Items, interactions, decisions and agents each have an empty line. Connection: Connecting, Reconnecting, Server unreachable. |
| R-28 FAQ | PASS | None. |
| R-32 keyboard | PASS | Tab order follows the page. Tabs work with arrow keys. Dialog closes on Escape. Fourteen consecutive Tab stops all showed a 3 px outline. Scrollable output blocks are focusable. |
| R-33 patching scripts | PASS | None. |
| R-34 themes | PASS | Light and dark both rendered and checked. Follows the system setting; there is no toggle. |
| R-35 verify | PASS | Both runs above. No console errors in either. The one earlier error (favicon 404) was fixed. |
| R-37 direction | PASS with a flag | Direction exists but was written by the assistant. Review `DESIGN.md`; changing it changes the UI. |
| R-39 semantics | PASS | `cursor: pointer` set once in the base layer, `not-allowed` on disabled. Controls are native `button`, `select`, `input` elements. Every control has a visible label (the escalation reply and the goal dialog included). Hover, active and disabled states differ by more than color. Motion is a 150 ms color change under `prefers-reduced-motion: no-preference`. `lang`, unique title, one `h1`, no skipped levels, no zoom block. Landmarks: `header`, `aside`, `main`. There is no site `nav` and no `footer` because there are no pages and no footer content; adding them would be filler. axe-core (WCAG 2.2 A/AA plus best practice): zero violations on all four tabs, light at three widths and dark at 1280. |
| R-40 performance | PASS | No images or iframes. Same-origin only, script at the end of `body`, no third-party request. Two preloaded font files, 75 KB total. No Lighthouse or Web Vitals numbers were measured or claimed. |

## Block 2: Purpose-Gate

| Rule | Result | Reason written down |
|---|---|---|
| R-01 / R-29 color | PASS | Sabit's indigo, sky blue and amber plus its error red, each tied to a state or to the brand band. See DESIGN.md. No gradient. |
| R-04 icons | PASS | None. The status dot marks a real state (running). |
| R-06 type | PASS | Plus Jakarta Sans for the wordmark and headings, Inter for body: Sabit's own fonts, so brand character is the reason. Self-hosted (75 KB, SIL OFL, licences in `web/fonts/`), preloaded, `font-display: swap`. Mono only for ids, times, counts and tool output. No uppercase or tracked labels. |
| R-07 / R-10 / R-12 / R-13 | PASS | No grid background, glass, shadow or glow. |
| R-08 arrows | PASS | The `▸` before tool calls was removed. "to" is written out in handoffs. |
| R-09 badges | PASS | Status badges show real item states. The run-state pill shows the swarm state. No decorative badge. |
| R-14 cards | PASS | Agent cards and item rows are one kind of record each, so identical shape is correct. Hierarchy is the state, shown by the rail and the track. |
| R-19 animation | PASS | One 150 ms color transition. Nothing loops. Matches MOTION 1. |
| R-22 illustration | PASS | None. |

## Block 3: Liveliness

| Check | Result |
|---|---|
| Dials set and consistent | PASS: 1 / 2 / 1. Rhythm 2: header rail, alert band, two-column body, item rows, a table. |
| Focal point | PASS: alerts come first and are the only red or amber blocks. Without alerts the feed leads. |
| Structural whitespace | PASS: 4 / 8 / 16 / 24 spacing scale; tight inside records, wide between regions. |
| One accent | PASS: sky blue marks running, focus and the current stage; indigo carries the brand and the primary action. |
| Identity motif | PASS: the stage track on Sabit's indigo header, plus the two-tone wordmark. A row of eight segments in the header counts items per stage; the same eight segments sit on each item. |
| Design Read declared | PASS: see top. |

## Block 4: Craftsmanship and quality locks

| Check | Result |
|---|---|
| C-1 to C-5, R-05 | PASS. Items are rows, not a kanban template. The board repeated what the track shows, so it was removed. |
| R-11 radius | PASS: 8 on controls (the site's default), 12 on containers (its medium), full only on the one pill. |
| R-15 / R-16 | PASS: buttons are Pause, Resume, New goal, Add goal, Cancel, Send reply, Retry. No buzzwords. |
| R-20 / R-30 | PASS: not a clone of a known product. |
| R-21 / R-29 | PASS: theme follows the system; palette is neutrals, one accent, two state colors. |
| R-31 | PASS: reasons are in DESIGN.md. |

## Extended UX supplement (operate mode)

| U-rule | Result | Evidence |
|---|---|---|
| U-01 to U-04, U-06 | PASS | No heading restated, no text explaining a control, no welcome or intro. |
| U-05 | PASS | No helper text. The Run placeholder was removed. |
| U-07 to U-09 | PASS | Empty lines are at most 8 words ("No events yet. Add a goal to start." is 8). Errors say what failed. No apologies. |
| U-12 to U-16 | PASS | One legend for the graph encoding (a constraint the user cannot guess), one note on reversing a decision. Item counts appear once, in the rail. |
| U-15 | PASS | The board column counts duplicated the rail and were removed. The dialog heading and its trigger share the words "New goal" on purpose: the heading is the field's label. |
| U-17 | PASS | Terms follow CONTEXT.md (item, goal, run, handoff, escalation, decision). Rows added there. |
| U-18 | PASS | No "please", "simply", "easily". |

### Copy inventory (visible text, operate mode)

| Location | Text | Role | Words | Why it stays |
|---|---|---|---|---|
| Header | Sabit Hive | title | 2 | Names the tool |
| Header | Connecting, Idle, Running n, Paused, Monitor only, Reconnecting, Server unreachable | state | 1 to 3 | The one place the swarm state shows |
| Header | autonomy full, credits 1.2 of 50 | state | 3 to 5 | Mode and spend decide whether to intervene |
| Header | Pause, Resume, New goal | action | 1 to 2 | The actions |
| Rail | stage names, counts, flag word | state | 1 to 2 each | Where work piles up |
| Agents | Agents, agent names, Idle or mode on item | label, state | 1 to 4 | Who is doing what |
| Tabs | Feed, Items, Interactions, Decisions | label | 1 | Views |
| Filters | Agent, Item, Run, All, Tool calls, Follow | label | 1 to 2 | Controls |
| Feed | event text from agents, Started x, Finished, Failed, Task, Result, Input, Output, More | data | n/a | The data itself |
| Feed empty | No events yet. Add a goal to start. / No events match these filters. / Loading events. / Could not load events. Reload the page. | state, error | 3 to 8 | Each names the cause and the next step |
| Items | id, title, stage, owner, status, REQ, size, "2 handoffs, 1 question" | data | n/a | The data itself |
| Items empty | No items. Add a goal. | state | 4 | Names the next step |
| Interactions | Solid handoff, dashed question, dotted answer. Line width is count. | help | 11 | Encoding the user cannot guess; was 22 words including a source sentence |
| Interactions | Latest 15, column headers, No interactions yet. | label, state | 1 to 4 | Table needs headers |
| Decisions | To reverse a decision, add a goal. | help | 7 | Constraint the user cannot guess; was 13 words |
| Decisions | No decisions yet. | state | 3 | Empty |
| Alert | Swarm paused + reason, Goal x was not planned, Planning failed repeatedly. Check the feed, then retry., Reply, Send reply, Retry | state, action | 3 to 10 | Recovery path; the stuck-goal line was 17 words |
| Dialog | New goal (label), Cancel, Add goal | label, action | 1 to 2 | Replaces a 7-word question and a repeated heading; "Send to PO" became "Add goal" |

Cuts measured on strings changed in this pass: legend 22 to 11, decisions note 13 to 7, stuck-goal alert 17 to 9, dialog 11 to 2 (heading and question merged). The `▸`, the Run placeholder, and the "Needs the user:" prefix were also removed. A total word count before and after was not taken.

## Not done or not measured

- Core Web Vitals and Lighthouse: not measured.
- Screen reader testing (VoiceOver, NVDA): not done. axe-core and the keyboard run are automated checks only.
- Browsers: Chrome only.
- The interaction graph is hidden below 620 px; the table beside it carries the same facts.
- Pixel review was done on screenshots at 1280, 768 and 360 px in light and dark by the assistant, not by a designer.
