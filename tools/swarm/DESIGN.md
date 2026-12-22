# Sabit Hive: design direction

Sabit Hive is the monitor and scheduler for Sabit's agent team. Colors, type and radius come from sabitcommunity.org (its own stylesheet), so the tool reads as part of Sabit. The name comes from the swarm: a hive is where the swarm lives.

**Design Read:** internal operations console for the person who runs the hive, in Sabit's visual language, dial ENERGY 1 / RHYTHM 2 / MOTION 1.

Naming: the product is Sabit Hive. Code, agent ids (`swarm-*`), `tools/swarm/` and `swarm.config.json` keep the old name on purpose, so nothing that already works is renamed. "Runs on Kiro CLI" may appear in docs; "Kiro" is not part of the product name because it is AWS's trademark.

## Purpose and focal point
Answer two questions at a glance: is anything waiting on me, and where does the work stand. The first beats the second. The status panel under the header says it in one sentence and puts the one button that acts on it beside it. An escalation, a paused hive, a failed setup or a stuck goal is the focal point of every screen; with none, the sentence names who is working on what and the board carries it.

## Identity
- **Wordmark, text only:** "Sabit" in white and "Hive" in Sabit's sky blue, Plus Jakarta Sans Bold, on Sabit's deep indigo header band. No logo or mascot until Sabit supplies one.
- **Motif, the stage track:** the product is a pipeline: spec, mockup, api, build, verify, uat, userdocs, done. The status panel shows one segment per stage with a count and one flag word, and each card on the board carries the same segments for its own item with the current step named ("Build, step 4 of 8"). Nothing else is decorative.

## Color (all values from sabitcommunity.org unless marked)
| Role | Light | Dark | Used for |
|---|---|---|---|
| Brand | `#12014e` (primary) | same | Header band, primary button in light theme |
| Accent | `#0284c7` marks, `#0369a1` text (darker shade of the site's secondary, needed for 4.5:1) | `#39b8fd` | Running, current stage, focus, primary button in dark |
| Attention | `#8a5a00` on a 14% tint of `#f59e0b` (the site's tertiary) | `#f5b73b` on a dark tint | Needs review, blocked, paused |
| Alarm | `#ba1a1a` (the site's error) on a light tint | `#ffb4ab` on a dark tint | Escalated, failed |
| Surface | `#f7f9fb` page, `#ffffff` cards | `#0c0819` page, `#151030` cards (dark values are ours; the site has no dark theme) | Backgrounds |
| Text | `#191c1e`, muted `#45464d`, control edge `#76777d` | `#eceef0`, `#b9bbc9`, `#8c8fa6` | Body, secondary, control borders |

Each color is a state the operator reacts to; done work stays neutral. Red is only for something that needs you. Theme follows the system setting. Contrast is computed for every pair in both themes (see the report).

## Type
Plus Jakarta Sans for the wordmark, headings and item titles. Inter for body text. Both are the site's fonts, self-hosted from `web/fonts/` (SIL Open Font License, texts alongside) so no request leaves the machine and nothing blocks rendering. System mono only for ids, times, counts and tool output. Hierarchy comes from size and weight, never from uppercase or tracking.

## Space and shape
Scale 4 / 8 / 16 / 24 / 40 (the site uses 4 / 12 / 24 / 48; ours stays on multiples of 4 for denser data). Radius: 8 on controls (the site's default), 12 on containers (the site's medium), full only on the run-state pill. No shadow, glow or blur.

## Motion
None except a 150 ms color change on state (the site's default duration), off when the system asks for reduced motion. Nothing appears or moves on its own: the page changes in place.

## Reasons (R-31)
- Indigo header: it is Sabit's primary and gives the page its one strong shape.
- A header with two controls and a menu: the things used all day (project, pause, new goal) are in view, and the rest (new project, manage, notifications, browser check, help) are under More. Nine controls of equal weight hid the one that matters.
- The status panel states the situation in a sentence and offers the next action: the old numbers-only rail left the reader to work out what to do.
- The stage strip sits in the status panel and filters the board when a stage is chosen. Each stage has a plain-language hint on hover.
- Board lanes by who must act (Needs you, Working now, Up next, Done), not by stage: the question is "is it my turn", and the stage is already on each card. Empty lanes are not drawn. Done is folded until everything is done.
- The reply box lives on the card of the item it answers, so a decision is made where its context is. A card that leaves Needs you takes its reply box with it.
- Components update in place (`web/js/lib/component.js`): a keyed list keeps its nodes and an unchanged card is not touched, so scroll position, focus, a half-typed reply and an open History survive the four-second refresh.
- Feed chips are plain text: filtering lives in the filter bar and the agent list, so each action has one control.
- Agent cards are identical on purpose: same kind of thing; state is the only difference to show.
- The interaction graph hides below 620 px: its labels are unreadable at that width and the table beside it holds the same facts.

## Reasons for the lists and the map
- **Events, Tasks, Tool calls as one segmented control:** they are three views of the same log, so one control with one search box, one set of filters and one order button serves all three. Tool calls used to be a checkbox that flooded the feed; as their own list they stay out of the way and can be sorted.
- **Tables sort by column header, and one button flips the time order:** the common question is "what happened last", so Newest first is one click; every other column is a header click with `aria-sort`.
- **Tasks are derived from `run_start` and `run_end` events:** no new endpoint, and a task still running shows no end time.
- **Search matches every word, in any order, across all text of a row:** the operator remembers fragments (an item id and a verb), not exact phrases.
- **Interaction map, router in the middle:** most handoffs go through the router, so spokes replace a tangle of chords. Agent names sit inside the boxes (empty circles with labels outside read as unlabeled). Edges are curved so that A to B and B to A, and handoff, question and answer between the same pair, do not lie on top of each other. A count badge appears only above 1; width also carries the count.
- **Choosing an agent narrows the list below:** the map says where the traffic is, the list says what was said. Hover and keyboard focus dim all other edges.
- **Below 620 px the map is hidden:** unreadable at that width. The list, as cards, holds the same facts.
- **No toasts:** a run starting is already in the status panel ("frontend is working") and the pill, and a pop-up for it was noise. They were removed.
- **Compact team list:** an idle agent is one 40 px row (name and state on one line); a working agent shows what it is doing. On a phone the list is folded behind a button.
