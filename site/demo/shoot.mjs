// Take the documentation screenshots of the demo hive (site/demo/run.sh) with the hive's own browser MCP server.
//   node site/demo/shoot.mjs            all shots
//   node site/demo/shoot.mjs feed items only these
import { startBrowser } from './mcpclient.mjs';

const BASE = process.env.DEMO_URL || 'http://127.0.0.1:7790';
const OUT = 'site/assets/img/';
const b = startBrowser();
const only = process.argv.slice(2);

const go = async (path, w = 1440, h = 900, scheme = 'light') => {
  await b.call('emulate', { color_scheme: scheme });
  await b.call('resize', { width: w, height: h });
  await b.call('navigate', { url: BASE + '/api/browser' }); // leave the page, so a link that differs only by #hash loads again
  await b.call('navigate', { url: BASE + path });
  await b.call('wait_for', { selector: '#run-state' });
  await b.call('wait_for', { ms: 2500 });
};
const tab = (name) => b.call('click', { selector: `role=tab[name="${name}"]` });
const click = (sel) => b.call('click', { selector: sel });
const wait = (ms = 700) => b.call('wait_for', { ms });
// Stop the feed from following new events and show it from the top.
const top = async () => { await b.call('evaluate', { expression: '(() => { const f = document.querySelector("input[type=checkbox]"); if (f && f.checked) f.click(); window.scrollTo(0, 0); document.querySelectorAll("*").forEach((e) => { if (e.scrollTop) e.scrollTop = 0; }); return 1; })()' }); await wait(400); };
// Open a document in the Docs tab the way a person does: the tab, the group, the entry.
const doc = async (group, entry, ms = 1500) => {
  await tab('Docs'); await wait(600);
  await click(`summary:has-text("${group}")`);
  await click(`role=link[name=/^${entry}/]`);
  await wait(ms);
  await b.call('evaluate', { expression: 'window.scrollTo(0, 0)' }); await wait(300);
};
const shot = async (name, o = {}) => { await b.call('evaluate', { expression: 'window.scrollTo(0, 0)' }); return b.call('screenshot', { save_to: OUT + name + '.png', ...o }); };

const SHOTS = {
  async feed() { await go('/?project=pasar-roti'); await top(); await shot('monitor-feed'); },
  async 'feed-dark'() { await go('/?project=pasar-roti', 1440, 900, 'dark'); await top(); await shot('monitor-feed-dark'); },
  async 'feed-tools'() { await go('/?project=pasar-roti'); await click('role=button[name="Tool calls"]'); await wait(); await top(); await shot('monitor-feed-tools'); },
  async items() { await go('/?project=pasar-roti'); await tab('Items'); await wait(); await shot('monitor-items'); },
  async interactions() { await go('/?project=pasar-roti', 1440, 1200); await tab('Interactions'); await wait(1200); await shot('monitor-interactions'); },
  async decisions() { await go('/?project=pasar-roti'); await tab('Decisions'); await wait(); await shot('monitor-decisions'); },
  async docs() { await go('/?project=pasar-roti'); await tab('Docs'); await wait(1200); await shot('monitor-docs'); },
  async 'docs-gallery'() { await go('/?project=pasar-roti', 1440, 1100); await doc('Mockups', 'Mockup gallery', 2500); await shot('docs-gallery'); },
  async 'docs-erd'() { await go('/?project=pasar-roti', 1440, 1100); await doc('Database and ERD', 'ERD', 3000); await shot('docs-erd'); },
  async 'docs-req'() { await go('/?project=pasar-roti', 1440, 1100); await doc('Requirements', 'REQ-001'); await shot('docs-requirement'); },
    async 'new-project'() { await go('/?project=pasar-roti'); await click('#new-project'); await wait(800); await b.call('fill', { selector: 'dialog[open] input', value: 'my-bakery' }); await wait(400); await shot('dialog-new-project'); },
  async manage() { await go('/?project=pasar-roti'); await click('#manage-project'); await wait(800); await shot('dialog-manage'); },
  async notifications() {
    await go('/?project=pasar-roti', 1440, 1250);
    const post = (path, body) => b.call('evaluate', { expression: `fetch(${JSON.stringify(path)}, {method:'POST', headers:{'Content-Type':'application/json','X-Swarm':'1'}, body: ${JSON.stringify(JSON.stringify(body))}}).then(r => r.status)` });
    const list = JSON.parse(await b.call('evaluate', { expression: "fetch('/api/notifications').then(r => r.json())" }));
    if (!list.subscribers.length) {
      await post('/api/notifications/subscribers', { email: 'owner@example.com', name: 'Owner', enabled: true, allProjects: true, projects: [] });
      await post('/api/notifications/subscribers', { email: 'baker@example.com', name: 'Baker', enabled: true, allProjects: false, projects: ['pasar-roti'] });
      await post('/api/notifications/subscribers', { email: 'advisor@example.com', name: 'Thesis advisor', enabled: false, allProjects: false, projects: ['tesis-demo'] });
    }
    await click('#open-notify'); await wait(1500); await shot('dialog-notifications');
  },
  async thesis() { await go('/?project=tesis-demo'); await top(); await shot('thesis-feed'); },
  async files() { await go('/?project=tesis-demo'); await tab('Files'); await wait(1200); await shot('thesis-files'); },
  async output() { await go('/?project=tesis-demo'); await tab('Output'); await wait(1200); await click('span.n:has-text("thesis.BL-004.docx")'); await wait(3500); await shot('thesis-output'); },
  async viewer() {
    await go('/?project=pasar-roti', 1440, 1100); await doc('Mockups', 'Mockup gallery', 1500);
    await click('role=button[name="Open MK-001"]'); await wait(2500);
    await shot('viewer-single');
    await click('role=button[name="All"]'); await wait(2500); await shot('viewer-all');
  },
  async mobile() { await go('/?project=pasar-roti', 390, 844); await top(); await shot('monitor-mobile'); },
};

try {
  const names = only.length ? only : Object.keys(SHOTS);
  for (const n of names) {
    if (!SHOTS[n]) throw new Error('no shot called ' + n);
    process.stdout.write(n + ' ... ');
    await SHOTS[n]();
    console.log('ok');
  }
} finally { b.close(); }
