import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TOOLS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'parity-'));
const state = { targetHeading: 'Welcome', targetColor: '#123456', apiName: 'Widget' };

const page = (heading, color) => `<!doctype html><html lang="en"><head><title>Shop</title><style>body{font-family:Arial;margin:20px}h1{color:${color}}</style></head><body><h1>${heading}</h1><p>Today is <span class="now">${new Date().toISOString()}</span></p><button>Buy</button></body></html>`;
const servers = {};
function serve(name, handler) {
  return new Promise((resolve) => { servers[name] = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${servers[name].address().port}`)); });
}
let urls;
before(async () => {
  urls = {
    legacy: await serve('legacy', (req, res) => {
      if (req.url.startsWith('/api/items')) { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ items: [{ id: 1, name: 'Widget', price: 9.99, createdAt: 'a' + Math.random() }] })); }
      res.setHeader('content-type', 'text/html'); res.end(page('Welcome', '#123456'));
    }),
    target: await serve('target', (req, res) => {
      if (req.url.startsWith('/api/items')) { res.setHeader('content-type', 'application/json; charset=utf-8'); return res.end(JSON.stringify({ items: [{ id: 1, name: state.apiName, price: 9.991, createdAt: 'b' + Math.random() }] })); }
      res.setHeader('content-type', 'text/html'); res.end(page(state.targetHeading, state.targetColor));
    }),
  };
  fs.mkdirSync(path.join(root, 'parity'), { recursive: true });
  fs.writeFileSync(path.join(root, 'parity', 'manifest.json'), JSON.stringify({
    legacy: { base: urls.legacy }, target: { base: urls.target }, viewports: [360, 1280],
    defaults: { maxDiffPercent: 0.3 },
    screens: [{ id: 'home', path: '/', req: ['REQ-001'], mask: ['.now'], inventory: ['screen:/'] }],
  }));
  fs.writeFileSync(path.join(root, 'parity', 'api-cases.json'), JSON.stringify({
    legacy: urls.legacy, target: urls.target, ignore: ['$..createdAt'], tolerance: { '$.items[*].price': 0.01 },
    cases: [{ id: 'api-items', req: ['REQ-002'], path: '/api/items', inventory: ['endpoint:GET /api/items'] }],
  }));
});
after(() => { for (const s of Object.values(servers)) s.close(); fs.rmSync(root, { recursive: true, force: true }); });

// Async on purpose: the fake legacy and target servers live in this process and must keep answering while a tool runs.
const run = (script, ...a) => new Promise((resolve) => {
  const c = spawn('node', [path.join(TOOLS, script), ...a], { cwd: root, env: { ...process.env, PARITY_ROOT: root } });
  let stdout = '';
  let stderr = '';
  c.stdout.on('data', (d) => { stdout += d; });
  c.stderr.on('data', (d) => { stderr += d; });
  c.on('close', (status) => resolve({ status, stdout, stderr }));
});

test('identical pages pass, a changed heading and colour fail with evidence', async () => {
  assert.equal((await run('capture.mjs', '--side', 'legacy')).status, 0);
  assert.equal((await run('capture.mjs', '--side', 'target')).status, 0);
  const ok = await run('compare.mjs');
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /2\/2 views match/);
  state.targetHeading = 'Welcome back';
  state.targetColor = '#ff0000';
  assert.equal((await run('capture.mjs', '--side', 'target')).status, 0);
  const bad = await run('compare.mjs');
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /visible text differs/);
  assert.match(bad.stdout, /pixels differ/);
  const rep = JSON.parse(fs.readFileSync(path.join(root, 'parity', 'report', 'ui.json'), 'utf8'));
  const withDiff = rep.results.find((r) => r.diffImage);
  assert.ok(withDiff && fs.existsSync(path.join(root, withDiff.diffImage)));
  assert.ok(rep.results.every((r) => r.tokenDiff.length > 0));
  const last = JSON.parse(fs.readFileSync(path.join(root, 'parity', 'report', 'last.json'), 'utf8'));
  assert.equal(last.ui.cases.home, false);
  state.targetHeading = 'Welcome';
  state.targetColor = '#123456';
  await run('capture.mjs', '--side', 'target');
  assert.equal((await run('compare.mjs')).status, 0);
});

test('capture without a legacy capture fails the compare', async () => {
  fs.rmSync(path.join(root, 'parity', 'shots', 'legacy'), { recursive: true });
  const r = await run('compare.mjs');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /no legacy capture/);
  await run('capture.mjs', '--side', 'legacy');
});

test('api: dynamic fields and price tolerance are ignored, a changed name fails, golden mode works', async () => {
  const ok = await run('api.mjs', '--mode', 'live');
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.equal((await run('api.mjs', '--mode', 'record')).status, 0);
  assert.ok(fs.existsSync(path.join(root, 'parity', 'golden', 'api-items.json')));
  state.apiName = 'Gadget';
  const bad = await run('api.mjs', '--mode', 'live');
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /\$\.items\[0\]\.name/);
  assert.equal((await run('api.mjs', '--mode', 'golden')).status, 1);
  state.apiName = 'Widget';
  assert.equal((await run('api.mjs', '--mode', 'golden')).status, 0);
});

test('coverage: every legacy item needs a requirement, verified needs a passing parity case', async () => {
  fs.mkdirSync(path.join(root, 'docs', 'migration'), { recursive: true });
  fs.mkdirSync(path.join(root, 'docs', 'decisions'), { recursive: true });
  fs.mkdirSync(path.join(root, 'legacy'), { recursive: true });
  fs.mkdirSync(path.join(root, 'target'), { recursive: true });
  fs.writeFileSync(path.join(root, 'legacy', 'index.php'), '<?php echo 1;');
  fs.writeFileSync(path.join(root, 'target', 'home.ts'), '');
  fs.writeFileSync(path.join(root, 'target', 'home.test.ts'), '');
  const inv = { items: [
    { id: 'screen:/', kind: 'screen', name: 'Home', evidence: ['legacy/index.php:1'] },
    { id: 'endpoint:GET /api/items', kind: 'endpoint', name: 'Items', evidence: ['legacy/index.php:1'] },
    { id: 'job:cron', kind: 'job', name: 'Old cron', evidence: ['legacy/index.php:1'], scope: 'out', reason: 'unused since 2019' },
  ] };
  fs.writeFileSync(path.join(root, 'docs', 'migration', 'inventory.json'), JSON.stringify(inv));
  const req = (o) => ({ req: 'REQ-001', title: 'Home', class: 'preserve', inventory: ['screen:/'], legacyEvidence: ['legacy/index.php:1'], target: ['target/home.ts'], tests: ['target/home.test.ts'], parity: ['home'], status: 'verified', ...o });
  const write = (reqs) => fs.writeFileSync(path.join(root, 'docs', 'migration', 'matrix.json'), JSON.stringify({ requirements: reqs }));
  const cmp = await run('compare.mjs');
  assert.equal(cmp.status, 0, cmp.stdout + cmp.stderr);
  await run('api.mjs', '--mode', 'live');
  write([req({}), req({ req: 'REQ-002', title: 'Items', inventory: ['endpoint:GET /api/items'], parity: ['api-items'] })]);
  const ok = await run('coverage.mjs', '--require', 'verified');
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  write([req({})]);
  const missing = await run('coverage.mjs');
  assert.equal(missing.status, 1);
  assert.match(missing.stdout, /endpoint:GET \/api\/items.*no requirement/);
  write([req({}), req({ req: 'REQ-002', inventory: ['endpoint:GET /api/items'], parity: ['api-items'], class: 'defect-fix' })]);
  assert.match((await run('coverage.mjs')).stdout, /needs "decision"/);
  write([req({}), req({ req: 'REQ-002', inventory: ['endpoint:GET /api/items'], parity: ['nope'] })]);
  assert.match((await run('coverage.mjs')).stdout, /parity case nope is not in/);
  state.apiName = 'Gadget';
  await run('api.mjs', '--mode', 'live');
  write([req({}), req({ req: 'REQ-002', inventory: ['endpoint:GET /api/items'], parity: ['api-items'] })]);
  assert.match((await run('coverage.mjs')).stdout, /verified but parity case api-items has not passed/);
  state.apiName = 'Widget';
  await run('api.mjs', '--mode', 'live');
  write([req({ status: 'planned', target: [], tests: [], parity: [] }), req({ req: 'REQ-002', inventory: ['endpoint:GET /api/items'], parity: ['api-items'] })]);
  assert.equal((await run('coverage.mjs')).status, 0);
  assert.match((await run('coverage.mjs', '--require', 'verified')).stdout, /REQ-001 is planned, required verified/);
  const scoped = await run('coverage.mjs', '--require', 'verified', '--only', 'REQ-002');
  assert.equal(scoped.status, 0, scoped.stdout);
  assert.match((await run('coverage.mjs', '--only', 'REQ-099')).stdout, /no such requirement/);
});

test('survey lists env variable names and never their values', async () => {
  fs.writeFileSync(path.join(root, 'legacy', '.env'), 'DB_PASSWORD=super-secret-value\nAPI_KEY=abc123\n');
  fs.writeFileSync(path.join(root, 'legacy', 'composer.json'), '{}');
  const r = await run('survey.mjs');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /DB_PASSWORD, API_KEY/);
  assert.doesNotMatch(r.stdout, /super-secret-value|abc123/);
  assert.match(r.stdout, /composer\.json/);
});
