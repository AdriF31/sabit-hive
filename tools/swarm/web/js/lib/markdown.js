// Markdown for the Docs tab and for agent messages, and the sandboxed Mermaid frame. Nothing an agent wrote is
// ever inserted as HTML: nodes are built with textContent only.

import { h } from "./dom.js";

// The Docs tab tells this module which documents exist and how to open one, so links between documents work.
const ctx = { docs: () => [], open: () => {}, url: (p) => p };
export function setDocContext(c) { Object.assign(ctx, c); }
export const diagramFrames = new Map();

// Resolve a link or image target against the document that holds it. Returns a root-relative path or null.
export function resolveDocPath(from, target) {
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
      else { const p = resolveDocPath(from, t.split("#")[0]); out.push(p ? h("img", { src: ctx.url(p), alt: m[3] || "", loading: "lazy" }) : m[3]); }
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
  const known = p && ctx.docs().find((d) => d.path === p);
  if (!known) return h("span", { class: "dead", title: target }, label);
  return h("a", { href: "#doc=" + encodeURIComponent(p), onclick: (ev) => { ev.preventDefault(); ctx.open(p); } }, label);
}

export function renderMarkdown(src, into, from) {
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

// Mermaid source is drawn by /diagram inside a sandboxed iframe with no network. Nothing it returns is inserted here.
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
export function diagramNode(src) {
  const id = "g" + ++diagramSeq;
  const frame = h("iframe", { class: "diagram", src: "/diagram", sandbox: "allow-scripts", title: "Diagram", loading: "lazy" });
  diagramFrames.set(id, { frame, src });
  return h("figure", { class: "mermaid" }, frame, h("details", {}, h("summary", {}, "Source"), h("pre", {}, h("code", {}, src))));
}

