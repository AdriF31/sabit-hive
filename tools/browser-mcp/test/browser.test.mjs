import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { Mcp, fixture, project, pngSize } from './helpers.mjs';

const root = project();
let fx, m;
before(async () => {
  fx = await fixture();
  m = new Mcp({ BROWSER_MCP_ROOT: root, BROWSER_MCP_SAVE_DIRS: 'docs/backlog/reports,parity/shots' }, root);
  await m.init();
});
after(async () => { await m.stop(); await fx.close(); fs.rmSync(root, { recursive: true, force: true }); });

const ref = (snap, label) => { const mm = snap.match(new RegExp(`${label}[^\\n]*\\[ref=(e\\d+)\\]`)); assert.ok(mm, `no ref for ${label} in\n${snap}`); return mm[1]; };

test('navigate, snapshot with refs, click by ref and by selector', async () => {
  const nav = await m.call('navigate', { url: fx.url + '/' });
  assert.equal(nav.isError, false, m.text(nav));
  assert.match(m.text(nav), /HTTP status 200/);
  assert.match(m.text(nav), /"Fixture"/);
  const snap = m.text(await m.call('snapshot'));
  assert.match(snap, /heading "Fixture page" \[level=1\]/);
  const add = ref(snap, 'button "Add one"');
  await m.call('click', { ref: add });
  await m.call('click', { selector: '#b' });
  await m.call('click', { selector: 'role=button[name="Add one"]' });
  assert.equal(m.text(await m.call('evaluate', { expression: 'document.getElementById("n").textContent' })), '"3"');
  const stale = await m.call('click', { ref: 'e9999' });
  assert.equal(stale.isError, true);
  assert.match(m.text(stale), /new snapshot/);
});

test('fill, press Enter, select, wait_for, page_text, back', async () => {
  await m.call('navigate', { url: fx.url + '/' });
  await m.call('fill', { selector: 'input[name=q]', value: 'hello world' });
  await m.call('press_key', { selector: 'input[name=q]', key: 'Enter' });
  await m.call('wait_for', { text: 'sent:hello world', timeout_ms: 3000 });
  assert.match(m.text(await m.call('page_text', { selector: '#out' })), /sent:hello world/);
  const sel = await m.call('select_option', { selector: '#c', values: ['Green'] });
  assert.equal(sel.isError, false, m.text(sel));
  assert.equal(m.text(await m.call('evaluate', { expression: 'document.getElementById("c").value' })), '"g"');
  await m.call('click', { selector: 'text=Second' });
  assert.match(m.text(await m.call('page_text')), /Second page/);
  await m.call('back');
  assert.match(m.text(await m.call('page_text')), /Fixture page/);
  const t = await m.call('wait_for', { selector: '#never-there', timeout_ms: 300 });
  assert.equal(t.isError, true);
  assert.match(m.text(t), /Timeout 300ms/);
  assert.equal((await m.call('wait_for', {})).isError, true);
});

test('resize changes what media queries see, emulate switches the colour scheme', async () => {
  await m.call('navigate', { url: fx.url + '/' });
  for (const [w, h, label] of [[360, 800, 'narrow'], [1280, 800, 'wide'], [768, 1024, 'wide']]) {
    await m.call('resize', { width: w, height: h });
    assert.equal(m.text(await m.call('evaluate', { expression: 'window.innerWidth' })), String(w));
    assert.equal(m.text(await m.call('evaluate', { expression: 'getComputedStyle(document.querySelector(".w"), "::before").content' })), JSON.stringify(`"${label}"`));
  }
  await m.call('navigate', { url: fx.url + '/dark' });
  assert.match(m.text(await m.call('page_text', { selector: '#s' })), /light/);
  await m.call('emulate', { color_scheme: 'dark' });
  await m.call('navigate', { url: fx.url + '/dark' });
  assert.match(m.text(await m.call('page_text', { selector: '#s' })), /dark/);
  await m.call('emulate', { color_scheme: 'light' });
});

