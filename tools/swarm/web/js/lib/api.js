// HTTP helpers for the monitor's API.

// A proxy in front of the monitor answers with an HTML page; show a sentence instead.
export function httpProblem(status, text) {
  const t = (text || "").trim();
  if (status === 413) return "The server in front of the monitor refused the file as too large (HTTP 413). Its upload limit must be raised: see infra/nginx/hive.sabitcommunity.org.conf.";
  if (status === 401 || status === 403) return t && !t.startsWith("<") ? t : `Not allowed (HTTP ${status}). Sign in again and retry.`;
  if (status === 502 || status === 503 || status === 504) return `The monitor did not answer (HTTP ${status}). It may be restarting: try again in a moment.`;
  return t && !t.startsWith("<") ? t : `The request failed (HTTP ${status}).`;
}

export async function post(path, body) {
  const r = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Swarm": "1" },
    body: JSON.stringify(body || {}),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(httpProblem(r.status, text));
  return text ? JSON.parse(text) : {};
}

export async function getJSON(path) {
  const r = await fetch(path);
  const text = await r.text();
  if (!r.ok) throw new Error(httpProblem(r.status, text));
  return JSON.parse(text);
}
