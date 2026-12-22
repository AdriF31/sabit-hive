// A tiny MCP client over stdio: it starts the hive's browser server and calls its tools, the way kiro-cli does.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(HERE, '..', '..');

export function startBrowser({ root = REPO, saveDirs = 'site/assets/img', env = {} } = {}) {
  const child = spawn(process.execPath, [path.join(REPO, 'tools/browser-mcp/server.mjs')], {
    env: { ...process.env, BROWSER_MCP_ROOT: root, BROWSER_MCP_SAVE_DIRS: saveDirs, ...env },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  let buf = '';
  let id = 0;
  const waiting = new Map();
  child.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      const m = JSON.parse(line);
      if (m.id !== undefined && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
    }
  });
  const send = (method, params) => new Promise((resolve, reject) => {
    const n = ++id;
    waiting.set(n, (m) => (m.error ? reject(new Error(m.error.message)) : resolve(m.result)));
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n');
  });
  const ready = send('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'site-shots', version: '1' } })
    .then(() => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n'));
  return {
    async call(name, args = {}) {
      await ready;
      const r = await send('tools/call', { name, arguments: args });
      const text = (r.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
      if (r.isError) throw new Error(`${name}: ${text}`);
      return text;
    },
    close() { child.stdin.end(); child.kill(); },
  };
}
