// The dialogs: new goal, new project, manage project. Static markup lives in index.html; this fills and wires it.

import { $, h } from "../lib/dom.js";
import { store, info, apiPath, actions, refreshProjects, selectProject } from "../lib/store.js";
import { post, getJSON } from "../lib/api.js";
import { pipelines } from "../lib/model.js";
import { showTab } from "./tabs.js";

const EXAMPLES = {
  "software-engineering": "A small web shop for a neighbourhood bakery. Customers browse today's bread, choose a pickup slot and pay by QRIS or bank transfer. The baker sees what to bake for tomorrow. Friendly, warm look.",
  "software-engineering-fde": "Connect our booking system to the payment provider. Customers pay online and staff see paid bookings in one list. The provider's sandbox is available.",
  thesis: "Format my thesis to the faculty rules and fix any gaps you find.",
  "legacy-migration": "Survey the legacy application in legacy/ and plan its move to SvelteKit, keeping every screen and answer the same.",
  "content-studio": "A two-minute video that explains how our product works, with a sourced market overview first.",
};
const GENERIC_EXAMPLE = "Say what you want done, who it is for and anything it must or must not do.";

/* ---------- new goal ---------- */

export function openGoalDialog(prefill) {
  const dlg = $("goal-dialog");
  $("goal-err").textContent = "";
  const s = store.state;
  const ps = pipelines(s);
  const def = prefill && prefill.mode ? prefill.mode : s && s.preset ? s.preset.defaultPipeline : "";
  $("goal-modes").replaceChildren(...ps.map((p) => {
    const input = h("input", { type: "radio", name: "goal-mode", value: p.name });
    input.checked = p.name === def;
    return h("label", { class: "choice-card" }, input, h("span", {}, h("strong", {}, p.title), p.hint ? h("small", {}, p.hint) : null));
  }));
  $("goal-modes").hidden = ps.length < 2;
  const preset = s && s.preset ? s.preset.name : "";
  $("goal-text").placeholder = "For example: " + (EXAMPLES[preset] || GENERIC_EXAMPLE);
  if (prefill && prefill.text) $("goal-text").value = prefill.text;
  dlg.showModal();
  $("goal-text").focus();
}

/* ---------- new project ---------- */

async function openProjectDialog() {
  const dlg = $("project-dialog");
  $("project-err").textContent = "";
  $("project-where").textContent = `Created in ${store.meta.dir}/<name>`;
  dlg.showModal();
  $("project-name").focus();
  const box = $("project-presets");
  try {
    const j = await getJSON("/api/presets");
    box.replaceChildren(...j.presets.map((p) => {
      const input = h("input", { type: "radio", name: "project-preset", value: p.name });
      input.checked = p.name === j.default;
      return h("label", { class: "choice-card" }, input, h("span", {}, h("strong", {}, p.title), p.description ? h("small", {}, p.description) : null));
    }));
    $("project-presets-row").hidden = j.presets.length < 2;
    if (!j.presets.length) $("project-err").textContent = "No preset could be loaded. Check the hive log.";
  } catch {
    $("project-presets-row").hidden = true;
    $("project-err").textContent = "Could not load the presets.";
  }
}

/* ---------- manage project ---------- */

const manageMode = () => document.querySelector("#manage-form input[name=mode]:checked").value;
function syncManage() {
  $("manage-go").textContent = manageMode() === "purge" ? "Purge project" : "Remove project";
  $("manage-go").disabled = $("manage-confirm").value !== store.cur;
}

export function openManageDialog() {
  const p = info();
  if (!p) return;
  $("manage-title").textContent = p.name;
  $("manage-name").textContent = p.name;
  $("manage-facts").replaceChildren(...[["Folder", p.path], ["API port", p.apiPort], ["Web port", p.webPort], ["Database", p.db]]
    .flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, String(v))]));
  $("manage-confirm").value = "";
  $("manage-err").textContent = "";
  document.querySelector("#manage-form input[value=remove]").checked = true;
  syncManage();
  $("manage-dialog").showModal();
}

export function openProject() { return openProjectDialog(); }

export function initDialogs() {
  const dlg = $("goal-dialog");
  $("goal-cancel").addEventListener("click", () => dlg.close());
  $("goal-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const btn = ev.submitter;
    if (btn) btn.disabled = true;
    try {
      await actions.addGoal($("goal-text").value, (document.querySelector('input[name="goal-mode"]:checked') || {}).value || "");
      $("goal-text").value = "";
      dlg.close();
      showTab("board");
    } catch (e) { $("goal-err").textContent = e.message; }
    finally { if (btn) btn.disabled = false; }
  });

  const pdlg = $("project-dialog");
  $("project-cancel").addEventListener("click", () => pdlg.close());
  $("project-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const name = $("project-name").value.trim();
    const btn = ev.submitter;
    if (btn) btn.disabled = true;
    try {
      const pick = document.querySelector('input[name="project-preset"]:checked');
      await post("/api/projects", { name, preset: $("project-presets-row").hidden || !pick ? "" : pick.value });
      $("project-name").value = "";
      pdlg.close();
      await refreshProjects();
      await selectProject(name);
    } catch (e) { $("project-err").textContent = e.message; }
    finally { if (btn) btn.disabled = false; }
  });

  const mdlg = $("manage-dialog");
  $("manage-cancel").addEventListener("click", () => mdlg.close());
  $("manage-confirm").addEventListener("input", syncManage);
  for (const r of document.querySelectorAll("#manage-form input[name=mode]")) r.addEventListener("change", syncManage);
  $("manage-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const go = $("manage-go"), label = go.textContent;
    go.disabled = true;
    go.textContent = "Working";
    try {
      await post(apiPath("/delete"), { mode: manageMode(), confirm: $("manage-confirm").value });
      mdlg.close();
      await refreshProjects();
    } catch (e) {
      $("manage-err").textContent = e.message;
      go.textContent = label;
      syncManage();
    }
  });
}
