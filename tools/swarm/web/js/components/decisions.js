// What the team decided or assumed on your behalf.

import { $, h, short } from "../lib/dom.js";
import { store, on } from "../lib/store.js";
import { setText, setHidden, reconcile } from "../lib/component.js";

function paint(li, d) {
  setText(li.firstChild.firstChild, `${d.id} ${d.title}`);
  setText(li.firstChild.lastChild, d.assumption ? " (assumption)" : "");
  setText(li.lastChild, `${short(d.by)}, ${d.date}, ${d.path}`);
  return li;
}

export function initDecisions() {
  const ul = $("decisions");
  on("state", () => {
    const s = store.state;
    if (!s) return;
    setHidden($("dec-empty"), s.decisions.length > 0);
    setHidden($("dec-note"), s.decisions.length === 0);
    reconcile(ul, s.decisions, {
      key: (d) => d.id,
      create: (d) => paint(h("li", {}, h("span", {}, h("strong", {}), h("em", {})), h("div", { class: "meta" })), d),
      update: (li, d) => paint(li, d),
    });
  });
}
