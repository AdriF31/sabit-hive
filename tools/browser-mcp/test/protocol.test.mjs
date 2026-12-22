import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Mcp, project } from './helpers.mjs';

const root = project();
after(() => fs.rmSync(root, { recursive: true, force: true }));
const env = { BROWSER_MCP_ROOT: root };

test('initialize negotiates the version and lists the tools', async () => {
  const m = new Mcp(env, root);
  const r = await m.init();
  assert.equal(r.result.protocolVersion, '2025-06-18');
  assert.equal(r.result.serverInfo.name, 'sabit-browser');
  assert.ok(r.result.capabilities.tools);
  const old = await m.request('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '0' } });
  assert.equal(old.result.protocolVersion, '2024-11-05');
  const odd = await m.request('initialize', { protocolVersion: '1999-01-01' });
  assert.equal(odd.result.protocolVersion, '2025-06-18', 'an unknown version gets the newest one we speak');
  const l = await m.request('tools/list');
  const names = l.result.tools.map((t) => t.name);
  for (const n of ['navigate', 'snapshot', 'screenshot', 'resize', 'click', 'fill', 'press_key', 'select_option', 'wait_for', 'evaluate', 'page_text', 'console', 'network', 'tabs', 'serve', 'status', 'close', 'emulate', 'hover', 'back']) assert.ok(names.includes(n), n);
  for (const t of l.result.tools) {
    assert.ok(t.description.length > 15, t.name);
    assert.equal(t.inputSchema.type, 'object', t.name);
    assert.equal(t.inputSchema.additionalProperties, false, t.name);
  }
  assert.equal((await m.request('ping')).result && Object.keys((await m.request('ping')).result).length, 0);
  await m.stop();
});

test('errors follow JSON-RPC and nothing but protocol goes to stdout', async () => {
  const m = new Mcp(env, root);
  await m.init();
  const un = await m.request('no/such/method');
  assert.equal(un.error.code, -32601);
  const bad = await m.request('tools/call', { name: 'nope', arguments: {} });
  assert.equal(bad.error.code, -32602);
  const args = await m.request('tools/call', { name: 'status', arguments: [1] });
  assert.equal(args.error.code, -32602);
  // invalid JSON gets an error with a null id, and the server keeps working
  const parse = new Promise((resolve) => m.waiting.set(null, resolve));
  m.raw('{not json');
  assert.equal((await parse).error.code, -32700);
  assert.equal((await m.request('ping')).result !== undefined, true);
  // notifications get no answer
  m.notify('notifications/cancelled', { requestId: 1 });
  m.notify('some/notification');
  assert.equal((await m.request('ping')).error, undefined);
  // a batch is answered one by one
  const a = m.request('ping'), idb = m.seq + 1;
  const second = new Promise((r) => m.waiting.set(idb, r));
  m.raw(JSON.stringify([{ jsonrpc: '2.0', id: idb, method: 'ping' }]));
  assert.equal((await second).result !== undefined, true);
  await a;
  assert.equal(m.stderr.includes('Error'), false, m.stderr);
  const done = await m.stop();
  assert.equal(done.code, 0);
});

test('bad arguments are tool errors, not crashes', async () => {
  const m = new Mcp(env, root);
  await m.init();
  for (const [tool, args, want] of [
    ['click', {}, /ref or selector/],
    ['click', { ref: 'e1', selector: '#a' }, /either ref or selector/],
    ['click', { ref: 'abc' }, /ref looks like/],
    ['navigate', {}, /url is required/],
    ['navigate', { url: 5 }, /url must be string/],
    ['navigate', { url: 'http://127.0.0.1:1/', wait_until: 'soon' }, /one of/],
    ['resize', { width: 5, height: 500 }, /at least 200/],
    ['resize', { width: 500, height: 500, extra: 1 }, /unknown argument/],
    ['screenshot', { type: 'gif' }, /one of/],
  ]) {
    const r = await m.call(tool, args);
    assert.equal(r.isError, true, `${tool} ${JSON.stringify(args)}`);
    assert.match(m.text(r), want, `${tool} ${JSON.stringify(args)}`);
  }
  await m.stop();
});
