---
title: Headless browser
section: Run it
order: 1
summary: A browser the hive owns, served to agents over stdio. It uses a Chromium already on the host, so it does not depend on Playwright's downloads.
---
Agents that need to look at a page (a mockup, a built screen, a diff) call the `@browser` tools. The server behind them is `tools/browser-mcp`: an MCP server over stdio, written for Node on `playwright-core`. It exists because installing Playwright's own browsers fails on hosts Playwright does not support (for example Ubuntu 20.04), and because Playwright versions drift between projects.

> **Note** The screenshots on these pages were taken with this server. A script (`site/demo/shoot.mjs`) starts it over stdio, the same way `kiro-cli` does, and drives a demo hive.

## Set up

```bash
make browser-setup     # npm ci in tools/browser-mcp, downloads no browser
make browser-check     # start Chromium, load a page, take a screenshot
make browser-test      # the server's own tests (needs a Chromium)
```

`make hive-install` and `make hive-restart` install the dependencies when they are missing. At start the hive runs one check and logs `browser MCP: ready (Chromium …)` or what is wrong. The **More** menu shows an amber dot only when the check fails. Choose **Check the browser** there to run it again.

## Which Chromium

The first match wins:

1. `BROWSER_MCP_CHROMIUM`
2. `PW_CHROMIUM_PATH`
3. The Playwright cache `~/.cache/ms-playwright`: the revision closest to the pinned `playwright-core`, headless shell first
4. `chromium`, `chromium-browser` or `google-chrome` on `PATH`

It retries with `--no-sandbox` only when the sandbox itself fails.

## How agents get it

At start-up and when you create a project the hive writes `mcpServers.browser` into `<project>/.kiro/settings/mcp.json`:

- Other servers and fields in the file are kept (for example FigCraft).
- An entry the hive did not write (no `SABIT_HIVE_MANAGED` in its `env`) is left alone.
- A `disabled` flag you set is kept.
- An unreadable file is not touched.
- Nothing is written until `make browser-setup` has run.

An agent opts in with `"@browser"` in its `tools` and `"includeMcpJson": true`. Today that is `swarm-ux`, `swarm-frontend`, `swarm-qa` and `swarm-tech-writer` (software-engineering and software-engineering-fde), and `swarm-recorder`, `swarm-builder` and `swarm-parity` (legacy-migration). Only the `kiro` runner is supported.

> **Warning** `includeMcpJson` also starts the MCP servers in your user-level `~/.kiro/settings/mcp.json` for these agents.

## Tools

| Tool | Does |
|---|---|
| `navigate`, `back` | Open a URL, go back |
| `snapshot` | The page as an accessibility tree. Each element has a reference like `[ref=e5]` |
| `screenshot` | The page, an element or the whole scrollable page. `save_to` writes it into the project |
| `resize`, `emulate` | Window size, colour scheme, reduced motion |
| `click`, `hover`, `fill`, `press_key`, `select_option` | Act on an element by reference or selector |
| `wait_for` | Text, a selector, network idle or a delay |
| `evaluate`, `page_text` | Read from the page |
| `console`, `network` | What the page logged and requested, and what the policy blocked |
| `tabs` | List, open, select or close tabs (at most 4) |
| `serve` | Host a built or static folder of the project on a loopback URL (at most 3) |
| `status` | What the browser is, what it may reach, where it may save |
| `close` | Close the browser |

Calls run one at a time and time out after 90 seconds. The browser closes after 10 idle minutes (`BROWSER_MCP_IDLE_MINUTES`).

## Limits, by design

Agents run headless with `curl` and `wget` denied, so the browser must not become a way out to the internet.

- It reaches loopback and `file:` URLs inside the project only. Other hosts need `BROWSER_MCP_ALLOW_HOSTS` (`*` allows all).
- The rule is enforced inside Chromium (a dead proxy plus a bypass list for the allowed hosts, with WebRTC leaks off), because a request filter alone does not see redirects. A request filter and a WebSocket filter remain as a second layer.
- Screenshots are saved only under the project's media folders and `docs/backlog/reports`, image extensions only. This bypasses an agent's own write scope, which is why those folders are fenced.
- It cannot start a server that keeps running, because agents cannot run commands that do not exit. `serve` covers built and static folders. A dynamic app needs a finite `make` target, or you.
- It does not fix `playwright test` in a project. That uses the project's own Playwright and `PW_CHROMIUM_PATH`.

## Project end-to-end tests

New projects get `PW_CHROMIUM_PATH` filled in at creation: the variable if the hive has it set, else the newest `chromium-*/chrome-linux64/chrome` in `~/.cache/ms-playwright`, else empty. Existing projects keep their `.env`. Set it by hand for those:

```bash
PW_CHROMIUM_PATH=/home/you/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome
```

## Environment

| Variable | Meaning |
|---|---|
| `BROWSER_MCP_ROOT` | The project folder (set by the hive) |
| `BROWSER_MCP_SAVE_DIRS` | Comma list of folders screenshots may go to (set by the hive) |
| `BROWSER_MCP_ALLOW_HOSTS` | Extra reachable hosts, `*` for all |
| `BROWSER_MCP_CHROMIUM` | A Chromium binary |
| `BROWSER_MCP_IDLE_MINUTES` | Idle time before it closes |
| `BROWSER_MCP_NO_SANDBOX` | `1` starts without the Chromium sandbox |
| `BROWSER_MCP_ACTION_TIMEOUT_MS`, `BROWSER_MCP_NAV_TIMEOUT_MS` | Timeouts |
