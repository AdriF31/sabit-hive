// Where the browser may go. Agents run with curl and wget denied, so this browser must not become a way around
// that: by default it reaches loopback (a dev server, a preview, the monitor) and files inside the project, and
// nothing else. Every navigation, redirect, subrequest and WebSocket goes through check().
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function hostRule(raw) {
  const r = raw.trim().toLowerCase();
  if (!r) return null;
  if (r === '*') return () => true;
  if (r.startsWith('*.')) { const tail = r.slice(1); return (h) => h.endsWith(tail) && h.length > tail.length; }
  return (h) => h === r;
}

export function isLoopback(hostname) {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost')) return true;
  if (net.isIPv4(h)) return h.startsWith('127.');
  return h === '::1';
}

export function makePolicy({ root, allowHosts = [], saveDirs = [] }) {
  const realRoot = fs.realpathSync(root);
  const rules = allowHosts.map(hostRule).filter(Boolean);
  const inside = (base, target) => { const rel = path.relative(base, target); return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)); };

  function realOf(p) {
    // realpath of the nearest existing ancestor, plus the rest: a file that does not exist yet is still checked
    let cur = path.resolve(p);
    const rest = [];
    for (;;) {
      try { return path.join(fs.realpathSync(cur), ...rest.reverse()); } catch {
        const parent = path.dirname(cur);
        if (parent === cur) return path.resolve(p);
        rest.push(path.basename(cur));
        cur = parent;
      }
    }
  }

  function check(urlString) {
    let u;
    try { u = new URL(urlString); } catch { return { ok: false, reason: `not a URL: ${String(urlString).slice(0, 80)}` }; }
    switch (u.protocol) {
      case 'about:': return u.href === 'about:blank' ? { ok: true } : { ok: false, reason: 'only about:blank is allowed' };
      case 'data:': case 'blob:': return { ok: true };
      case 'file:': {
        if (u.hostname) return { ok: false, reason: 'file URLs with a host are not allowed' };
        let p;
        try { p = fileURLToPath(u); } catch { return { ok: false, reason: 'bad file URL' }; }
        return inside(realRoot, realOf(p)) ? { ok: true } : { ok: false, reason: `file is outside the project (${realRoot})` };
      }
      case 'http:': case 'https:': case 'ws:': case 'wss:': {
        if (u.username || u.password) return { ok: false, reason: 'URLs with a login are not allowed' };
        const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
        if (isLoopback(h) || rules.some((r) => r(h))) return { ok: true };
        return { ok: false, reason: `${h} is not allowed: this browser only reaches loopback and files in the project (BROWSER_MCP_ALLOW_HOSTS adds hosts)` };
      }
      default: return { ok: false, reason: `${u.protocol} URLs are not allowed` };
    }
  }

  // Where a screenshot may be written: inside one of the media folders, an image extension, never a hidden or
  // dependency folder. The agent's own write scopes do not apply to this tool, so this is the fence.
  function savePath(rel) {
    if (typeof rel !== 'string' || !rel.trim()) return { ok: false, reason: 'save_to is empty' };
    if (path.isAbsolute(rel) || rel.includes('\0')) return { ok: false, reason: 'save_to must be a path inside the project' };
    const norm = path.normalize(rel).split(path.sep).join('/');
    if (norm.startsWith('../') || norm === '..') return { ok: false, reason: 'save_to leaves the project' };
    if (!/\.(png|jpe?g)$/i.test(norm)) return { ok: false, reason: 'save_to must end in .png, .jpg or .jpeg' };
    if (norm.split('/').some((s) => s.startsWith('.') || s === 'node_modules')) return { ok: false, reason: 'save_to may not use hidden or node_modules folders' };
    const dirs = saveDirs.map((d) => path.posix.normalize(d).replace(/\/+$/, ''));
    if (!dirs.some((d) => norm === d || norm.startsWith(d + '/'))) return { ok: false, reason: `save_to must be inside one of: ${dirs.join(', ') || '(none configured)'}` };
    const full = path.join(realRoot, norm);
    if (!inside(realRoot, realOf(full))) return { ok: false, reason: 'save_to resolves outside the project' };
    return { ok: true, full, rel: norm };
  }

  // Chromium flags that enforce the same rule below the routing layer. A redirect hop, an IP literal and a
  // WebRTC or DNS lookup never pass through a route handler, so everything that is not loopback or an allowed host
  // is sent to a proxy that is not there, and fails. "<-loopback>" first: Chromium would otherwise let link-local
  // addresses (169.254.x.x, the cloud metadata address) go direct, and the rules after it put loopback back. "*" in allowHosts turns this off on purpose.
  function networkArgs() {
    if (allowHosts.some((h) => h.trim() === '*')) return [];
    const bypass = ['<-loopback>', 'localhost', '*.localhost', '127.0.0.0/8', '[::1]', ...allowHosts.map((h) => h.trim().toLowerCase()).filter(Boolean)];
    return ['--proxy-server=http://127.0.0.1:9', `--proxy-bypass-list=${bypass.join(';')}`, '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'];
  }

  return { root: realRoot, check, savePath, realOf, inside, saveDirs, networkArgs };
}
