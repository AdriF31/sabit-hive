// Take the documentation screenshots of the demo hive (site/demo/run.sh) with the hive's own browser MCP server.
//   node site/demo/shoot.mjs            all shots
//   node site/demo/shoot.mjs board mobile   only these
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
  await b.call('wait_for', { selector: '#c-now h2' });
  await b.call('wait_for', { ms: 2500 });
};
const tab = (name) => b.call('click', { selector: '#t-' + name });
const click = (sel) => b.call('click', { selector: sel });
const wait = (ms = 700) => b.call('wait_for', { ms });
const run = (expression) => b.call('evaluate', { expression });
const shot = async (name, o = {}) => { await run('window.scrollTo(0, 0)'); return b.call('screenshot', { save_to: OUT + name + '.png', ...o }); };
// Stop the activity list from following new events and show it from the top.
const top = async () => { await run('(() => { const f = document.querySelector("#f-follow"); if (f && f.checked) f.click(); window.scrollTo(0, 0); return 1; })()'); await wait(400); };
// Open a document in the Docs tab the way a person does: the tab, the group, the entry.
const doc = async (group, entry, ms = 1500) => {
  await tab('docs'); await wait(600);
  await click(`summary:has-text("${group}")`);
  await click(`role=link[name=/^${entry}/]`);
  await wait(ms);
  await run('window.scrollTo(0, 0)'); await wait(300);
};
const menu = async (id) => { await click('#menu-btn'); await click(id); await wait(900); };
const NEEDS = '/?project=pasar-roti';

const SHOTS = {
  async board() { await go(NEEDS, 1440, 1000); await shot('monitor-board'); },
  async 'board-dark'() { await go(NEEDS, 1440, 1000, 'dark'); await shot('monitor-board-dark'); },
  async history() { await go(NEEDS, 1440, 1000); await click('.card[data-id="BL-003"] .hist summary'); await click('.card[data-id="BL-001"] .hist summary').catch(() => {}); await wait(400); await shot('monitor-board-history'); },
  async menu() { await go(NEEDS, 1440, 700); await click('#menu-btn'); await wait(400); await shot('monitor-menu'); },
  async activity() { await go(NEEDS, 1440, 1000); await tab('feed'); await top(); await shot('monitor-activity'); },
  async 'activity-tools'() { await go(NEEDS, 1440, 1000); await tab('feed'); await click('role=button[name="Tool calls"]'); await wait(); await top(); await shot('monitor-activity-tools'); },
  async interactions() { await go(NEEDS, 1440, 1200); await tab('graph'); await wait(1200); await shot('monitor-interactions'); },
  async decisions() { await go(NEEDS, 1440, 700); await tab('dec'); await wait(); await shot('monitor-decisions'); },
  async 'docs-gallery'() { await go(NEEDS, 1440, 1100); await doc('Mockups', 'Mockup gallery', 2500); await shot('docs-gallery'); },
  async 'docs-erd'() { await go(NEEDS, 1440, 1100); await doc('Database and ERD', 'ERD', 3000); await shot('docs-erd'); },
  async 'docs-req'() { await go(NEEDS, 1440, 1100); await doc('Requirements', 'REQ-001'); await shot('docs-requirement'); },
  async viewer() {
    await go(NEEDS, 1440, 1100); await doc('Mockups', 'Mockup gallery', 1500);
    await click('role=button[name="Open MK-001"]'); await wait(2500);
    await shot('viewer-single');
    await click('role=button[name="All"]'); await wait(2500); await shot('viewer-all');
  },
  async 'goal'() { await go(NEEDS, 1440, 900); await click('#new-goal'); await wait(600); await shot('dialog-goal'); },
  async 'new-project'() { await go(NEEDS, 1440, 1000); await menu('#mi-project'); await b.call('fill', { selector: '#project-name', value: 'my-bakery' }); await wait(400); await shot('dialog-new-project'); },
  async manage() { await go(NEEDS, 1440, 900); await menu('#mi-manage'); await shot('dialog-manage'); },
  async notifications() {
    await go(NEEDS, 1440, 1250);
    const post = (path, body) => run(`fetch(${JSON.stringify(path)}, {method:'POST', headers:{'Content-Type':'application/json','X-Swarm':'1'}, body: ${JSON.stringify(JSON.stringify(body))}}).then(r => r.status)`);
    const list = JSON.parse(await run("fetch('/api/notifications').then(r => r.json())"));
    if (!list.subscribers.length) {
      await post('/api/notifications/subscribers', { email: 'owner@example.com', name: 'Owner', enabled: true, allProjects: true, projects: [] });
      await post('/api/notifications/subscribers', { email: 'baker@example.com', name: 'Baker', enabled: true, allProjects: false, projects: ['pasar-roti'] });
      await post('/api/notifications/subscribers', { email: 'advisor@example.com', name: 'Thesis advisor', enabled: false, allProjects: false, projects: ['tesis-demo'] });
    }
    await menu('#mi-notify'); await wait(900); await shot('dialog-notifications');
  },
  async thesis() { await go('/?project=tesis-demo', 1440, 1000); await shot('thesis-board'); },
  async files() { await go('/?project=tesis-demo', 1440, 1000); await tab('files'); await wait(1200); await shot('thesis-files'); },
  async output() { await go('/?project=tesis-demo', 1440, 1000); await tab('output'); await wait(1200); await click('span.n:has-text("thesis.BL-004.docx")'); await wait(3500); await shot('thesis-output'); },
  async mobile() { await go(NEEDS, 390, 844); await shot('monitor-mobile'); },
  async 'mobile-menu'() { await go(NEEDS, 390, 844); await click('#menu-btn'); await wait(400); await shot('monitor-mobile-menu'); },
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
