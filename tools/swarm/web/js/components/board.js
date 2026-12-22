// The board: every backlog item as a card, grouped by who has to act next. Cards are kept while the item exists and
// move between lanes, so an open history or a half-typed reply is never lost to a refresh.

import { $, h, short, plural, matchesQuery, when } from "../lib/dom.js";
import { store, on, emit, actions, onReset } from "../lib/store.js";
import { laneOf, LANES, runningItemIds, stepOf, statusLabel, STAGE_HELP } from "../lib/model.js";
import { setText, setAttr, setClass, setHidden, reconcile } from "../lib/component.js";
import { showTab } from "./tabs.js";
import { showDoc } from "./docs.js";
import { openGoalDialog } from "./dialogs.js";

const cards = new Map(); // id -> card node, kept across lane moves
let query = "";

const lastRow = (rows) => (rows && rows.length ? rows[rows.length - 1] : null);

/* ---------- one card ---------- */

function buildCard(it) {
  const el = h("li", { class: "card" });
  const ref = {
    id: h("span", { class: "id" }), kind: h("span", { class: "chip", hidden: true }), status: h("span", { class: "badge" }),
    title: h("h4", { class: "c-title" }),
    track: h("span", { class: "track", role: "img" }), stage: h("span", { class: "c-stage" }),
    owner: h("span", { class: "c-owner" }), live: h("span", { class: "live", hidden: true }, "working now"), req: h("span", { class: "mono" }),
    last: h("p", { class: "c-last" }),
    esc: null, escKey: "",
    hist: h("details", { class: "hist" }, h("summary", {}), h("ul", {})),
  };
  el.__ref = ref;
  el.append(
    h("div", { class: "c-head" }, ref.id, ref.kind, h("span", { class: "grow" }), ref.status),
    ref.title,
    h("div", { class: "c-step" }, ref.track, ref.stage),
    h("div", { class: "c-meta" }, ref.owner, ref.live, ref.req),
    ref.last, ref.hist);
  return el;
}

function paintTrack(track, step, done) {
  while (track.children.length < step.total) track.append(h("i"));
  while (track.children.length > step.total) track.lastChild.remove();
  [...track.children].forEach((seg, i) => {
    const cls = i < step.idx || (i === step.idx && done) ? "past" : i === step.idx ? "here" : "";
    if (seg.className !== cls) seg.className = cls;
  });
}

function updateCard(el, it, ctx) {
  const r = el.__ref;
  const step = stepOf(store.state, it);
  const status = ctx.lane === "working" && it.status !== "in-progress" ? "in-progress" : it.status;
  el.dataset.id = it.id;
  setText(r.id, it.id);
  const def = store.state.preset && store.state.preset.defaultPipeline;
  setHidden(r.kind, !(it.kind && it.kind !== def));
  setText(r.kind, it.kind || "");
  setText(r.status, statusLabel(status));
  setAttr(r.status, "class", "badge s-" + status);
  setText(r.title, it.title);
  paintTrack(r.track, step, it.status === "done");
  setAttr(r.track, "aria-label", `Stage ${step.stage}, step ${step.idx + 1} of ${step.total}`);
  setText(r.stage, it.status === "done" ? "Done" : `${cap(step.stage)}, step ${step.idx + 1} of ${step.total}`);
  setAttr(r.stage, "title", STAGE_HELP[step.stage] || "");
  setText(r.owner, it.status === "done" ? "" : short(it.owner));
  setHidden(r.live, !ctx.running.has(it.id));
  setText(r.req, [it.req && it.req !== "TBD" ? it.req : "", it.size].filter(Boolean).join(" \u00b7 "));
  const hand = it.handoffs || [], qs = it.questions || [];
  const lh = lastRow(hand);
  setText(r.last, lh ? `${short(lh[1])} \u2192 ${short(lh[2])}: ${lh[3] || ""}` : "");
  setHidden(r.last, !lh);

  const open = qs.filter((q) => (q[5] || "open") === "open").length;
  const sum = r.hist.firstChild;
  setText(sum, `History: ${plural(hand.length, "handoff")}, ${plural(qs.length, "question")}${open ? ` (${open} open)` : ""}`);
  setHidden(r.hist, !hand.length && !qs.length);
  const ul = r.hist.lastChild;
  const rows = [
    ...hand.map((x, i) => ({ k: "h" + i, t: `${short(x[1])} \u2192 ${short(x[2])}: ${x[3] || ""}`, n: x[4] ? `Next: ${x[4]}` : "", d: x[0] || "" })),
    ...qs.map((x, i) => ({ k: "q" + i, t: `${short(x[1])} asks ${short(x[2])}: ${x[3] || ""}`, n: x[4] ? `Answer: ${x[4]}` : `(${x[5] || "open"})`, d: "" })),
  ];
  reconcile(ul, rows, {
    key: (x) => x.k,
    create: (x) => paintRow(h("li", {}, h("span", { class: "d" }), h("span", { class: "t" }), h("small", { class: "nx" })), x),
    update: (li, x) => paintRow(li, x),
  });

  updateEscalation(el, it);
}

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

