#!/usr/bin/env node
// Live verification: build the backend, start it on a free port, run docs/verification/<ITEM>.json against it,
// record every request and the real response, stop it. Always ends on its own (LIVE_TIMEOUT_S, default 300).
//   node scripts/live-verify.mjs BL-007 [--base http://127.0.0.1:8080]   (--base: use a server that is already running)
// Exit 0 only when at least one case ran and every expectation held.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const ROOT = process.env.LIVE_ROOT ? path.resolve(process.env.LIVE_ROOT) : process.cwd();
const argv = process.argv.slice(2);
const item = argv.find((a) => !a.startsWith('--'));
const baseArg = argv.includes('--base') ? argv[argv.indexOf('--base') + 1] : null;
if (!item || !/^BL-\d+$/.test(item)) { console.error('usage: node scripts/live-verify.mjs BL-### [--base URL]'); process.exit(2); }
const casesFile = path.join(ROOT, 'docs', 'verification', `${item}.json`);
if (!fs.existsSync(casesFile)) { console.error(`${path.relative(ROOT, casesFile)} does not exist: write the cases first (see docs/verification/_example.json)`); process.exit(2); }
let spec;
try { spec = JSON.parse(fs.readFileSync(casesFile, 'utf8')); } catch (e) { console.error(`${path.relative(ROOT, casesFile)}: ${e.message}`); process.exit(2); }
const cases = spec.cases || [];
if (!cases.length) { console.error('no cases: nothing would be verified'); process.exit(1); }

const TIMEOUT_MS = Number(process.env.LIVE_TIMEOUT_S || 300) * 1000;
const deadline = Date.now() + TIMEOUT_MS;
let server = null;
let tmpDir = null;
const serverLog = [];
function cleanup() {
  if (server && server.exitCode === null) {
    try { process.kill(-server.pid, 'SIGTERM'); } catch { try { server.kill('SIGTERM'); } catch { /* gone */ } }
    const t = Date.now();
    while (server.exitCode === null && Date.now() - t < 3000) spawnSync('sleep', ['0.1']);
    if (server.exitCode === null) { try { process.kill(-server.pid, 'SIGKILL'); } catch { /* gone */ } }
  }
  if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
}
process.on('exit', cleanup);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(130));
const hard = setTimeout(() => { console.error(`live verification passed ${TIMEOUT_MS / 1000}s: stopped`); process.exit(1); }, TIMEOUT_MS);
hard.unref();

// ---------- secrets: values from the environment are replaced in everything written ----------
const SECRET_KEY = /(pass(word)?|secret|token|api[-_]?key|authorization|cookie|session|private|credential|signature)/i;
const secretValues = Object.entries(process.env).filter(([k, v]) => SECRET_KEY.test(k) && v && v.length >= 6).map(([, v]) => v);
function redactText(s) {
  let out = String(s);
  for (const v of secretValues) out = out.split(v).join('[redacted]');
  return out.replace(/(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/g, '$1 [redacted]');
}
function redactObj(v, key = '') {
  if (SECRET_KEY.test(key) && v !== null && typeof v !== 'object') return '[redacted]';
  if (Array.isArray(v)) return v.map((x) => redactObj(x));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, redactObj(x, k)]));
  return typeof v === 'string' ? redactText(v) : v;
}

// ---------- values ----------
const vars = {};
function subst(s) {
  if (typeof s !== 'string') return s;
  return s.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in vars ? vars[k] : m)).replace(/\$([A-Z][A-Z0-9_]*)/g, (m, k) => {
    if (process.env[k] === undefined) throw new Error(`environment variable ${k} is not set (put it in .env, never in the case file)`);
    return process.env[k];
  });
}
const deep = (o) => (o == null ? o : JSON.parse(JSON.stringify(o), (k, v) => (typeof v === 'string' ? subst(v) : v)));
function pick(obj, p) {
  let cur = obj;
  for (const part of p.replace(/^\$\.?/, '').split('.').filter(Boolean)) {
    const m = part.match(/^([^[\]]+)?((?:\[\d+\])*)$/);
    if (!m) return undefined;
    if (m[1] !== undefined) cur = cur == null ? undefined : cur[m[1]];
    for (const idx of (m[2].match(/\d+/g) || [])) cur = cur == null ? undefined : cur[Number(idx)];
  }
  return cur;
}