test('screenshots: a real PNG at the window size, full page, element, saved only where allowed', async () => {
  await m.call('navigate', { url: fx.url + '/' });
  await m.call('resize', { width: 360, height: 800 });
  const s = await m.call('screenshot');
  const img = s.content.find((c) => c.type === 'image');
  assert.equal(img.mimeType, 'image/png');
  assert.deepEqual(pngSize(img.data), { w: 360, h: 800 });
  const full = await m.call('screenshot', { full_page: true });
  assert.ok(pngSize(full.content.find((c) => c.type === 'image').data).h > 3000, 'the tall page is captured whole');
  const el = await m.call('screenshot', { selector: 'h1' });
  assert.ok(pngSize(el.content.find((c) => c.type === 'image').data).h < 200);
  const saved = await m.call('screenshot', { save_to: 'docs/backlog/reports/BL-9/home-360.png' });
  assert.match(m.text(saved), /Saved to docs\/backlog\/reports\/BL-9\/home-360\.png/);
  const file = path.join(root, 'docs/backlog/reports/BL-9/home-360.png');
  assert.deepEqual(pngSize(fs.readFileSync(file).toString('base64')), { w: 360, h: 800 });
  const jpg = await m.call('screenshot', { save_to: 'parity/shots/x.jpg' });
  assert.equal(jpg.content.find((c) => c.type === 'image').mimeType, 'image/jpeg');
  for (const bad of ['/tmp/x.png', '../x.png', 'frontend/x.png', 'docs/backlog/reports/x.txt', 'docs/backlog/reports/.git/x.png']) {
    const r = await m.call('screenshot', { save_to: bad });
    assert.equal(r.isError, true, bad);
    assert.equal(r.content.some((c) => c.type === 'image'), false, bad);
  }
  assert.equal(fs.existsSync(path.join(root, 'frontend')), false);
  await m.call('resize', { width: 1280, height: 800 });
});

test('console messages, failed requests and dialogs are reported', async () => {
  await m.call('navigate', { url: fx.url + '/' });
  await m.call('console', { clear: true });
  await m.call('click', { selector: '#err' });
  await m.call('click', { selector: '#al' });
  const c = m.text(await m.call('console'));
  assert.match(c, /\[error\] boom/);
  assert.match(c, /\[dialog\] alert "hi" was accepted/);
  assert.match(m.text(await m.call('console', { level: 'error' })), /boom/);
  const n = m.text(await m.call('network', { failed_only: true }));
  assert.match(n, /404 GET .*\/missing\.png/);
  const click = await m.call('click', { selector: '#err' });
  assert.match(m.text(click), /New console problems \(1\).*boom/);
});

test('the policy holds in the browser: external hosts, redirects, subrequests and sockets are blocked', async () => {
  const ext = await m.call('navigate', { url: 'http://example.com/' });
  assert.equal(ext.isError, true);
  assert.match(m.text(ext), /blocked: example\.com is not allowed/);
  for (const u of ['file:///etc/passwd', 'ftp://127.0.0.1/', 'javascript:alert(1)']) assert.equal((await m.call('navigate', { url: u })).isError, true, u);

  for (const [path_, host] of [['/redirect', 'example.com'], ['/redirect-ip', '169.254.169.254'], ['/redirect-chain', '93.184.216.34']]) {
    await m.call('network', { clear: true });
    const red = await m.call('navigate', { url: fx.url + path_ });
    assert.equal(red.isError, true, `a redirect to ${host} must not load`);
    assert.match(m.text(red), /blocked/);
    const net_ = m.text(await m.call('network'));
    assert.doesNotMatch(net_, new RegExp(`^200 GET http://${host.replace(/\./g, '\\.')}`, 'm'), `${host} answered`);
    assert.match(net_, new RegExp(`BLOCKED http://${host.replace(/\./g, '\\.')}`), `${host} was not reported`);
  }

  await m.call('network', { clear: true });
  await m.call('console', { clear: true });
  await m.call('navigate', { url: fx.url + '/external' });
  await m.call('wait_for', { ms: 600 });
  const net = m.text(await m.call('network'));
  assert.match(net, /BLOCKED http:\/\/example\.org\/pixel\.png/);
  assert.match(net, /BLOCKED http:\/\/example\.net\/x/);
  assert.match(net, /BLOCKED ws:\/\/example\.com\/s/);
  assert.match(m.text(await m.call('console')), /fetch failed/);
  assert.equal(m.text(await m.call('evaluate', { expression: 'window.wsClosed' })), '1008', 'the socket was closed by the policy');

  const file = await m.call('navigate', { url: 'file://' + path.join(root, 'page.html') });
  assert.equal(file.isError, false, m.text(file));
  assert.match(m.text(await m.call('page_text')), /from a file/);
  const outside = await m.call('navigate', { url: 'file://' + path.join(os.tmpdir(), 'whatever.html') });
  assert.equal(outside.isError, true);
});

