#!/usr/bin/env node
// Capture screenshots, visible text, style tokens and network calls of every screen in parity/manifest.json.
//   node tools/parity/capture.mjs --side legacy|target [--base URL] [--only id,id] [--viewports 360,1280]
import fs from 'node:fs';
import { chromium } from 'playwright';
import { args, p, readJson, writeJson, subst, slug, mergeReport } from './lib/common.mjs';

const a = args();
const side = a.side;
if (!['legacy', 'target'].includes(side)) { console.error('--side legacy|target is required'); process.exit(2); }
const manifest = readJson(p('parity', 'manifest.json'));
const base = (a.base || manifest[side]?.base || '').replace(/\/$/, '');
if (!base) { console.error(`no base URL: pass --base or set ${side}.base in parity/manifest.json`); process.exit(2); }
const only = a.only ? String(a.only).split(',') : null;
const viewports = a.viewports ? String(a.viewports).split(',').map(Number) : manifest.viewports || [360, 768, 1280];
const d = { fullPage: true, freezeTime: '2024-01-15T10:00:00Z', waitMs: 300, mask: [], locale: 'en-US', timezone: 'UTC', ...manifest.defaults };
const outDir = p('parity', 'shots', side);
fs.mkdirSync(outDir, { recursive: true });

const FREEZE_CSS = '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important;scroll-behavior:auto!important}';
const TOKEN_SELECTORS = ['body', 'h1', 'h2', 'h3', 'a', 'button', 'input', 'label', 'p', 'table', 'th', 'td'];

async function runSteps(page, steps = []) {
  for (const s of steps) {
    if (s.goto) await page.goto(base + s.goto, { waitUntil: 'load' });
    else if (s.click) await page.click(s.click);
    else if (s.fill) await page.fill(s.fill[0], subst(s.fill[1]));
    else if (s.press) await page.press(s.press[0], s.press[1]);
    else if (s.select) await page.selectOption(s.select[0], s.select[1]);
    else if (s.hover) await page.hover(s.hover);
    else if (s.waitFor) await page.waitForSelector(s.waitFor);
    else if (s.scroll) await page.locator(s.scroll).scrollIntoViewIfNeeded();
    else if (s.wait) await page.waitForTimeout(s.wait);
    else throw new Error(`unknown step ${JSON.stringify(s)}`);
  }
}

const browser = await chromium.launch();
let failed = 0;
const done = [];
for (const screen of manifest.screens) {
  if (only && !only.includes(screen.id)) continue;
  for (const w of viewports) {
    const key = `${slug(screen.id)}@${w}`;
    const ctx = await browser.newContext({ viewport: { width: w, height: 800 }, deviceScaleFactor: 1, reducedMotion: 'reduce', locale: d.locale, timezoneId: d.timezone });
    const page = await ctx.newPage();
    const requests = [];
    const consoleErrors = [];
    page.on('response', (r) => {
      const t = r.request().resourceType();
      if (t === 'xhr' || t === 'fetch') requests.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`);
    });
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200)); });
    try {
      if (d.freezeTime) await page.clock.install({ time: new Date(d.freezeTime) });
      if (screen.auth) await runSteps(page, manifest.auth?.[screen.auth]?.steps);
      const res = await page.goto(base + screen.path, { waitUntil: 'load' });
      await runSteps(page, screen.steps);
      await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
      await page.addStyleTag({ content: FREEZE_CSS });
      const mask = [...(d.mask || []), ...(screen.mask || [])];
      if (mask.length) await page.addStyleTag({ content: `${mask.join(',')}{visibility:hidden!important}` });
      await page.waitForTimeout(screen.waitMs ?? d.waitMs);
      await page.screenshot({ path: `${outDir}/${key}.png`, fullPage: screen.fullPage ?? d.fullPage });
      const info = await page.evaluate((sels) => {
        const tokens = {};
        for (const s of sels) {
          const el = document.querySelector(s);
          if (!el) continue;
          const c = getComputedStyle(el);
          tokens[s] = { fontFamily: c.fontFamily, fontSize: c.fontSize, fontWeight: c.fontWeight, lineHeight: c.lineHeight, letterSpacing: c.letterSpacing, color: c.color, backgroundColor: c.backgroundColor, borderRadius: c.borderRadius, padding: c.padding, margin: c.margin };
        }
        return { title: document.title, lang: document.documentElement.lang, text: document.body.innerText, tokens };
      }, TOKEN_SELECTORS);
      let a11y = '';
      try { a11y = await page.locator('body').ariaSnapshot(); } catch { /* optional */ }
      writeJson(`${outDir}/${key}.json`, { id: screen.id, viewport: w, status: res?.status() ?? null, url: page.url().replace(base, ''), ...info, a11y, requests, consoleErrors });
      done.push(key);
    } catch (e) {
      failed++;
      console.error(`FAIL ${key}: ${e.message.split('\n')[0]}`);
    }
    await ctx.close();
  }
}
await browser.close();
mergeReport(`capture_${side}`, { captured: done.length, failed });
console.log(`${side}: captured ${done.length} view(s), ${failed} failed -> parity/shots/${side}/`);
process.exit(failed ? 1 : 0);
