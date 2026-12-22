import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makePolicy } from '../lib/policy.mjs';
import { project } from './helpers.mjs';

const root = project();
const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bmcp-out-')));
fs.writeFileSync(path.join(outside, 'secret.txt'), 'x');
fs.symlinkSync(outside, path.join(root, 'link-out'));
const p = makePolicy({ root, saveDirs: ['docs/backlog/reports', 'parity/shots/'] });
const ok = (u) => assert.equal(p.check(u).ok, true, u);
const no = (u, re) => { const r = p.check(u); assert.equal(r.ok, false, u); if (re) assert.match(r.reason, re, u); };

test('loopback, project files and inline content are allowed', () => {
  for (const u of ['http://localhost:3000/', 'http://127.0.0.1:8080/a?b=1', 'http://127.1.2.3/', 'http://[::1]:5173/', 'https://localhost/', 'http://app.localhost:3000/',
    'http://2130706433/', 'http://0x7f.1/', 'ws://127.0.0.1:9/s', 'about:blank', 'data:text/html,<p>x</p>', 'blob:http://127.0.0.1:1/uuid',
    'file://' + path.join(root, 'page.html'), 'file://' + path.join(root, 'site', 'index.html'), 'file://' + path.join(root, 'not-yet.html')]) ok(u);
});

test('everything else is refused, with a reason', () => {
  for (const [u, re] of [
    ['http://example.com/', /not allowed/], ['https://169.254.169.254/latest/meta-data', /not allowed/], ['http://10.0.0.5:8080/', /not allowed/], ['http://192.168.1.1/', /not allowed/],
    ['http://0.0.0.0:3000/', /not allowed/], ['http://localhost.evil.com/', /not allowed/], ['http://127.0.0.1.nip.io/', /not allowed/], ['http://evil-localhost/', /not allowed/],
    ['http://127.0.0.1@evil.com/', /login/], ['http://user:pw@127.0.0.1/', /login/], ['http://evil.com\\@127.0.0.1/', /not allowed/], ['wss://example.com/s', /not allowed/],
    ['http://[::ffff:8.8.8.8]/', /not allowed/], ['http://[2001:db8::1]/', /not allowed/],
    ['file:///etc/passwd', /outside the project/], ['file://' + path.join(outside, 'secret.txt'), /outside the project/], ['file://' + path.join(root, 'link-out', 'secret.txt'), /outside the project/],
    ['file://' + path.join(root, '..', 'etc', 'passwd'), /outside the project/], ['file://host/share/x', /host/],
    ['javascript:alert(1)', /not allowed/], ['ftp://127.0.0.1/', /not allowed/], ['chrome://settings', /not allowed/], ['view-source:http://127.0.0.1/', /not allowed/],
    ['about:srcdoc', /only about:blank/], ['', /not a URL/], ['not a url', /not a URL/],
  ]) no(u, re);
});

test('extra hosts are opt-in and exact', () => {
  const q = makePolicy({ root, allowHosts: ['docs.example.com', '*.cdn.example.net'] });
  assert.equal(q.check('https://docs.example.com/x').ok, true);
  assert.equal(q.check('https://a.cdn.example.net/x').ok, true);
  assert.equal(q.check('https://cdn.example.net/x').ok, false, 'a wildcard does not match its apex');
  assert.equal(q.check('https://evil-docs.example.com.attacker.io/').ok, false);
  assert.equal(q.check('https://docs.example.com.evil.io/').ok, false);
  assert.equal(makePolicy({ root, allowHosts: ['*'] }).check('https://anything.test/').ok, true, '* is the explicit allow-all');
});

test('screenshots may only be saved inside the media folders', () => {
  const good = p.savePath('docs/backlog/reports/BL-1/home-360.png');
  assert.equal(good.ok, true);
  assert.equal(good.full, path.join(root, 'docs/backlog/reports/BL-1/home-360.png'));
  assert.equal(p.savePath('parity/shots/legacy/a@360.jpg').ok, true);
  for (const [s, re] of [
    ['/etc/cron.d/x.png', /inside the project/], ['../x.png', /leaves the project/], ['docs/backlog/reports/../../../../x.png', /leaves the project/], ['docs/backlog/reports/../../../x.png', /one of/], ['docs/backlog/reports/a.txt', /\.png/],
    ['docs/backlog/reports/a.svg', /\.png/], ['frontend/src/logo.png', /one of/], ['docs/backlog/reportsx/a.png', /one of/], ['docs/backlog/reports/.git/a.png', /hidden/],
    ['docs/backlog/reports/node_modules/a.png', /hidden/], ['.kiro/settings/a.png', /hidden/], ['', /empty/], ['docs/backlog/reports/a\0.png', /inside the project/],
  ]) { const r = p.savePath(s); assert.equal(r.ok, false, s); assert.match(r.reason, re, s); }
  // a symlink inside an allowed folder that points out of the project
  fs.mkdirSync(path.join(root, 'parity', 'shots'), { recursive: true });
  fs.symlinkSync(outside, path.join(root, 'parity', 'shots', 'escape'));
  const r = p.savePath('parity/shots/escape/a.png');
  assert.equal(r.ok, false);
  assert.match(r.reason, /outside the project/);
  assert.equal(makePolicy({ root, saveDirs: [] }).savePath('docs/a.png').ok, false);
});

test('the network settings mirror the host rule', () => {
  const a = makePolicy({ root }).networkArgs();
  assert.ok(a.includes('--proxy-server=http://127.0.0.1:9'), 'everything goes to a proxy that is not there');
  const bypass = a.find((x) => x.startsWith('--proxy-bypass-list=')).split('=')[1].split(';');
  assert.equal(bypass[0], '<-loopback>', 'link-local addresses must not bypass the proxy');
  for (const h of ['localhost', '*.localhost', '127.0.0.0/8', '[::1]']) assert.ok(bypass.includes(h), h);
  assert.ok(a.some((x) => x.includes('webrtc')), 'no UDP around the proxy');
  const b = makePolicy({ root, allowHosts: ['Docs.Example.com', '*.cdn.example.net'] }).networkArgs().find((x) => x.startsWith('--proxy-bypass-list=')).split('=')[1].split(';');
  assert.ok(b.includes('docs.example.com') && b.includes('*.cdn.example.net'));
  assert.deepEqual(makePolicy({ root, allowHosts: ['*'] }).networkArgs(), [], '* is the explicit allow-all');
});
