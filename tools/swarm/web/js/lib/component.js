// A tiny component runtime. The page is not re-drawn: every component keeps its DOM nodes and changes only what
// differs, so scroll position, focus, typed text and open <details> survive every refresh.

/* Set a node's text only when it changed (keeps text selection and avoids layout work). */
export function setText(el, value) {
  const v = value == null ? "" : String(value);
  if (el.__text !== v) { el.textContent = v; el.__text = v; }
}

export function setAttr(el, name, value) {
  const v = value === false || value == null ? null : value === true ? "" : String(value);
  const have = el.getAttribute(name);
  if (v === null) { if (have !== null) el.removeAttribute(name); } else if (have !== v) el.setAttribute(name, v);
}

export function setClass(el, name, on) {
  if (el.classList.contains(name) !== !!on) el.classList.toggle(name, !!on);
}

export function setHidden(el, hidden) {
  if (el.hidden !== !!hidden) el.hidden = !!hidden;
}

/* Run fn only when the signature changed. The signature is any string that identifies what fn depends on. */
export function memo(el, key, sig, fn) {
  const store = el.__memo || (el.__memo = {});
  if (store[key] === sig) return false;
  store[key] = sig;
  fn();
  return true;
}

/* Make parent's children match items, keyed. Existing nodes are kept and moved only when their position is
   wrong, so a node that has focus or an open <details> is not touched unless its own data changed.
   opts: key(item) -> string, create(item) -> Element, update(node, item), sig(item) -> string (default: JSON). */
export function reconcile(parent, items, opts) {
  const { key, create, update, sig = (x) => JSON.stringify(x) } = opts;
  const have = new Map();
  for (const c of parent.children) if (c.__key !== undefined) have.set(c.__key, c);
  const keep = new Set();
  items.forEach((item, i) => {
    const k = String(key(item));
    let node = have.get(k);
    const s = sig(item);
    if (!node) {
      node = create(item);
      node.__key = k;
      node.__sig = s;
    } else if (node.__sig !== s) {
      update(node, item);
      node.__sig = s;
    }
    keep.add(node);
    if (parent.children[i] !== node) parent.insertBefore(node, parent.children[i] || null);
  });
  for (const c of [...parent.children]) if (!keep.has(c) && c.__key !== undefined) c.remove();
}

/* A component is a function that mounts into an element once and returns update(props). Props are compared by
   their signature, so an unchanged component does nothing. */
export function component(mount, signature = (p) => JSON.stringify(p)) {
  return (root) => {
    let last, api;
    return (props) => {
      const s = signature(props);
      if (s === last) return;
      last = s;
      if (!api) api = mount(root) || {};
      if (api.update) api.update(props);
    };
  };
}
