import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'server.mjs');

export class Mcp {
  constructor(env = {}, cwd) {
    this.buf = '';
    this.waiting = new Map();
    this.stderr = '';
    this.seq = 0;
    this.proc = spawn(process.execPath, [SERVER], { cwd, env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
    this.proc.stdout.on('data', (d) => {
      this.buf += d;
      for (;;) {
        const i = this.buf.indexOf('\n');
        if (i < 0) break;
        const line = this.buf.slice(0, i); this.buf = this.buf.slice(i + 1);
        const m = JSON.parse(line);
        this.waiting.get(m.id)?.(m);
        this.waiting.delete(m.id);
      }
    });
    this.proc.stderr.on('data', (d) => { this.stderr += d; });
    this.exited = new Promise((r) => this.proc.on('exit', (code, sig) => r({ code, sig })));
  }
  raw(line) { this.proc.stdin.write(line + '\n'); }
  request(method, params, timeout = 60000) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`no answer to ${method}: ${this.stderr.slice(-500)}`)), timeout);
      this.waiting.set(id, (m) => { clearTimeout(t); resolve(m); });
      this.raw(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
    });
  }
  notify(method, params) { this.raw(JSON.stringify({ jsonrpc: '2.0', method, params })); }
  async init() { const r = await this.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } }); this.notify('notifications/initialized'); return r; }
  async call(name, args = {}) { const r = await this.request('tools/call', { name, arguments: args }); if (r.error) throw new Error(JSON.stringify(r.error)); return r.result; }
  text(r) { return r.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n'); }
  async stop() { this.proc.stdin.end(); return Promise.race([this.exited, new Promise((r) => setTimeout(() => { this.proc.kill('SIGKILL'); r({ code: 'killed' }); }, 15000))]); }
}

export function project() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bmcp-')));
  fs.mkdirSync(path.join(root, 'docs', 'backlog', 'reports'), { recursive: true });
  fs.mkdirSync(path.join(root, 'site', 'css'), { recursive: true });
  fs.writeFileSync(path.join(root, 'site', 'index.html'), '<!doctype html><title>Site</title><link rel=stylesheet href="/css/a.css"><h1>Hello site</h1>');
  fs.writeFileSync(path.join(root, 'site', 'css', 'a.css'), 'h1{color:rgb(1,2,3)}');
  fs.writeFileSync(path.join(root, 'site', '.secret'), 'nope');
  fs.writeFileSync(path.join(root, 'page.html'), '<!doctype html><title>File page</title><p>from a file');
  return root;
}

// a page with a counter, a form, a select, a 404 asset, a console error, an alert, and a width probe
export function fixture() {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const html = (b, extra = '') => { res.setHeader('Content-Type', 'text/html'); res.end(`<!doctype html><html><head><title>Fixture</title><style>body{font:16px sans-serif}.w::before{content:"narrow"}@media(min-width:700px){.w::before{content:"wide"}}</style>${extra}</head><body>${b}</body></html>`); };
    if (u.pathname === '/') {
      return html(`<h1>Fixture page</h1><p class=w></p><button id=b onclick="document.getElementById('n').textContent=Number(document.getElementById('n').textContent)+1">Add one</button> <span id=n>0</span>
        <form onsubmit="event.preventDefault();document.getElementById('out').textContent='sent:'+this.q.value"><label>Query <input name=q></label></form><p id=out></p>
        <label>Colour <select id=c><option value=r>Red</option><option value=g>Green</option></select></label>
        <img src="/missing.png" alt="x"><button id=al onclick="alert('hi')">Alert</button><button id=err onclick="console.error('boom')">Err</button>
        <a href="/two">Second</a><div style="height:3000px">tall</div>`);
    }
    if (u.pathname === '/two') return html('<h1>Second page</h1>');
    if (u.pathname === '/redirect-ip') { res.statusCode = 302; res.setHeader('Location', 'http://169.254.169.254/latest/meta-data/'); return res.end(); }
    if (u.pathname === '/redirect-chain') { res.statusCode = 302; res.setHeader('Location', '/redirect-hop'); return res.end(); }
    if (u.pathname === '/redirect-hop') { res.statusCode = 307; res.setHeader('Location', 'http://93.184.216.34/'); return res.end(); }
    if (u.pathname === '/redirect') { res.statusCode = 302; res.setHeader('Location', 'http://example.com/'); return res.end(); }
    if (u.pathname === '/external') return html('<img id=i src="http://example.org/pixel.png"><script>fetch("http://example.net/x").catch(e=>console.error("fetch failed"));window.ws=new WebSocket("ws://example.com/s");window.ws.onclose=e=>{window.wsClosed=e.code}</script>');
    if (u.pathname === '/dark') return html('<p id=s></p><script>document.getElementById("s").textContent=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"</script>');
    res.statusCode = 404; res.setHeader('Content-Type', 'text/plain'); res.end('not found');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => { server.close(r); server.closeAllConnections?.(); }) })));
}

export function pngSize(b64) {
  const b = Buffer.from(b64, 'base64');
  if (b.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}
