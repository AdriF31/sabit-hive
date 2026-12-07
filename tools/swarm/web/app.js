"use strict";

// Everything an agent wrote is untrusted text. Nodes are built with textContent only.
const $ = (id) => document.getElementById(id);
const STAGES = ["spec", "mockup", "api", "build", "verify", "uat", "userdocs", "done"];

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
  for (const kid of kids.flat()) {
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
  if (!r.ok) throw new Error((await r.text()).trim() || r.statusText);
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
  $("credits").textContent = `credits ${state.credits.toFixed(1)}` + (state.maxCredits ? ` of ${state.maxCredits}` : "");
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
  const cells = STAGES.map((st) => {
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
  const agy = projectsMeta.agy;
  if (agy && !agy.ok) {
    out.push(h("div", { class: "alert", role: "alert", "data-key": "agy:" + agy.message },
      h("strong", {}, "Agents are on hold"), agy.message));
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
  for (const g of state.goals.filter((x) => x.status === "stuck")) {
    out.push(h("div", { class: "alert", role: "alert", "data-key": g.file },
      h("strong", {}, `Goal ${g.file} was not planned`),
      "Planning failed repeatedly. Check the feed, then retry.",
      h("div", { class: "row" }, h("button", { type: "button", onclick: () => post(api(`/goals/${encodeURIComponent(g.file)}/retry`)).then(refreshState) }, "Retry"))));
  }
  for (const it of state.items.filter((i) => i.status === "escalated")) {
    const ta = h("textarea", { rows: 3, id: `reply-${it.id}` });
    const err = h("div", { class: "err", role: "alert" });
    out.push(h("div", { class: "alert", role: "alert", "data-key": it.id },
      h("strong", {}, `${it.id} ${it.title}`),
      it.escalation || "No reason recorded.",
      h("label", { for: ta.id }, "Reply"), ta, err,
      h("div", { class: "row" }, h("button", { type: "button", class: "primary", onclick: async () => {
        try { await post(api(`/escalations/${encodeURIComponent(it.id)}/answer`), { text: ta.value }); refreshState(); }
        catch (e) { err.textContent = e.message; }
      } }, "Send reply"))));
  }
  // Rebuild only when the set of alerts changes, so typed text survives a refresh.
  const sig = out.map((n) => n.dataset.key || n.textContent).join("|");
  if (sig !== $("alerts").dataset.sig) {
    $("alerts").dataset.sig = sig;
    $("alerts").replaceChildren(...out);
  }
}

function track(it) {
  const idx = STAGES.indexOf(stageOf(it));
  const segs = STAGES.map((_, i) => h("i", { class: i < idx || (i === idx && it.status === "done") ? "past" : i === idx ? "now" : "" }));
  return h("span", { class: "track", role: "img", "aria-label": `Stage ${stageOf(it)}, ${idx + 1} of ${STAGES.length}` }, segs);
}

function renderItems() {
  $("board-empty").hidden = state.items.length > 0;
  $("board").replaceChildren(...state.items.map((it) => {
    const hand = it.handoffs || [], qs = it.questions || [];
    return h("li", { class: "item" + (it.status === "done" ? " done" : "") },
      h("div", { class: "head" }, h("span", { class: "id" }, it.id), h("span", { class: "t" }, it.title)),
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

/* ---------- feed ---------- */

function passes(e) {
  const a = $("f-agent").value, i = $("f-item").value, r = $("f-run").value.trim();
  if (a && e.agent !== a && e.from !== a && e.to !== a) return false;
  if (i && e.item !== i) return false;
  if (r && e.run !== r) return false;
  if (!$("f-tools").checked && (e.kind === "tool" || e.kind === "tool_result")) return false;
  return true;
}

function more(label, text) {
  return text ? h("details", {}, h("summary", {}, label), h("pre", { tabindex: "0" }, text)) : null;
}

function evNode(e) {
  const who = h("div", { class: "who" });
  if (e.agent) who.append(h("span", { class: "a" }, short(e.agent)));
  if (e.item) who.append(h("span", {}, e.item));
  if (e.run) who.append(h("span", {}, e.run));
  let body;
  switch (e.kind) {
    case "run_start": body = h("div", { class: "body" }, `Started ${e.text}`, more("Task", e.detail)); break;
    case "run_end": body = h("div", { class: "body" }, `${e.status === "ok" ? "Finished" : "Failed"}${e.credits ? `, ${e.credits.toFixed(2)} credits` : ""}`, more("Result", e.text)); break;
    case "tool": body = h("div", { class: "body" }, h("span", { class: "k" }, e.status || "tool"), e.text, more("Input", e.detail)); break;
    case "tool_result": body = h("div", { class: "body" }, `${e.status}: ${e.text || ""}`, more("Output", e.detail)); break;
    case "handoff": body = h("div", { class: "body" }, `${short(e.from)} to ${short(e.to)}: ${e.text}`, e.detail ? h("div", { class: "meta" }, `Next: ${e.detail}`) : null); break;
    case "question": body = h("div", { class: "body" }, `${short(e.from)} asks ${short(e.to)}: ${e.text}`); break;
    case "answer": body = h("div", { class: "body" }, `${short(e.from)} answers ${short(e.to)}: ${e.text}`); break;
    case "escalation": body = h("div", { class: "body" }, e.text); break;
    default: body = h("div", { class: "body" }, e.text, more("More", e.detail));
  }
  return h("li", { class: `ev ${e.kind} ${e.kind === "tool_result" ? e.status : ""}` }, h("time", { datetime: e.ts }, clock(e.ts)), who.children.length ? who : null, body);
}

function renderFeed(full) {
  const feed = $("feed");
  if (full) { feed.replaceChildren(); renderedSeq = 0; }
  const fresh = events.filter((e) => e.seq > renderedSeq && passes(e));
  for (const e of fresh) feed.append(evNode(e));
  renderedSeq = events.length ? events[events.length - 1].seq : 0;
  while (feed.children.length > 1500) feed.firstChild.remove();
  if ($("f-follow").checked && fresh.length) feed.lastElementChild.scrollIntoView({ block: "end" });
  renderFeedEmpty();
}

function renderFeedEmpty() {
  const p = $("feed-empty");
  let msg = "";
  if (eventsFailed) msg = "Could not load events. Reload the page.";
  else if (!eventsLoaded) msg = "Loading events.";
  else if (!$("feed").children.length) msg = events.length ? "No events match these filters." : "No events yet. Add a goal to start.";
  p.textContent = msg;
  p.hidden = !msg;
}

function onEvent(e) {
  if (e.seq <= lastSeq) return;
  lastSeq = e.seq;
  events.push(e);
  if (events.length > 5000) events = events.slice(-5000);
  renderFeed(false);
  if (["handoff", "question", "answer"].includes(e.kind)) renderGraph();
  if (["run_start", "run_end", "escalation", "handoff"].includes(e.kind)) refreshState();
}

/* ---------- interactions graph ---------- */

function renderGraph() {
  if (!state) return;
  const svg = $("graph");
  const names = [...state.agents.map((a) => a.name), "user"];
  const inter = events.filter((e) => ["handoff", "question", "answer"].includes(e.kind));
  $("graph-empty").hidden = inter.length > 0;
  const cx = 320, cy = 230, R = 175;
  const pos = {};
  names.forEach((n, i) => {
    const a = (2 * Math.PI * i) / names.length - Math.PI / 2;
    pos[n] = [cx + R * Math.cos(a), cy + R * Math.sin(a)];
  });
  const drawn = inter.filter((e) => pos[e.from] && pos[e.to]);
  const agg = new Map();
  for (const e of drawn) {
    const k = `${e.kind}|${e.from}|${e.to}`;
    agg.set(k, (agg.get(k) || 0) + 1);
  }
  const lastKey = drawn.length ? `${drawn.at(-1).kind}|${drawn.at(-1).from}|${drawn.at(-1).to}` : "";
  const NS = "http://www.w3.org/2000/svg";
  const s = (tag, attrs, text) => {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
    if (text != null) el.textContent = text;
    return el;
  };
  const kids = [];
  const defs = s("defs");
  const m = s("marker", { id: "arr", viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 9, markerHeight: 9, markerUnits: "userSpaceOnUse", orient: "auto-start-reverse" });
  m.append(s("path", { d: "M0 0L10 5L0 10z", fill: "context-stroke" }));
  defs.append(m);
  kids.push(defs);
  for (const [k, n] of agg) {
    const [kind, f, t] = k.split("|");
    const [x1, y1] = pos[f], [x2, y2] = pos[t];
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len;
    const off = 14 * (kind === "handoff" ? 0 : kind === "question" ? 1 : -1);
    const sx = x1 + ux * 26 - uy * off, sy = y1 + uy * 26 + ux * off;
    const ex = x2 - ux * 30 - uy * off, ey = y2 - uy * 30 + ux * off;
    kids.push(s("line", { class: `edge ${kind}${k === lastKey ? " latest" : ""}`, x1: sx, y1: sy, x2: ex, y2: ey, "stroke-width": 1 + Math.min(5, Math.log2(n + 1) * 1.5), "marker-end": "url(#arr)" }));
    kids.push(s("text", { class: "count", x: (sx + ex) / 2, y: (sy + ey) / 2 + 4, "text-anchor": "middle" }, String(n)));
  }
  for (const n of names) {
    const a = state.agents.find((x) => x.name === n);
    const g = s("g", { class: "node" + (a && a.status === "running" ? " running" : "") });
    g.append(s("circle", { cx: pos[n][0], cy: pos[n][1], r: 24 }));
    g.append(s("text", { x: pos[n][0], y: pos[n][1] + 42, "text-anchor": "middle" }, short(n) || n));
    kids.push(g);
  }
  svg.replaceChildren(...kids);

  $("inter").replaceChildren(...inter.slice(-15).reverse().map((e) =>
    h("tr", {},
      h("td", { "data-label": "Time" }, clock(e.ts)),
      h("td", { "data-label": "From" }, short(e.from)),
      h("td", { "data-label": "To" }, short(e.to)),
      h("td", { "data-label": "Type" }, e.kind),
      h("td", { "data-label": "Item" }, e.item || ""),
      h("td", { "data-label": "Note" }, e.text || ""))));
}

/* ---------- tabs, dialog, wiring ---------- */

function showTab(name) {
  for (const t of document.querySelectorAll("[role=tab]")) {
    const on = t.id === "t-" + name;
    t.setAttribute("aria-selected", on);
    t.tabIndex = on ? 0 : -1;
    $(t.getAttribute("aria-controls")).hidden = !on;
  }
  if (name === "graph") renderGraph();
}
const tabIds = { "t-feed": "feed", "t-board": "board", "t-graph": "graph", "t-dec": "dec" };
const tabs = [...document.querySelectorAll("[role=tab]")];
tabs.forEach((t, i) => {
  t.addEventListener("click", () => showTab(tabIds[t.id]));
  t.addEventListener("keydown", (ev) => {
    const d = ev.key === "ArrowRight" ? 1 : ev.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    const n = tabs[(i + d + tabs.length) % tabs.length];
    n.focus();
    showTab(tabIds[n.id]);
  });
});

for (const id of ["f-agent", "f-item", "f-tools"]) $(id).addEventListener("change", () => renderFeed(true));
$("f-run").addEventListener("input", () => renderFeed(true));

$("toggle-run").addEventListener("click", async () => {
  await post(api(state.paused ? "/resume" : "/pause"));
  refreshState();
});

const dlg = $("goal-dialog");
$("new-goal").addEventListener("click", () => { $("goal-err").textContent = ""; dlg.showModal(); $("goal-text").focus(); });
$("goal-cancel").addEventListener("click", () => dlg.close());
$("goal-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  try {
    await post(api("/goals"), { text: $("goal-text").value });
    $("goal-text").value = "";
    dlg.close();
    refreshState();
  } catch (e) { $("goal-err").textContent = e.message; }
});

const pdlg = $("project-dialog");
function openProjectDialog() {
  $("project-err").textContent = "";
  $("project-hint").textContent = `Lowercase letters, digits and hyphens. Created in ${projectsMeta.dir}/<name>.`;
  pdlg.showModal();
  $("project-name").focus();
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
    await post("/api/projects", { name });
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
  await refreshProjects();
  setInterval(async () => { await refreshProjects(); await refreshState(); }, 4000);
}
start();
