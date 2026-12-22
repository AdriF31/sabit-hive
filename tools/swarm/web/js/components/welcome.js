// First run: no project yet. Says what the hive is and what to do first.

import { $, h } from "../lib/dom.js";
import { store, on } from "../lib/store.js";
import { getJSON } from "../lib/api.js";
import { setHidden, setText } from "../lib/component.js";
import { openProject } from "./dialogs.js";

export function initWelcome() {
  const root = $("c-welcome");
  const text = h("p", { id: "no-project-text" });
  const btn = h("button", { type: "button", class: "primary" }, "Create your first project");
  const presets = h("ul", { class: "preset-list" });
  btn.addEventListener("click", openProject);
  root.replaceChildren(
    h("h2", {}, "Welcome to Sabit Hive"),
    h("p", { class: "lede" }, "A team of AI agents that plans, builds, checks and documents work for you, and asks you only when it must."),
    h("ol", { class: "steps" },
      h("li", {}, h("b", {}, "Create a project. "), "Pick the kind of team: software, a thesis, a migration, or content."),
      h("li", {}, h("b", {}, "Describe a goal. "), "A few sentences about the result you want."),
      h("li", {}, h("b", {}, "Watch the board. "), "Come back when the header says Needs you.")),
    text, btn, h("h3", {}, "Kinds of team"), presets);
  let loaded = false;
  function update() {
    const none = !store.cur && store.projects.length === 0 && store.conn !== "connecting";
    setHidden(root, !none);
    if (!none) return;
    const m = store.meta;
    setText(text, m.monitorOnly ? `This monitor is read-only, and nothing was found in ${m.dir}.` : m.dirExists ? `Each project gets its own folder in ${m.dir}, its own goals and its own agents.` : `${m.dir} does not exist or is not writable.`);
    setHidden(btn, m.monitorOnly);
    if (!loaded) {
      loaded = true;
      getJSON("/api/presets").then((j) => presets.replaceChildren(...j.presets.map((p) => h("li", {}, h("strong", {}, p.title), p.description ? h("span", {}, " " + p.description) : null)))).catch(() => { loaded = false; });
    }
  }
  on("projects", update);
  on("cur", update);
  on("conn", update);
}
