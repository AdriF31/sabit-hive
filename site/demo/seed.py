#!/usr/bin/env python3
"""Build a demo hive for the documentation screenshots. Everything in it is made up.

    python3 site/demo/seed.py /tmp/hive-demo

Creates <out>/root (a hive root: symlinks to the real agents and presets, its own swarm.config.json) and
<out>/projects/{pasar-roti,tesis-demo} with backlog items, an event log, docs, a mockup and a Word file.
Nothing from a real project is read or copied.
"""
import datetime as dt
import json
import os
import shutil
import sys
import zipfile

HIVE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else "/tmp/hive-demo")
NOW = dt.datetime.now(dt.timezone.utc).replace(microsecond=0)


def w(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)


# ---------------------------------------------------------------- hive root
def make_root():
    root = os.path.join(OUT, "root")
    shutil.rmtree(OUT, ignore_errors=True)
    os.makedirs(root)
    for name in (".kiro", ".agents", "presets", "tools", "scripts", "infra"):
        os.symlink(os.path.join(HIVE, name), os.path.join(root, name))
    w(os.path.join(root, "swarm.config.json"), json.dumps({
        "autonomy": "full", "maxAttempts": 3, "parallel": 1, "maxCredits": 0, "pollSeconds": 5,
        "runTimeoutMinutes": 45, "projectsDir": os.path.join(OUT, "projects"), "maxCreditsTotal": 0}, indent=2) + "\n")
    return root


# ---------------------------------------------------------------- backlog
def item(id_, title, req, size, kind, stage, owner, status, handoffs, questions=(), escalation="", blocked=(), artifacts=()):
    rows = "\n".join("| %s | %s | %s | %s | %s |" % h for h in handoffs) or "| | | | | |"
    qrows = "\n".join("| Q%d | %s | %s | %s | %s | %s |" % ((i + 1,) + q) for i, q in enumerate(questions)) or "| | | | | | |"
    arts = "\n".join("- " + a for a in artifacts) or "- (none yet)"
    return """---
id: %s
title: %s
req: %s
size: %s
kind: %s
stage: %s
owner: %s
status: %s
escalation: "%s"
blocked_by: [%s]
---

## Goal
%s

## Artifacts
Links only. Each agent adds its own line when it finishes.
%s

## Handoff log
Append only. One row per handoff. The next agent starts from the last row.

| Date | From | To | Done | Next agent must know |
|---|---|---|---|---|
%s

## Questions
Agents do not talk during a run. Ask here, set `status: blocked`, and stop.

| # | From | To | Question | Answer | State |
|---|---|---|---|---|---|
%s

## Escalation
Normally empty.
""" % (id_, title, req, size, kind, stage, owner, status, escalation.replace('"', "'"), ", ".join(blocked), title, arts, rows, qrows)


D = lambda n: (NOW - dt.timedelta(days=n)).strftime("%Y-%m-%d")

