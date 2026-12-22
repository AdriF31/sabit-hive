// One browser, one context, a few pages. Launched on first use, relaunched if it dies, closed when idle.
import { launchBrowser } from './launch.mjs';

const MAX_PAGES = 4;
const cap = (arr, n) => { while (arr.length > n) arr.shift(); };
const short = (s, n = 300) => (String(s).length > n ? String(s).slice(0, n) + '…' : String(s));

export class Session {
  constructor({ policy, env = process.env, log = () => {}, launch = launchBrowser }) {
    this.policy = policy;
    this.env = env;
    this.log = log;
    this.launch = launch;
    this.browser = null;
    this.context = null;
    this.info = null;
    this.current = 0;
    this.console = [];
    this.network = [];
    this.blocked = [];
    this.emulation = { colorScheme: 'light', reducedMotion: 'no-preference' };
    this.viewport = { width: 1280, height: 800 };
    this.lastUse = Date.now();
    this.starting = null;
    this.actionTimeout = Number(env.BROWSER_MCP_ACTION_TIMEOUT_MS) || 10000;
    this.navTimeout = Number(env.BROWSER_MCP_NAV_TIMEOUT_MS) || 30000;
  }

  async ensure() {
    this.lastUse = Date.now();
    if (this.browser && !this.browser.isConnected()) { this.log('the browser exited; starting a new one'); await this.reset(); }
    if (!this.browser) {
      this.starting = this.starting || this.start().finally(() => { this.starting = null; });
      await this.starting;
    }
    let pages = this.context.pages();
    if (!pages.length) pages = [await this.newPage()];
    if (this.current >= pages.length) this.current = pages.length - 1;
    return pages[this.current];
  }

  async start() {
    const { browser, exe, version, sandbox } = await this.launch({ env: this.env, log: this.log, extraArgs: this.policy.networkArgs() });
    this.browser = browser;
    this.info = { path: exe.path, source: exe.source, version, sandbox };
    browser.on('disconnected', () => { if (this.browser === browser) { this.browser = null; this.context = null; } });
    this.context = await browser.newContext({ viewport: this.viewport, deviceScaleFactor: 1, acceptDownloads: false, serviceWorkers: 'block', permissions: [], colorScheme: this.emulation.colorScheme, reducedMotion: this.emulation.reducedMotion });
    this.context.setDefaultTimeout(this.actionTimeout);
    this.context.setDefaultNavigationTimeout(this.navTimeout);
    await this.context.route('**/*', async (route) => {
      const url = route.request().url();
      const v = this.policy.check(url);
      if (v.ok) return route.continue().catch(() => {});
      this.blocked.push({ url: short(url), reason: v.reason });
      cap(this.blocked, 200);
      return route.abort('blockedbyclient').catch(() => {});
    });
    await this.context.routeWebSocket(/.*/, (ws) => {
      const v = this.policy.check(ws.url());
      if (v.ok) return ws.connectToServer();
      this.blocked.push({ url: short(ws.url()), reason: v.reason });
      return ws.close({ code: 1008, reason: 'blocked by the browser policy' });
    });
    this.context.on('page', (p) => this.watch(p));
  }

  watch(page) {
    const note = (type, text, extra = {}) => { this.console.push({ type, text: short(text, 500), url: short(page.url(), 120), ...extra }); cap(this.console, 300); };
    page.on('console', (m) => note(m.type(), m.text()));
    page.on('pageerror', (e) => note('pageerror', e.message));
    page.on('crash', () => note('crash', 'the page crashed; it will be reopened'));
    page.on('dialog', async (d) => {
      const accept = d.type() === 'alert' || d.type() === 'beforeunload';
      note('dialog', `${d.type()} "${short(d.message(), 200)}" was ${accept ? 'accepted' : 'dismissed'}`);
      await (accept ? d.accept() : d.dismiss()).catch(() => {});
    });
    page.on('requestfinished', async (r) => {
      const resp = await r.response().catch(() => null);
      this.network.push({ method: r.method(), url: short(r.url()), status: resp ? resp.status() : 0, type: r.resourceType() });
      cap(this.network, 500);
    });
    page.on('requestfailed', (r) => {
      const why = r.failure() ? r.failure().errorText : 'failed';
      this.network.push({ method: r.method(), url: short(r.url()), status: 0, type: r.resourceType(), failed: why });
      cap(this.network, 500);
      // a redirect hop, an IP address or a lookup that the route handler never saw, stopped by the network settings
      if (/ERR_PROXY_CONNECTION_FAILED|ERR_TUNNEL_CONNECTION_FAILED/.test(why) && !this.blocked.some((b) => b.url === short(r.url()))) {
        this.blocked.push({ url: short(r.url()), reason: 'outside the allowed hosts (stopped by the browser network settings: it reaches loopback and the allowed hosts only)' });
        cap(this.blocked, 200);
      }
    });
    page.setDefaultTimeout(this.actionTimeout);
  }

  async newPage() {
    if (this.context.pages().length >= MAX_PAGES) throw new Error(`at most ${MAX_PAGES} tabs: close one first`);
    const p = await this.context.newPage();
    await p.emulateMedia({ colorScheme: this.emulation.colorScheme, reducedMotion: this.emulation.reducedMotion });
    return p;
  }

  async setEmulation(o) {
    this.emulation = { ...this.emulation, ...o };
    if (this.context) for (const p of this.context.pages()) await p.emulateMedia(this.emulation);
  }

  async resize(width, height) {
    this.viewport = { width, height };
    if (this.context) for (const p of this.context.pages()) await p.setViewportSize(this.viewport);
  }

  async idleClose(maxMs) {
    if (this.browser && Date.now() - this.lastUse > maxMs) { this.log('closing the idle browser'); await this.reset(); }
  }

  async reset() {
    const b = this.browser;
    this.browser = null; this.context = null; this.current = 0;
    if (b) await Promise.race([b.close().catch(() => {}), new Promise((r) => setTimeout(r, 5000))]);
  }
}