function paintRow(li, x) {
  setText(li.children[0], x.d);
  setText(li.children[1], x.t);
  setText(li.children[2], x.n);
  return li;
}

/* ---------- the reply form of an escalated item ---------- */

function updateEscalation(el, it) {
  const r = el.__ref;
  if (it.status !== "escalated") {
    if (r.esc) { r.esc.remove(); r.esc = null; r.escKey = ""; }
    return;
  }
  const review = (it.escalation || "").startsWith("E8");
  if (!r.esc) {
    r.esc = buildEscalation(it);
    el.insertBefore(r.esc, r.last.nextSibling);
  }
  const f = r.esc.__f;
  setText(f.why, it.escalation || "No reason was recorded.");
  if (r.escKey !== String(review)) {
    r.escKey = String(review);
    f.row.replaceChildren(...(review ? [f.mock, f.approve] : [f.send]));
    f.label.textContent = review ? "Changes you want (leave empty to approve)" : "Your reply";
  }
}

function buildEscalation(it) {
  const f = {};
  const ta = h("textarea", { rows: 3, id: `reply-${it.id}` });
  f.label = h("label", { for: ta.id });
  f.why = h("p", { class: "esc-why" });
  f.err = h("p", { class: "err", role: "alert" });
  f.row = h("div", { class: "row" });
  const send = async (text, btn) => {
    f.err.textContent = "";
    btn.disabled = true;
    try { await actions.answer(it.id, text); } catch (e) { f.err.textContent = e.message; } finally { btn.disabled = false; }
  };
  f.approve = h("button", { type: "button", class: "primary" }, "Approve");
  f.approve.addEventListener("click", () => send(ta.value.trim() ? "Changes requested: " + ta.value.trim() : "Approved. Release to the next stage.", f.approve));
  ta.addEventListener("input", () => { f.approve.textContent = ta.value.trim() ? "Request changes" : "Approve"; });
  f.mock = h("button", { type: "button" }, "Open mockups");
  f.mock.addEventListener("click", () => { showTab("docs"); showDoc("view:gallery"); });
  f.send = h("button", { type: "button", class: "primary" }, "Send reply");
  f.send.addEventListener("click", () => send(ta.value, f.send));
  const box = h("div", { class: "esc" }, f.why, f.label, ta, f.err, f.row);
  box.__f = f;
  return box;
}

/* ---------- lanes ---------- */

function buildLane(def) {
  const [key, title, hint] = def;
  const list = h("ol", { class: "cards" });
  const n = h("span", { class: "n" });
  const sec = h("section", { class: "lane", "data-lane": key, "aria-label": title }, h("header", {}, h("h3", {}, title, n), h("p", { class: "hint" }, hint)), list);
  sec.__list = list;
  sec.__n = n;
  return sec;
}

export function initBoard() {
  const root = $("c-board");
  const search = h("input", { type: "search", id: "b-q", class: "search", placeholder: "Search items", autocomplete: "off", "aria-label": "Search items" });
  const chip = h("button", { type: "button", class: "chip", hidden: true });
  const bar = h("div", { class: "viewbar" }, search, chip);
  const start = buildStart();
  const lanes = h("div", { class: "lanes" });
  const doneList = h("ol", { class: "cards" });
  const doneN = h("span", { class: "n" });
  const done = h("details", { class: "done-lane", "data-lane": "done" }, h("summary", {}, "Done ", doneN), doneList);
  const empty = h("p", { class: "empty", hidden: true });
  root.replaceChildren(bar, start.el, lanes, done, empty);

  search.addEventListener("input", () => { query = search.value; update(); });
  chip.addEventListener("click", () => { store.ui.stage = ""; emit("ui"); });

  const laneNodes = new Map();
  for (const def of LANES.filter((l) => l[0] !== "done")) laneNodes.set(def[0], buildLane(def));

  function update() {
    const s = store.state;
    if (!s) return;
    const all = s.items.filter((i) => !/-report$/.test(i.id));
    const running = runningItemIds(s);
    const stage = store.ui.stage;
    setHidden(chip, !stage);
    setText(chip, stage ? `Stage: ${stage} \u00d7` : "");
    setAttr(chip, "aria-label", stage ? `Show all stages (now only ${stage})` : "");

    const shown = all.filter((it) => (!stage || (it.status === "done" ? "done" : it.stage) === stage)
      && matchesQuery(query, [it.id, it.title, it.stage, it.status, it.owner, it.kind, it.req].join("\n")));
    const by = { needs: [], working: [], waiting: [], done: [] };
    for (const it of shown) by[laneOf(it, running)].push(it);

    start.update(s, all.length);
    setHidden(bar, all.length === 0);
    const filtered = all.length > 0 && shown.length === 0;
    setHidden(empty, !filtered);
    if (filtered) empty.textContent = stage ? `No items at ${stage}.` : "No items match.";

    const ctxFor = (lane) => ({ lane, running });
    const make = (lane) => (it) => {
      let node = cards.get(it.id);
      if (!node) { node = buildCard(it); cards.set(it.id, node); }
      updateCard(node, it, ctxFor(lane));
      return node;
    };
    const opts = (lane) => ({
      key: (it) => it.id,
      sig: (it) => JSON.stringify([it, lane, running.has(it.id), store.state.preset && store.state.preset.defaultPipeline]),
      create: make(lane),
      update: (node, it) => updateCard(node, it, ctxFor(lane)),
    });

    // Lanes that have nothing in them are not shown: an empty column says nothing.
    const wanted = ["needs", "working", "waiting"].filter((k) => by[k].length);
    reconcile(lanes, wanted.map((k) => ({ k })), { key: (x) => x.k, sig: (x) => x.k, create: (x) => laneNodes.get(x.k), update: () => {} });
    for (const k of wanted) {
      const sec = laneNodes.get(k);
      setText(sec.__n, by[k].length);
      reconcile(sec.__list, by[k], opts(k));
    }
    setText(doneN, by.done.length);
    setHidden(done, by.done.length === 0);
    reconcile(doneList, by.done, opts("done"));
    // When everything is done the list opens by itself, until you open or close it yourself.
    const wantOpen = all.length > 0 && by.done.length === all.length;
    if (!done.__touched && done.open !== wantOpen) { done.__auto = true; done.open = wantOpen; }
    for (const id of [...cards.keys()]) if (!all.some((i) => i.id === id)) { cards.get(id).remove(); cards.delete(id); }
  }

  done.addEventListener("toggle", () => { if (done.__auto) { done.__auto = false; return; } done.__touched = true; });
  on("state", update);
  on("ui", update);
  onReset(() => { cards.clear(); query = ""; search.value = ""; done.__touched = false; done.__auto = false; done.open = false; for (const l of laneNodes.values()) l.__list.replaceChildren(); doneList.replaceChildren(); lanes.replaceChildren(); });
}

