// node --test presets/software-engineering-fde/test/*.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS = path.join(HERE, '..', 'overlay', 'scripts');
const HIVE = path.resolve(HERE, '..', '..', '..');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fde-'));
let base;
let srv;
const seen = [];

before(async () => {
  srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, body });
      res.setHeader('content-type', 'application/json');
      if (req.url === '/v1/health') return res.end('{"status":"ok"}');
      if (req.method === 'POST' && req.url === '/v1/things') {
        if (req.headers.authorization !== 'Bearer tok-very-secret-1') { res.statusCode = 401; return res.end('{"error":"unauthorized"}'); }
        res.statusCode = 201; return res.end(JSON.stringify({ id: 'th_9', name: JSON.parse(body).name, password: 'hunter2-hidden', token: 'tok-very-secret-1' }));
      }
      if (req.url === '/v1/things/th_9') return res.end('{"id":"th_9","items":[{"n":1},{"n":2}]}');
      res.statusCode = 404; res.end('{"error":"not found"}');
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  fs.mkdirSync(path.join(root, 'docs', 'verification'), { recursive: true });
});
after(() => { srv.close(); fs.rmSync(root, { recursive: true, force: true }); });

const run = (script, args, env = {}) => new Promise((resolve) => {
  const c = spawn('node', [path.join(SCRIPTS, script), ...args], { cwd: root, env: { ...process.env, LIVE_ROOT: root, INTEGRATION_ROOT: root, ...env } });
  let out = '';
  c.stdout.on('data', (d) => { out += d; });
  c.stderr.on('data', (d) => { out += d; });
  c.on('close', (status) => resolve({ status, out }));
});
const cases = (item, list) => fs.writeFileSync(path.join(root, 'docs', 'verification', `${item}.json`), JSON.stringify({ item, cases: list }));
const report = (item) => fs.readFileSync(path.join(root, 'docs', 'backlog', 'reports', `${item}-live.md`), 'utf8');