ITEMS = [
    dict(id_="BL-001", title="Browse the bread catalog", req="REQ-001", size="M", kind="spec", stage="done", owner="swarm-po", status="done",
         handoffs=[(D(3), "swarm-po", "swarm-ba", "Planned from the goal", "Customers see today's loaves and pastries, search them and filter by category."),
                   (D(3), "swarm-ba", "swarm-po", "Wrote REQ-001 (12 acceptance criteria, op `listProducts`)", "Check the criteria, then release to the mockup stage."),
                   (D(2), "swarm-ux", "swarm-po", "MK-001 home catalog, 7 states", "Mockup review (E8)."),
                   (D(2), "user", "swarm-po", "Approved.", "Release to the next stage."),
                   (D(1), "swarm-qa", "swarm-po", "PASS: `make verify STRICT=1` clean, 12 of 12 criteria have a test", "Sign off.")],
         artifacts=["Requirement: `docs/requirements/REQ-001-browse-catalog.md`", "Mockups: `MK-001` approved", "Operations: `listProducts`"]),
    dict(id_="BL-002", title="Product detail with allergen list", req="REQ-002", size="M", kind="spec", stage="done", owner="swarm-po", status="done",
         handoffs=[(D(2), "swarm-po", "swarm-ba", "Planned from the goal", "Customers open a product and see allergens before ordering."),
                   (D(1), "swarm-qa", "swarm-po", "PASS, 9 of 9 criteria tested", "Sign off.")],
         blocked=["BL-001"], artifacts=["Requirement: `docs/requirements/REQ-002-product-detail.md`", "Operations: `getProduct`"]),
    dict(id_="BL-003", title="Cart and pickup slot", req="REQ-003", size="L", kind="spec", stage="build", owner="swarm-frontend", status="in-progress",
         handoffs=[(D(1), "swarm-architect", "swarm-backend", "Contract `createCart`, `setPickupSlot`; migration for `carts`", "Slots are 15 minutes, from 07:00 to 17:00."),
                   (D(0), "swarm-backend", "swarm-frontend", "Both operations implemented, 14 tests green", "Build MK-002 on the generated types.")],
         blocked=["BL-002"], artifacts=["Requirement: `docs/requirements/REQ-003-cart-pickup.md`", "Mockups: `MK-002` approved", "Operations: `createCart`, `setPickupSlot`"]),
    dict(id_="BL-004", title="Checkout with QRIS and bank transfer", req="REQ-004", size="L", kind="spec", stage="mockup", owner="swarm-po", status="escalated",
         escalation="E8: Mockup review. Mockups MK-003 (checkout) are ready for your review. Open the Docs tab, Mockups, Mockup gallery. Recommended: approve, or reply with the changes you want.",
         handoffs=[(D(0), "swarm-ux", "swarm-po", "MK-003 checkout with QRIS and transfer instructions, 6 states", "Review at 360 px: the QR code must stay above the fold.")],
         blocked=["BL-003"], artifacts=["Requirement: `docs/requirements/REQ-004-checkout.md`", "Mockups: `MK-003` draft"]),
    dict(id_="BL-005", title="Order history for signed-in customers", req="REQ-005", size="M", kind="spec", stage="api", owner="swarm-architect", status="ready",
         handoffs=[(D(0), "swarm-po", "swarm-architect", "Approved REQ-005", "Reuse the `orders` table from BL-004; add `listOrders` with paging.")],
         blocked=["BL-004"], artifacts=["Requirement: `docs/requirements/REQ-005-order-history.md`"]),
    dict(id_="BL-006", title="Baker's daily production sheet", req="REQ-006", size="M", kind="spec", stage="spec", owner="swarm-ba", status="blocked",
         questions=[("swarm-ba", "swarm-po", "Does the baker need the sheet printed, or is the screen enough?", "", "open")],
         handoffs=[(D(0), "swarm-po", "swarm-ba", "Planned from the goal", "Count of each product ordered for tomorrow, grouped by pickup slot.")],
         blocked=["BL-003"]),
    dict(id_="BL-007", title="Loyalty stamps", req="TBD", size="S", kind="spec", stage="spec", owner="swarm-ba", status="ready",
         handoffs=[(D(0), "swarm-po", "swarm-ba", "Planned from the goal", "Ten stamps, one free pastry. Stamps are added when an order is collected.")]),
]

GOAL = """---
status: planned        # new | planned
mode: spec
items: [BL-001, BL-002, BL-003, BL-004, BL-005, BL-006, BL-007]
---

A small web shop for a neighbourhood bakery, Pasar Roti. Customers browse today's bread, choose a pickup slot and pay by QRIS or bank transfer. The baker sees what to bake for tomorrow. Friendly, warm look. English only for now.
"""

