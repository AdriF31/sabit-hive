# Parity reference

Everything the tools read and write. Paths are from the project root. Run the tools with `node tools/parity/<name>.mjs`.

## `parity/manifest.json` (recorder)

```json
{
  "legacy": {"base": "http://127.0.0.1:8081"},
  "target": {"base": "http://127.0.0.1:8082"},
  "viewports": [360, 768, 1280],
  "defaults": {"maxDiffPercent": 0.3, "pixelThreshold": 0.1, "sizeTolerancePx": 2, "freezeTime": "2024-01-15T10:00:00Z", "waitMs": 300, "locale": "en-US", "timezone": "UTC", "mask": []},
  "auth": {"user": {"steps": [{"goto": "/login"}, {"fill": ["#email", "$PARITY_USER"]}, {"fill": ["#password", "$PARITY_PASSWORD"]}, {"click": "button[type=submit]"}, {"waitFor": ".dashboard"}]}},
  "screens": [
    {"id": "login", "path": "/login", "req": ["REQ-001"], "inventory": ["screen:/login"]},
    {"id": "orders-empty", "path": "/orders", "auth": "user", "req": ["REQ-014"], "inventory": ["screen:/orders"], "mask": [".clock"], "maxDiffPercent": 0.5, "steps": [{"click": "#filter-open"}, {"waitFor": ".empty"}]}
  ]
}
```
Steps: `goto`, `click`, `fill [selector, value]`, `press [selector, key]`, `select [selector, value]`, `hover`, `waitFor`, `scroll`, `wait` (ms). `$NAME` in a value is read from the environment; secrets never go in the file. One screen entry is one state: a state that is not captured is not protected. `id` becomes part of a file name.

## What `capture.mjs` saves

`parity/shots/<side>/<id>@<width>.png` and `.json` (status, final URL, title, html lang, visible text, computed style tokens of `body`, `h1`-`h3`, `a`, `button`, `input`, `label`, `p`, table cells, accessibility tree, XHR and fetch calls, console errors). Animations and transitions are disabled, the clock is frozen, motion is reduced.

## What `compare.mjs` decides

A view fails when: the page width differs or the height differs by more than `sizeTolerancePx`; more than `maxDiffPercent` of pixels differ; any visible text line exists on only one side; the HTTP status differs; the target has no capture. Style tokens, title, html lang, the accessibility tree, network calls and console errors are warnings: read them, they are usually real. Output: `parity/report/ui.md`, `ui.json`, `parity/report/diff/*.diff.png`.

## `parity/api-cases.json` (recorder)

```json
{
  "legacy": "http://127.0.0.1:8081", "target": "http://127.0.0.1:8082",
  "ignore": ["$..createdAt", "$.items[*].etag"],
  "tolerance": {"$.items[*].price": 0.001},
  "auth": {"user": {"headers": {"Authorization": "Bearer $PARITY_TOKEN"}}},
  "cases": [
    {"id": "orders-list", "req": ["REQ-014"], "inventory": ["endpoint:GET /api/orders"], "method": "GET", "path": "/api/orders?page=1", "auth": "user"},
    {"id": "orders-create", "req": ["REQ-015"], "inventory": ["endpoint:POST /api/orders"], "method": "POST", "path": "/api/orders", "auth": "user", "body": {"sku": "A1", "qty": 2}, "expectStatus": 201, "save": {"orderId": "$.id"}},
    {"id": "orders-get", "req": ["REQ-014"], "inventory": ["endpoint:GET /api/orders/:id"], "path": "/api/orders/{{orderId}}", "auth": "user"}
  ]
}
```
Ignore paths: `$.a.b`, `$.items[*].id`, `$..key` (that key at any depth). Case options: `headers`, `compareHeaders` (default `content-type`), `sortArrays`, `ignoreBody`, `ignore`, `tolerance`. Modes: `live` (both running), `record` (store legacy answers in `parity/golden/`), `golden` (target against the stored answers). Cases run in file order; cases that change data need test data.

## `docs/migration/inventory.json` (archaeologist)

```json
{"items": [
  {"id": "screen:/orders", "kind": "screen", "name": "Order list", "evidence": ["legacy/app/orders/list.php:1"]},
  {"id": "endpoint:GET /api/orders", "kind": "endpoint", "name": "List orders", "evidence": ["legacy/api/orders.php:12"]},
  {"id": "job:nightly-export", "kind": "job", "name": "Nightly CSV export", "evidence": ["legacy/cron/export.php:1"]},
  {"id": "table:orders", "kind": "table", "name": "orders", "evidence": ["legacy/db/schema.sql:40"]},
  {"id": "route:/old-promo", "kind": "route", "name": "Retired promo page", "evidence": ["legacy/web.config:9"], "scope": "out", "reason": "Redirects to / since 2021, no inbound links found"}
]}
```
Kinds in use: `screen`, `route`, `endpoint`, `table`, `job`, `integration`, `role`, `config`. `scope: out` needs a `reason`. Evidence files must exist.

## `docs/migration/matrix.json` (archaeologist, architect, builder; parity sets `status`)

```json
{"requirements": [{
  "req": "REQ-014", "title": "Order list shows the last 20 orders, newest first",
  "class": "preserve", "status": "verified",
  "inventory": ["screen:/orders", "endpoint:GET /api/orders"],
  "legacyEvidence": ["legacy/app/orders/list.php:30-58"],
  "target": ["target/src/orders/list.ts"], "tests": ["target/src/orders/list.test.ts"],
  "parity": ["orders-empty", "orders-list"],
  "decision": "docs/decisions/DEC-004-drop-fax-field.md"
}]}
```
`class`: `preserve`, `quirk`, `defect-preserve`, `defect-fix`, `obsolete`. `defect-fix` and `obsolete` need `decision`. `status`: `planned` (evidence exists), `built` (target files and tests exist), `verified` (every listed parity case passed in the last run).

## `coverage.mjs`

`node tools/parity/coverage.mjs [--require planned|built|verified] [--only REQ-014,REQ-015]` fails when: an in-scope inventory item has no requirement; evidence or target files do not exist; a built requirement has no target or tests; a verified one has no passing parity case in `parity/report/last.json`; a parity case names an unknown requirement; a `defect-fix` or `obsolete` row has no decision. It lists the intentional differences. `--only` limits the status checks to one slice. Output: `parity/report/coverage.json`.

## `survey.mjs`

Languages and lines, top-level folders, build and deployment files, schema and migration files, env variable names (never values), package dependencies, files over 1 MB.

## Tolerances

Set by the recorder in the manifest and cases, with a note in the catalog. A tolerance is for rendering noise (anti-aliasing, sub-pixel text), never for a real difference. Raising one is a decision for `swarm-lead`.
