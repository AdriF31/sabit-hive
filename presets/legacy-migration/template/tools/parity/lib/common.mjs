import fs from 'node:fs';
import path from 'node:path';

export const ROOT = process.env.PARITY_ROOT ? path.resolve(process.env.PARITY_ROOT) : process.cwd();
export const p = (...a) => path.join(ROOT, ...a);

export function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    if (fallback !== undefined && e.code === 'ENOENT') return fallback;
    throw new Error(`${path.relative(ROOT, file)}: ${e.message}`);
  }
}

export function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
}

export function args(argv = process.argv.slice(2)) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) out[k] = true;
      else { out[k] = next; i++; }
    } else out._.push(a);
  }
  return out;
}

// $NAME in a string is replaced by the environment variable. Secrets stay in the environment, never in a file.
export function subst(value) {
  if (typeof value !== 'string') return value;
  return value.replace(/\$([A-Z][A-Z0-9_]*)/g, (m, name) => {
    if (process.env[name] === undefined) throw new Error(`environment variable ${name} is not set`);
    return process.env[name];
  });
}

export function slug(s) {
  return String(s).replace(/[^A-Za-z0-9._-]+/g, '_');
}

// Path patterns: "$.a.b", "$.items[*].id", "$..createdAt" (that key at any depth).
export function patternMatcher(pattern) {
  if (pattern.startsWith('$..')) {
    const key = pattern.slice(3);
    return (pathStr, key2) => key2 === key;
  }
  const src = '^' + pattern.split(/(\[\*\])/).map((part) => (part === '[*]' ? '\\[\\d+\\]' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('') + '$';
  const re = new RegExp(src);
  return (pathStr) => re.test(pathStr);
}

export function walk(value, fn, pathStr = '$', key = null, parent = null) {
  const stop = fn(value, pathStr, key, parent);
  if (stop === false) return;
  if (Array.isArray(value)) value.forEach((v, i) => walk(v, fn, `${pathStr}[${i}]`, i, value));
  else if (value && typeof value === 'object') for (const k of Object.keys(value)) walk(value[k], fn, `${pathStr}.${k}`, k, value);
}

export function scrub(obj, patterns = []) {
  const clone = JSON.parse(JSON.stringify(obj));
  const ms = patterns.map(patternMatcher);
  const kill = [];
  walk(clone, (v, ps, k, parent) => {
    if (parent && !Array.isArray(parent) && ms.some((m) => m(ps, k))) { kill.push([parent, k]); return false; }
  });
  for (const [parent, k] of kill) delete parent[k];
  return clone;
}

export function pick(obj, dotted) {
  let cur = obj;
  for (const part of dotted.replace(/^\$\.?/, '').split('.').filter(Boolean)) {
    const m = part.match(/^([^\[]+)(?:\[(\d+)\])?$/);
    if (!m || cur == null) return undefined;
    cur = cur[m[1]];
    if (m[2] !== undefined && cur != null) cur = cur[Number(m[2])];
  }
  return cur;
}

export function deepDiff(a, b, tolerance = {}, pathStr = '$', out = []) {
  if (typeof a === 'number' && typeof b === 'number') {
    const tol = Object.entries(tolerance).find(([pat]) => patternMatcher(pat)(pathStr, pathStr.split('.').pop()));
    if (Math.abs(a - b) > (tol ? tol[1] : 0)) out.push({ path: pathStr, legacy: a, target: b });
    return out;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) out.push({ path: pathStr, legacy: `array(${a.length})`, target: `array(${b.length})` });
    for (let i = 0; i < Math.min(a.length, b.length); i++) deepDiff(a[i], b[i], tolerance, `${pathStr}[${i}]`, out);
    return out;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!(k in a)) out.push({ path: `${pathStr}.${k}`, legacy: undefined, target: b[k] });
      else if (!(k in b)) out.push({ path: `${pathStr}.${k}`, legacy: a[k], target: undefined });
      else deepDiff(a[k], b[k], tolerance, `${pathStr}.${k}`, out);
    }
    return out;
  }
  if (a !== b) out.push({ path: pathStr, legacy: a, target: b });
  return out;
}

export function mergeReport(section, data) {
  const file = p('parity', 'report', 'last.json');
  const cur = readJson(file, {});
  cur[section] = { ...data, at: new Date().toISOString() };
  writeJson(file, cur);
}
