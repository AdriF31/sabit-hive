// The agents of the project's preset, and what each is doing.

import { $, h, short } from "../lib/dom.js";
import { store, on } from "../lib/store.js";
import { setText, setAttr, setClass, setHidden, reconcile } from "../lib/component.js";
import { showTab } from "./tabs.js";
import { renderFeed } from "./activity.js";

function paint(li, a) {
  const b = li.firstChild;
  li.className = "agent " + a.status;
  setText(b.children[0].lastChild, short(a.name));
  setText(b.children[1], a.status === "running" ? `${a.mode || "working"} on ${a.item || "the goal"}` : "Idle");
  setText(b.children[2], a.status === "running" ? a.last || "" : "");
  setHidden(b.children[2], !(a.status === "running" && a.last));
  setAttr(b, "aria-label", `Show what ${short(a.name)} did in Activity`);
  return li;
}

export function initTeam() {
  const root = $("c-team");
  const list = h("ul", { class: "agents", id: "agents" });
  const count = h("span", { class: "n" });
  const toggle = h("button", { type: "button", class: "team-toggle", "aria-expanded": "false", "aria-controls": "agents" }, "Show");
  toggle.addEventListener("click", () => {
    const open = root.classList.toggle("open");
    toggle.setAttribute("aria-expanded", String(open));
    toggle.textContent = open ? "Hide" : "Show";
  });
  root.replaceChildren(h("h2", { id: "agents-h" }, h("span", {}, "Team ", count), toggle), list);
  setAttr(root, "aria-labelledby", "agents-h");

  function update() {
    const s = store.state;
    if (!s) return;
    const agents = s.agents;
    const n = agents.filter((a) => a.status === "running").length;
    setText(count, agents.length ? `${n} of ${agents.length} working` : "");
    if (!agents.length) {
      if (!list.querySelector(".empty")) list.replaceChildren(h("li", { class: "empty" }, "No agents are defined for this project."));
      return;
    }
    const ph = list.querySelector(".empty");
    if (ph) ph.remove();
    reconcile(list, agents, {
      key: (a) => a.name,
      sig: (a) => [a.name, a.status, a.mode, a.item, a.last].join("|"),
      create: (a) => {
        const b = h("button", { type: "button" }, h("div", { class: "name" }, h("span", { class: "dot", "aria-hidden": "true" }), h("span")), h("div", { class: "state" }), h("div", { class: "last" }));
        b.addEventListener("click", () => { $("f-agent").value = a.name; showTab("feed"); renderFeed(true); });
        return paint(h("li", {}, b), a);
      },
      update: (li, a) => paint(li, a),
    });
  }
  on("state", update);
}
