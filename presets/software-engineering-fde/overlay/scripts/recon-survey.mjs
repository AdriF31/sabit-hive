#!/usr/bin/env node
// Orientation scan for recon: languages, top-level folders, build and deployment files, schema and migrations,
// env variable NAMES (never values), package dependencies, outside hosts named in code.
//   node scripts/recon-survey.mjs [dir=.] [--json]
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const dir = path.resolve(argv.find((a) => !a.startsWith('--')) || '.');
if (!fs.existsSync(dir)) { console.error(`${dir} does not exist`); process.exit(2); }
const SKIP = new Set(['.git', 'node_modules', 'vendor', 'dist', 'build', 'target', 'bin', 'obj', '.venv', 'venv', '__pycache__', '.next', '.nuxt', '.svelte-kit', 'coverage', '.idea', '.vscode', '.swarm', '.kiro']);
const MARK = /^(package\.json|composer\.json|pom\.xml|build\.gradle(\.kts)?|Gemfile|requirements\.txt|pyproject\.toml|go\.mod|Cargo\.toml|Dockerfile|docker-compose[\w.-]*\.ya?ml|Makefile|.*\.csproj|nginx[\w.-]*\.conf|openapi\.\w+|swagger\.\w+|sqlc\.yaml|svelte\.config\.\w+|vite\.config\.\w+)$/i;
const BIN = /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|eot|pdf|zip|gz|jar|dll|exe|mp4|mp3|svg|lock)$/i;
const ext = {}, top = {}, markers = [], schema = [], envFiles = [], hosts = {};
let files = 0;
function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const full = path.join(d, e.name);
    if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(full); continue; }
    if (!e.isFile()) continue;
    const rel = path.relative(dir, full);
    files++;
    top[rel.split(path.sep)[0]] = (top[rel.split(path.sep)[0]] || 0) + 1;
    const x = (path.extname(e.name) || e.name).toLowerCase();
    ext[x] = ext[x] || { files: 0, lines: 0 };
    ext[x].files++;
    const size = fs.statSync(full).size;
    const isEnv = /^\.env/.test(e.name);
    if (MARK.test(e.name)) markers.push(rel);
    if (/\.sql$/i.test(e.name) || /migrat/i.test(rel)) schema.push(rel);
    if (isEnv) envFiles.push(rel);
    if (size < 1_000_000 && !BIN.test(e.name) && !isEnv) {
      const text = fs.readFileSync(full, 'utf8');
      ext[x].lines += text.split('\n').length;
      for (const m of text.matchAll(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})(?::\d+)?/gi)) {
        const h = m[1].toLowerCase();
        if (/^(localhost|127\.0\.0\.1|example\.(com|org)|www\.w3\.org|schemas\.)/.test(h)) continue;
        (hosts[h] = hosts[h] || new Set()).add(rel);
      }
    }
  }
}
walk(dir);
const envNames = {};
for (const f of envFiles) {
  envNames[f] = fs.readFileSync(path.join(dir, f), 'utf8').split('\n').map((l) => l.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/)).filter(Boolean).map((m) => m[1]);
}
const out = {
  root: dir, files,
  languages: Object.entries(ext).sort((a, b) => b[1].lines - a[1].lines).slice(0, 12).map(([k, v]) => ({ ext: k, ...v })),
  topLevel: Object.entries(top).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([k, v]) => ({ name: k, files: v })),
  markers, schema: schema.slice(0, 60), envVariableNames: envNames,
  outsideHosts: Object.entries(hosts).sort((a, b) => b[1].size - a[1].size).slice(0, 40).map(([h, s]) => ({ host: h, files: [...s].slice(0, 5) })),
};
if (argv.includes('--json')) { console.log(JSON.stringify(out, null, 2)); process.exit(0); }
console.log(`# Recon survey: ${path.relative(process.cwd(), dir) || '.'}\n\n${files} files\n\n## Languages (by lines)\n`);
for (const l of out.languages) console.log(`- ${l.ext}: ${l.files} files, ${l.lines} lines`);
console.log('\n## Top-level folders\n'); for (const t of out.topLevel) console.log(`- ${t.name}: ${t.files} files`);
console.log('\n## Build, framework and deployment files\n'); for (const m of markers.slice(0, 60)) console.log(`- ${m}`);
console.log('\n## Schema and migrations\n'); for (const s of out.schema) console.log(`- ${s}`);
console.log('\n## Environment variable names (values never shown)\n'); for (const [f, n] of Object.entries(envNames)) console.log(`- ${f}: ${n.join(', ') || '(none)'}`);
console.log('\n## Outside hosts named in the code (candidates for integration cards)\n'); for (const h of out.outsideHosts) console.log(`- ${h.host}: ${h.files.join(', ')}`);
