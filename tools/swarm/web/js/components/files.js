import { $, h, kb } from "../lib/dom.js";
import { store, apiPath, onReset } from "../lib/store.js";
import { post, httpProblem } from "../lib/api.js";
import { openGoalDialog } from "./dialogs.js";

/* ---------- files tab: uploads declared by the preset ---------- */

let uploads = null;
const slotMsg = {};

export async function loadUploads() {
  if (!store.cur) return;
  const mine = store.cur;
  try {
    const r = await fetch(apiPath("/uploads"));
    if (!r.ok) throw new Error((await r.text()).trim());
    const d = await r.json();
    if (mine !== store.cur) return;
    uploads = d;
    renderFiles();
  } catch (e) {
    $("files-slots").replaceChildren(h("p", { class: "err", role: "alert" }, "Could not load the uploads: " + e.message));
  }
}

function setMsg(slot, kind, lines) {
  slotMsg[store.cur + "/" + slot] = { kind, lines };
  const el = document.getElementById("msg-" + slot);
  if (el) paintMsg(el, slot);
}

function paintMsg(el, slot) {
  const m = slotMsg[store.cur + "/" + slot];
  el.className = "msg" + (m && m.kind !== "err" ? " " + m.kind : "");
  el.replaceChildren(...((m && m.lines) || []).map((l) => h("div", null, l)));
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
  const readOnly = store.state && store.state.monitorOnly;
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
    slotMsg[store.cur + "/" + slot.name] = { kind: frac === null ? "warn" : "ok", lines: [line] };
    el.className = "msg " + (frac === null ? "warn" : "ok");
    el.replaceChildren(h("div", null, line, " ", frac !== null && frac >= 1 ? null : cancel));
  };
  progress(0);
  try {
    const { status, text } = await xhrUpload(apiPath("/uploads/" + encodeURIComponent(slot.name)), fd, progress);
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
  $("files-next").hidden = !(g && have && !(store.state && store.state.monitorOnly));
  if (!$("files-next").hidden) $("files-next-text").textContent = "Files are in. Add a goal and the team starts with them.";
}


async function sendText(slot, nameEl, textEl, btn) {
  btn.disabled = true;
  try {
    const d = await post(apiPath("/uploads/" + encodeURIComponent(slot.name) + "/text"), { name: nameEl.value, text: textEl.value });
    textEl.value = ""; nameEl.value = "";
    await finishUpload(slot, d);
  } catch (e) {
    setMsg(slot.name, "err", [e.message]);
  } finally { btn.disabled = false; }
}

function renderFiles() {
  if (!uploads) return;
  const ro = !!(store.state && store.state.monitorOnly);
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
          await post(apiPath(`/uploads/${encodeURIComponent(slot.name)}/${encodeURIComponent(f.name)}/delete`));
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


export function initFiles() {
  $("files-goal").addEventListener("click", () => openGoalDialog(uploads && uploads.goal));
  onReset(() => { uploads = null; $("files-slots").replaceChildren(); $("files-next").hidden = true; });
}
