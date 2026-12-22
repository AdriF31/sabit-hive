import { $, h } from "../lib/dom.js";
import { getJSON, post } from "../lib/api.js";

/* ---------- notifications: who gets email, and about which projects ---------- */

let ndlg = null;
let notify = null;
let notifyEdit = null;

const notifyCall = (path, body) => (body === undefined ? getJSON(path) : post(path, body));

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
$("notify-close").addEventListener("click", () => $("notify-dialog").close());

export function openNotify() { resetForm(); $("notify-dialog").showModal(); loadNotify(); }