// ---------- server ----------
async function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }).on('error', reject);
  });
}
async function waitHealthy(base) {
  const until = Math.min(deadline, Date.now() + 60000);
  let last = '';
  while (Date.now() < until) {
    if (server && server.exitCode !== null) throw new Error(`the server exited with code ${server.exitCode}:\n${serverLog.join('').slice(-2000)}`);
    try {
      const r = await fetch(base + (spec.health || '/v1/health'), { signal: AbortSignal.timeout(2000) });
      if (r.ok) return;
      last = `HTTP ${r.status}`;
    } catch (e) { last = e.message; }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`no healthy answer from ${base}${spec.health || '/v1/health'} within 60s (${last}):\n${serverLog.join('').slice(-2000)}`);
}
async function startServer() {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'live-verify-'));
  const bin = path.join(tmpDir, 'api');
  const b = spawnSync('go', ['build', '-o', bin, './cmd/api'], { cwd: path.join(ROOT, 'backend'), encoding: 'utf8', timeout: Math.max(1000, deadline - Date.now()) });
  if (b.status !== 0) throw new Error(`go build failed:\n${(b.stderr || b.error || '').toString().slice(-3000)}`);
  const port = await freePort();
  server = spawn(bin, [], { cwd: path.join(ROOT, 'backend'), env: { ...process.env, PORT: String(port), APP_ENV: process.env.APP_ENV || 'dev' }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const s of [server.stdout, server.stderr]) s.on('data', (d) => { serverLog.push(redactText(d.toString())); if (serverLog.length > 400) serverLog.shift(); });
  const base = `http://127.0.0.1:${port}`;
  await waitHealthy(base);
  return base;
}

// ---------- cases ----------
async function run(base) {
  const results = [];
  for (const c of cases) {
    const r = { id: c.id, req: c.req || '', ac: c.ac || '', method: (c.method || 'GET').toUpperCase(), problems: [] };
    results.push(r);
    try {
      if (Date.now() > deadline) throw new Error('time limit reached before this case');
      const headers = Object.fromEntries(Object.entries({ ...(spec.headers || {}), ...(c.headers || {}) }).map(([k, v]) => [k, subst(String(v))]));
      let body;
      if (c.body !== undefined) {
        body = typeof c.body === 'string' ? subst(c.body) : JSON.stringify(deep(c.body));
        if (typeof c.body !== 'string' && !Object.keys(headers).some((h) => h.toLowerCase() === 'content-type')) headers['Content-Type'] = 'application/json';
      }
      const p = subst(c.path);
      r.path = p;
      r.request = { headers: redactObj(headers), body: body === undefined ? undefined : redactObj(tryJson(body) ?? body) };
      const t0 = Date.now();
      const res = await fetch(base + p, { method: r.method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(Math.min(30000, Math.max(1000, deadline - Date.now()))) });
      const text = await res.text();
      r.ms = Date.now() - t0;
      r.status = res.status;
      r.contentType = res.headers.get('content-type') || '';
      const json = tryJson(text);
      r.response = json !== undefined ? redactObj(json) : redactText(text.slice(0, 4000));
      const e = c.expect || {};
      if (e.status !== undefined && res.status !== e.status) r.problems.push(`status ${res.status}, expected ${e.status}`);
      for (const [jp, want] of Object.entries(e.json || {})) {
        const got = pick(json, jp);
        const w = typeof want === 'string' ? subst(want) : want;
        if (JSON.stringify(got) !== JSON.stringify(w) && String(got) !== String(w)) r.problems.push(`${jp} is ${JSON.stringify(got)}, expected ${JSON.stringify(w)}`);
      }
      for (const jp of e.has || []) if (pick(json, jp) === undefined) r.problems.push(`${jp} is missing`);
      if (e.contains && !text.includes(subst(e.contains))) r.problems.push(`body does not contain ${JSON.stringify(e.contains)}`);
      if (e.maxMs && r.ms > e.maxMs) r.problems.push(`took ${r.ms} ms, limit ${e.maxMs} ms`);
      for (const [name, jp] of Object.entries(c.save || {})) {
        const v = pick(json, jp);
        if (v === undefined) r.problems.push(`cannot save ${name}: ${jp} is missing`);
        else vars[name] = String(v);
      }
    } catch (err) {
      r.problems.push(err.message.split('\n')[0]);
    }
    r.pass = r.problems.length === 0;
    console.log(`${r.pass ? 'PASS' : 'FAIL'} ${r.id} ${r.method} ${r.path || c.path} -> ${r.status ?? '-'}${r.pass ? '' : ': ' + r.problems.join('; ')}`);
  }
  return results;
}
function tryJson(t) { try { return JSON.parse(t); } catch { return undefined; } }