test('serve: a project folder on loopback, read-only, with root-relative assets', async () => {
  const r = await m.call('serve', { dir: 'site' });
  assert.equal(r.isError, false, m.text(r));
  const url = m.text(r).match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
  assert.equal(m.text(await m.call('serve', { dir: 'site' })).includes(url), true, 'serving twice reuses the server');
  await m.call('navigate', { url });
  assert.match(m.text(await m.call('page_text')), /Hello site/);
  assert.equal(m.text(await m.call('evaluate', { expression: 'getComputedStyle(document.querySelector("h1")).color' })), '"rgb(1, 2, 3)"', 'the stylesheet at /css/a.css loaded');
  for (const p of ['.secret', '../page.html', '%2e%2e/page.html', 'css/../../page.html']) {
    const res = await fetch(url + p);
    assert.equal(res.status, 404, p);
  }
  assert.equal((await fetch(url, { method: 'POST' })).status, 405);
  for (const bad of ['/etc', '..', '../../', '.git', 'nope']) assert.equal((await m.call('serve', { dir: bad })).isError, true, bad);
});

test('tabs: open, list, select, close, and a limit', async () => {
  await m.call('navigate', { url: fx.url + '/' });
  assert.match(m.text(await m.call('tabs', { action: 'new', url: fx.url + '/two' })), /\* 1: .*\/two/);
  assert.match(m.text(await m.call('page_text')), /Second page/);
  await m.call('tabs', { action: 'select', index: 0 });
  assert.match(m.text(await m.call('page_text')), /Fixture page/);
  await m.call('tabs', { action: 'new' }); await m.call('tabs', { action: 'new' });
  const over = await m.call('tabs', { action: 'new' });
  assert.equal(over.isError, true);
  assert.match(m.text(over), /at most 4 tabs/);
  assert.equal((await m.call('tabs', { action: 'new', url: 'http://example.com/' })).isError, true);
  for (let i = 3; i >= 1; i--) await m.call('tabs', { action: 'close', index: i });
  assert.equal((await m.call('tabs')).content[0].text.split('\n').length, 1);
});

test('status says what the browser is and what it may reach', async () => {
  const s = JSON.parse(m.text(await m.call('status')));
  assert.match(s.chromium, /^\d+\./);
  assert.ok(fs.existsSync(s.executable));
  assert.equal(s.project, root);
  assert.deepEqual(s.screenshotsMaySaveIn, ['docs/backlog/reports', 'parity/shots']);
  assert.ok(s.reaches.some((x) => /loopback/.test(x)));
});

test('a browser that was killed comes back on the next call', async () => {
  await m.call('navigate', { url: fx.url + '/' });
  const kids = spawnSync('pgrep', ['-P', String(m.proc.pid)], { encoding: 'utf8' }).stdout.trim().split('\n').filter(Boolean);
  assert.ok(kids.length >= 1, 'the browser is a child of the server');
  spawnSync('kill', ['-9', ...kids]);
  await new Promise((r) => setTimeout(r, 400));
  const again = await m.call('navigate', { url: fx.url + '/two' });
  assert.equal(again.isError, false, m.text(again));
  assert.match(m.text(await m.call('page_text')), /Second page/);
});

test('close frees the browser, and the next call starts a new one', async () => {
  await m.call('close');
  assert.equal(spawnSync('pgrep', ['-P', String(m.proc.pid)], { encoding: 'utf8' }).stdout.trim(), '');
  assert.equal((await m.call('navigate', { url: fx.url + '/' })).isError, false);
});
