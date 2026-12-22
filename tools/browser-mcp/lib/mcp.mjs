// A small MCP server over stdio: newline-delimited JSON-RPC 2.0. Only what tools need: initialize, ping,
// tools/list, tools/call. stdout carries protocol messages and nothing else; logs go to stderr.
import readline from 'node:readline';

export const SUPPORTED = ['2025-06-18', '2025-03-26', '2024-11-05'];

export function serveStdio({ name, version, instructions, tools, input = process.stdin, output = process.stdout, log = () => {}, onClose = async () => {}, callTimeoutMs = 90000 }) {
  const byName = new Map(tools.map((t) => [t.name, t]));
  let chain = Promise.resolve();
  let closing = false;
  const send = (msg) => output.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');
  const fail = (id, code, message, data) => send({ id: id ?? null, error: { code, message, ...(data ? { data } : {}) } });

  async function callTool(t, args) {
    let timer;
    try {
      const timeout = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(`the tool took longer than ${Math.round(callTimeoutMs / 1000)} s and was stopped`)), callTimeoutMs); });
      const out = await Promise.race([t.handler(args || {}), timeout]);
      return { content: out.content, isError: !!out.isError };
    } catch (e) {
      return { content: [{ type: 'text', text: String(e && e.message ? e.message : e).slice(0, 2000) }], isError: true };
    } finally { clearTimeout(timer); }
  }

  async function handle(msg) {
    if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0') return fail(msg && msg.id, -32600, 'not a JSON-RPC 2.0 request');
    const { id, method, params } = msg;
    const isNote = id === undefined || id === null;
    if (typeof method !== 'string') return isNote ? undefined : fail(id, -32600, 'method is missing');
    switch (method) {
      case 'initialize': {
        const want = params && params.protocolVersion;
        return send({ id, result: { protocolVersion: SUPPORTED.includes(want) ? want : SUPPORTED[0], capabilities: { tools: { listChanged: false } },
          serverInfo: { name, version }, instructions } });
      }
      case 'ping': return isNote ? undefined : send({ id, result: {} });
      case 'tools/list':
        return send({ id, result: { tools: tools.map(({ name: n, description, inputSchema, annotations }) => ({ name: n, description, inputSchema, ...(annotations ? { annotations } : {}) })) } });
      case 'tools/call': {
        const t = byName.get(params && params.name);
        if (!t) return fail(id, -32602, `unknown tool ${JSON.stringify(params && params.name)}`);
        if (params.arguments !== undefined && (typeof params.arguments !== 'object' || params.arguments === null || Array.isArray(params.arguments))) return fail(id, -32602, 'arguments must be an object');
        // one tool at a time: they share one browser
        const run = chain.then(() => callTool(t, params.arguments));
        chain = run.catch(() => {});
        return send({ id, result: await run });
      }
      default:
        if (isNote) return undefined; // notifications/initialized, notifications/cancelled, ...
        return fail(id, -32601, `method not found: ${method}`);
    }
  }

  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  const pending = new Set();
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch { return fail(null, -32700, 'parse error'); }
    const batch = Array.isArray(msg) ? msg : [msg];
    for (const m of batch) {
      const p = handle(m).catch((e) => { log('handler error', e); if (m && m.id !== undefined) fail(m.id, -32603, 'internal error'); }).finally(() => pending.delete(p));
      pending.add(p);
    }
  });
  async function shutdown() {
    if (closing) return;
    closing = true;
    await Promise.race([Promise.allSettled([...pending]), new Promise((r) => setTimeout(r, 3000))]);
    try { await onClose(); } catch (e) { log('close error', e); }
  }
  rl.on('close', () => shutdown().then(() => process.exit(0)));
  return { shutdown };
}
