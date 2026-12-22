---
title: The monitor
section: Use it
order: 1
summary: A tour of every part of the web monitor, with screenshots.
---
The monitor is the page at <http://127.0.0.1:7777>. It works in light and dark and on a phone. The screenshots here come from a demo hive with made-up projects.

## Header and stage rail

The header holds the project switcher, **Manage** (remove or purge a project), **New project**, **Notifications**, the run state, the autonomy mode and credits used, **Pause** or **Resume**, and **New goal**. A **Browser: not ready** button appears only when the [headless browser](browser.html) fails its check.

Under the header a rail of stages shows how many items sit in each and flags any that are running, waiting for review, blocked or escalated. In the screenshot below, one item is blocked at spec, one is escalated at mockup and one is being built.

![The header, the stage rail and an alert for a mockup review](assets/img/monitor-feed.png)

## Alerts

A red or amber block at the top appears for an escalation (with a reply box), a stuck goal (with **Retry**) or a paused swarm. An escalation in a project you are not viewing shows as a banner in the current one, and the switcher marks that project ("1 need you").

## Agents

The left column lists the agents of the project's preset and what each is doing. Selecting one filters the feed to it.

## Feed

The feed is every message, tool call and result, handoff, question, answer and escalation, live. Filter by agent, item or run, search, and flip the order. **Follow** keeps the newest event in view. The list has three views: **Events**, **Tasks** and **Tool calls**.

![The Tool calls view: time, agent, item, run, tool, result and a View button](assets/img/monitor-feed-tools.png)

## Items

Each backlog item with a stage track, owner, status, its handoffs and its questions. Search filters by id, title, stage, status or owner.

## Interactions

A graph and a table of who handed work to or asked whom. It shows at a glance which roles carry the flow and where questions pile up.

![The Interactions graph: handoffs and questions between agents](assets/img/monitor-interactions.png)

## Decisions

The records in `docs/decisions/`. Read these to see what the team assumed on your behalf. Each shows its id and title, an *(assumption)* tag when it was a guess, who wrote it, the date and the file. To reverse a decision, add a goal.

![The Decisions tab](assets/img/monitor-decisions.png)

## Docs

Everything the team wrote, read-only and rendered in the page: requirements, a backlog board, the brief and design system, a mockup gallery, the ERD and other Mermaid diagrams, the API file, decisions, ADRs and user docs. Search filters by title or path. Mermaid is drawn by a bundled copy of the library in a sandboxed frame with no network access.

![The Docs tab showing the ERD, drawn from a Mermaid diagram](assets/img/docs-erd.png)

### Mockup gallery

Every mockup as a thumbnail, with its status and requirement. Open one to review it.

![The mockup gallery: three mockups with status and requirement](assets/img/docs-gallery.png)

### Page and mockup sizes

An HTML page or mockup opens at an exact device size. **360**, **768** and **1280** lay the page out at that real width (and a device-like height), so its responsive layout is the one that device gets, and the frame is scaled down to fit the panel. **All** shows the three together (stacked when side by side would be too small). **Width** takes any size from 280 to 2560 px, **Actual size** shows 100% and scrolls, and **Fit** follows the panel.

![A mockup at 360, 768 and 1280 px stacked in the viewer](assets/img/viewer-all.png)

## Files and Output

Presets with uploads or outputs add two tabs. **Files** takes your files into the project, with progress and checks. **Output** lists what the team produced, with a download and a preview for each file. See [Thesis](thesis.html).

## Manage and New project

**Manage** removes a project from the monitor (the folder and database stay) or purges it (drops the database and deletes the folder). Both ask you to type the project name.

![The Manage dialog: Remove or Purge, with a typed confirmation](assets/img/dialog-manage.png)

## On a phone

The layout stacks into one column and the feed entries become cards.

![The feed on a 390 pixel wide screen](assets/img/monitor-mobile.png)

## Dark mode

The monitor follows the system colour scheme.

![The monitor in dark mode](assets/img/monitor-feed-dark.png)

## Monitor-only mode

`make hive-monitor` reads every project's backlog and event log and starts no agents and no Telegram bot. Use it to look at a project, or to put the monitor on another machine that shares the project folders. The email list is read-only in this mode.
