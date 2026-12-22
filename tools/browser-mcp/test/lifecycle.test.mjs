import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { Mcp, project, fixture, SERVER } from './helpers.mjs';

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const descendants = (pid) => { const out = []; const kids = spawnSync('pgrep', ['-P', String(pid)], { encoding: 'utf8' }).stdout.trim().split('\n').filter(Boolean).map(Number); for (const k of kids) out.push(k, ...descendants(k)); return out; };
const gone = async (pids, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (!pids.some(alive)) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };

test('closing stdin closes the browser and exits', async () => {
  const root = project(); const fx = await fixture();
  const m = new Mcp({ BROWSER_MCP_ROOT: root }, root);
  await m.init();
  await m.call('navigate', { url: fx.url + '/' });
  const pids = [m.proc.pid, ...descendants(m.proc.pid)];
  assert.ok(pids.length > 1);
  const done = await m.stop();
  assert.equal(done.code, 0);
  assert.equal(await gone(pids), true, 'a process was left behind');
  await fx.close(); fs.rmSync(root, { recursive: true, force: true });
});

test('SIGTERM closes the browser and exits', async () => {
  const root = project(); const fx = await fixture();
  const m = new Mcp({ BROWSER_MCP_ROOT: root }, root);
  await m.init();
  await m.call('navigate', { url: fx.url + '/' });
  const pids = [m.proc.pid, ...descendants(m.proc.pid)];
  m.proc.kill('SIGTERM');
  assert.equal((await m.exited).code, 0);
  assert.equal(await gone(pids), true);
  await fx.close(); fs.rmSync(root, { recursive: true, force: true });
});

test('even a hard kill of the server does not leave a browser running', async () => {
  const root = project(); const fx = await fixture();
  const m = new Mcp({ BROWSER_MCP_ROOT: root }, root);
  await m.init();
  await m.call('navigate', { url: fx.url + '/' });
  const browser = descendants(m.proc.pid);
  assert.ok(browser.length >= 1);
  m.proc.kill('SIGKILL');
  await m.exited;
  assert.equal(await gone(browser), true, 'the browser outlived a killed server');
  await fx.close(); fs.rmSync(root, { recursive: true, force: true });
});

test('the browser starts lazily: no browser until a tool needs one', async () => {
  const root = project();
  const m = new Mcp({ BROWSER_MCP_ROOT: root }, root);
  await m.init();
  await m.request('tools/list');
  assert.equal(descendants(m.proc.pid).length, 0, 'listing tools must not start a browser');
  await m.stop();
  fs.rmSync(root, { recursive: true, force: true });
});

test('--check starts the browser, takes a picture and reports', () => {
  const r = spawnSync(process.execPath, [SERVER, '--check', '--json'], { encoding: 'utf8', timeout: 60000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const j = JSON.parse(r.stdout);
  assert.equal(j.ok, true);
  assert.match(j.chromium, /^\d+\./);
  const bad = spawnSync(process.execPath, [SERVER, '--check', '--json'], { encoding: 'utf8', timeout: 60000, env: { ...process.env, BROWSER_MCP_CHROMIUM: '/no/such/chrome', PW_CHROMIUM_PATH: '', PLAYWRIGHT_BROWSERS_PATH: '/no/such/dir', HOME: '/no/such/home', PATH: '/usr/bin/nothing' } });
  assert.equal(bad.status, 1);
  const jb = JSON.parse(bad.stdout);
  assert.equal(jb.ok, false);
  assert.match(jb.error, /No Chromium|Tried/);
  assert.match(jb.error, /BROWSER_MCP_CHROMIUM/);
});

test('a missing browser is a clear tool error, not a crash', async () => {
  const root = project();
  const m = new Mcp({ BROWSER_MCP_ROOT: root, BROWSER_MCP_CHROMIUM: '/no/such/chrome', PW_CHROMIUM_PATH: '', PLAYWRIGHT_BROWSERS_PATH: '/no/such/dir', HOME: '/no/such/home', PATH: '/usr/bin/nothing' }, root);
  await m.init();
  const r = await m.call('navigate', { url: 'http://127.0.0.1:1/' });
  assert.equal(r.isError, true);
  assert.match(m.text(r), /No Chromium/);
  assert.equal((await m.request('ping')).error, undefined, 'the server is still up');
  const st = await m.call('status');
  assert.equal(st.isError, true);
  await m.stop();
  fs.rmSync(root, { recursive: true, force: true });
});
