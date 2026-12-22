#!/usr/bin/env node
// Orientation scan of the legacy project: languages, frameworks, entry points, schema files, env variable NAMES.
//   node tools/parity/survey.mjs [dir=legacy] [--json]
// Never prints a value from an .env file.
import fs from 'node:fs';
import path from 'node:path';
import { args, p } from './lib/common.mjs';

const a = args();
const dir = p(a._[0] || 'legacy');
if (!fs.existsSync(dir)) { console.error(`${dir} does not exist: put the legacy project in legacy/`); process.exit(2); }
const SKIP = new Set(['.git', 'node_modules', 'vendor', 'dist', 'build', 'target', 'bin', 'obj', '.venv', 'venv', '__pycache__', '.next', '.nuxt', 'coverage', '.idea', '.vscode', 'storage', 'cache']);
const ext = {};
const markers = [];
const sql = [];
const envFiles = [];
const big = [];
const topDirs = {};
let files = 0;
const MARK = /^(package\.json|composer\.json|pom\.xml|build\.gradle|build\.gradle\.kts|Gemfile|requirements\.txt|pyproject\.toml|Pipfile|go\.mod|Cargo\.toml|web\.config|Dockerfile|docker-compose[\w.-]*\.ya?ml|Makefile|.*\.csproj|.*\.sln|nginx[\w.-]*\.conf|\.htaccess|angular\.json|vue\.config\.js|webpack\.config\.js|vite\.config\.\w+|next\.config\.\w+|artisan|manage\.py|wp-config\.php|config\.xml|schema\.rb|openapi\.\w+|swagger\.\w+)$/i;

function walkDir(d, depth = 0) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!SKIP.has(e.name)) walkDir(path.join(d, e.name), depth + 1); continue; }
    if (!e.isFile()) continue;
    const full = path.join(d, e.name);
    const rel = path.relative(dir, full);
    const st = fs.statSync(full);
    files++;
    const top = rel.split(path.sep)[0];
    topDirs[top] = (topDirs[top] || 0) + 1;
    const x = (path.extname(e.name) || e.name).toLowerCase();
    ext[x] = ext[x] || { files: 0, lines: 0 };
    ext[x].files++;
    if (st.size < 2_000_000 && !/\.(png|jpe?g|gif|webp|ico|woff2?|ttf|eot|pdf|zip|gz|jar|dll|exe|mp4|mp3|svg)$/i.test(e.name)) {
      ext[x].lines += fs.readFileSync(full, 'utf8').split('\n').length;
    }
    if (st.size > 1_000_000) big.push(`${rel} (${(st.size / 1e6).toFixed(1)} MB)`);
    if (MARK.test(e.name)) markers.push(rel);
    if (/\.sql$/i.test(e.name) || /migrat/i.test(rel)) sql.push(rel);
    if (/^\.env/.test(e.name) || /\.env(\.\w+)?$/.test(e.name)) envFiles.push(rel);
  }
}
walkDir(dir);

const envNames = {};
for (const f of envFiles) {
  const names = fs.readFileSync(path.join(dir, f), 'utf8').split('\n').map((l) => l.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/)).filter(Boolean).map((m) => m[1]);
  envNames[f] = names;
}
const deps = {};
for (const m of markers.filter((x) => /(^|\/)package\.json$/.test(x))) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(dir, m), 'utf8'));
    deps[m] = Object.keys({ ...j.dependencies, ...j.devDependencies }).slice(0, 40);
  } catch { /* ignore */ }
}
const out = {
  root: path.relative(p(), dir), files,
  languages: Object.entries(ext).sort((x, y) => y[1].lines - x[1].lines).slice(0, 15).map(([k, v]) => ({ ext: k, ...v })),
  topLevel: Object.entries(topDirs).sort((x, y) => y[1] - x[1]).slice(0, 20).map(([k, v]) => ({ name: k, files: v })),
  markers, schemaAndMigrations: sql.slice(0, 60), envVariableNames: envNames, packageDependencies: deps, largeFiles: big.slice(0, 20),
};
if (a.json) { console.log(JSON.stringify(out, null, 2)); process.exit(0); }
console.log(`# Legacy survey: ${out.root}\n\n${files} files\n\n## Languages (by lines)\n`);
for (const l of out.languages) console.log(`- ${l.ext}: ${l.files} files, ${l.lines} lines`);
console.log('\n## Top-level folders\n');
for (const t of out.topLevel) console.log(`- ${t.name}: ${t.files} files`);
console.log('\n## Build, framework and deployment files\n');
for (const m of markers.slice(0, 60)) console.log(`- ${m}`);
console.log('\n## Schema and migration files\n');
for (const s of out.schemaAndMigrations) console.log(`- ${s}`);
console.log('\n## Environment variable names (values never shown)\n');
for (const [f, n] of Object.entries(envNames)) console.log(`- ${f}: ${n.join(', ') || '(none)'}`);
console.log('\n## Dependencies from package.json (first 40)\n');
for (const [f, n] of Object.entries(deps)) console.log(`- ${f}: ${n.join(', ')}`);
if (big.length) { console.log('\n## Files over 1 MB\n'); for (const b of out.largeFiles) console.log(`- ${b}`); }
