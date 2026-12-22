#!/usr/bin/env node
// Compare parity/shots/legacy with parity/shots/target: pixels, visible text, style tokens, network calls.
//   node tools/parity/compare.mjs [--only id,id]
// A screen passes when pixel difference <= maxDiffPercent, heights match, and the visible text is identical.
// Style-token, accessibility and network differences are reported as warnings.
import fs from 'node:fs';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
import { args, p, readJson, writeJson, mergeReport, deepDiff } from './lib/common.mjs';

const a = args();
const manifest = readJson(p('parity', 'manifest.json'));
const only = a.only ? String(a.only).split(',') : null;
const d = { maxDiffPercent: 0.3, pixelThreshold: 0.1, sizeTolerancePx: 2, ...manifest.defaults };
const L = p('parity', 'shots', 'legacy');
const T = p('parity', 'shots', 'target');
const diffDir = p('parity', 'report', 'diff');
fs.mkdirSync(diffDir, { recursive: true });

const lines = (t) => String(t || '').split('\n').map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
function pad(png, w, h) {
  if (png.width === w && png.height === h) return png;
  const out = new PNG({ width: w, height: h });
  out.data.fill(255);
  PNG.bitblt(png, out, 0, 0, png.width, png.height, 0, 0);
  return out;
}

const results = [];
for (const screen of manifest.screens) {
  if (only && !only.includes(screen.id)) continue;
  const cfg = { ...d, ...screen };
  for (const f of fs.existsSync(L) ? fs.readdirSync(L).filter((n) => n.startsWith(`${screen.id.replace(/[^A-Za-z0-9._-]+/g, '_')}@`) && n.endsWith('.png')) : []) {
    const key = f.replace(/\.png$/, '');
    const r = { key, screen: screen.id, req: screen.req || [], problems: [], warnings: [] };
    results.push(r);
    if (!fs.existsSync(`${T}/${f}`)) { r.problems.push('no target capture'); continue; }
    const a1 = PNG.sync.read(fs.readFileSync(`${L}/${f}`));
    const b1 = PNG.sync.read(fs.readFileSync(`${T}/${f}`));
    const w = Math.max(a1.width, b1.width);
    const h = Math.max(a1.height, b1.height);
    r.size = { legacy: [a1.width, a1.height], target: [b1.width, b1.height] };
    if (a1.width !== b1.width || Math.abs(a1.height - b1.height) > cfg.sizeTolerancePx) r.problems.push(`page size differs: legacy ${a1.width}x${a1.height}, target ${b1.width}x${b1.height}`);
    const A = pad(a1, w, h);
    const B = pad(b1, w, h);
    const diff = new PNG({ width: w, height: h });
    const n = pixelmatch(A.data, B.data, diff.data, w, h, { threshold: cfg.pixelThreshold });
    r.diffPercent = Number(((n / (w * h)) * 100).toFixed(3));
    if (r.diffPercent > cfg.maxDiffPercent) {
      r.problems.push(`${r.diffPercent}% of pixels differ (limit ${cfg.maxDiffPercent}%)`);
      fs.writeFileSync(`${diffDir}/${key}.diff.png`, PNG.sync.write(diff));
      r.diffImage = `parity/report/diff/${key}.diff.png`;
    }
    const lj = readJson(`${L}/${key}.json`, null);
    const tj = readJson(`${T}/${key}.json`, null);
    if (lj && tj) {
      if (!cfg.ignoreText) {
        const la = lines(lj.text), tb = lines(tj.text);
        const removed = la.filter((x) => !tb.includes(x));
        const added = tb.filter((x) => !la.includes(x));
        if (removed.length || added.length) r.problems.push(`visible text differs: ${removed.length} line(s) only in legacy, ${added.length} only in target`);
        r.textDiff = { onlyInLegacy: removed.slice(0, 20), onlyInTarget: added.slice(0, 20) };
        if (!removed.length && !added.length && JSON.stringify(la) !== JSON.stringify(tb)) r.warnings.push('same text, different order');
      }
      if (lj.status !== tj.status) r.problems.push(`HTTP status ${lj.status} vs ${tj.status}`);
      if (lj.title !== tj.title) r.warnings.push(`title "${lj.title}" vs "${tj.title}"`);
      if (lj.lang !== tj.lang) r.warnings.push(`html lang "${lj.lang}" vs "${tj.lang}"`);
      const td = deepDiff(lj.tokens, tj.tokens);
      if (td.length) { r.warnings.push(`${td.length} style token(s) differ`); r.tokenDiff = td.slice(0, 20); }
      if (lj.a11y !== tj.a11y) r.warnings.push('accessibility tree differs');
      const rq = (x) => [...new Set(x.requests)].sort().join('\n');
      if (rq(lj) !== rq(tj)) r.warnings.push('network calls differ');
      if (tj.consoleErrors.length > lj.consoleErrors.length) r.warnings.push(`${tj.consoleErrors.length} console error(s) in target, ${lj.consoleErrors.length} in legacy`);
    }
    r.pass = r.problems.length === 0;
  }
}
const known = new Set(results.map((r) => r.screen));
for (const s of manifest.screens) if ((!only || only.includes(s.id)) && !known.has(s.id)) results.push({ key: s.id, screen: s.id, req: s.req || [], problems: ['no legacy capture: run capture --side legacy'], warnings: [], pass: false });
if (!results.length) { console.error('no screens in parity/manifest.json: nothing is protected'); process.exit(1); }
const failed = results.filter((r) => !r.pass);
const summary = { total: results.length, passed: results.length - failed.length, failed: failed.length };
writeJson(p('parity', 'report', 'ui.json'), { summary, results });
mergeReport('ui', { ...summary, cases: Object.fromEntries(manifest.screens.map((s) => [s.id, results.filter((r) => r.screen === s.id).length > 0 && results.filter((r) => r.screen === s.id).every((r) => r.pass)])) });
const md = ['# UI parity', '', `${summary.passed}/${summary.total} views match.`, '', '| View | Result | Diff % | Problems |', '|---|---|---|---|', ...results.map((r) => `| ${r.key} | ${r.pass ? 'PASS' : 'FAIL'} | ${r.diffPercent ?? ''} | ${[...r.problems, ...r.warnings.map((w) => `(warn) ${w}`)].join('; ')} |`)];
fs.writeFileSync(p('parity', 'report', 'ui.md'), md.join('\n') + '\n');
for (const r of failed) console.log(`FAIL ${r.key}: ${r.problems.join('; ')}`);
console.log(`ui parity: ${summary.passed}/${summary.total} views match -> parity/report/ui.md`);
process.exit(failed.length ? 1 : 0);
