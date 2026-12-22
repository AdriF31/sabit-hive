#!/usr/bin/env node
// Fails when an integration card in docs/integrations/ lacks a required section, still has the template's
// placeholders, or carries a TBD-critical. See .agents/docs/integrations.md.
import fs from 'node:fs';
import path from 'node:path';

const root = process.env.INTEGRATION_ROOT ? path.resolve(process.env.INTEGRATION_ROOT) : process.cwd();
const dir = path.join(root, 'docs', 'integrations');
const REQUIRED = ['Contract', 'Limits', 'Idempotency', 'Circuit breaker', 'Audit', 'Fake for tests'];
const cards = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.md') && !f.startsWith('_')) : [];
let errors = 0;
const err = (f, m) => { console.log(`FAIL  docs/integrations/${f}: ${m}`); errors++; };
for (const f of cards) {
  const t = fs.readFileSync(path.join(dir, f), 'utf8');
  const sections = Object.fromEntries([...t.matchAll(/^##\s+(.+)$/gm)].map((m, i, all) => {
    const start = m.index + m[0].length;
    const end = i + 1 < all.length ? all[i + 1].index : t.length;
    return [m[1].trim(), t.slice(start, end).trim()];
  }));
  for (const s of REQUIRED) {
    if (!(s in sections)) err(f, `section "${s}" is missing`);
    else if (!sections[s]) err(f, `section "${s}" is empty`);
  }
  for (const m of t.matchAll(/<[^<>\n]{2,60}>/g)) err(f, `template placeholder ${m[0]} is still there`);
  const crit = (t.match(/TBD-critical/g) || []).length;
  if (crit) err(f, `${crit} TBD-critical: the build waits for an answer`);
  if (!/read \d{4}-\d{2}-\d{2}/i.test(sections.Contract || '')) err(f, 'Contract does not say when the documentation was read (read YYYY-MM-DD)');
  if (/(sk_live|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY)/.test(t)) err(f, 'looks like it contains a secret value');
}
console.log(`integration-check: ${cards.length} card(s), ${errors} problem(s)`);
process.exit(errors ? 1 : 0);
