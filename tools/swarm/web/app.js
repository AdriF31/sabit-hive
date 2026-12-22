"use strict";

// Everything an agent wrote is untrusted text. Nodes are built with textContent only.
const $ = (id) => document.getElementById(id);

/* Stages come from the project's preset. Until the first state arrives, a project is software-engineering. */
const FALLBACK_STAGES = ["spec", "mockup", "api", "build", "verify", "uat", "userdocs", "done"];
const pipelines = () => (state && state.preset && state.preset.pipelines) || [];
const pipelineFor = (kind) => pipelines().find((p) => p.name === kind) || pipelines().find((p) => p.name === (state.preset || {}).defaultPipeline);
/* Every stage any pipeline uses, the default pipeline's first. */
function allStages() {
  const ps = pipelines();
  if (!ps.length) return FALLBACK_STAGES;
  const out = [...pipelineFor("").stages];
  for (const p of ps) p.stages.forEach((s, i) => {
    if (out.includes(s)) return;
    const j = i > 0 ? out.indexOf(p.stages[i - 1]) : -1;
    out.splice(j >= 0 ? j + 1 : out.length, 0, s);
  });
  return out;
}

let state = null;
let events = [];
let lastSeq = 0;
let renderedSeq = 0;
let eventsLoaded = false;
let eventsFailed = false;
let projects = [];
let projectsMeta = { dir: "", dirExists: true, monitorOnly: false };
let cur = null;
let es = null;
let switchSeq = 0;
let ready = false;

const api = (path) => `/api/projects/${encodeURIComponent(cur)}${path}`;

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

const short = (n) => (n || "").replace(/^swarm-/, "");
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const clock = (ts) => new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

async function post(path, body) {
  const r = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Swarm": "1" },
    body: JSON.stringify(body || {}),
  });
  if (!r.ok) throw new Error(httpProblem(r.status, await r.text()));
  return r.json();
}

/* ---------- state ---------- */

function setPill(text, cls) {
  const p = $("run-state");
  p.textContent = text;
  p.className = "pill" + (cls ? " " + cls : "");
}

async function refreshState() {
  if (!cur) return;
  const mine = cur;
  try {
    const r = await fetch(api("/state"));
    if (!r.ok) throw new Error(r.statusText);
    const s = await r.json();
    if (mine !== cur) return;
    state = s;
  } catch (e) {
    setPill("Server unreachable", "paused");
    return;
  }
  renderState();
}

/* ---------- projects ---------- */

async function refreshProjects() {
  try {
    const r = await fetch("/api/projects");
    if (!r.ok) throw new Error(r.statusText);
    projectsMeta = await r.json();
  } catch (e) {
    setPill("Server unreachable", "paused");
    return;
  }
  projects = projectsMeta.projects;
  renderProjectSwitch();
  const asked = new URLSearchParams(location.search).get("project");
  const want = projects.some((p) => p.name === cur) ? cur
    : projects.some((p) => p.name === asked) ? asked
    : projects.length ? projects[0].name : null;
  if (!ready || want !== cur) { ready = true; await selectProject(want); }
  else if (state) renderAlerts();
}

function renderProjectSwitch() {
  const sel = $("project");
  const sig = projects.map((p) => `${p.name}:${p.escalated}`).join("|");
  sel.hidden = projects.length === 0;
  $("new-project").hidden = projectsMeta.monitorOnly || projects.length === 0;
  $("manage-project").hidden = projectsMeta.monitorOnly || projects.length === 0;
  if (sel.dataset.sig !== sig) {
    sel.dataset.sig = sig;
    sel.replaceChildren(...projects.map((p) => h("option", { value: p.name }, p.escalated ? `${p.name} (${p.escalated} need you)` : p.name)));
  }
  if (cur) sel.value = cur;
}

async function selectProject(name) {
  const mine = ++switchSeq;
  if (es) { es.close(); es = null; }
  cur = name;
  state = null; events = []; lastSeq = 0; renderedSeq = 0; eventsLoaded = false; eventsFailed = false;
  $("feed").replaceChildren();
  $("alerts").replaceChildren();
  $("alerts").dataset.sig = "";
  $("f-run").value = "";
  $("f-agent").value = "";
  $("f-item").value = "";
  $("f-q").value = "";
  $("i-q").value = "";
  $("b-q").value = "";
  ig.node = null; ig.sig = ""; ig.tableSig = ""; ig.limit = 50;
  uploads = null;
  outputs = null; outSel = null;
  $("out-list").replaceChildren();
  $("out-view").replaceChildren(h("p", { class: "empty" }, "Select a file."));
  $("files-slots").replaceChildren();
  $("files-next").hidden = true;
  fv.limit = { tasks: 200, tools: 200 };
  clearToasts();
  const u = new URL(location.href);
  if (name) u.searchParams.set("project", name); else u.searchParams.delete("project");
  history.replaceState(null, "", u);
  if (name) $("project").value = name;

  const has = !!name;
  $("workspace").hidden = !has;
  $("no-project").hidden = has;
  if (!has) {
    const m = projectsMeta;
    $("no-project-text").textContent = m.monitorOnly ? "This monitor is read-only, and nothing was found in " + m.dir + "."
      : m.dirExists ? `Each project gets its own folder in ${m.dir}, its own goals and its own agents.`
      : `${m.dir} does not exist or is not writable.`;
    $("no-project-new").hidden = m.monitorOnly;
    $("toggle-run").hidden = true;
    $("new-goal").hidden = true;
    setPill(m.monitorOnly ? "Monitor only" : "Idle");
    $("autonomy").textContent = "";
    $("credits").textContent = "";
    $("rail").replaceChildren();
    return;
  }
  renderFeedEmpty();
  await refreshState();
  if (mine !== switchSeq) return;
  try {
    const r = await fetch(api("/events?limit=1500"));
    if (!r.ok) throw new Error(r.statusText);
    const evs = await r.json();
    if (mine !== switchSeq) return;
    events = evs;
    lastSeq = events.length ? events[events.length - 1].seq : 0;
    eventsLoaded = true;
    renderFeed(true);
    renderGraph();
  } catch (e) {
    if (mine !== switchSeq) return;
    eventsFailed = true;
    renderFeedEmpty();
    return;
  }
  es = new EventSource(api(`/stream?since=${lastSeq}`));
  es.onmessage = (m) => onEvent(JSON.parse(m.data));
  es.onerror = () => setPill("Reconnecting", "paused");
  es.onopen = () => { if (state) renderState(); };
}

function renderState() {
  const running = state.agents.filter((a) => a.status === "running").length;
  const pinfo = projects.find((p) => p.name === cur);
  const settingUp = !!pinfo && pinfo.setup === "running";
  if (state.monitorOnly) setPill("Monitor only");
  else if (settingUp) setPill("Setting up", "paused");
  else if (state.paused) setPill("Paused", "paused");
  else setPill(running ? `Running ${running}` : "Idle", running ? "running" : "");
  $("autonomy").textContent = `autonomy ${state.autonomy}`;
  $("credits").textContent = `today ${(state.dayCredits || 0).toFixed(1)}` + (state.maxCreditsPerDay ? ` of ${state.maxCreditsPerDay}` : "") + " credits"
    + (state.maxCredits ? `, session ${state.credits.toFixed(1)} of ${state.maxCredits}` : "");
  $("toggle-run").hidden = state.monitorOnly || settingUp;
  $("toggle-run").textContent = state.paused ? "Resume" : "Pause";
  $("new-goal").hidden = state.monitorOnly;

  renderRail();
  renderAgents();
  renderAlerts();
  renderItems();
  renderDecisions();
  fillSelect($("f-agent"), state.agents.map((a) => a.name));
  fillSelect($("f-item"), state.items.map((i) => i.id));
  renderGraph();
  renderFeedEmpty();
  renderFilesTab();
}

function fillSelect(sel, values) {
  const cur = sel.value;
  const have = [...sel.options].slice(1).map((o) => o.value).join();
  if (have === values.join()) return;
  sel.replaceChildren(h("option", { value: "" }, "All"), ...values.map((v) => h("option", { value: v }, v)));
  sel.value = values.includes(cur) ? cur : "";
}

function stageOf(it) {
  return it.status === "done" ? "done" : it.stage;
}

