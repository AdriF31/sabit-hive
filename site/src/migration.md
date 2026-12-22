---
title: Legacy migration
section: Teams
order: 4
summary: Move a legacy system to newer technology and keep it the same, measured by pixel, API and traceability checks.
---
The `legacy-migration` preset moves a legacy system to newer technology and proves the new one behaves like the old. Requirements come with evidence, the legacy UI and API are recorded before any target code exists, and every legacy part is traced to a verified requirement.

## The team

| Agent | Does |
|---|---|
| `swarm-lead` | The router and your stand-in. Plans goals and rules on every intended difference from the legacy system |
| `swarm-archaeologist` | Requirements with evidence from the legacy code |
| `swarm-recorder` | Records legacy UI and API truth |
| `swarm-architect` | The target design |
| `swarm-builder` | Builds the target |
| `swarm-parity` | The independent checker. Fixes nothing |

The recorder, the builder and the parity checker can use the hive's [headless browser](browser.html) to look at a screen. Exploring is not evidence: parity evidence is what the `tools/parity` scripts print and write.

## How to run it

1. Create a project with the **Legacy migration** preset.
2. Copy the legacy project into `legacy/` in the project folder. The monitor has no uploader for it. Nothing writes `legacy/`.
3. Add a `survey` goal first. Name the target technology in it.
4. When the survey is approved, add a `migrate` goal.

| Pipeline | Stages | Plan |
|---|---|---|
| `survey` (default) | discover, capture, design, verify, review, done | `swarm-lead` |
| `migrate` | design, build, verify, review, done | `swarm-lead` |
| `fix` | build, verify, done | direct: one item for `swarm-builder` |

## How "the same" is enforced

The recorder stores screenshots at 360, 768 and 1280 px, visible text, style tokens and API answers before any target code exists.

- `compare.mjs` fails a screen on a pixel difference above its limit, a different page size, or any differing visible text line or HTTP status.
- `api.mjs` compares status, headers and body, live or against recorded golden answers once the legacy system is retired.
- `coverage.mjs` fails when an inventory item has no requirement or a requirement is not verified.

Every intended difference is ruled on by `swarm-lead` and recorded. Real cutover and any run against real data are E1 for you.

> **Limit** The pixel gate covers states the recorder captured. Hover, focus, animation and keyboard behaviour are written down and checked by hand. The tools do not compare databases: `make data-parity` is defined per project by the architect.

## Setup

Setup runs `npm install` in `tools/parity` and `playwright install chromium` (about 150 MB the first time). Node 22 is needed. On a host Playwright does not support, such as Ubuntu 20.04, the Chromium download is refused. Point `PW_CHROMIUM_PATH` at an installed Chromium. See [Troubleshooting](troubleshooting.html).