REQ1 = """---
id: REQ-001
title: Browse the bread catalog
status: implemented         # draft | approved | implemented
owner: swarm-ba
---

## User story
As a customer, I want to see what the bakery sells today, search it and filter by category, so that I find what I want in a few taps on my phone.

## Scope
In: the home catalog (tiles, search, category filter, empty and error states). Read only.
Out: product detail (BL-002), cart and checkout.

## Acceptance criteria
1. **Given** products are on sale, **when** the home page loads, **then** each product shows a photo, its name, its price and a category chip.
2. **Given** more than 12 products, **when** the page loads, **then** 12 are shown and **Load more** fetches the next 12.
3. **Given** the customer types in the search field, **when** 300 ms pass, **then** only products whose name contains the text are shown, case-insensitive.
4. **Given** a category is chosen, **when** the list reloads, **then** only that category is shown and the choice is kept in the URL.
5. **Given** nothing matches, **then** the page says "Nothing matches" and offers **Clear filters**.
6. **Given** the first load fails, **then** no tiles show and **Try again** is offered.

## Operations
`listProducts` (`GET /v1/products?q=&category=&page=`).
"""

DEC1 = """---
id: DEC-001
title: Product direction for the bakery shop
by: swarm-po
date: %s
item: n/a
assumption: true
---

## Decision
A pickup-only web shop, in English, for one bakery. Warm, friendly look. Working name **Pasar Roti**.

## Why
The goal names no delivery, so none is planned. The name is a guess; change it in `DESIGN.md` before launch.

## Assumptions
- One shop, one time zone, pickup between 07:00 and 17:00.
- Prices in whole rupiah.
""" % D(3)

DEC2 = """---
id: DEC-002
title: Warm bakery theme
by: swarm-po
date: %s
item: BL-001
assumption: true
---

## Decision
Theme "Crust": cream background `#FFF8F0`, terracotta accent `#B6420A`, Plus Jakarta Sans.

## Why
Contrast of the accent on cream is 5.9:1. See `docs/design/research/design-research.md`.
""" % D(2)

ERD = """# ERD

```mermaid
erDiagram
    PRODUCTS ||--o{ CART_ITEMS : "is added as"
    CARTS ||--o{ CART_ITEMS : "holds"
    CARTS ||--o| ORDERS : "becomes"
    PRODUCTS {
        uuid id PK
        text name
        text category
        int price_idr
        bool on_sale
    }
    CARTS {
        uuid id PK
        timestamptz pickup_at
    }
    CART_ITEMS {
        uuid cart_id FK
        uuid product_id FK
        int quantity
    }
    ORDERS {
        uuid id PK
        uuid cart_id FK
        text payment_method
        text status
    }
```
"""

OPENAPI = """openapi: 3.0.3
info:
  title: Pasar Roti API
  version: 0.1.0
paths:
  /v1/products:
    get:
      operationId: listProducts
      x-requirement: REQ-001
      summary: List products on sale
      parameters:
        - {name: q, in: query, schema: {type: string}}
        - {name: category, in: query, schema: {type: string}}
        - {name: page, in: query, schema: {type: integer, minimum: 1}}
      responses:
        "200": {description: A page of products}
  /v1/products/{id}:
    get:
      operationId: getProduct
      x-requirement: REQ-002
      summary: One product with its allergens
      parameters:
        - {name: id, in: path, required: true, schema: {type: string, format: uuid}}
      responses:
        "200": {description: The product}
        "404": {description: Not on sale}
"""

SEQ = """# listProducts

```mermaid
sequenceDiagram
    actor C as Customer
    participant W as Web
    participant A as API
    participant D as Database
    C->>W: opens the home page
    W->>A: GET /v1/products?page=1
    A->>D: select products on sale, 12 per page
    D-->>A: rows
    A-->>W: 200 {items, total}
    W-->>C: tiles
```
"""

