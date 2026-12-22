// Finds a Chromium that works on this host and starts it. It never runs `playwright install`: that refuses
// unsupported systems (Ubuntu 20.04, for one), which is what kept breaking the agents' browser runs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { chromium } from 'playwright-core';

const require = createRequire(import.meta.url);

export function expectedRevision() {
  try {
    const dir = path.dirname(require.resolve('playwright-core/package.json'));
    const j = JSON.parse(fs.readFileSync(path.join(dir, 'browsers.json'), 'utf8'));
    return Number(j.browsers.find((b) => b.name === 'chromium').revision);
  } catch { return 0; }
}

function cacheDirs(env) {
  const dirs = [];
  if (env.PLAYWRIGHT_BROWSERS_PATH && env.PLAYWRIGHT_BROWSERS_PATH !== '0') dirs.push(env.PLAYWRIGHT_BROWSERS_PATH);
  const home = os.homedir();
  dirs.push(path.join(home, '.cache', 'ms-playwright'), path.join(home, 'Library', 'Caches', 'ms-playwright'));
  return dirs;
}

const isExe = (p) => { try { fs.accessSync(p, fs.constants.X_OK); return fs.statSync(p).isFile(); } catch { return false; } };

function fromCache(dir, want) {
  const out = [];
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return out; }
  for (const n of names) {
    const m = n.match(/^(chromium_headless_shell|chromium)-(\d+)$/);
    if (!m) continue;
    const rev = Number(m[2]);
    const base = path.join(dir, n);
    let kids = [];
    try { kids = fs.readdirSync(base); } catch { continue; }
    for (const k of kids) {
      const cands = m[1] === 'chromium_headless_shell'
        ? [path.join(base, k, 'chrome-headless-shell'), path.join(base, k, 'chrome-headless-shell.exe')]
        : [path.join(base, k, 'chrome'), path.join(base, k, 'Chromium.app', 'Contents', 'MacOS', 'Chromium'), path.join(base, k, 'chrome.exe')];
      for (const c of cands) if (isExe(c)) out.push({ path: c, source: `playwright cache ${n}`, revision: rev, shell: m[1] === 'chromium_headless_shell', distance: Math.abs(rev - want) });
    }
  }
  return out;
}

function onPath(env) {
  const out = [];
  for (const dir of (env.PATH || '').split(path.delimiter)) {
    for (const n of ['chromium', 'chromium-browser', 'google-chrome-stable', 'google-chrome']) {
      const p = path.join(dir, n);
      if (dir && isExe(p)) out.push({ path: p, source: 'PATH', revision: 0, shell: false, distance: 1e9 });
    }
  }
  return out;
}

// Order: what the user pointed at, then the Playwright cache (the build closest to the pinned Playwright, the
// headless shell first because it is the smallest and made for this), then a system Chromium or Chrome.
export function candidates(env = process.env) {
  const out = [];
  for (const k of ['BROWSER_MCP_CHROMIUM', 'PW_CHROMIUM_PATH']) {
    if (env[k]) out.push({ path: env[k], source: k, revision: 0, shell: false, distance: -1, explicit: true });
  }
  const want = expectedRevision();
  const cached = cacheDirs(env).flatMap((d) => fromCache(d, want));
  cached.sort((a, b) => a.distance - b.distance || Number(b.shell) - Number(a.shell) || b.revision - a.revision);
  out.push(...cached, ...onPath(env));
  const seen = new Set();
  return out.filter((c) => !seen.has(c.path) && seen.add(c.path));
}

const BASE_ARGS = ['--disable-dev-shm-usage', '--disable-gpu', '--mute-audio', '--no-first-run', '--disable-extensions', '--disable-background-networking', '--disable-breakpad', '--disable-component-update'];

export async function launchBrowser({ env = process.env, log = () => {}, extraArgs = [] } = {}) {
  const list = candidates(env);
  const tried = [];
  for (const c of list) {
    const sandboxModes = env.BROWSER_MCP_NO_SANDBOX === '1' ? [false] : [true, false];
    for (const sandbox of sandboxModes) {
      const args = [...BASE_ARGS, ...extraArgs, ...(sandbox ? [] : ['--no-sandbox'])];
      try {
        const browser = await chromium.launch({ executablePath: c.path, headless: true, args, timeout: 30000, chromiumSandbox: sandbox });
        if (!sandbox) log(`started without the Chromium sandbox: it did not start with it (${tried[tried.length - 1] || 'no detail'})`);
        return { browser, exe: c, version: browser.version(), sandbox };
      } catch (e) {
        const msg = String(e.message || e).split('\n').find((l) => l.trim() && !/^\s*[-=]+/.test(l) && !/Call log/.test(l)) || String(e);
        tried.push(`${c.path} (${c.source}${sandbox ? '' : ', no sandbox'}): ${msg.slice(0, 200)}`);
        if (!/sandbox|namespace|Operation not permitted|setuid/i.test(msg)) break; // only a sandbox problem is worth a retry
      }
    }
  }
  const hint = 'Set BROWSER_MCP_CHROMIUM to a Chromium or chrome-headless-shell binary. On an OS Playwright does not support, one can be downloaded with PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu22.04-x64 npx playwright-core install chromium-headless-shell.';
  throw new Error(list.length ? `No Chromium could be started. Tried:\n${tried.join('\n')}\n${hint}` : `No Chromium found (looked in the Playwright cache and on PATH). ${hint}`);
}
