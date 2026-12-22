// The tools an agent sees. Short names: the client adds the server name (@browser/navigate).
import fs from 'node:fs';
import path from 'node:path';
import { startStatic } from './static.mjs';

const text = (s) => ({ type: 'text', text: String(s) });
const MAX_TEXT = 40000;
const clip = (s, n = MAX_TEXT) => (s.length > n ? s.slice(0, n) + `\n… (${s.length - n} more characters cut)` : s);

// Playwright errors carry a long call log; the first lines say what went wrong.
function plain(e) {
  const lines = String(e && e.message ? e.message : e).split('\n').map((l) => l.trimEnd());
  const out = [];
  for (const l of lines) {
    if (/^\s*Call log:/.test(l)) break;
    if (l.trim()) out.push(l);
    if (out.length >= 4) break;
  }
  return out.join('\n') || 'failed';
}

function check(schema, args) {
  for (const k of schema.required || []) if (args[k] === undefined || args[k] === null || args[k] === '') throw new Error(`${k} is required`);
  for (const [k, v] of Object.entries(args)) {
    const p = schema.properties[k];
    if (!p) throw new Error(`unknown argument ${k}`);
    if (v === undefined || v === null) continue;
    const ok = p.type === 'integer' ? Number.isInteger(v) : p.type === 'array' ? Array.isArray(v) : typeof v === p.type;
    if (!ok) throw new Error(`${k} must be ${p.type}`);
    if (p.enum && !p.enum.includes(v)) throw new Error(`${k} must be one of ${p.enum.join(', ')}`);
    if (p.minimum !== undefined && v < p.minimum) throw new Error(`${k} must be at least ${p.minimum}`);
    if (p.maximum !== undefined && v > p.maximum) throw new Error(`${k} must be at most ${p.maximum}`);
  }
}

