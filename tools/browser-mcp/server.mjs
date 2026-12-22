#!/usr/bin/env node
// Sabit Hive browser: a headless Chromium for agents, as an MCP server on stdio.
//   node server.mjs              serve MCP on stdin and stdout
//   node server.mjs --check      start the browser, load a page, take a screenshot, print the result, exit 0 or 1
//   node server.mjs --check --json
// Settings (environment):
//   BROWSER_MCP_ROOT          the project folder (default: the current folder). file: URLs are limited to it
//   BROWSER_MCP_ALLOW_HOSTS   extra hosts the browser may reach, comma separated, *.example.com allowed. Default: none
//   BROWSER_MCP_SAVE_DIRS     folders (relative to the root) where screenshots may be saved, comma separated
//   BROWSER_MCP_CHROMIUM      a Chromium or chrome-headless-shell binary (otherwise PW_CHROMIUM_PATH, the
//                             Playwright cache, then PATH)
//   BROWSER_MCP_IDLE_MINUTES  close the browser after this long without a call (default 10)
//   BROWSER_MCP_NO_SANDBOX=1  start Chromium with --no-sandbox (it also retries that way when the sandbox fails)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveStdio } from './lib/mcp.mjs';
import { makePolicy } from './lib/policy.mjs';
import { Session } from './lib/session.mjs';
import { makeTools } from './lib/tools.mjs';

const VERSION = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'package.json'), 'utf8')).version;
const log = (...a) => process.stderr.write(`[sabit-browser] ${a.map((x) => (x instanceof Error ? x.stack : String(x))).join(' ')}\n`);
const list = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);

const root = path.resolve(process.env.BROWSER_MCP_ROOT || process.cwd());
const policy = makePolicy({ root, allowHosts: list(process.env.BROWSER_MCP_ALLOW_HOSTS), saveDirs: list(process.env.BROWSER_MCP_SAVE_DIRS || 'docs/backlog/reports') });
const session = new Session({ policy, env: process.env, log });
const { tools, closeStatics } = makeTools({ session, policy, env: process.env, version: VERSION });

async function closeAll() { await closeStatics(); await session.reset(); }

if (process.argv.includes('--check')) {
  const json = process.argv.includes('--json');
  const t0 = Date.now();
  let result;
  try {
    const page = await session.ensure();
    await page.setContent('<!doctype html><title>check</title><h1 id=h>ok</h1>');
    const shot = await page.screenshot({ type: 'png' });
    const w = await page.evaluate('window.innerWidth');
    result = { ok: shot.length > 100 && w === 1280, chromium: session.info.version, executable: session.info.path, source: session.info.source, sandbox: session.info.sandbox, ms: Date.now() - t0 };
  } catch (e) {
    result = { ok: false, error: String(e.message || e).split('\n').slice(0, 8).join('\n') };
  }
  await closeAll();
  console.log(json ? JSON.stringify(result) : result.ok ? `browser ok: Chromium ${result.chromium} (${result.source}), ${result.ms} ms` : `browser NOT ready:\n${result.error || 'the self test failed'}`);
  process.exit(result.ok ? 0 : 1);
}

const idleMs = (Number(process.env.BROWSER_MCP_IDLE_MINUTES) || 10) * 60000;
const idle = setInterval(() => session.idleClose(idleMs).catch(() => {}), 30000);
idle.unref();
process.on('unhandledRejection', (e) => log('unhandled rejection', e instanceof Error ? e : new Error(String(e))));
process.on('uncaughtException', (e) => { log('uncaught exception', e); closeAll().finally(() => process.exit(1)); });

const server = serveStdio({
  name: 'sabit-browser', version: VERSION, tools, log, onClose: closeAll,
  instructions: 'A headless Chromium for looking at web pages: navigate, then snapshot (use the refs), screenshot, click, fill. It reaches loopback addresses and files inside the project only; call status to see the limits. Start with navigate. Use resize for 360, 768 and 1280 px widths.',
});
for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(sig, () => server.shutdown().finally(() => process.exit(0)));