function commit() {
  const r = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' });
  const d = spawnSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() + (d.stdout.trim() ? ' (with uncommitted changes)' : '') : 'unknown';
}

function write(base, results, fatal) {
  const dir = path.join(ROOT, 'docs', 'backlog', 'reports');
  fs.mkdirSync(dir, { recursive: true });
  const passed = results.filter((r) => r.pass).length;
  const summary = { item, at: new Date().toISOString(), commit: commit(), server: baseArg ? baseArg : 'started by live-verify', total: cases.length, ran: results.length, passed, failed: results.length - passed, fatal: fatal || null };
  fs.writeFileSync(path.join(dir, `${item}-live.json`), JSON.stringify({ summary, results }, null, 2) + '\n');
  const md = [`# Live verification: ${item}`, '', `Run ${summary.at}, commit ${summary.commit}. Server: ${summary.server}. Cases: \`docs/verification/${item}.json\`.`, '',
    fatal ? `**Stopped before the cases finished:** ${fatal}` : `**${passed} of ${cases.length} cases passed.**`, '',
    '| Case | REQ / AC | Request | Status | Result |', '|---|---|---|---|---|',
    ...results.map((r) => `| ${r.id} | ${r.req} ${r.ac} | \`${r.method} ${r.path || ''}\` | ${r.status ?? '-'} | ${r.pass ? 'PASS' : 'FAIL: ' + r.problems.join('; ').replace(/\|/g, '\\|')} |`), '',
    '## Requests and responses', '', 'Recorded from the running server. Values of secret-looking fields and environment secrets are replaced by `[redacted]`.', ''];
  for (const r of results) {
    md.push(`### ${r.id}`, '', '```http', `${r.method} ${r.path || ''}`, ...Object.entries(r.request?.headers || {}).map(([k, v]) => `${k}: ${v}`));
    if (r.request?.body !== undefined) md.push('', typeof r.request.body === 'string' ? r.request.body : JSON.stringify(r.request.body, null, 2));
    md.push('```', '', `Response \`${r.status ?? '-'}\`${r.contentType ? ` (${r.contentType.split(';')[0]})` : ''}${r.ms !== undefined ? `, ${r.ms} ms` : ''}:`, '', '```json',
      (typeof r.response === 'string' ? r.response : JSON.stringify(r.response, null, 2) || '').slice(0, 4000), '```', '');
    md.push(`Reproduce: \`curl -i -X ${r.method} "$BASE${r.path || ''}"${Object.keys(r.request?.headers || {}).map((k) => ` -H '${k}: ${k.toLowerCase() === 'authorization' ? '<from .env>' : r.request.headers[k]}'`).join('')}${r.request?.body !== undefined ? ` -d '${(typeof r.request.body === 'string' ? r.request.body : JSON.stringify(r.request.body)).replace(/'/g, "'\\''")}'` : ''}\``, '');
  }
  fs.writeFileSync(path.join(dir, `${item}-live.md`), redactText(md.join('\n')) + '\n');
  console.log(`${passed}/${cases.length} passed -> docs/backlog/reports/${item}-live.md`);
  return !fatal && passed === cases.length && results.length === cases.length;
}

let base = baseArg;
let results = [];
let fatal = null;
try {
  if (!base) base = await startServer();
  results = await run(base);
} catch (e) {
  fatal = redactText(e.message);
  console.error(fatal);
}
const ok = write(base, results, fatal);
process.exit(ok ? 0 : 1);