export function makeTools({ session, policy, env = process.env, version }) {
  const statics = new Map();
  const target = { ref: { type: 'string', description: 'An element reference from the latest snapshot, for example e5.' }, selector: { type: 'string', description: 'A Playwright selector such as text=Sign in, role=button[name="Save"] or #email. Use this or ref.' } };
  const nl = (extra = {}) => ({ type: 'object', properties: extra, additionalProperties: false });

  function locator(page, a) {
    if (a.ref && a.selector) throw new Error('give either ref or selector, not both');
    if (a.ref) {
      if (!/^e\d+$/.test(a.ref)) throw new Error('ref looks like e5, copied from a snapshot');
      return page.locator(`aria-ref=${a.ref}`);
    }
    if (a.selector) return page.locator(a.selector);
    throw new Error('ref or selector is required');
  }
  const where = async (page) => `${page.url()} "${await page.title().catch(() => '')}"`;
  const newErrors = (mark) => session.console.slice(mark).filter((c) => c.type === 'error' || c.type === 'pageerror' || c.type === 'crash' || c.type === 'dialog');
  const report = async (page, what, mark) => {
    const errs = newErrors(mark);
    return [text(`${what}\nPage: ${await where(page)}${errs.length ? `\nNew console problems (${errs.length}), read them with console: ${errs.slice(0, 3).map((e) => e.text).join(' | ')}` : ''}`)];
  };
  const act = (fn) => async (a) => {
    const page = await session.ensure();
    const mark = session.console.length;
    try { return { content: await fn(page, a, mark) }; } catch (e) {
      return { content: [text(plain(e) + (/aria-ref|ref=/.test(String(e && e.message)) ? '\nThe reference may be stale: take a new snapshot.' : ''))], isError: true };
    }
  };

  const tools = [
    {
      name: 'navigate', description: 'Open a URL in the current tab. Reaches loopback addresses (a dev server, a preview, http://127.0.0.1:PORT) and files inside the project (file:///...). Anything else is blocked.',
      inputSchema: { type: 'object', properties: { url: { type: 'string' }, wait_until: { type: 'string', enum: ['load', 'domcontentloaded', 'networkidle'], description: 'Default load.' } }, required: ['url'], additionalProperties: false },
      handler: act(async (page, a, mark) => {
        const v = policy.check(a.url);
        if (!v.ok) throw new Error(`blocked: ${v.reason}`);
        let resp;
        try { resp = await page.goto(a.url, { waitUntil: a.wait_until || 'load' }); } catch (e) {
          if (/ERR_PROXY_CONNECTION_FAILED|ERR_TUNNEL_CONNECTION_FAILED/.test(String(e.message))) throw new Error('blocked: the page, or a redirect it followed, points outside loopback and the project. Read network for the address.');
          throw e;
        }
        return report(page, `Opened with HTTP status ${resp ? resp.status() : 'none (not a network page)'}.`, mark);
      }),
    },
    {
      name: 'back', description: 'Go back one step in the history of the current tab.', inputSchema: nl(),
      handler: act(async (page, a, mark) => { await page.goBack(); return report(page, 'Went back.', mark); }),
    },
    {
      name: 'snapshot', description: 'The page as an accessibility tree: roles, names, text, links and form controls, each with a reference like [ref=e5]. Use the references with click, fill and the other actions. Read this instead of guessing selectors. References belong to this snapshot only.',
      inputSchema: nl({ selector: { type: 'string', description: 'Only this part of the page.' } }),
      handler: act(async (page, a) => {
        const loc = a.selector ? page.locator(a.selector) : page.locator('body');
        const snap = await loc.ariaSnapshot({ mode: 'ai' });
        return [text(`Page: ${await where(page)}\n${clip(snap)}`)];
      }),
    },
    {
      name: 'screenshot', description: 'A picture of the page, an element, or the whole scrollable page. Animations are paused so shots repeat. With save_to the full-quality file is written into the project (only inside the media folders listed by status).',
      inputSchema: nl({ ...target, full_page: { type: 'boolean', description: 'The whole scrollable page, not only the window.' }, type: { type: 'string', enum: ['png', 'jpeg'] }, save_to: { type: 'string', description: 'A path inside the project, for example docs/backlog/reports/BL-003/home-360.png.' } }),
      handler: act(async (page, a) => {
        let dest = null;
        if (a.save_to) { dest = policy.savePath(a.save_to); if (!dest.ok) throw new Error(dest.reason); }
        const type = a.type || (dest && /\.jpe?g$/i.test(dest.rel) ? 'jpeg' : 'png');
        const opts = { type, animations: 'disabled', caret: 'hide', ...(type === 'jpeg' ? { quality: 80 } : {}) };
        const buf = (a.ref || a.selector) ? await locator(page, a).screenshot(opts) : await page.screenshot({ ...opts, fullPage: !!a.full_page });
        const out = [];
        let note = `Screenshot of ${await where(page)}, window ${session.viewport.width}x${session.viewport.height}, ${Math.round(buf.length / 1024)} KB.`;
        if (dest) {
          fs.mkdirSync(path.dirname(dest.full), { recursive: true });
          fs.writeFileSync(dest.full, buf);
          note += ` Saved to ${dest.rel}.`;
        }
        // keep what the model receives small: a long full-page PNG becomes a JPEG
        let shown = buf, mime = type === 'png' ? 'image/png' : 'image/jpeg';
        if (buf.length > 900 * 1024 && type === 'png') {
          const o2 = { type: 'jpeg', quality: 70, animations: 'disabled', caret: 'hide' };
          shown = (a.ref || a.selector) ? await locator(page, a).screenshot(o2) : await page.screenshot({ ...o2, fullPage: !!a.full_page });
          mime = 'image/jpeg';
          note += ` Shown as a JPEG (${Math.round(shown.length / 1024)} KB) to keep it small.`;
        }
        out.push(text(note), { type: 'image', data: shown.toString('base64'), mimeType: mime });
        return out;
      }),
    },
    {
      name: 'resize', description: 'Set the window size, which is the size media queries see. Common sizes: 360x800 phone, 768x1024 tablet, 1280x800 desktop.',
      inputSchema: { type: 'object', properties: { width: { type: 'integer', minimum: 200, maximum: 3840 }, height: { type: 'integer', minimum: 200, maximum: 4000 } }, required: ['width', 'height'], additionalProperties: false },
      handler: async (a) => { await session.ensure(); await session.resize(a.width, a.height); return { content: [text(`Window is ${a.width}x${a.height}.`)] }; },
    },
    {
      name: 'emulate', description: 'Switch the colour scheme (light or dark) or reduced motion for every tab.',
      inputSchema: nl({ color_scheme: { type: 'string', enum: ['light', 'dark'] }, reduced_motion: { type: 'string', enum: ['reduce', 'no-preference'] } }),
      handler: async (a) => {
        await session.ensure();
        await session.setEmulation({ ...(a.color_scheme ? { colorScheme: a.color_scheme } : {}), ...(a.reduced_motion ? { reducedMotion: a.reduced_motion } : {}) });
        return { content: [text(`Colour scheme ${session.emulation.colorScheme}, motion ${session.emulation.reducedMotion}.`)] };
      },
    },
    { name: 'click', description: 'Click an element. Waits for it to be visible and enabled.', inputSchema: { type: 'object', properties: { ...target, double: { type: 'boolean' } }, additionalProperties: false },
      handler: act(async (page, a, mark) => { const l = locator(page, a); await (a.double ? l.dblclick() : l.click()); return report(page, 'Clicked.', mark); }) },
    { name: 'hover', description: 'Move the pointer over an element.', inputSchema: nl(target),
      handler: act(async (page, a, mark) => { await locator(page, a).hover(); return report(page, 'Hovered.', mark); }) },
    { name: 'fill', description: 'Clear a text field and type a value into it. Never put real secrets here.', inputSchema: { type: 'object', properties: { ...target, value: { type: 'string' } }, required: ['value'], additionalProperties: false },
      handler: act(async (page, a, mark) => { await locator(page, a).fill(a.value); return report(page, 'Filled.', mark); }) },
    { name: 'press_key', description: 'Press a key or a combination, for example Enter, Tab, Escape, Control+A. With ref or selector the element is focused first.', inputSchema: { type: 'object', properties: { ...target, key: { type: 'string' } }, required: ['key'], additionalProperties: false },
      handler: act(async (page, a, mark) => { if (a.ref || a.selector) await locator(page, a).press(a.key); else await page.keyboard.press(a.key); return report(page, `Pressed ${a.key}.`, mark); }) },
    { name: 'select_option', description: 'Choose option(s) of a select element by value or label.', inputSchema: { type: 'object', properties: { ...target, values: { type: 'array', items: { type: 'string' } } }, required: ['values'], additionalProperties: false },
      handler: act(async (page, a, mark) => { const r = await locator(page, a).selectOption(a.values); return report(page, `Selected ${JSON.stringify(r)}.`, mark); }) },
    {
      name: 'wait_for', description: 'Wait until some text appears, a selector is visible, the network is idle, or for a number of milliseconds (at most 15000).',
      inputSchema: nl({ text: { type: 'string' }, selector: { type: 'string' }, network_idle: { type: 'boolean' }, ms: { type: 'integer', minimum: 0, maximum: 15000 }, timeout_ms: { type: 'integer', minimum: 100, maximum: 60000 } }),
      handler: act(async (page, a, mark) => {
        const timeout = a.timeout_ms || 10000;
        if (a.text) await page.getByText(a.text, { exact: false }).first().waitFor({ state: 'visible', timeout });
        else if (a.selector) await page.locator(a.selector).first().waitFor({ state: 'visible', timeout });
        else if (a.network_idle) await page.waitForLoadState('networkidle', { timeout });
        else if (a.ms !== undefined) await page.waitForTimeout(a.ms);
        else throw new Error('give text, selector, network_idle or ms');
        return report(page, 'Done waiting.', mark);
      }),
    },
    {
      name: 'evaluate', description: 'Run a JavaScript expression in the page and return its JSON value, for example window.innerWidth or document.querySelectorAll("img").length. It runs in the page only, with the same limits as the page.',
      inputSchema: { type: 'object', properties: { expression: { type: 'string' } }, required: ['expression'], additionalProperties: false },
      handler: act(async (page, a) => {
        const v = await page.evaluate(a.expression);
        return [text(clip(v === undefined ? 'undefined' : JSON.stringify(v, null, 2), 20000))];
      }),
    },
    {
      name: 'page_text', description: 'The visible text of the page or of one element.', inputSchema: nl({ selector: { type: 'string' } }),
      handler: act(async (page, a) => [text(clip(await (a.selector ? page.locator(a.selector).first() : page.locator('body')).innerText()))]),
    },
    {
      name: 'console', description: 'Messages the pages logged (log, warning, error, uncaught errors, dialogs). Newest last.',
      inputSchema: nl({ level: { type: 'string', enum: ['all', 'error', 'warning'], description: 'Default all.' }, clear: { type: 'boolean' } }),
      handler: async (a) => {
        await session.ensure();
        const want = a.level === 'error' ? (c) => c.type === 'error' || c.type === 'pageerror' || c.type === 'crash' : a.level === 'warning' ? (c) => c.type === 'warning' || c.type === 'warn' : () => true;
        const rows = session.console.filter(want);
        if (a.clear) session.console.length = 0;
        return { content: [text(rows.length ? rows.slice(-100).map((c) => `[${c.type}] ${c.text}`).join('\n') : 'No messages.')] };
      },
    },
    {
      name: 'network', description: 'Requests the pages made, with status codes, and the requests the policy blocked (with the reason).',
      inputSchema: nl({ failed_only: { type: 'boolean', description: 'Only status 400 and above, failures and blocked requests.' }, clear: { type: 'boolean' } }),
      handler: async (a) => {
        await session.ensure();
        const rows = session.network.filter((r) => !a.failed_only || r.status >= 400 || r.status === 0);
        const lines = rows.slice(-80).map((r) => `${r.status || 'FAILED'} ${r.method} ${r.url}${r.failed ? ` (${r.failed})` : ''}`);
        const blocked = session.blocked.slice(-30).map((b) => `BLOCKED ${b.url}: ${b.reason}`);
        if (a.clear) { session.network.length = 0; session.blocked.length = 0; }
        return { content: [text([...lines, ...blocked].join('\n') || 'No requests.')] };
      },
    },
    {
      name: 'tabs', description: 'List, open, select or close tabs (at most 4).',
      inputSchema: nl({ action: { type: 'string', enum: ['list', 'new', 'select', 'close'] }, index: { type: 'integer', minimum: 0, maximum: 3 }, url: { type: 'string', description: 'For new: the page to open.' } }),
      handler: act(async (page, a) => {
        const act_ = a.action || 'list';
        if (act_ === 'new') {
          const p = await session.newPage();
          session.current = session.context.pages().indexOf(p);
          if (a.url) { const v = policy.check(a.url); if (!v.ok) throw new Error(`blocked: ${v.reason}`); await p.goto(a.url); }
        } else if (act_ === 'select') {
          if (a.index === undefined || a.index >= session.context.pages().length) throw new Error('no tab with that index');
          session.current = a.index;
        } else if (act_ === 'close') {
          const i = a.index ?? session.current;
          const ps = session.context.pages();
          if (i >= ps.length) throw new Error('no tab with that index');
          await ps[i].close();
          session.current = Math.max(0, Math.min(session.current, session.context.pages().length - 1));
        }
        const ps = session.context.pages();
        const rows = [];
        for (let i = 0; i < ps.length; i++) rows.push(`${i === session.current ? '*' : ' '} ${i}: ${await where(ps[i])}`);
        return [text(rows.join('\n') || 'No tabs.')];
      }),
    },
    {
      name: 'serve', description: 'Serve a folder of the project (a built site, mockups, docs) on a loopback URL so root-relative links work, without starting a server yourself. Read-only. Returns the URL to open.',
      inputSchema: { type: 'object', properties: { dir: { type: 'string', description: 'A folder inside the project, for example docs/design/mockups or frontend/build.' }, spa: { type: 'boolean', description: 'Unknown paths without a file extension get index.html.' } }, required: ['dir'], additionalProperties: false },
      handler: async (a) => {
        try {
          if (path.isAbsolute(a.dir)) throw new Error('dir must be a path inside the project');
          const full = policy.realOf(path.join(policy.root, a.dir));
          if (!policy.inside(policy.root, full)) throw new Error('dir is outside the project');
          if (!fs.existsSync(full) || !fs.statSync(full).isDirectory()) throw new Error(`${a.dir} is not a folder`);
          if (path.relative(policy.root, full).split(path.sep).some((s) => s.startsWith('.') || s === 'node_modules')) throw new Error('hidden and node_modules folders are not served');
          const key = `${full}|${!!a.spa}`;
          if (!statics.has(key)) {
            if (statics.size >= 3) throw new Error('at most 3 folders are served at once');
            statics.set(key, await startStatic(full, { spa: !!a.spa }));
          }
          return { content: [text(`Serving ${a.dir} at ${statics.get(key).url}`)] };
        } catch (e) { return { content: [text(plain(e))], isError: true }; }
      },
    },
    {
      name: 'status', description: 'What this browser is, what it may reach and where it may save files. Call it first when something is blocked.', inputSchema: nl(),
      handler: async () => {
        let info = session.info;
        if (!info) { try { await session.ensure(); info = session.info; } catch (e) { return { content: [text(`The browser cannot start:\n${plain(e)}`)], isError: true }; } }
        return { content: [text(JSON.stringify({ server: `sabit-browser ${version}`, chromium: info.version, executable: info.path, source: info.source, sandbox: info.sandbox,
          window: session.viewport, project: policy.root, reaches: ['loopback (localhost, 127.0.0.1, ::1)', 'files inside the project', ...(env.BROWSER_MCP_ALLOW_HOSTS ? [`also: ${env.BROWSER_MCP_ALLOW_HOSTS}`] : [])],
          screenshotsMaySaveIn: policy.saveDirs, tabs: session.context ? session.context.pages().length : 0 }, null, 2))] };
      },
    },
    { name: 'close', description: 'Close the browser and free its memory. It starts again on the next call.', inputSchema: nl(),
      handler: async () => { await session.reset(); return { content: [text('Browser closed.')] }; } },
  ];

  // validate arguments once, in one place
  for (const t of tools) {
    const h = t.handler;
    t.handler = async (a) => { try { check(t.inputSchema, a || {}); } catch (e) { return { content: [text(`Bad arguments: ${e.message}`)], isError: true }; } return h(a || {}); };
  }
  return { tools, closeStatics: async () => { await Promise.all([...statics.values()].map((s) => s.close())); statics.clear(); } };
}
