#!/usr/bin/env node
// Traceability gate: legacy inventory -> requirements -> target code and tests -> parity cases that passed.
//   node tools/parity/coverage.mjs [--require planned|built|verified] [--only REQ-001,REQ-002]
// --only limits the status and parity-result checks to those requirements (one slice). Structure is always checked.
// Files: docs/migration/inventory.json, docs/migration/matrix.json, parity/manifest.json, parity/api-cases.json,
//        parity/report/last.json (written by compare.mjs and api.mjs).
import fs from 'node:fs';
import { args, p, readJson, writeJson, ROOT } from './lib/common.mjs';

const a = args();
const need = a.require || 'planned';
const onlyReqs = a.only ? String(a.only).split(',') : null;
const order = { planned: 0, built: 1, verified: 2 };
if (!(need in order)) { console.error('--require planned|built|verified'); process.exit(2); }
const errors = [];
const warns = [];
const err = (m) => errors.push(m);
const warn = (m) => warns.push(m);

const inv = readJson(p('docs', 'migration', 'inventory.json'), null);
const mat = readJson(p('docs', 'migration', 'matrix.json'), null);
if (!inv) err('docs/migration/inventory.json is missing');
if (!mat) err('docs/migration/matrix.json is missing');
if (!inv || !mat) finish();

const manifest = readJson(p('parity', 'manifest.json'), { screens: [] });
const api = readJson(p('parity', 'api-cases.json'), { cases: [] });
const last = readJson(p('parity', 'report', 'last.json'), {});
const cases = new Map();
for (const s of manifest.screens) cases.set(s.id, { kind: 'ui', req: s.req || [], inventory: s.inventory || [], pass: last.ui?.cases?.[s.id] });
for (const c of api.cases) cases.set(c.id, { kind: 'api', req: c.req || [], inventory: c.inventory || [], pass: last.api?.cases?.[c.id] });

const items = inv.items || [];
const ids = new Set();
for (const it of items) {
  if (!it.id || !it.kind) err(`inventory item without id or kind: ${JSON.stringify(it).slice(0, 80)}`);
  if (ids.has(it.id)) err(`inventory id ${it.id} is listed twice`);
  ids.add(it.id);
  if (it.scope === 'out' && !it.reason) err(`inventory ${it.id} is out of scope without a reason`);
  if (!['in', 'out'].includes(it.scope || 'in')) err(`inventory ${it.id}: scope must be in or out`);
  for (const ev of it.evidence || []) if (!fs.existsSync(p(ev.replace(/:\d+(-\d+)?$/, '')))) err(`inventory ${it.id}: evidence ${ev} does not exist`);
  if (!(it.evidence || []).length && (it.scope || 'in') === 'in') warn(`inventory ${it.id} has no evidence`);
}

const reqs = mat.requirements || [];
for (const o of onlyReqs || []) if (!reqs.some((r) => r.req === o)) err(`--only ${o}: no such requirement`);
const reqIds = new Set();
const covered = new Set();
const CLASSES = ['preserve', 'quirk', 'defect-preserve', 'defect-fix', 'obsolete'];
const counts = { planned: 0, built: 0, verified: 0 };
const intentional = [];
for (const r of reqs) {
  const tag = `${r.req || '(no id)'}`;
  if (!/^REQ-\d+$/.test(r.req || '')) err(`requirement id "${r.req}" must look like REQ-001`);
  if (reqIds.has(r.req)) err(`${tag} is listed twice`);
  reqIds.add(r.req);
  if (!CLASSES.includes(r.class)) err(`${tag}: class must be one of ${CLASSES.join(', ')}`);
  if (!(r.status in order)) err(`${tag}: status must be planned, built or verified`);
  else counts[r.status]++;
  if (!(r.legacyEvidence || []).length) err(`${tag} has no legacy evidence (file:line or screenshot id)`);
  for (const ev of r.legacyEvidence || []) if (/^(legacy|docs|parity)\//.test(ev) && !fs.existsSync(p(ev.replace(/:\d+(-\d+)?$/, '')))) err(`${tag}: evidence ${ev} does not exist`);
  for (const i of r.inventory || []) { if (!ids.has(i)) err(`${tag}: inventory id ${i} is not in inventory.json`); covered.add(i); }
  if (!(r.inventory || []).length) warn(`${tag} is not linked to any inventory item`);
  if (['defect-fix', 'obsolete'].includes(r.class)) {
    intentional.push(tag);
    if (!r.decision || !fs.existsSync(p(r.decision))) err(`${tag}: class ${r.class} changes legacy behaviour and needs "decision" pointing to an existing docs/decisions/ file`);
  }
  if (order[r.status] >= order.built) {
    if (r.class !== 'obsolete') {
      for (const f of [...(r.target || []), ...(r.tests || [])]) if (!fs.existsSync(p(f))) err(`${tag}: ${f} does not exist`);
      if (!(r.target || []).length) err(`${tag} is ${r.status} but lists no target files`);
      if (!(r.tests || []).length) err(`${tag} is ${r.status} but lists no tests`);
    }
  }
  for (const c of r.parity || []) if (!cases.has(c)) err(`${tag}: parity case ${c} is not in parity/manifest.json or parity/api-cases.json`);
  const scoped = !onlyReqs || onlyReqs.includes(r.req);
  if (r.status === 'verified' && r.class !== 'obsolete') {
    if (!(r.parity || []).length) err(`${tag} is verified without parity cases`);
    for (const c of r.parity || []) if (scoped && cases.has(c) && cases.get(c).pass !== true) err(`${tag} is verified but parity case ${c} has not passed in the last run`);
  }
  if (scoped && order[r.status] < order[need] && r.class !== 'obsolete') err(`${tag} is ${r.status}, required ${need}`);
}
if (!onlyReqs) for (const it of items) if ((it.scope || 'in') === 'in' && !covered.has(it.id)) err(`inventory ${it.id} (${it.name || it.kind}) has no requirement`);
for (const [id, c] of cases) for (const q of c.req) if (!reqIds.has(q)) err(`parity case ${id} refers to unknown ${q}`);
for (const s of manifest.screens) if (!(s.req || []).length) warn(`screen ${s.id} has no req`);

function finish() {
  const out = { required: need, inventory: items.length, requirements: reqs.length, counts, intentionalDifferences: intentional, errors, warnings: warns };
  writeJson(p('parity', 'report', 'coverage.json'), out);
  for (const e of errors) console.log(`ERROR ${e}`);
  for (const w of warns.slice(0, 20)) console.log(`WARN  ${w}`);
  if (items.length) console.log(`coverage: ${items.length} legacy item(s), ${reqs.length} requirement(s): ${counts.verified} verified, ${counts.built} built, ${counts.planned} planned; ${intentional.length} intentional difference(s); ${errors.length} error(s)`);
  process.exit(errors.length ? 1 : 0);
}
finish();
