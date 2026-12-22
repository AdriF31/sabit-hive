import { $, h, kb } from "../lib/dom.js";
import { store, apiPath, onReset } from "../lib/store.js";
import { httpProblem } from "../lib/api.js";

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

export async function loadOutputs() {
  if (!store.cur) return;
  const mine = store.cur;
  try {
    const r = await fetch(apiPath("/outputs"));
    if (!r.ok) throw new Error(httpProblem(r.status, await r.text()));
    const d = await r.json();
    if (mine !== store.cur) return;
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

const outUrl = (slot, name, dl) => apiPath(`/outputs/${encodeURIComponent(slot)}/${encodeURIComponent(name)}`) + (dl ? "?download=1" : "");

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



export function initOutputs() {
  $("out-refresh").addEventListener("click", loadOutputs);
  onReset(() => {
    outputs = null; outSel = null;
    $("out-list").replaceChildren();
    $("out-view").replaceChildren(h("p", { class: "empty" }, "Select a file."));
  });
}