/* The header rail: one segment per stage, count of items, one flag word. */
function renderRail() {
  const runningItems = new Set(state.agents.filter((a) => a.status === "running" && a.item).map((a) => a.item));
  const cells = allStages().map((st) => {
    const here = state.items.filter((i) => stageOf(i) === st);
    let flag = "", cls = here.length ? "" : "none";
    if (here.some((i) => i.status === "escalated")) { flag = "escalated"; cls = "stop"; }
    else if (here.some((i) => i.status === "blocked" || i.status === "needs-review")) { flag = here.some((i) => i.status === "needs-review") ? "needs review" : "blocked"; cls = "wait"; }
    else if (here.some((i) => runningItems.has(i.id))) { flag = "running"; cls = "run"; }
    return h("li", { class: cls },
      h("div", { class: "n" }, here.length),
      h("div", { class: "s" }, st),
      h("div", { class: "f" }, flag));
  });
  $("rail").replaceChildren(...cells);
}

function renderAgents() {
  if (!state.agents.length) {
    $("agents").replaceChildren(h("li", { class: "empty" }, "No agents in .agents/agents or .kiro/agents."));
    return;
  }
  $("agents").replaceChildren(...state.agents.map((a) =>
    h("li", { class: "agent " + a.status },
      h("button", { type: "button", "aria-label": `Show ${short(a.name)} in the feed`, onclick: () => { $("f-agent").value = a.name; showTab("feed"); renderFeed(true); } },
        h("div", { class: "name" }, h("span", { class: "dot", "aria-hidden": "true" }), short(a.name)),
        h("div", { class: "state" }, a.status === "running" ? `${a.mode} on ${a.item || "goal"}` : "Idle"),
        a.last ? h("div", { class: "last" }, a.last) : null))));
}

function renderAlerts() {
  const out = [];
  const info = projects.find((p) => p.name === cur);
  const setup = info ? info.setup : "";
  for (const [key, cli] of [["kiro", projectsMeta.kiro], ["agy", projectsMeta.agy]]) {
    if (cli && !cli.ok) {
      out.push(h("div", { class: "alert", role: "alert", "data-key": key + ":" + cli.message },
        h("strong", {}, "Agents are on hold"), cli.message));
    }
  }
  if (setup === "running") {
    out.push(h("div", { class: "alert warn", role: "status", "data-key": "setup:running" },
      h("strong", {}, `Setting up ${cur}`), "Installing dependencies and creating the database. Agents start when this finishes."));
  } else if (setup === "failed") {
    out.push(h("div", { class: "alert", role: "alert", "data-key": "setup:failed" },
      h("strong", {}, `Setup of ${cur} failed`), info.setupMsg || "See the feed for the output.",
      h("div", { class: "row" }, h("button", { type: "button", onclick: () => post(api("/setup")).then(refreshProjects) }, "Retry setup"))));
  }
  for (const o of projects.filter((p) => p.name !== cur && p.escalated > 0)) {
    out.push(h("div", { class: "alert", role: "alert", "data-key": `other:${o.name}:${o.escalated}` },
      h("strong", {}, `${o.name} needs you`), `${o.escalated} escalated ${o.escalated === 1 ? "item" : "items"}.`,
      h("div", { class: "row" }, h("button", { type: "button", onclick: () => selectProject(o.name) }, `Open ${o.name}`))));
  }
  if (state.paused && state.pauseReason && !state.pauseReason.startsWith("paused from") && setup !== "running" && setup !== "failed") {
    out.push(h("div", { class: "alert warn", role: "alert" },
      h("strong", {}, "Hive paused"), state.pauseReason,
      h("div", { class: "row" }, h("button", { type: "button", onclick: () => post(api("/resume")).then(refreshState) }, "Resume"))));
  }
  for (const p of state.problems || []) {
    const gaveUp = p.repairs >= 2;
    out.push(h("div", { class: "alert" + (gaveUp ? "" : " warn"), role: gaveUp ? "alert" : "status", "data-key": "doc:" + p.path + ":" + p.repairs },
      h("strong", {}, `${p.path} is not valid`),
      h("ul", {}, p.issues.map((i) => h("li", {}, i))),
      gaveUp ? "Automatic repair did not fix it. Edit the file, then it is picked up on the next check."
        : p.repairs ? "Repair run started." : "The product owner repairs it next. Until then it is not routed."));
  }
  for (const g of state.goals.filter((x) => x.status === "stuck")) {
    out.push(h("div", { class: "alert", role: "alert", "data-key": g.file },
      h("strong", {}, `Goal ${g.file} was not planned`),
      "Planning failed repeatedly. Check the feed, then retry.",
      h("div", { class: "row" }, h("button", { type: "button", onclick: () => post(api(`/goals/${encodeURIComponent(g.file)}/retry`)).then(refreshState) }, "Retry"))));
  }
  for (const it of state.items.filter((i) => i.status === "escalated")) {
    const ta = h("textarea", { rows: 3, id: `reply-${it.id}` });
    const err = h("div", { class: "err", role: "alert" });
    const review = (it.escalation || "").startsWith("E8");
    const approve = h("button", { type: "button", class: "primary", onclick: () => send(ta.value.trim() ? "Changes requested: " + ta.value.trim() : "Approved. Release to the next stage.") }, "Approve");
    ta.addEventListener("input", () => { approve.textContent = ta.value.trim() ? "Request changes" : "Approve"; });
    const send = async (text) => {
      try { await post(api(`/escalations/${encodeURIComponent(it.id)}/answer`), { text }); refreshState(); }
      catch (e) { err.textContent = e.message; }
    };
    out.push(h("div", { class: "alert", role: "alert", "data-key": it.id },
      h("strong", {}, `${it.id} ${it.title}`),
      it.escalation || "No reason recorded.",
      h("label", { for: ta.id }, review ? "Changes you want (leave empty to approve)" : "Reply"), ta, err,
      h("div", { class: "row" },
        review ? h("button", { type: "button", onclick: () => { showTab("docs"); showDoc("view:gallery"); } }, "Open mockups") : null,
        review ? approve : null,
        review ? null : h("button", { type: "button", class: "primary", onclick: () => send(ta.value) }, "Send reply"))));
  }
  // Rebuild only when the set of alerts changes, so typed text survives a refresh.
  const sig = out.map((n) => n.dataset.key || n.textContent).join("|");
  if (sig !== $("alerts").dataset.sig) {
    $("alerts").dataset.sig = sig;
    $("alerts").replaceChildren(...out);
  }
}

function track(it) {
  const pl = pipelineFor(it.kind);
  const stages = pl ? pl.stages : FALLBACK_STAGES;
  const idx = stages.indexOf(stageOf(it));
  const segs = stages.map((_, i) => h("i", { class: i < idx || (i === idx && it.status === "done") ? "past" : i === idx ? "now" : "" }));
  return h("span", { class: "track", role: "img", "aria-label": `Stage ${stageOf(it)}, ${idx + 1} of ${stages.length}` }, segs);
}

function initBoard() {
  $("b-q").addEventListener("input", renderItems);
}

function renderItems() {
  const q = $("b-q").value;
  const items = state.items.filter((it) => matchesQuery(q, [it.id, it.title, it.stage, it.status, it.owner, it.kind, it.req].join("\n")));
  $("board-empty").textContent = state.items.length ? "No items match." : "No items. Add a goal.";
  $("board-empty").hidden = items.length > 0;
  $("board").replaceChildren(...items.map((it) => {
    const hand = it.handoffs || [], qs = it.questions || [];
    return h("li", { class: "item" + (it.status === "done" ? " done" : "") },
      h("div", { class: "head" }, h("span", { class: "id" }, it.id), h("span", { class: "t" }, it.title), it.kind && state.preset && it.kind !== state.preset.defaultPipeline ? h("span", { class: "mono" }, it.kind) : null),
      h("div", { class: "line" }, track(it), h("span", {}, stageOf(it)), h("span", {}, short(it.owner)),
        h("span", { class: "badge " + it.status }, (it.status || "ready").replace("-", " ")),
        it.req && it.req !== "TBD" ? h("span", { class: "mono" }, it.req) : null, it.size ? h("span", { class: "mono" }, it.size) : null),
      (hand.length || qs.length) ? h("details", {},
        h("summary", {}, `${plural(hand.length, "handoff")}, ${plural(qs.length, "question")}`),
        h("ul", {},
          hand.map((r) => h("li", {}, `${short(r[1])} to ${short(r[2])}: ${r[3] || ""}`)),
          qs.map((q) => h("li", {}, `${short(q[1])} asks ${short(q[2])}: ${q[3] || ""} (${q[5] || "open"})`)))) : null);
  }));
}

function renderDecisions() {
  const ul = $("decisions");
  $("dec-empty").hidden = state.decisions.length > 0;
  $("dec-note").hidden = state.decisions.length === 0;
  ul.replaceChildren(...state.decisions.map((d) => h("li", {},
    h("strong", {}, `${d.id} ${d.title}`), d.assumption ? " (assumption)" : "",
    h("div", { class: "meta" }, `${short(d.by)}, ${d.date}, ${d.path}`))));
}

/* ---------- docs viewer ---------- */