test('live-verify: chains saved ids, checks status, json, has and contains, and never writes a secret', async () => {
  cases('BL-001', [
    { id: 'create', req: 'REQ-001', ac: 'AC1', method: 'POST', path: '/v1/things', headers: { Authorization: 'Bearer $LIVE_TOKEN' }, body: { name: 'Widget' },
      expect: { status: 201, json: { '$.name': 'Widget' }, has: ['$.id'] }, save: { thingId: '$.id' } },
    { id: 'read', req: 'REQ-001', ac: 'AC2', path: '/v1/things/{{thingId}}', expect: { status: 200, json: { '$.id': '{{thingId}}', '$.items[1].n': 2 } } },
    { id: 'anon', req: 'REQ-001', ac: 'AC3', method: 'POST', path: '/v1/things', body: { name: 'x' }, expect: { status: 401, contains: 'unauthorized' } },
  ]);
  const r = await run('live-verify.mjs', ['BL-001', '--base', base], { LIVE_TOKEN: 'tok-very-secret-1' });
  assert.equal(r.status, 0, r.out);
  assert.equal(seen.find((s) => s.url === '/v1/things/th_9').method, 'GET');
  const md = report('BL-001');
  const json = fs.readFileSync(path.join(root, 'docs', 'backlog', 'reports', 'BL-001-live.json'), 'utf8');
  for (const leak of ['tok-very-secret-1', 'hunter2-hidden']) {
    assert.ok(!md.includes(leak) && !json.includes(leak), `${leak} leaked`);
  }
  assert.match(md, /3 of 3 cases passed/);
  assert.match(md, /Reproduce: `curl -i -X POST/);
});

test('live-verify: a wrong answer fails the run and the report says why', async () => {
  cases('BL-002', [{ id: 'bad', path: '/v1/health', expect: { status: 201, json: { '$.status': 'down' } } }]);
  const r = await run('live-verify.mjs', ['BL-002', '--base', base]);
  assert.equal(r.status, 1);
  assert.match(report('BL-002'), /status 200, expected 201; \$\.status is "ok", expected "down"/);
});

test('live-verify: no cases, a missing case file, a missing env var and a dead server all fail', async () => {
  cases('BL-003', []);
  assert.equal((await run('live-verify.mjs', ['BL-003', '--base', base])).status, 1);
  assert.equal((await run('live-verify.mjs', ['BL-404', '--base', base])).status, 2);
  cases('BL-004', [{ id: 'x', path: '/v1/health', headers: { Authorization: 'Bearer $NOT_SET_ANYWHERE' }, expect: { status: 200 } }]);
  const env = await run('live-verify.mjs', ['BL-004', '--base', base]);
  assert.equal(env.status, 1);
  assert.match(env.out, /NOT_SET_ANYWHERE is not set/);
  cases('BL-005', [{ id: 'x', path: '/v1/health', expect: { status: 200 } }]);
  assert.equal((await run('live-verify.mjs', ['BL-005', '--base', 'http://127.0.0.1:1'])).status, 1);
});

test('live-verify: builds and starts the real template backend, then stops it', { skip: !spawnSync('go', ['version']).stdout?.length }, async () => {
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'fde-proj-'));
  fs.cpSync(path.join(HIVE, 'backend'), path.join(proj, 'backend'), { recursive: true });
  fs.mkdirSync(path.join(proj, 'docs', 'verification'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'docs', 'verification', 'BL-010.json'), JSON.stringify({ item: 'BL-010', cases: [
    { id: 'health', path: '/v1/health', expect: { status: 200 } }, { id: 'unknown', path: '/v1/unknown', expect: { status: 404 } }] }));
  const r = await run('live-verify.mjs', ['BL-010'], { LIVE_ROOT: proj });
  assert.equal(r.status, 0, r.out);
  const left = spawnSync('sh', ['-c', "ps -eo args | grep -c '^/tmp/live-verify-.*/api$' || true"], { encoding: 'utf8' }).stdout.trim();
  assert.equal(left, '0', 'a server was left running');
  fs.rmSync(proj, { recursive: true, force: true });
});

test('integration-check: a complete card passes, gaps and placeholders fail', async () => {
  const dir = path.join(root, 'docs', 'integrations');
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(SCRIPTS, '..', 'docs', 'integrations', '_template.md'), path.join(dir, '_template.md'));
  assert.equal((await run('integration-check.mjs', [])).status, 0, 'no cards is fine');
  const good = ['# Integration: Pay', '## Contract', '- Documentation: https://docs.pay.test/api, read 2026-12-01', '## Limits', '100 req/min, bucket 80', '## Idempotency', 'Idempotency-Key header',
    '## Circuit breaker', 'Open after 5', '## Audit', 'audit_payments table', '## Fake for tests', 'PAY_FAKE=1'].join('\n');
  fs.writeFileSync(path.join(dir, 'pay.md'), good);
  assert.equal((await run('integration-check.mjs', [])).status, 0);
  fs.writeFileSync(path.join(dir, 'mail.md'), fs.readFileSync(path.join(dir, '_template.md'), 'utf8'));
  const bad = await run('integration-check.mjs', []);
  assert.equal(bad.status, 1);
  assert.match(bad.out, /mail\.md: template placeholder/);
  fs.writeFileSync(path.join(dir, 'mail.md'), good.replace('## Audit\naudit_payments table\n', '').replace('100 req/min', 'TBD-critical'));
  const gap = await run('integration-check.mjs', []);
  assert.match(gap.out, /section "Audit" is missing/);
  assert.match(gap.out, /TBD-critical/);
});

test('recon-survey: lists env names and outside hosts, never env values', async () => {
  const d = path.join(root, 'legacy-app');
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, '.env'), 'STRIPE_KEY=sk_test_never_print_me\nDB_PASSWORD=also-hidden\n');
  fs.writeFileSync(path.join(d, 'client.go'), 'const base = "https://api.stripe.com/v1"\n');
  fs.writeFileSync(path.join(d, 'go.mod'), 'module x\n');
  const r = await run('recon-survey.mjs', [d]);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /STRIPE_KEY, DB_PASSWORD/);
  assert.match(r.out, /api\.stripe\.com/);
  assert.match(r.out, /go\.mod/);
  assert.doesNotMatch(r.out, /never_print_me|also-hidden/);
});