/* ---------- first use: a project with no items ---------- */

const EXAMPLES = {
  "software-engineering": "A small web shop for a neighbourhood bakery. Customers browse today's bread, choose a pickup slot and pay by QRIS or bank transfer. The baker sees what to bake for tomorrow.",
  "software-engineering-fde": "Connect our booking system to the payment provider. Customers pay online and staff see paid bookings in one list.",
  thesis: "Format my thesis to the faculty rules and fix any gaps you find.",
  "legacy-migration": "Survey the legacy application in legacy/ and plan its move to SvelteKit, keeping every screen and answer the same.",
  "content-studio": "A two-minute video that explains how our product works, with a sourced market overview first.",
};

function buildStart() {
  const ta = h("textarea", { rows: 4, id: "start-text", maxlength: "20000", "aria-label": "Describe your goal" });
  const err = h("p", { class: "err", role: "alert" });
  const send = h("button", { type: "button", class: "primary" }, "Send to the team");
  const ex = h("button", { type: "button", class: "link" }, "Use an example");
  const planning = h("p", { class: "planning", hidden: true }, "Your goal was sent. The product owner is planning it into items. They appear here in a moment.");
  const files = h("p", { class: "legend", hidden: true }, "This kind of project works on your files. ", h("button", { type: "button", class: "link" }, "Upload them in the Files tab"), " first.");
  const el = h("section", { class: "start", "aria-labelledby": "start-h", hidden: true },
    h("h3", { id: "start-h" }, "What should the team do?"),
    h("p", {}, "Describe the result you want, who it is for and anything it must or must not do. You can add more goals later."),
    ta, err, h("div", { class: "row" }, ex, send), planning, files,
    h("ol", { class: "steps" },
      h("li", {}, h("b", {}, "The team plans it. "), "The product owner turns your goal into items you see on this board."),
      h("li", {}, h("b", {}, "Items move across the stages. "), "Each agent does its part and hands over in a file."),
      h("li", {}, h("b", {}, "You are asked only when it matters. "), "A card moves to Needs you and the header says so.")));
  send.addEventListener("click", async () => {
    err.textContent = "";
    if (!ta.value.trim()) { err.textContent = "Write a sentence or two about what you want."; ta.focus(); return; }
    send.disabled = true;
    try { await actions.addGoal(ta.value, ""); ta.value = ""; } catch (e) { err.textContent = e.message; } finally { send.disabled = false; }
  });
  files.querySelector("button").addEventListener("click", () => showTab("files"));
  ex.addEventListener("click", () => { ta.value = EXAMPLES[(store.state.preset || {}).name] || "Say what you want done, who it is for and anything it must or must not do."; ta.focus(); });
  return {
    el,
    update(s, items) {
      const show = items === 0 && !store.eventsFailed;
      const pending = s.goals.some((g) => g.status !== "planned" && g.status !== "stuck");
      setHidden(el, !show || s.monitorOnly);
      setHidden(planning, !pending);
      for (const n of [ta, send, ex]) n.disabled = pending;
      const hasUploads = !!(s.preset && s.preset.uploads && s.preset.uploads.length);
      setHidden(files, !hasUploads);
    },
  };
}