let docs = [];
let docPath = null;
let docsFor = null;
const docUrl = (path) => api("/docs/file?path=" + encodeURIComponent(path));

async function loadDocs() {
  try {
    const r = await fetch(api("/docs"));
    if (!r.ok) throw new Error(r.statusText);
    docs = await r.json();
    docsFor = cur;
  } catch (e) { docs = []; }
  renderDocList();
}

function openDocsTab() {
  if (docsFor !== cur) { docPath = null; $("doc-view").replaceChildren(h("p", { class: "empty" }, "Select a document.")); }
  loadDocs().then(() => {
    const want = decodeURIComponent((location.hash.match(/doc=([^&]+)/) || [])[1] || "");
    if (!docPath && want && (want.startsWith("view:") || docs.some((d) => d.path === want))) showDoc(want);
    else if (docPath) showDoc(docPath, true);
  });
}

const SECTIONS = [
  ["requirements", "Requirements"], ["backlog", "Backlog"], ["project", "Brief and design system"], ["mockups", "Mockups"],
  ["database", "Database and ERD"], ["diagrams", "Diagrams"], ["api", "API"], ["decisions", "Decisions"], ["adr", "ADRs"],
  ["user", "User docs"],
];
// Entries that are views, not files.
const VIEWS = {
  backlog: [{ path: "view:board", title: "Backlog board", kind: "view" }],
  mockups: [{ path: "view:gallery", title: "Mockup gallery", kind: "view" }],
};
const sectionLabel = (g) => (SECTIONS.find((s) => s[0] === g) || [g, g])[1];

function renderDocList() {
  const q = $("doc-q").value.trim().toLowerCase();
  const list = $("doc-list");
  const groups = new Map(SECTIONS.map((s) => [s[0], []]));
  for (const d of docs) {
    if (d.group === "mockups" && d.kind === "html") continue;
    if (q && !(d.path.toLowerCase().includes(q) || d.title.toLowerCase().includes(q))) continue;
    if (!groups.has(d.group)) groups.set(d.group, []);
    groups.get(d.group).push(d);
  }
  for (const [g, v] of Object.entries(VIEWS)) if (!q && groups.has(g) && (groups.get(g).length || docs.length)) groups.set(g, [...v, ...groups.get(g)]);
  for (const [g, items] of [...groups]) if (!items.length) groups.delete(g);
  $("doc-empty").hidden = groups.size > 0;
  $("doc-empty").textContent = docs.length ? "No match." : "No documents yet.";
  list.replaceChildren(...[...groups].map(([g, items]) => {
    const files = items.filter((d) => d.kind !== "view").length;
    return h("details", { open: q || items.some((d) => d.path === docPath) },
      h("summary", {}, sectionLabel(g), h("span", { class: "n" }, String(files))),
      h("ul", {}, items.map((d) => h("li", {},
        h("a", {
          href: "#doc=" + encodeURIComponent(d.path),
          "aria-current": d.path === docPath ? "page" : false,
          title: d.path,
          onclick: (ev) => { ev.preventDefault(); showDoc(d.path); },
        }, d.title, d.kind === "view" ? null : h("span", { class: "p" }, d.path.split("/").slice(1).join("/")))))));
  }));
}

async function showDoc(path, quiet) {
  diagramFrames.clear();
  const d = docs.find((x) => x.path === path) || (path.startsWith("view:") ? { kind: "view", title: path } : null);
  docPath = path;
  history.replaceState(null, "", "#doc=" + encodeURIComponent(path));
  if (!quiet) renderDocList();
  const view = $("doc-view");
  if (path === "view:board") { renderBoard(view); return; }
  if (path === "view:gallery") { renderGallery(view); return; }
  if (d && d.kind === "html") { renderPage(view, path, d); return; }
  try {
    const r = await fetch(docUrl(path));
    if (!r.ok) throw new Error((await r.text()).trim() || r.statusText);
    const text = await r.text();
    if (docPath !== path) return;
    const body = h("div", { class: "md" });
    if (d && d.kind === "text") body.append(h("pre", {}, h("code", {}, text)));
    else renderMarkdown(text, body, path);
    view.replaceChildren(docHead(path, d), body);
    if (!quiet) { view.scrollTop = 0; view.focus({ preventScroll: true }); }
  } catch (e) {
    view.replaceChildren(h("p", { class: "err" }, "Cannot open " + path + ": " + e.message));
  }
}

function docHead(path, d) {
  return h("header", { class: "doc-head" },
    h("span", { class: "mono" }, path),
    d ? h("span", { class: "meta" }, new Date(d.mtime * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })) : null,
    h("a", { href: docUrl(path), target: "_blank", rel: "noopener" }, "Open raw"));
}

// Resolve a link or image target against the document that holds it. Returns a root-relative path or null.
function resolveDocPath(from, target) {
  const parts = from.split("/").slice(0, -1);
  for (const seg of target.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") { if (!parts.length) return null; parts.pop(); } else parts.push(seg);
  }
  return parts.join("/");
}

