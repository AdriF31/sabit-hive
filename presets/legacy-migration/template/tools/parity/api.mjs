#!/usr/bin/env node
// Replay parity/api-cases.json and compare responses.
//   node tools/parity/api.mjs --mode live   --legacy URL --target URL   both servers are running
//   node tools/parity/api.mjs --mode record --legacy URL                store legacy answers in parity/golden/
//   node tools/parity/api.mjs --mode golden --target URL                compare target with the stored answers
// Cases run in file order. Mutating cases need test data. "save" keeps a value for {{name}} in later cases.
import fs from 'node:fs';
import { args, p, readJson, writeJson, subst, slug, scrub, pick, deepDiff, mergeReport } from './lib/common.mjs';

const a = args();
const mode = a.mode || 'live';
const spec = readJson(p('parity', 'api-cases.json'));
const bases = { legacy: (a.legacy || spec.legacy || '').replace(/\/$/, ''), target: (a.target || spec.target || '').replace(/\/$/, '') };
const only = a.only ? String(a.only).split(',') : null;
const goldenDir = p('parity', 'golden');
const need = mode === 'live' ? ['legacy', 'target'] : mode === 'record' ? ['legacy'] : ['target'];
for (const s of need) if (!bases[s]) { console.error(`no ${s} URL: pass --${s} or set "${s}" in parity/api-cases.json`); process.exit(2); }

const fill = (v, vars) => (typeof v === 'string' ? v.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in vars ? vars[k] : m)) : v);
const fillDeep = (o, vars) => JSON.parse(JSON.stringify(o ?? null), (k, v) => fill(v, vars));

async function call(side, c, vars) {
  const auth = c.auth ? spec.auth?.[c.auth]?.headers || {} : {};
  const headers = Object.fromEntries(Object.entries({ ...auth, ...(c.headers || {}) }).map(([k, v]) => [k, subst(fill(v, vars))]));
  let body;
  if (c.body !== undefined && c.body !== null) {
    body = typeof c.body === 'string' ? fill(c.body, vars) : JSON.stringify(fillDeep(c.body, vars));
    if (typeof c.body !== 'string' && !Object.keys(headers).some((h) => h.toLowerCase() === 'content-type')) headers['content-type'] = 'application/json';
  }
  const res = await fetch(bases[side] + fill(c.path, vars), { method: c.method || 'GET', headers, body, redirect: 'manual' });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  const keep = {};
  for (const h of c.compareHeaders || ['content-type']) keep[h] = (res.headers.get(h) || '').split(';')[0].trim();
  return { status: res.status, headers: keep, json, text: json === undefined ? text.trim() : undefined };
}

const state = { legacy: {}, target: {} };
const results = [];
for (const c of spec.cases) {
  if (only && !only.includes(c.id)) continue;
  const r = { id: c.id, req: c.req || [], problems: [] };
  results.push(r);
  try {
    const got = {};
    for (const side of need) {
      got[side] = await call(side, c, state[side]);
      for (const [name, path] of Object.entries(c.save || {})) state[side][name] = String(pick(got[side].json, path));
    }
    const ignore = [...(spec.ignore || []), ...(c.ignore || [])];
    const norm = (x) => (x.json !== undefined ? { ...x, json: scrub(x.json, ignore) } : x);
    let exp;
    if (mode === 'record') {
      writeJson(`${goldenDir}/${slug(c.id)}.json`, norm(got.legacy));
      r.recorded = true;
      continue;
    }
    exp = mode === 'live' ? norm(got.legacy) : readJson(`${goldenDir}/${slug(c.id)}.json`);
    const act = norm(got.target);
    if (c.expectStatus && act.status !== c.expectStatus) r.problems.push(`status ${act.status}, case expects ${c.expectStatus}`);
    if (exp.status !== act.status) r.problems.push(`status legacy ${exp.status}, target ${act.status}`);
    for (const h of Object.keys(exp.headers || {})) if (exp.headers[h] !== act.headers[h]) r.problems.push(`header ${h}: "${exp.headers[h]}" vs "${act.headers[h]}"`);
    if (!c.ignoreBody) {
      if (exp.json !== undefined && act.json !== undefined) {
        const dd = deepDiff(c.sortArrays ? sorted(exp.json) : exp.json, c.sortArrays ? sorted(act.json) : act.json, { ...(spec.tolerance || {}), ...(c.tolerance || {}) });
        for (const x of dd.slice(0, 10)) r.problems.push(`body ${x.path}: ${JSON.stringify(x.legacy)} vs ${JSON.stringify(x.target)}`);
        if (dd.length > 10) r.problems.push(`... ${dd.length - 10} more body differences`);
      } else if (exp.text !== act.text || (exp.json === undefined) !== (act.json === undefined)) r.problems.push('body differs (text or JSON mismatch)');
    }
  } catch (e) {
    r.problems.push(`request failed: ${e.message}`);
  }
  r.pass = r.problems.length === 0;
}
function sorted(v) {
  if (Array.isArray(v)) return v.map(sorted).sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y)));
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])]));
  return v;
}
if (mode === 'record') {
  console.log(`recorded ${results.length} legacy answer(s) -> parity/golden/`);
  process.exit(results.some((r) => r.problems.length) ? 1 : 0);
}
if (!results.length) { console.error('no API cases in parity/api-cases.json: nothing is protected'); process.exit(1); }
const failed = results.filter((r) => !r.pass);
const summary = { mode, total: results.length, passed: results.length - failed.length, failed: failed.length };
writeJson(p('parity', 'report', 'api.json'), { summary, results });
mergeReport('api', { ...summary, cases: Object.fromEntries(results.map((r) => [r.id, r.pass])) });
for (const r of failed) console.log(`FAIL ${r.id}: ${r.problems.join('; ')}`);
console.log(`api parity (${mode}): ${summary.passed}/${summary.total} cases match -> parity/report/api.json`);
process.exit(failed.length ? 1 : 0);
