// Serves one folder of the project on loopback, read-only, so an agent can open built pages and mockups with
// root-relative assets without starting a server of its own (the agents cannot run a command that never exits).
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const TYPES = { '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.map': 'application/json', '.webmanifest': 'application/manifest+json' };

export function startStatic(dir, { spa = false } = {}) {
  const base = fs.realpathSync(dir);
  const server = http.createServer((req, res) => {
    const deny = (code, msg) => { res.statusCode = code; res.setHeader('Content-Type', 'text/plain; charset=utf-8'); res.end(msg); };
    if (req.method !== 'GET' && req.method !== 'HEAD') return deny(405, 'read-only');
    let rel;
    try { rel = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return deny(400, 'bad path'); }
    if (rel.includes('\0')) return deny(400, 'bad path');
    const parts = rel.split('/').filter(Boolean);
    if (parts.some((s) => s.startsWith('.') || s === 'node_modules')) return deny(404, 'not found');
    const resolve = (p) => {
      try {
        const real = fs.realpathSync(p);
        const r = path.relative(base, real);
        if (r.startsWith('..') || path.isAbsolute(r)) return null;
        const st = fs.statSync(real);
        if (st.isDirectory()) return resolve(path.join(real, 'index.html'));
        return st.isFile() ? { real, size: st.size } : null;
      } catch { return null; }
    };
    let hit = resolve(path.join(base, ...parts));
    if (!hit && spa && !path.extname(rel)) hit = resolve(path.join(base, 'index.html'));
    if (!hit) return deny(404, 'not found');
    if (hit.size > 50 * 1024 * 1024) return deny(413, 'too large');
    res.statusCode = 200;
    res.setHeader('Content-Type', TYPES[path.extname(hit.real).toLowerCase()] || 'application/octet-stream');
    res.setHeader('Content-Length', hit.size);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(hit.real).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}/`, dir: base, close: () => new Promise((r) => { server.close(() => r()); server.closeAllConnections?.(); }) }));
  });
}