function inline(text, from) {
  const out = [];
  const re = /(`[^`]+`)|(!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\))|(\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\))|(\*\*([^*]+)\*\*)|(\*([^*\s][^*]*)\*)|(<(https?:\/\/[^>\s]+)>)/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1]) out.push(h("code", {}, m[1].slice(1, -1)));
    else if (m[2]) {
      const t = m[4];
      if (/^(https?:|data:|\/\/)/i.test(t)) out.push(h("span", { class: "img-ext" }, "[image: " + (m[3] || t) + "]"));
      else { const p = resolveDocPath(from, t.split("#")[0]); out.push(p ? h("img", { src: docUrl(p), alt: m[3] || "", loading: "lazy" }) : m[3]); }
    } else if (m[5]) out.push(linkNode(m[6], m[7], from));
    else if (m[8]) out.push(h("strong", {}, m[9]));
    else if (m[10]) out.push(h("em", {}, m[11]));
    else if (m[12]) out.push(linkNode(m[13], m[13], from));
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function linkNode(label, target, from) {
  if (/^https?:\/\//i.test(target)) return h("a", { href: target, target: "_blank", rel: "noopener noreferrer" }, label);
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("//")) return label;
  if (target.startsWith("#")) return label;
  const p = resolveDocPath(from, target.split("#")[0]);
  const known = p && docs.find((d) => d.path === p);
  if (!known) return h("span", { class: "dead", title: target }, label);
  return h("a", { href: "#doc=" + encodeURIComponent(p), onclick: (ev) => { ev.preventDefault(); showDoc(p); } }, label);
}

function renderMarkdown(src, into, from) {
  let lines = src.replace(/\r\n?/g, "\n").split("\n");
  if (lines[0] === "---") {
    const end = lines.indexOf("---", 1);
    if (end > 0) {
      const rows = lines.slice(1, end).map((l) => l.match(/^([A-Za-z_][\w-]*):\s*(.*)$/)).filter(Boolean);
      if (rows.length) into.append(h("dl", { class: "fm" }, rows.flatMap((r) => [h("dt", {}, r[1]), h("dd", {}, r[2].replace(/^"|"$/g, ""))])));
      lines = lines.slice(end + 1);
    }
  }
  const cells = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
  const isRule = (l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
  const item = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    let m;
    if ((m = l.match(/^(```|~~~)\s*(\S*)/))) {
      const buf = [];
      i++;
      while (i < lines.length && !lines[i].startsWith(m[1])) buf.push(lines[i++]);
      i++;
      if (m[2] === "mermaid") into.append(diagramNode(buf.join("\n")));
      else into.append(h("pre", {}, h("code", {}, buf.join("\n"))));
    } else if ((m = l.match(/^(#{1,6})\s+(.*?)\s*#*$/))) {
      into.append(h("h" + Math.min(m[1].length + 1, 6), {}, inline(m[2], from)));
      i++;
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { into.append(h("hr")); i++; }
    else if (l.includes("|") && i + 1 < lines.length && isRule(lines[i + 1])) {
      const head = cells(l);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) rows.push(cells(lines[i++]));
      into.append(h("div", { class: "tbl" }, h("table", {},
        h("thead", {}, h("tr", {}, head.map((c) => h("th", { scope: "col" }, inline(c, from))))),
        h("tbody", {}, rows.map((r) => h("tr", {}, head.map((_, k) => h("td", {}, inline(r[k] || "", from)))))))));
    } else if (l.startsWith(">")) {
      const buf = [];
      while (i < lines.length && lines[i].startsWith(">")) buf.push(lines[i++].replace(/^>\s?/, ""));
      const bq = h("blockquote", {});
      renderMarkdown(buf.join("\n"), bq, from);
      into.append(bq);
    } else if (item.test(l)) {
      const base = l.match(item)[1].length;
      const ordered = /\d/.test(l.match(item)[2]);
      const list = h(ordered ? "ol" : "ul", {});
      while (i < lines.length) {
        const im = lines[i].match(item);
        if (!im || im[1].length < base) break;
        if (im[1].length > base) {
          const sub = [];
          while (i < lines.length && (item.test(lines[i]) ? lines[i].match(item)[1].length > base : /^\s+\S/.test(lines[i]))) sub.push(lines[i++]);
          const holder = h("div", {});
          renderMarkdown(sub.map((x) => x.slice(Math.min(base + 2, x.match(/^\s*/)[0].length))).join("\n"), holder, from);
          (list.lastChild || list.appendChild(h("li"))).append(...holder.childNodes);
          continue;
        }
        const task = im[3].match(/^\[( |x|X)\]\s+(.*)$/);
        list.append(h("li", {}, task ? [h("input", { type: "checkbox", disabled: true, checked: task[1] !== " ", "aria-label": task[1] !== " " ? "done" : "not done" }), " ", inline(task[2], from)] : inline(im[3], from)));
        i++;
      }
      into.append(list);
    } else {
      const buf = [l];
      i++;
      while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|```|~~~|>|\s*([-*+]|\d+[.)])\s)/.test(lines[i]) && !(lines[i].includes("|") && i + 1 < lines.length && isRule(lines[i + 1]))) buf.push(lines[i++]);
      into.append(h("p", {}, inline(buf.join(" "), from)));
    }
  }
}

// A page or mockup is shown at an exact viewport. The frame gets the real width and height, so its media queries
// fire as they would on that device, and the whole frame is scaled down to fit the panel. "Actual size" turns the
// scaling off and scrolls. "Fit" keeps the old behavior: the frame follows the width of the panel.
const VIEWPORTS = [["360", 360, 800, "Phone"], ["768", 768, 1024, "Tablet"], ["1280", 1280, 800, "Desktop"]];
const VP_GAP = 24;
let vpChoice = "fit";
let vpActual = false;
let vpWatch = null;

function vpSize(choice) {
  const v = VIEWPORTS.find((x) => x[0] === choice);
  if (v) return [v[1], v[2], v[3]];
  const w = Number(choice);
  return [w, w < 600 ? 800 : w < 1000 ? 1024 : 800, "Custom"];
}

function renderPage(view, path, d) {
  if (vpWatch) { vpWatch.disconnect(); vpWatch = null; }
  const stage = h("div", { class: "vp-stage", "aria-live": "polite" });
  const note = h("p", { class: "legend vp-note", role: "status" });
  const press = (el, on) => el.setAttribute("aria-pressed", on ? "true" : "false");
  const buttons = [];
  const choose = (c) => { vpChoice = c; layout(); };
  const mkBtn = (label, c, title) => {
    const b = h("button", { type: "button", "aria-pressed": "false", title: title || "", onclick: () => choose(c) }, label);
    b.dataset.choice = c;
    buttons.push(b);
    return b;
  };
  const actual = h("button", { type: "button", "aria-pressed": vpActual ? "true" : "false", title: "Show at 100% and scroll instead of scaling down", onclick: () => { vpActual = !vpActual; layout(); } }, "Actual size");
  const custom = h("input", { type: "number", id: "vp-custom", min: "280", max: "2560", step: "10", inputmode: "numeric", placeholder: "px", "aria-label": "Custom width in pixels" });
  custom.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); applyCustom(); } });
  const applyCustom = () => {
    const w = Math.round(Number(custom.value));
    if (w >= 280 && w <= 2560) choose(String(w));
    else note.textContent = "Width must be between 280 and 2560 px.";
  };
  const bar = h("div", { class: "vp", role: "group", "aria-label": "Preview size" },
    mkBtn("Fit", "fit", "The frame follows the width of this panel"),
    ...VIEWPORTS.map(([c, w, hh, name]) => mkBtn(c, c, `${name}: ${w} x ${hh} px`)),
    mkBtn("All", "all", "Phone, tablet and desktop side by side"),
    h("span", { class: "vp-sep" }), actual,
    h("label", { class: "vp-custom", for: "vp-custom" }, "Width"), custom,
    h("button", { type: "button", onclick: applyCustom }, "Set"));

  // The page's CSP forbids style attributes, so sizes are set through the style object, which it allows.
  const frameFor = (w, hh) => {
    const f = h("iframe", { class: "doc-frame", src: docUrl(path), sandbox: "", title: `${d.title} at ${w} px`, loading: "lazy" });
    f.style.width = w + "px";
    f.style.height = hh + "px";
    return f;
  };

  function layout() {
    const cw = stage.clientWidth || 600;
    for (const b of buttons) press(b, b.dataset.choice === vpChoice);
    press(actual, vpActual);
    stage.replaceChildren();
    if (vpChoice === "fit") {
      const f = h("iframe", { class: "doc-frame vp-fit", src: docUrl(path), sandbox: "", title: d.title });
      stage.append(f);
      note.textContent = `Fit: the page uses the width of this panel (${cw} px).`;
      return;
    }
    const items = vpChoice === "all" ? VIEWPORTS.map(([, w, hh, name]) => [w, hh, name]) : [vpSize(vpChoice)];
    const sum = items.reduce((n, [w]) => n + w, 0);
    // Side by side when that stays readable (40% or more), otherwise one under the other, each scaled on its own.
    const rowScale = Math.min(1, (cw - 2 - VP_GAP * (items.length - 1)) / sum);
    const stacked = !vpActual && items.length > 1 && rowScale < 0.4;
    const scales = items.map(([w]) => (vpActual ? 1 : stacked ? Math.min(1, (cw - 2) / w) : rowScale));
    const row = h("div", { class: "vp-row" + (vpActual ? " actual" : "") + (stacked ? " stacked" : "") });
    items.forEach(([w, hh, name], i) => {
      const scale = scales[i];
      const f = frameFor(w, hh);
      f.style.transform = `scale(${scale})`;
      const clip = h("div", { class: "vp-clip" }, f);
      clip.style.width = Math.round(w * scale) + "px";
      clip.style.height = Math.round(hh * scale) + "px";
      row.append(h("figure", { class: "vp-slot" }, clip,
        h("figcaption", { class: "legend" }, `${name} ${w} \u00d7 ${hh} px` + (scale < 0.995 ? `, shown at ${Math.round(scale * 100)}%` : ", actual size"))));
    });
    stage.append(row);
    const [w0, h0] = items[0];
    const shrunk = scales.some((s) => s < 0.995);
    note.textContent = items.length > 1
      ? `Each frame has the real width of its device, so the layout is the one that device would get${shrunk ? "; they are scaled down to fit this panel" : ""}.`
      : `The page is laid out at ${w0} px wide and ${h0} px tall${shrunk ? `, scaled to ${Math.round(scales[0] * 100)}% to fit this panel. Choose Actual size to see it at 100%.` : "."} Scroll inside the frame for the rest of the page.`;
  }

  view.replaceChildren(docHead(path, d), bar, note, stage);
  layout();
  if (typeof ResizeObserver === "function") {
    let last = stage.clientWidth;
    vpWatch = new ResizeObserver(() => {
      if (!stage.isConnected) { vpWatch.disconnect(); vpWatch = null; return; }
      if (Math.abs(stage.clientWidth - last) < 2) return;
      last = stage.clientWidth;
      requestAnimationFrame(layout);
    });
    vpWatch.observe(stage);
  }
}

const itemLink = (it) => h("a", { href: "#doc=" + encodeURIComponent(it.path), onclick: (ev) => { ev.preventDefault(); showDoc(it.path); } }, it.id);

function renderBoard(view) {
  const items = ((state && state.items) || []).filter((it) => !/-report$/.test(it.id));
  view.replaceChildren(h("header", { class: "doc-head" }, h("strong", {}, "Backlog board"), h("span", { class: "meta" }, plural(items.length, "item"))));
  if (!items.length) { view.append(h("p", { class: "empty" }, "No items yet.")); return; }
  const order = (it) => allStages().indexOf(it.stage);
  const sorted = [...items].sort((a, b) => order(a) - order(b) || a.id.localeCompare(b.id));
  view.append(h("div", { class: "tbl" }, h("table", {},
    h("thead", {}, h("tr", {}, ["Item", "Title", "Req", "Stage", "Owner", "Status", "Size"].map((c) => h("th", { scope: "col" }, c)))),
    h("tbody", {}, sorted.map((it) => h("tr", { class: "st-" + it.status },
      h("td", {}, itemLink(it)), h("td", {}, it.title), h("td", {}, it.req || ""), h("td", {}, it.stage),
      h("td", {}, short(it.owner)), h("td", {}, it.status), h("td", {}, it.size || "")))))));
}

async function renderGallery(view) {
  view.replaceChildren(h("header", { class: "doc-head" }, h("strong", {}, "Mockup gallery")), h("p", { class: "empty" }, "Loading"));
  const shots = docs.filter((d) => d.group === "mockups" && d.kind === "html" && /\/index\.html$/.test(d.path));
  const meta = new Map();
  try {
    const r = await fetch(docUrl("docs/design/mockups/INDEX.md"));
    if (r.ok) for (const l of (await r.text()).split("\n")) {
      const m = l.match(/^\|\s*\[(MK-\d+)\]\(([^)]+)\)(?:\s*\(\[preview\]\(([^)]+)\)\))?\s*\|\s*([^|]*)\|\s*([^|]*)\|\s*([^|]*)\|/);
      if (m) meta.set(m[1], { preview: m[3] ? "docs/design/mockups/" + m[3].trim() : "", title: m[4].trim(), status: m[5].trim(), req: m[6].trim() });
    }
  } catch (e) { /* index is optional */ }
  if (docPath !== "view:gallery") return;
  if (!shots.length) { view.replaceChildren(h("header", { class: "doc-head" }, h("strong", {}, "Mockup gallery")), h("p", { class: "empty" }, "No mockups yet.")); return; }
  const cards = shots.map((d) => {
    const id = (d.path.match(/(MK-\d+)/) || [])[1] || d.path;
    const m = meta.get(id) || {};
    const notes = docs.find((x) => x.path === d.path.replace(/index\.html$/, "notes.md"));
    const thumb = m.preview
      ? h("img", { src: docUrl(m.preview), alt: id + " preview", loading: "lazy" })
      : h("iframe", { src: docUrl(d.path), sandbox: "", tabindex: "-1", title: "", loading: "lazy", "aria-hidden": "true" });
    return h("li", { class: "card" },
      h("button", { type: "button", class: "thumb", "aria-label": "Open " + id, onclick: () => showDoc(d.path) }, thumb),
      h("div", { class: "cap" }, h("strong", {}, id + " " + (m.title || "")),
        h("span", { class: "meta" }, [m.status, m.req].filter(Boolean).join(" · ")),
        h("span", { class: "meta" },
          notes ? h("a", { href: "#doc=" + encodeURIComponent(notes.path), onclick: (ev) => { ev.preventDefault(); showDoc(notes.path); } }, "Notes") : null,
          notes && m.preview ? " · " : null,
          m.preview ? h("a", { href: docUrl(m.preview), target: "_blank", rel: "noopener" }, "Preview PNG") : null)));
  });
  view.replaceChildren(h("header", { class: "doc-head" }, h("strong", {}, "Mockup gallery"), h("span", { class: "meta" }, plural(shots.length, "mockup"))), h("ul", { class: "gallery" }, cards));
}

// Mermaid source is drawn by /diagram inside a sandboxed iframe with no network. Nothing it returns is inserted here.
const diagramFrames = new Map();
let diagramSeq = 0;
addEventListener("message", (ev) => {
  const d = ev.data;
  if (!d || d.swarmDiagram == null) return;
  for (const [id, f] of diagramFrames) {
    if (f.frame.contentWindow !== ev.source) continue;
    if (d.swarmDiagram === "ready") f.frame.contentWindow.postMessage({ id, src: f.src }, "*");
    else if (d.swarmDiagram === id) {
      f.frame.style.height = Math.min(Math.max(d.height || 0, 40), 4000) + 2 + "px";
      f.frame.style.width = "max(100%, " + Math.min(d.width || 0, 6000) + "px)";
      f.frame.classList.toggle("failed", !!d.failed);
    }
  }
});
function diagramNode(src) {
  const id = "g" + ++diagramSeq;
  const frame = h("iframe", { class: "diagram", src: "/diagram", sandbox: "allow-scripts", title: "Diagram", loading: "lazy" });
  diagramFrames.set(id, { frame, src });
  return h("figure", { class: "mermaid" }, frame, h("details", {}, h("summary", {}, "Source"), h("pre", {}, h("code", {}, src))));
}

$("doc-q").addEventListener("input", renderDocList);
$("doc-refresh").addEventListener("click", () => { loadDocs().then(() => docPath && showDoc(docPath, true)); });

/* ---------- tabs, dialog, wiring ---------- */

function showTab(name) {
  for (const t of document.querySelectorAll("[role=tab]")) {
    const on = t.id === "t-" + name;
    t.setAttribute("aria-selected", on);
    t.tabIndex = on ? 0 : -1;
    $(t.getAttribute("aria-controls")).hidden = !on;
  }
  if (name === "graph") renderGraph();
  if (name === "docs") openDocsTab();
  if (name === "files") loadUploads();
  if (name === "output") loadOutputs();
}
const tabIds = { "t-feed": "feed", "t-board": "board", "t-graph": "graph", "t-dec": "dec", "t-docs": "docs", "t-files": "files", "t-output": "output" };
const tabs = [...document.querySelectorAll("[role=tab]")];
tabs.forEach((t) => {
  t.addEventListener("click", () => showTab(tabIds[t.id]));
  t.addEventListener("keydown", (ev) => {
    const d = ev.key === "ArrowRight" ? 1 : ev.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    const shown = tabs.filter((x) => !x.hidden);
    const n = shown[(shown.indexOf(t) + d + shown.length) % shown.length];
    n.focus();
    showTab(tabIds[n.id]);
  });
});


$("toggle-run").addEventListener("click", async () => {
  await post(api(state.paused ? "/resume" : "/pause"));
  refreshState();
});

const dlg = $("goal-dialog");
function openGoalDialog(prefill) {
  $("goal-err").textContent = "";
  const ps = pipelines();
  const def = prefill && prefill.mode ? prefill.mode : state && state.preset ? state.preset.defaultPipeline : "";
  $("goal-modes").replaceChildren(...ps.map((p) => {
    const input = h("input", { type: "radio", name: "goal-mode", value: p.name });
    input.checked = p.name === def;
    return h("label", { title: p.hint || "" }, input, " " + p.title);
  }));
  $("goal-modes").hidden = ps.length < 2;
  if (prefill && prefill.text) $("goal-text").value = prefill.text;
  dlg.showModal();
  $("goal-text").focus();
}
$("new-goal").addEventListener("click", () => openGoalDialog());
$("goal-cancel").addEventListener("click", () => dlg.close());
$("goal-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  try {
    await post(api("/goals"), { text: $("goal-text").value, mode: (document.querySelector('input[name="goal-mode"]:checked') || {}).value || "" });
    $("goal-text").value = "";
    dlg.close();
    refreshState();
  } catch (e) { $("goal-err").textContent = e.message; }
});

const pdlg = $("project-dialog");
function openProjectDialog() {
  $("project-err").textContent = "";
  $("project-hint").textContent = `Lowercase letters, digits and hyphens. Created in ${projectsMeta.dir}/<name>.`;
  loadPresetChoices();
  pdlg.showModal();
  $("project-name").focus();
}
async function loadPresetChoices() {
  const sel = $("project-preset");
  try {
    const r = await fetch("/api/presets");
    const j = await r.json();
    sel.replaceChildren(...j.presets.map((p) => {
      const o = h("option", { value: p.name }, p.title);
      o.title = p.description || "";
      if (p.name === j.default) o.selected = true;
      return o;
    }));
    $("project-preset-row").hidden = j.presets.length < 2;
    if (!j.presets.length) $("project-err").textContent = "No preset could be loaded. Check the hive log.";
  } catch { $("project-preset-row").hidden = true; $("project-err").textContent = "Could not load the presets."; }
}
$("new-project").addEventListener("click", openProjectDialog);
$("no-project-new").addEventListener("click", openProjectDialog);
$("project-cancel").addEventListener("click", () => pdlg.close());
$("project").addEventListener("change", (ev) => selectProject(ev.target.value));
$("project-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const name = $("project-name").value.trim();
  const btn = ev.submitter;
  if (btn) btn.disabled = true;
  try {
    await post("/api/projects", { name, preset: $("project-preset-row").hidden ? "" : $("project-preset").value });
    $("project-name").value = "";
    pdlg.close();
    await refreshProjects();
    await selectProject(name);
    renderProjectSwitch();
  } catch (e) { $("project-err").textContent = e.message; }
  finally { if (btn) btn.disabled = false; }
});

const mdlg = $("manage-dialog");
const manageMode = () => document.querySelector("#manage-form input[name=mode]:checked").value;
function syncManage() {
  $("manage-go").textContent = manageMode() === "purge" ? "Purge project" : "Remove project";
  $("manage-go").disabled = $("manage-confirm").value !== cur;
}
$("manage-project").addEventListener("click", () => {
  const p = projects.find((x) => x.name === cur);
  if (!p) return;
  $("manage-title").textContent = p.name;
  $("manage-name").textContent = p.name;
  $("manage-facts").replaceChildren(...[["Folder", p.path], ["API port", p.apiPort], ["Web port", p.webPort], ["Database", p.db]]
    .flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, String(v))]));
  $("manage-confirm").value = "";
  $("manage-err").textContent = "";
  document.querySelector("#manage-form input[value=remove]").checked = true;
  syncManage();
  mdlg.showModal();
});
$("manage-cancel").addEventListener("click", () => mdlg.close());
$("manage-confirm").addEventListener("input", syncManage);
for (const r of document.querySelectorAll("#manage-form input[name=mode]")) r.addEventListener("change", syncManage);
$("manage-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const go = $("manage-go"), label = go.textContent;
  go.disabled = true;
  go.textContent = "Working";
  try {
    await post(api("/delete"), { mode: manageMode(), confirm: $("manage-confirm").value });
    mdlg.close();
    await refreshProjects();
  } catch (e) {
    $("manage-err").textContent = e.message;
    go.textContent = label;
    syncManage();
  }
});

async function start() {
  initActivity();
  initGraph();
  initToasts();
  initBoard();
  await refreshProjects();
  setInterval(async () => { await refreshProjects(); await refreshState(); }, 4000);
}


/* ---------- files tab: uploads declared by the preset ---------- */

let uploads = null;
const slotMsg = {};
const kb = (n) => (n >= 1 << 20 ? (n / (1 << 20)).toFixed(1) + " MB" : n >= 1024 ? Math.round(n / 1024) + " KB" : n + " B");

function renderFilesTab() {
  const has = !!(state && state.preset && state.preset.uploads && state.preset.uploads.length);
  $("t-files").hidden = !has;
  if (!has && $("t-files").getAttribute("aria-selected") === "true") showTab("feed");
  const outs = !!(state && state.preset && state.preset.outputs && state.preset.outputs.length);
  $("t-output").hidden = !outs;
  if (!outs && $("t-output").getAttribute("aria-selected") === "true") showTab("feed");
}

async function loadUploads() {
  if (!cur) return;
  const mine = cur;
  try {
    const r = await fetch(api("/uploads"));
    if (!r.ok) throw new Error((await r.text()).trim());
    const d = await r.json();
    if (mine !== cur) return;
    uploads = d;
    renderFiles();
  } catch (e) {
    $("files-slots").replaceChildren(h("p", { class: "err", role: "alert" }, "Could not load the uploads: " + e.message));
  }
}

function setMsg(slot, kind, lines) {
  slotMsg[cur + "/" + slot] = { kind, lines };
  const el = document.getElementById("msg-" + slot);
  if (el) paintMsg(el, slot);
}

function paintMsg(el, slot) {
  const m = slotMsg[cur + "/" + slot];
  el.className = "msg" + (m && m.kind !== "err" ? " " + m.kind : "");
  el.replaceChildren(...((m && m.lines) || []).map((l) => h("div", null, l)));
}

// A proxy in front of the monitor answers with an HTML page; show a sentence instead.
function httpProblem(status, text) {
  const t = (text || "").trim();
  if (status === 413) return "The server in front of the monitor refused the file as too large (HTTP 413). Its upload limit must be raised: see infra/nginx/hive.sabitcommunity.org.conf.";
  if (status === 401 || status === 403) return t && !t.startsWith("<") ? t : `Not allowed (HTTP ${status}). Sign in again and retry.`;
  if (status === 502 || status === 503 || status === 504) return `The monitor did not answer (HTTP ${status}). It may be restarting: try again in a moment.`;
  return t && !t.startsWith("<") ? t : `The upload failed (HTTP ${status}).`;
}

// XMLHttpRequest, not fetch: it reports upload progress, so a slow or stalled upload is visible instead of a frozen page.
function xhrUpload(url, fd, onProgress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    let stall = null;
    const watch = () => {
      clearTimeout(stall);
      stall = setTimeout(() => onProgress(null), 30000);
    };
    x.open("POST", url);
    x.setRequestHeader("X-Swarm", "1");
    x.upload.onprogress = (ev) => { watch(); if (ev.lengthComputable) onProgress(ev.loaded / ev.total); };
    x.upload.onload = () => { clearTimeout(stall); onProgress(1); };
    x.onload = () => { clearTimeout(stall); resolve({ status: x.status, text: x.responseText }); };
    x.onerror = () => { clearTimeout(stall); reject(new Error("The connection dropped before the monitor answered. A proxy in front of it may limit the upload size or time.")); };
    x.onabort = () => { clearTimeout(stall); reject(new Error("The upload was cancelled.")); };
    watch();
    x.send(fd);
    onProgress(0, x);
  });
}

async function sendFiles(slot, files) {
  const readOnly = state && state.monitorOnly;
  if (readOnly) return setMsg(slot.name, "err", ["This monitor is read-only."]);
  const list = [...files];
  if (!list.length) return;
  const fd = new FormData();
  const lines = [];
  for (const f of list) {
    const ext = "." + (f.name.split(".").pop() || "").toLowerCase();
    if (!slot.accept.includes(ext)) { lines.push(`${f.name}: ${ext} files are not accepted here (use ${slot.accept.join(", ")})`); continue; }
    if (f.size > (slot.maxMB || 25) * 1048576) { lines.push(`${f.name}: larger than ${slot.maxMB || 25} MB`); continue; }
    fd.append("file", f, f.name);
  }
  if (![...fd.keys()].length) return setMsg(slot.name, "err", lines);
  const names = list.map((f) => f.name).join(", ");
  const total = list.reduce((n, f) => n + f.size, 0);
  let req = null;
  const cancel = h("button", { type: "button" }, "Cancel");
  cancel.addEventListener("click", () => req && req.abort());
  const el = document.getElementById("msg-" + slot.name);
  const progress = (frac, x) => {
    if (x) req = x;
    if (!el) return;
    const line = frac === null ? `No data sent for 30 s: ${names}. The connection may be stuck.`
      : frac >= 1 ? `Sent ${kb(total)}. The monitor is checking ${names}...`
      : `Uploading ${names}: ${Math.round(frac * 100)}% of ${kb(total)}`;
    slotMsg[cur + "/" + slot.name] = { kind: frac === null ? "warn" : "ok", lines: [line] };
    el.className = "msg " + (frac === null ? "warn" : "ok");
    el.replaceChildren(h("div", null, line, " ", frac !== null && frac >= 1 ? null : cancel));
  };
  progress(0);
  try {
    const { status, text } = await xhrUpload(api("/uploads/" + encodeURIComponent(slot.name)), fd, progress);
    let d = null;
    try { d = JSON.parse(text); } catch { /* not ours */ }
    if (!d || (!d.saved && !d.errors)) throw new Error(httpProblem(status, text));
    await finishUpload(slot, d, lines);
  } catch (e) {
    setMsg(slot.name, "err", [...lines, e.message]);
  }
}

async function finishUpload(slot, d, pre) {
  const saved = d.saved || [];
  const warns = saved.flatMap((s) => (s.warnings || []).map((w) => `${s.name}: ${w}`));
  const errs = [...(pre || []), ...(d.errors || []).map((e) => (e.name ? `${e.name}: ` : "") + e.error)];
  if (errs.length) setMsg(slot.name, "err", [...saved.map((s) => `Saved ${s.name}`), ...errs, ...warns]);
  else if (warns.length) setMsg(slot.name, "warn", [...saved.map((s) => `Saved ${s.name} (${kb(s.size)})`), ...warns]);
  else setMsg(slot.name, "ok", saved.map((s) => `Saved ${s.name} (${kb(s.size)})`));
  await loadUploads();
  if (saved.length) showNext();
}

function showNext() {
  const g = uploads && uploads.goal;
  const have = uploads && uploads.slots.some((s) => s.files.length);
  $("files-next").hidden = !(g && have && !(state && state.monitorOnly));
  if (!$("files-next").hidden) $("files-next-text").textContent = "Files are in. Add a goal and the team starts with them.";
}
$("files-goal").addEventListener("click", () => openGoalDialog(uploads && uploads.goal));

async function sendText(slot, nameEl, textEl, btn) {
  btn.disabled = true;
  try {
    const d = await post(api("/uploads/" + encodeURIComponent(slot.name) + "/text"), { name: nameEl.value, text: textEl.value });
    textEl.value = ""; nameEl.value = "";
    await finishUpload(slot, d);
  } catch (e) {
    setMsg(slot.name, "err", [e.message]);
  } finally { btn.disabled = false; }
}

function renderFiles() {
  if (!uploads) return;
  const ro = !!(state && state.monitorOnly);
  $("files-slots").replaceChildren(...uploads.slots.map((slot) => {
    const input = h("input", { type: "file", id: "file-" + slot.name, accept: slot.accept.join(","), multiple: slot.multi, disabled: ro });
    input.addEventListener("change", () => { sendFiles(slot, input.files); input.value = ""; });
    const drop = h("div", { class: "drop" },
      h("label", { for: "file-" + slot.name }, slot.multi ? "Choose files" : "Choose a file"), input,
      h("span", { class: "legend" }, `or drop here. ${slot.accept.join(" ")}, up to ${slot.maxMB || 25} MB.`));
    drop.addEventListener("dragover", (ev) => { ev.preventDefault(); drop.classList.add("over"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("over"));
    drop.addEventListener("drop", (ev) => { ev.preventDefault(); drop.classList.remove("over"); if (!ro) sendFiles(slot, ev.dataTransfer.files); });

    let paste = null;
    if (slot.text) {
      const nameEl = h("input", { type: "text", id: "tn-" + slot.name, maxlength: "60", autocomplete: "off", placeholder: "pasted-" + slot.name, disabled: ro });
      const textEl = h("textarea", { id: "tt-" + slot.name, "aria-label": "Text", spellcheck: "false", disabled: ro });
      const btn = h("button", { type: "button", class: "primary", disabled: ro }, "Save text");
      btn.addEventListener("click", () => sendText(slot, nameEl, textEl, btn));
      paste = h("details", null, h("summary", null, "Paste text instead"),
        h("label", { for: "tn-" + slot.name, class: "legend" }, "File name (optional, saved as Markdown)"), nameEl,
        h("label", { for: "tt-" + slot.name, class: "legend" }, "Text"), textEl, btn);
    }
    const msg = h("p", { id: "msg-" + slot.name, role: "status" });
    paintMsg(msg, slot.name);
    const list = h("ul", { class: "ufiles", "aria-label": slot.title + ": files in this project" }, slot.files.map((f) => {
      const del = h("button", { type: "button", disabled: ro }, "Delete");
      let armed = null;
      del.addEventListener("click", async () => {
        if (!armed) {
          del.textContent = "Confirm delete";
          armed = setTimeout(() => { armed = null; del.textContent = "Delete"; }, 4000);
          return;
        }
        clearTimeout(armed);
        try {
          await post(api(`/uploads/${encodeURIComponent(slot.name)}/${encodeURIComponent(f.name)}/delete`));
          setMsg(slot.name, "ok", [`Deleted ${f.name}`]);
        } catch (e) { setMsg(slot.name, "err", [e.message]); }
        loadUploads();
      });
      del.setAttribute("aria-label", "Delete " + f.name);
      return h("li", null, h("span", { class: "n" }, f.name), h("span", { class: "m" }, `${kb(f.size)}, ${new Date(f.modified).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`), del);
    }));
    return h("section", { class: "slot", "aria-labelledby": "sh-" + slot.name },
      h("h3", { id: "sh-" + slot.name }, slot.title),
      slot.hint ? h("p", { class: "legend" }, slot.hint) : null,
      drop, paste, msg,
      slot.files.length ? list : h("p", { class: "legend" }, "Nothing uploaded yet."));
  }));
  showNext();
}

/* ---------- output tab: list, preview and download of the files a preset produces ---------- */

let outputs = null;
let outSel = null;
let outSeq = 0;
const docxFrames = new Map();

addEventListener("message", (ev) => {
  const d = ev.data;
  if (!d || d.swarmDocx == null) return;
  for (const [id, f] of docxFrames) {
    if (f.frame.contentWindow !== ev.source) continue;
    if (d.swarmDocx === "ready") f.frame.contentWindow.postMessage({ id, buf: f.buf }, "*");
    else if (d.swarmDocx === id) {
      f.pages = d.pages;
      if (f.onDone) f.onDone(d);
    }
  }
});

async function loadOutputs() {
  if (!cur) return;
  const mine = cur;
  try {
    const r = await fetch(api("/outputs"));
    if (!r.ok) throw new Error(httpProblem(r.status, await r.text()));
    const d = await r.json();
    if (mine !== cur) return;
    outputs = d;
    renderOutputList();
  } catch (e) {
    $("out-list").replaceChildren(h("p", { class: "err", role: "alert" }, "Could not load the files: " + e.message));
  }
}

function renderOutputList() {
  const slots = (outputs && outputs.slots) || [];
  const any = slots.some((s) => s.files.length);
  $("out-empty").hidden = any;
  $("out-list").replaceChildren(...slots.map((slot) => h("section", null,
    h("h3", null, slot.title),
    slot.hint ? h("p", { class: "legend" }, slot.hint) : null,
    slot.files.length ? h("ul", null, slot.files.map((f) => {
      const b = h("button", { type: "button", "aria-current": outSel && outSel.slot === slot.name && outSel.file === f.name ? "true" : "false" },
        h("span", { class: "n" }, f.name), h("span", { class: "m" }, `${kb(f.size)}, ${new Date(f.modified).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`));
      b.addEventListener("click", () => openOutput(slot, f));
      return h("li", null, b);
    })) : h("p", { class: "legend" }, "Empty."))));
  if (outSel) {
    const slot = slots.find((s) => s.name === outSel.slot);
    const still = slot && slot.files.find((f) => f.name === outSel.file);
    if (!still) { outSel = null; $("out-view").replaceChildren(h("p", { class: "empty" }, "Select a file.")); }
  }
}

const outUrl = (slot, name, dl) => api(`/outputs/${encodeURIComponent(slot)}/${encodeURIComponent(name)}`) + (dl ? "?download=1" : "");

async function openOutput(slot, f) {
  const mine = ++outSeq;
  outSel = { slot: slot.name, file: f.name };
  renderOutputList();
  const ext = "." + f.name.split(".").pop().toLowerCase();
  const view = $("out-view");
  const head = h("div", { class: "out-head" }, h("strong", null, f.name), h("span", { class: "meta" }, `${kb(f.size)}`), h("span", { class: "spacer" }),
    h("a", { href: outUrl(slot.name, f.name, true), download: f.name }, "Download"));
  view.replaceChildren(head, h("p", { class: "legend" }, "Loading"));
  try {
    if (ext === ".pdf") {
      view.replaceChildren(head, h("p", { class: "out-note legend" }, "PDF files are not previewed here. Use Download."));
      return;
    }
    const r = await fetch(outUrl(slot.name, f.name));
    if (!r.ok) throw new Error(httpProblem(r.status, await r.text()));
    if (mine !== outSeq) return;
    if (ext === ".docx") {
      const buf = await r.arrayBuffer();
      if (mine !== outSeq) return;
      const id = "x" + mine;
      const frame = h("iframe", { class: "docx-frame", src: "/docxview", sandbox: "allow-scripts", title: "Preview of " + f.name });
      const zoom = h("select", { id: "out-zoom", "aria-label": "Zoom" }, [["fit", "Fit width"], ["1", "100%"], ["1.25", "125%"], ["0.75", "75%"], ["0.5", "50%"]].map(([v, l]) => h("option", { value: v }, l)));
      zoom.addEventListener("change", () => frame.contentWindow.postMessage({ id, zoom: zoom.value === "fit" ? "fit" : Number(zoom.value) }, "*"));
      docxFrames.clear();
      docxFrames.set(id, { frame, buf, onDone: () => {} });
      head.insertBefore(h("label", { for: "out-zoom" }, "Zoom "), head.querySelector(".spacer"));
      head.insertBefore(zoom, head.querySelector(".spacer"));
      view.replaceChildren(head, h("p", { class: "out-note legend" }, "This preview approximates Word. The table of contents and page numbers fill in when you open the file in Word and press Ctrl+A, then F9."), frame);
    } else {
      const text = await r.text();
      if (mine !== outSeq) return;
      view.replaceChildren(head, h("pre", { class: "out-text" }, text));
    }
  } catch (e) {
    if (mine === outSeq) view.replaceChildren(head, h("p", { class: "err", role: "alert" }, "Could not open the file: " + e.message));
  }
}
$("out-refresh").addEventListener("click", loadOutputs);

/* ---------- notifications: who gets email, and about which projects ---------- */

const ndlg = $("notify-dialog");
let notify = null;
let notifyEdit = null;

async function notifyCall(path, body) {
  const r = await fetch(path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json", "X-Swarm": "1" }, body: JSON.stringify(body) });
  const text = await r.text();
  if (!r.ok) throw new Error(httpProblem(r.status, text));
  return JSON.parse(text);
}

async function loadNotify() {
  try { notify = await notifyCall("/api/notifications"); renderNotify(); }
  catch (e) { $("notify-status").textContent = "Could not load the list: " + e.message; }
}

function whenText(iso) { return new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }); }

function renderNotify() {
  if (!notify) return;
  const { smtp, store, subscribers, projects } = notify;
  const editable = notify.editable;
  const on = subscribers.filter((s) => s.enabled).length;
  $("notify-status").textContent = `${subscribers.length} ${subscribers.length === 1 ? "address" : "addresses"}, ${on} turned on. ` + (smtp.configured ? `Mail goes out through ${smtp.host}:${smtp.port} as ${smtp.from}.` : "");

  const banners = [];
  if (!smtp.configured) banners.push(h("p", { class: "banner warn" }, "Email sending is not set up, so nothing is sent yet. Put SWARM_SMTP_HOST, SWARM_SMTP_FROM and the login in ~/.config/sabit-hive/env and restart the hive. The list below is saved and ready."));
  if (notify.readOnly) banners.push(h("p", { class: "banner warn" }, "This monitor is read-only: the list can be read but not changed."));
  else if (!store.ok) banners.push(h("p", { class: "banner bad" }, `The database ${store.database} is not reachable (${store.error}). Emails still go to the addresses below (${store.source}), but the list cannot be changed until the database is back.`,
    h("button", { type: "button", onclick: refreshNotify }, "Check again")));
  $("notify-banners").replaceChildren(...banners);

  $("notify-empty").hidden = subscribers.length > 0;
  $("notify-list").replaceChildren(...subscribers.map((s) => {
    const scope = s.allProjects ? "All projects" : "Only " + s.projects.join(", ");
    const lines = [h("span", { class: "meta-line" }, scope),
      h("span", { class: "meta-line" }, s.lastError ? h("span", { class: "fail" }, "Last send failed: " + s.lastError)
        : s.lastSentAt ? "Last sent " + whenText(s.lastSentAt) : "Nothing sent yet")];
    const toggle = h("input", { type: "checkbox", disabled: !editable, "aria-label": "Send emails to " + s.email });
    toggle.checked = s.enabled;
    toggle.addEventListener("change", () => saveSub(s.id, { email: s.email, name: s.name, enabled: toggle.checked, allProjects: s.allProjects, projects: s.projects }, toggle));
    const test = h("button", { type: "button", disabled: !smtp.configured || s.id <= 0, title: smtp.configured ? "Send a sample email to this address" : "Email sending is not set up" }, "Send test");
    test.addEventListener("click", () => testSub(s, test));
    const edit = h("button", { type: "button", disabled: !editable }, "Edit");
    edit.addEventListener("click", () => startEdit(s));
    const rm = h("button", { type: "button", disabled: !editable }, "Remove");
    let armed = null;
    rm.addEventListener("click", async () => {
      if (!armed) { rm.textContent = "Confirm"; armed = setTimeout(() => { armed = null; rm.textContent = "Remove"; }, 4000); return; }
      clearTimeout(armed);
      try { notify = await notifyCall(`/api/notifications/subscribers/${s.id}/delete`, {}); if (notifyEdit === s.id) resetForm(); renderNotify(); }
      catch (e) { $("notify-err").textContent = e.message; armed = null; rm.textContent = "Remove"; }
    });
    return h("li", { class: "sub" + (s.enabled ? "" : " off") },
      h("div", { class: "who" }, h("strong", {}, s.email), s.name ? h("span", { class: "nm" }, s.name) : null),
      h("div", { class: "acts" }, h("label", { class: "check" }, toggle, "On"), test, edit, rm),
      ...lines);
  }));

  const checks = projects.map((p) => {
    const cb = h("input", { type: "checkbox", value: p });
    const old = document.querySelector(`#n-projects input[value="${CSS.escape(p)}"]`);
    cb.checked = old ? old.checked : false;
    return h("label", {}, cb, p);
  });
  $("n-projects").replaceChildren(...checks);
  for (const el of document.querySelectorAll("#notify-form input, #notify-form button")) el.disabled = !editable && el.id !== "notify-cancel-edit";
  syncScope();
}

function syncScope() {
  const some = document.querySelector("input[name=n-scope]:checked").value === "some";
  $("n-projects").hidden = !some;
  for (const cb of document.querySelectorAll("#n-projects input")) cb.disabled = !some || !(notify && notify.editable);
}
for (const r of document.querySelectorAll("input[name=n-scope]")) r.addEventListener("change", syncScope);

function resetForm() {
  notifyEdit = null;
  $("n-email").value = ""; $("n-name").value = ""; $("n-enabled").checked = true;
  document.querySelector("input[name=n-scope][value=all]").checked = true;
  for (const cb of document.querySelectorAll("#n-projects input")) cb.checked = false;
  $("notify-form-title").textContent = "Add an address";
  $("notify-save").textContent = "Add address";
  $("notify-cancel-edit").hidden = true;
  $("notify-err").textContent = "";
  syncScope();
}

function startEdit(s) {
  notifyEdit = s.id;
  $("n-email").value = s.email; $("n-name").value = s.name; $("n-enabled").checked = s.enabled;
  document.querySelector(`input[name=n-scope][value=${s.allProjects ? "all" : "some"}]`).checked = true;
  for (const cb of document.querySelectorAll("#n-projects input")) cb.checked = s.projects.includes(cb.value);
  $("notify-form-title").textContent = "Edit " + s.email;
  $("notify-save").textContent = "Save changes";
  $("notify-cancel-edit").hidden = false;
  $("notify-err").textContent = "";
  syncScope();
  $("n-email").focus();
}

async function saveSub(id, body, control) {
  $("notify-err").textContent = "";
  if (control) control.disabled = true;
  try {
    const r = await notifyCall(id ? `/api/notifications/subscribers/${id}` : "/api/notifications/subscribers", body);
    notify = r.state;
    if (id && notifyEdit === id) resetForm();
    if (!id) resetForm();
  } catch (e) { $("notify-err").textContent = e.message; await loadNotify(); return; }
  finally { if (control) control.disabled = false; }
  renderNotify();
}

async function testSub(s, btn) {
  const old = btn.textContent;
  btn.disabled = true; btn.textContent = "Sending";
  $("notify-err").textContent = "";
  try {
    notify = await notifyCall(`/api/notifications/subscribers/${s.id}/test`, {});
    renderNotify();
    $("notify-status").textContent += ` A test email was sent to ${s.email}.`;
  } catch (e) { $("notify-err").textContent = e.message; await loadNotify(); }
}

async function refreshNotify() {
  try { notify = await notifyCall("/api/notifications/refresh", {}); renderNotify(); }
  catch (e) { $("notify-err").textContent = e.message; }
}

$("notify-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const email = $("n-email").value.trim();
  const all = document.querySelector("input[name=n-scope]:checked").value === "all";
  const projects = [...document.querySelectorAll("#n-projects input:checked")].map((c) => c.value);
  if (!/^[^\s<>@,;"]+@[^\s<>@,;"]+$/.test(email)) { $("notify-err").textContent = "Write the address as name@example.com."; $("n-email").focus(); return; }
  if (!all && !projects.length) { $("notify-err").textContent = "Choose at least one project, or choose all projects."; return; }
  await saveSub(notifyEdit, { email, name: $("n-name").value, enabled: $("n-enabled").checked, allProjects: all, projects: all ? [] : projects }, $("notify-save"));
});
$("notify-cancel-edit").addEventListener("click", resetForm);
$("notify-refresh").addEventListener("click", refreshNotify);
$("notify-close").addEventListener("click", () => ndlg.close());
/* ---------- the hive's headless browser (@browser): shown only when it is not ready ---------- */

const bbtn = $("browser-state");
function renderBrowser(s) {
  const bad = !s.ok && (s.checked || !s.installed);
  bbtn.hidden = !bad;
  bbtn.textContent = s.installed ? "Browser: not ready. Check again" : "Browser: not installed";
  $("browser-msg").textContent = bad ? [s.error, s.hint].filter(Boolean).join(". ") : "";
}
async function loadBrowser() {
  try { const r = await fetch("/api/browser"); if (r.ok) renderBrowser(await r.json()); } catch (e) { /* the monitor still works without it */ }
}
bbtn.addEventListener("click", async () => {
  bbtn.disabled = true; $("browser-msg").textContent = "Checking the browser…";
  try { renderBrowser(await notifyCall("/api/browser/check", {})); }
  catch (e) { $("browser-msg").textContent = "Check failed: " + e.message; }
  bbtn.disabled = false;
});
loadBrowser();

$("open-notify").addEventListener("click", () => { resetForm(); ndlg.showModal(); loadNotify(); });

start();