MOCK = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pasar Roti</title><style>
:root{--bg:#FFF8F0;--ink:#2b1d14;--accent:#B6420A;--card:#fff;--muted:#6b5a4d}
*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,sans-serif;background:var(--bg);color:var(--ink)}
header{padding:16px 20px;display:flex;align-items:center;gap:12px;border-bottom:1px solid #ecd9c6}
header b{font-size:20px;color:var(--accent)}header span{margin-left:auto;color:var(--muted);font-size:14px}
main{padding:20px;max-width:1100px;margin:auto}
.bar{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:18px}
input{flex:1;min-width:180px;padding:12px 14px;border:1px solid #d9c3ae;border-radius:12px;font:inherit;background:#fff}
.chip{padding:10px 14px;border-radius:999px;border:1px solid #d9c3ae;background:#fff;font-size:14px}
.chip.on{background:var(--accent);color:#fff;border-color:var(--accent)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:14px}
.tile{background:var(--card);border-radius:16px;overflow:hidden;box-shadow:0 1px 3px #0002}
.ph{aspect-ratio:4/3;display:grid;place-items:center;font-size:44px}
.tile div.t{padding:10px 12px}.tile h3{margin:0 0 2px;font-size:16px}.tile p{margin:0;color:var(--muted);font-size:14px}
.tile .pr{font-weight:700;color:var(--accent);margin-top:6px}
button{margin:22px auto 0;display:block;padding:12px 22px;border-radius:12px;border:0;background:var(--accent);color:#fff;font:inherit;font-weight:600}
</style></head><body>
<header><b>Pasar Roti</b><span>Pickup today 07:00 to 17:00</span></header>
<main><div class="bar"><input placeholder="Search bread and pastry" aria-label="Search"><span class="chip on">All</span><span class="chip">Bread</span><span class="chip">Pastry</span><span class="chip">Cake</span></div>
<div class="grid">
<div class="tile"><div class="ph" style="background:#f6dcb8">🥖</div><div class="t"><h3>Baguette</h3><p>Bread</p><div class="pr">Rp18.000</div></div></div>
<div class="tile"><div class="ph" style="background:#f3cfa4">🥐</div><div class="t"><h3>Butter croissant</h3><p>Pastry</p><div class="pr">Rp22.000</div></div></div>
<div class="tile"><div class="ph" style="background:#efd6c4">🍞</div><div class="t"><h3>Sourdough loaf</h3><p>Bread</p><div class="pr">Rp45.000</div></div></div>
<div class="tile"><div class="ph" style="background:#f8d9d2">🧁</div><div class="t"><h3>Vanilla cupcake</h3><p>Cake</p><div class="pr">Rp16.000</div></div></div>
<div class="tile"><div class="ph" style="background:#f2e1b8">🥨</div><div class="t"><h3>Pretzel</h3><p>Bread</p><div class="pr">Rp14.000</div></div></div>
<div class="tile"><div class="ph" style="background:#ead3bf">🍰</div><div class="t"><h3>Chocolate slice</h3><p>Cake</p><div class="pr">Rp28.000</div></div></div>
<div class="tile"><div class="ph" style="background:#f5d9a8">🥯</div><div class="t"><h3>Bagel</h3><p>Bread</p><div class="pr">Rp20.000</div></div></div>
<div class="tile"><div class="ph" style="background:#f1cdbd">🍩</div><div class="t"><h3>Glazed donut</h3><p>Pastry</p><div class="pr">Rp12.000</div></div></div>
</div><button>Load more</button></main></body></html>
"""

MK_NOTES = """# MK-001 Home catalog
Status: approved
Requirement: REQ-001

Sample data only. Posters are tinted placeholders with a glyph.

## Screens/states covered
| State | Shows | REQ-001 AC |
|---|---|---|
| `loaded` | 8 tiles, search, category chips, Load more | AC-1, 2, 3, 4 |
| `empty-filter` | "Nothing matches", Clear filters | AC-5 |
| `error-first` | Controls stay, no tiles, Try again | AC-6 |
"""

MK_INDEX = """# Mockups

<!-- INDEX:START -->
| ID | Title | Status | Requirement |
|---|---|---|---|
| [MK-001](MK-001-home-catalog/index.html) | Home catalog | approved | REQ-001 |
| [MK-002](MK-002-cart/index.html) | Cart and pickup slot | approved | REQ-003 |
| [MK-003](MK-003-checkout/index.html) | Checkout | draft | REQ-004 |
<!-- INDEX:END -->
"""

# ---------------------------------------------------------------- events
AGENTS = ["swarm-po", "swarm-ba", "swarm-ux", "swarm-architect", "swarm-backend", "swarm-frontend", "swarm-qa"]


class Log:
    def __init__(self):
        self.ev, self.seq, self.t = [], 0, NOW - dt.timedelta(days=3, hours=2)

    def add(self, kind, **kw):
        self.seq += 1
        self.t += dt.timedelta(seconds=kw.pop("gap", 7))
        e = {"seq": self.seq, "ts": self.t.strftime("%Y-%m-%dT%H:%M:%S.000000000Z"), "kind": kind}
        e.update({k: v for k, v in kw.items() if v is not None})
        self.ev.append(e)

    def run(self, run, agent, item_, start, steps, end, model="auto"):
        self.add("run_start", run=run, agent=agent, item=item_, text=start[0], detail=start[1], gap=40)
        for tool, detail in steps:
            self.add("tool", run=run, agent=agent, item=item_, text=tool, detail=detail, status="read" if tool.startswith("Read") else "write")
            self.add("tool_result", run=run, agent=agent, item=item_, text=tool, detail="ok", gap=1)
        self.add("message", run=run, agent=agent, item=item_, text=end, gap=20)
        self.add("run_end", run=run, agent=agent, item=item_, text=end, status="ok", credits=0.4, model=model, gap=2)


def events_roti():
    L = Log()
    L.add("system", text="project pasar-roti created (api :8100, web :5200, database pasar_roti)")
    L.add("system", text="setup: make setup ok")
    L.run("r0001", "swarm-po", None, ("goal", "New goal from the user: docs/backlog/goals/GOAL-1.md."),
          [("Read File", "docs/backlog/goals/GOAL-1.md"), ("Read File", "docs/backlog/_template.md"), ("Write File", "docs/decisions/DEC-001-product-direction.md"), ("Write File", "docs/backlog/BL-001-browse-catalog.md")],
          "The goal is planned into seven backlog items. Sizes are S to L. Dependencies are in `blocked_by`: the cart waits for the detail page, checkout waits for the cart.")
    L.add("handoff", item="BL-001", text="Planned from the goal", detail="Customers see today's loaves and pastries, search them and filter by category.", **{"from": "swarm-po", "to": "swarm-ba"})
    L.run("r0002", "swarm-ba", "BL-001", ("spec", "BL-001"), [("Read File", "docs/backlog/BL-001-browse-catalog.md"), ("Write File", "docs/requirements/REQ-001-browse-catalog.md"), ("Write File", "CONTEXT.md")],
          "Wrote REQ-001 with 12 numbered acceptance criteria and the operation `listProducts`. No critical unknowns left.")
    L.add("handoff", item="BL-001", text="Wrote REQ-001 (12 acceptance criteria, op `listProducts`)", detail="Check the criteria, then release to the mockup stage.", **{"from": "swarm-ba", "to": "swarm-po"})
    L.run("r0003", "swarm-po", "BL-001", ("approve", "BL-001"), [("Read File", "docs/requirements/REQ-001-browse-catalog.md"), ("Write File", "docs/backlog/BL-001-browse-catalog.md")],
          "Approved REQ-001: every criterion is a testable Given/When/Then. Moving to the mockup stage.")
    L.run("r0004", "swarm-ux", "BL-001", ("mockup", "BL-001"), [("Read File", "docs/requirements/REQ-001-browse-catalog.md"), ("Write File", "docs/design/research/design-research.md"), ("Write File", "DESIGN.md"), ("Write File", "docs/design/mockups/MK-001-home-catalog/index.html"), ("@browser/navigate", "file:///docs/design/mockups/MK-001-home-catalog/index.html"), ("@browser/screenshot", "docs/design/screenshots/MK-001/mockup-360.png")],
          "MK-001 home catalog at 360, 768 and 1280 px with 7 states. Contrast checked with the repo script. Screenshots saved to `docs/design/screenshots/MK-001/`.")
    L.add("escalation", agent="swarm-po", item="BL-001", text="E8: Mockup review. Mockups ready for your review. Open the Docs tab, Mockups, Mockup gallery. Recommended: approve, or reply with the changes you want.")
    L.add("answer", item="BL-001", text="Approved. Release to the next stage.", **{"from": "user", "to": "swarm-po"}, gap=300)
    L.run("r0005", "swarm-architect", "BL-001", ("api", "BL-001"), [("Read File", "docs/requirements/REQ-001-browse-catalog.md"), ("Write File", "docs/api/openapi.yaml"), ("Write File", "docs/database/erd.md"), ("Write File", "backend/db/migrations/20260101_products.sql")],
          "Contract `listProducts` added, `products` table migrated up and down. `make docs-lint` is clean.")
    L.run("r0006", "swarm-backend", "BL-001", ("build", "BL-001"), [("Read File", "docs/api/openapi.yaml"), ("Write File", "backend/internal/catalog/service_test.go"), ("Write File", "backend/internal/catalog/service.go"), ("Run Command", "go test ./internal/catalog/...")],
          "`listProducts` implemented, tests written first. 11 tests pass.")
    L.run("r0007", "swarm-frontend", "BL-001", ("build", "BL-001"), [("Read File", "docs/design/mockups/MK-001-home-catalog/index.html"), ("Write File", "frontend/src/routes/+page.svelte"), ("Run Command", "make test-web")],
          "Home page built from MK-001 on the generated types. Unit and e2e tests pass.")
    L.run("r0008", "swarm-qa", "BL-001", ("verify", "BL-001"), [("Run Command", "make verify STRICT=1"), ("Write File", "docs/backlog/reports/BL-001-verify.md")],
          "PASS. `make verify STRICT=1` is clean and all 12 criteria have a test.")
    L.add("handoff", item="BL-003", text="Contract `createCart`, `setPickupSlot`; migration for `carts`", detail="Slots are 15 minutes, from 07:00 to 17:00.", **{"from": "swarm-architect", "to": "swarm-backend"})
    L.add("question", item="BL-006", text="Does the baker need the sheet printed, or is the screen enough?", **{"from": "swarm-ba", "to": "swarm-po"})
    L.add("escalation", agent="swarm-po", item="BL-004", text=ITEMS[3]["escalation"])
    return L.ev


def events_thesis():
    L = Log()
    L.add("system", text="project tesis-demo created")
    L.run("r0001", "swarm-chair", None, ("goal", "Import the uploaded thesis."),
          [("Read File", "thesis/source/thesis-draft.docx"), ("Run Command", "python tools/thesis/thesis_docx.py extract thesis/source/thesis-draft.docx")],
          "Imported: 3 chapters, 14 headings, 9 references. The outline is in `thesis/outline/`.")
    L.run("r0002", "swarm-auditor", "BL-001", ("gaps", "BL-001"), [("Read File", "thesis/outline/outline.md")],
          "Found 4 gaps: no research question in chapter 1, no limitations section, two claims without a source, a missing reference list entry.")
    return L.ev


# ---------------------------------------------------------------- docx (no dependencies)
def make_docx(path, title, paras):
    body = '<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t>%s</w:t></w:r></w:p>' % title
    for kind, text in paras:
        style = {"h1": "Heading1", "h2": "Heading2"}.get(kind)
        ppr = '<w:pPr><w:pStyle w:val="%s"/></w:pPr>' % style if style else '<w:pPr><w:jc w:val="both"/></w:pPr>'
        body += '<w:p>%s<w:r><w:t xml:space="preserve">%s</w:t></w:r></w:p>' % (ppr, text)
    doc = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>%s'
           '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1701" w:right="1701" w:bottom="1701" w:left="2268" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>') % body
    styles = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
              '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="24"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
              '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:pPr><w:jc w:val="center"/><w:spacing w:before="1200" w:after="600"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style>'
              '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:keepNext/><w:spacing w:before="360" w:after="200"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:caps/><w:sz w:val="28"/></w:rPr></w:style>'
              '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style></w:styles>')
    ct = ('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
          '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>')
    rels = '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
    drels = '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", ct)
        z.writestr("_rels/.rels", rels)
        z.writestr("word/_rels/document.xml.rels", drels)
        z.writestr("word/document.xml", doc)
        z.writestr("word/styles.xml", styles)


LOREM = ("Small bakeries in Indonesian cities increasingly take orders online, yet few studies measure whether a pickup-slot model reduces "
         "waste compared with walk-in sales. This thesis examines that question through a six-week trial at a neighbourhood bakery and an analysis of its daily production records.")


def project_files(root, name, preset, api, web, db):
    w(os.path.join(root, "swarm.project.json"), json.dumps({"name": name, "created": NOW.strftime("%Y-%m-%dT%H:%M:%SZ"), "apiPort": api, "webPort": web, "db": db, "preset": preset}, indent=2) + "\n")
    w(os.path.join(root, "swarm.config.json"), json.dumps({"autonomy": "full", "maxAttempts": 3, "parallel": 1, "maxCredits": 0, "pollSeconds": 5, "runTimeoutMinutes": 45, "idleMinutes": 8, "mockupReview": True}, indent=2) + "\n")
    w(os.path.join(root, ".gitignore"), ".swarm/\n.env\n")
    w(os.path.join(root, "docs/backlog/_template.md"), "---\nid: BL-###\n---\n")


def copy_agents(root, src):
    dst = os.path.join(root, ".kiro", "agents")
    shutil.copytree(src, dst)


def write_events(root, evs):
    w(os.path.join(root, ".swarm", "events.jsonl"), "".join(json.dumps(e, ensure_ascii=False) + "\n" for e in evs))


def make_roti(projects):
    r = os.path.join(projects, "pasar-roti")
    project_files(r, "pasar-roti", "software-engineering", 8100, 5200, "pasar_roti")
    for it in ITEMS:
        w(os.path.join(r, "docs/backlog/%s-%s.md" % (it["id_"], it["title"].lower().split(" with")[0].replace("'", "").replace(" ", "-")[:30])), item(**it))
    w(os.path.join(r, "docs/backlog/goals/GOAL-1.md"), GOAL)
    w(os.path.join(r, "docs/requirements/REQ-001-browse-catalog.md"), REQ1)
    w(os.path.join(r, "docs/decisions/DEC-001-product-direction.md"), DEC1)
    w(os.path.join(r, "docs/decisions/DEC-002-warm-theme.md"), DEC2)
    w(os.path.join(r, "docs/database/erd.md"), ERD)
    w(os.path.join(r, "docs/api/openapi.yaml"), OPENAPI)
    w(os.path.join(r, "docs/diagrams/seq-list-products.md"), SEQ)
    w(os.path.join(r, "docs/design/mockups/INDEX.md"), MK_INDEX)
    for mk, title in (("MK-001-home-catalog", "Home catalog"), ("MK-002-cart", "Cart"), ("MK-003-checkout", "Checkout")):
        w(os.path.join(r, "docs/design/mockups", mk, "index.html"), MOCK.replace("<title>Pasar Roti", "<title>%s | Pasar Roti" % title))
        w(os.path.join(r, "docs/design/mockups", mk, "notes.md"), MK_NOTES.replace("MK-001 Home catalog", mk.split("-")[0] + " " + title))
    w(os.path.join(r, "DESIGN.md"), "# Design\n\nTheme **Crust**: cream `#FFF8F0`, terracotta `#B6420A`, Plus Jakarta Sans. Rounded 12 px controls. Photos first.\n")
    w(os.path.join(r, "docs/user/README.md"), "# Pasar Roti user guide\n\n- [Order bread](handbook/order.md)\n- [FAQ](faq.md)\n")
    w(os.path.join(r, "docs/user/handbook/order.md"), "# Order bread\n\n1. Open the shop.\n2. Search or pick a category.\n3. Choose a pickup slot.\n4. Pay by QRIS or bank transfer.\n")
    w(os.path.join(r, "docs/user/faq.md"), "# FAQ\n\n**Can I change my pickup slot?** Yes, until two hours before.\n")
    copy_agents(r, os.path.join(HIVE, ".kiro", "agents"))
    write_events(r, events_roti())


def make_thesis(projects):
    r = os.path.join(projects, "tesis-demo")
    project_files(r, "tesis-demo", "thesis", 8101, 5201, "tesis_demo")
    make_docx(os.path.join(r, "thesis/source/thesis-draft.docx"), "Pickup Slots and Food Waste in Small Bakeries",
              [("h1", "Chapter 1 Introduction"), ("p", LOREM), ("h2", "1.1 Background"), ("p", LOREM), ("h1", "Chapter 2 Literature Review"), ("p", LOREM)])
    make_docx(os.path.join(r, "thesis/out/thesis.BL-004.docx"), "Pickup Slots and Food Waste in Small Bakeries",
              [("h1", "Chapter 1 Introduction"), ("p", LOREM), ("h2", "1.1 Background"), ("p", LOREM), ("h2", "1.2 Research question"),
               ("p", "Does a pickup-slot ordering model reduce daily unsold stock compared with walk-in sales?"), ("h1", "Chapter 2 Literature Review"), ("p", LOREM),
               ("h1", "Chapter 3 Method"), ("p", LOREM), ("h1", "Chapter 4 Results"), ("p", LOREM)])
    w(os.path.join(r, "thesis/guidelines/faculty-rules.md"), "# Faculty formatting rules\n\n- A4, margins 4 cm left, 3 cm other sides.\n- Times New Roman 12, 1.5 line spacing.\n- Chapter titles in capitals, centred.\n- Page numbers: roman for front matter, arabic from Chapter 1.\n")
    w(os.path.join(r, "docs/backlog/BL-001-import-thesis.md"), item("BL-001", "Import the uploaded thesis", "n/a", "M", "import", "done", "swarm-chair", "done",
        [(D(1), "swarm-chair", "swarm-auditor", "Imported 3 chapters, 14 headings", "Find the gaps.")]))
    w(os.path.join(r, "docs/backlog/BL-002-fill-gaps.md"), item("BL-002", "Fix the gaps the audit found", "n/a", "M", "gaps", "research", "swarm-researcher", "ready",
        [(D(0), "swarm-auditor", "swarm-researcher", "4 gaps found", "Add the research question and two sourced claims.")]))
    w(os.path.join(r, "docs/backlog/BL-004-format.md"), item("BL-004", "Format to the faculty rules", "n/a", "M", "format", "review", "swarm-chair", "needs-review",
        [(D(0), "swarm-typesetter", "swarm-chair", "Formatted to the rules, written to `thesis/out/thesis.BL-004.docx`", "Open the Output tab and check the chapter pages.")]))
    w(os.path.join(r, "docs/backlog/goals/GOAL-1.md"), "---\nstatus: planned\nmode: format\nitems: [BL-001, BL-002, BL-004]\n---\n\nFormat my thesis to the faculty rules and fix any gaps.\n")
    copy_agents(r, os.path.join(HIVE, "presets", "thesis", "agents"))
    write_events(r, events_thesis())


if __name__ == "__main__":
    root = make_root()
    projects = os.path.join(OUT, "projects")
    make_roti(projects)
    make_thesis(projects)
    print("demo hive in", OUT)
