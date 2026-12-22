#!/usr/bin/env python3
"""Build the documentation site: site/src/*.md -> site/dist/*.html. Standard library only.

    python3 site/build.py            build into site/dist
    python3 site/build.py --check    build into a temp folder and fail on a broken link or image

A page starts with a front matter block:  ---\\ntitle: ...\\nsection: ...\\norder: 3\\nsummary: ...\\n---
Pages are plain Markdown (headings, lists, tables, fenced code, images, links, block quotes). A block quote that
starts with **Note**, **Tip**, **Warning** or **Limit** becomes a callout.
"""
import html
import json
import os
import re
import shutil
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "src")
ASSETS = os.path.join(HERE, "assets")
REPO_URL = "https://github.com/Zakcrust/sabit-hive"
SECTIONS = ["Start here", "Use it", "Teams", "Run it", "Reference"]


def slug(text):
    s = re.sub(r"<[^>]+>", "", text)
    s = re.sub(r"[^a-zA-Z0-9 -]", "", s).strip().lower()
    return re.sub(r"[ -]+", "-", s) or "section"


def inline(t):
    codes = []

    def keep(m):
        codes.append("<code>%s</code>" % html.escape(m.group(1)))
        return "\x00%d\x00" % (len(codes) - 1)

    t = re.sub(r"`([^`]+)`", keep, t)
    t = html.escape(t, quote=False)
    t = re.sub(r"&lt;(https?://[^\s&]+)&gt;", r'<a href="\1">\1</a>', t)
    t = re.sub(r"!\[([^\]]*)\]\(([^)\s]+)\)", lambda m: '<img src="%s" alt="%s">' % (m.group(2), html.escape(m.group(1), quote=True)), t)
    t = re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", lambda m: '<a href="%s">%s</a>' % (re.sub(r"\.md(#|$)", r".html\1", m.group(2)), m.group(1)), t)
    t = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", t)
    t = re.sub(r"(?<![\w*])\*([^*\s][^*]*)\*(?![\w*])", r"<em>\1</em>", t)
    return re.sub(r"\x00(\d+)\x00", lambda m: codes[int(m.group(1))], t)


def table(lines):
    def cells(l):
        l = l.strip()
        if l.startswith("|"):
            l = l[1:]
        if l.endswith("|"):
            l = l[:-1]
        return [c.strip() for c in re.split(r"(?<!\\)\|", l)]

    head = cells(lines[0])
    rows = [cells(l) for l in lines[2:]]
    out = ['<div class="table-wrap"><table><thead><tr>%s</tr></thead><tbody>' % "".join("<th>%s</th>" % inline(c) for c in head)]
    for r in rows:
        out.append("<tr>%s</tr>" % "".join("<td>%s</td>" % inline(c.replace("\\|", "|")) for c in r))
    out.append("</tbody></table></div>")
    return "".join(out)


def figure(alt, src):
    cap = html.escape(alt)
    return '<figure><a class="zoom" href="%s"><img src="%s" alt="%s" loading="lazy"></a><figcaption>%s</figcaption></figure>' % (src, src, html.escape(alt, quote=True), cap)


def markdown(text):
    lines = text.split("\n")
    out, toc, i = [], [], 0
    para = []

    def flush():
        if para:
            out.append("<p>%s</p>" % inline(" ".join(para)))
            para.clear()

    def list_block(i, ordered):
        tag = "ol" if ordered else "ul"
        items = []
        pat = re.compile(r"^(\s*)(\d+\.|[-*])\s+(.*)$")
        base = None
        while i < len(lines):
            m = pat.match(lines[i])
            if not m:
                if lines[i].startswith("  ") and items and lines[i].strip():
                    items[-1] += " " + lines[i].strip()
                    i += 1
                    continue
                break
            indent = len(m.group(1))
            if base is None:
                base = indent
            if indent > base:
                sub_ord = bool(re.match(r"\d", m.group(2)))
                sub, i = list_block(i, sub_ord)
                items[-1] += sub
                continue
            if indent < base:
                break
            items.append(inline(m.group(3)))
            i += 1
        return "<%s>%s</%s>" % (tag, "".join("<li>%s</li>" % x for x in items), tag), i

    while i < len(lines):
        l = lines[i]
        if l.startswith("```"):
            flush()
            lang = l[3:].strip()
            buf = []
            i += 1
            while i < len(lines) and not lines[i].startswith("```"):
                buf.append(lines[i])
                i += 1
            i += 1
            out.append('<pre class="code"><code%s>%s</code></pre>' % (' data-lang="%s"' % html.escape(lang) if lang else "", html.escape("\n".join(buf))))
            continue
        m = re.match(r"^(#{1,4})\s+(.*)$", l)
        if m:
            flush()
            n = len(m.group(1))
            title = m.group(2).strip()
            sid = slug(title)
            if n in (2, 3):
                toc.append((n, sid, re.sub(r"[`*]", "", title)))
            out.append('<h%d id="%s">%s<a class="anchor" href="#%s" aria-label="Link to this section">#</a></h%d>' % (n, sid, inline(title), sid, n))
            i += 1
            continue
        if re.match(r"^\s*\|.*\|\s*$", l) and i + 1 < len(lines) and re.match(r"^\s*\|?\s*:?-{2,}", lines[i + 1]):
            flush()
            j = i
            while j < len(lines) and re.match(r"^\s*\|.*\|\s*$", lines[j]):
                j += 1
            out.append(table(lines[i:j]))
            i = j
            continue
        m = re.match(r"^!\[([^\]]*)\]\(([^)\s]+)\)\s*$", l)
        if m:
            flush()
            out.append(figure(m.group(1), m.group(2)))
            i += 1
            continue
        if l.startswith(">"):
            flush()
            buf = []
            while i < len(lines) and lines[i].startswith(">"):
                buf.append(lines[i][1:].strip())
                i += 1
            body = " ".join(buf)
            kind = "note"
            mm = re.match(r"^\*\*(Note|Tip|Warning|Limit)\*\*:?\s*(.*)$", body)
            if mm:
                kind, body = mm.group(1).lower(), mm.group(2)
                label = mm.group(1)
            else:
                label = ""
            out.append('<aside class="callout %s">%s%s</aside>' % (kind, '<strong class="label">%s</strong>' % label if label else "", "<p>%s</p>" % inline(body)))
            continue
        if re.match(r"^(\s*)([-*]|\d+\.)\s+", l):
            flush()
            block, i = list_block(i, bool(re.match(r"^\s*\d+\.", l)))
            out.append(block)
            continue
        if re.match(r"^---+\s*$", l):
            flush()
            out.append("<hr>")
            i += 1
            continue
        if not l.strip():
            flush()
            i += 1
            continue
        para.append(l.strip())
        i += 1
    flush()
    return "\n".join(out), toc


def front(text):
    m = re.match(r"^---\n(.*?)\n---\n(.*)$", text, re.S)
    if not m:
        return {}, text
    meta = {}
    for l in m.group(1).split("\n"):
        k, _, v = l.partition(":")
        meta[k.strip()] = v.strip()
    return meta, m.group(2)


def load_pages():
    pages = []
    for name in sorted(os.listdir(SRC)):
        if not name.endswith(".md"):
            continue
        meta, body = front(open(os.path.join(SRC, name), encoding="utf-8").read())
        meta["file"] = name[:-3] + ".html"
        meta["name"] = name[:-3]
        meta["body"] = body
        meta["order"] = int(meta.get("order", 50))
        pages.append(meta)
    pages.sort(key=lambda p: (SECTIONS.index(p.get("section", "Reference")) if p.get("section") in SECTIONS else 99, p["order"], p["name"]))
    return pages


TEMPLATE = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title} | Sabit Hive</title>
<meta name="description" content="{summary}">
<meta property="og:title" content="{title} | Sabit Hive">
<meta property="og:description" content="{summary}">
<link rel="icon" href="assets/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="assets/style.css">
<script>try{{var t=localStorage.getItem("theme");if(t)document.documentElement.dataset.theme=t}}catch(e){{}}</script>
</head>
<body class="{bodyclass}">
<a class="skip" href="#content">Skip to the content</a>
<header class="top">
  <button class="menu" type="button" aria-label="Menu" aria-expanded="false" aria-controls="nav">Menu</button>
  <a class="brand" href="index.html">Sabit <span>Hive</span></a>
  <span class="grow"></span>
  <label class="sr" for="q">Search the docs</label>
  <input id="q" type="search" placeholder="Search the docs" autocomplete="off">
  <button class="theme" type="button" aria-label="Switch between light and dark">Theme</button>
  <a class="gh" href="{repo}">GitHub</a>
</header>
<div id="results" class="results" hidden></div>
<div class="layout">
<nav id="nav" aria-label="Documentation">
{nav}
</nav>
<main id="content">
{content}
{pager}
</main>
{tocaside}
</div>
<footer>Sabit Hive is made for <a href="https://sabitcommunity.org">Sabit</a>. These pages are built from <code>site/src</code> in the <a href="{repo}">repository</a>. Screenshots are taken from a demo hive with made-up projects, using the hive's own browser MCP server.</footer>
<script src="assets/search-index.js"></script>
<script src="assets/site.js"></script>
</body>
</html>
"""


def render(pages, outdir):
    os.makedirs(outdir, exist_ok=True)
    shutil.copytree(ASSETS, os.path.join(outdir, "assets"), dirs_exist_ok=True)
    index = []
    rendered = {}
    for p in pages:
        if p["name"] == "index":
            body = p["body"]
            content, toc = body, []
        else:
            content, toc = markdown(p["body"])
        rendered[p["name"]] = (content, toc)
    nav_pages = [p for p in pages if p["name"] != "index"]
    for p in pages:
        content, toc = rendered[p["name"]]
        navhtml = []
        for sec in SECTIONS:
            ps = [q for q in nav_pages if q.get("section") == sec]
            if not ps:
                continue
            navhtml.append('<div class="group"><h2>%s</h2><ul>' % html.escape(sec))
            for q in ps:
                cur = ' aria-current="page"' if q["name"] == p["name"] else ""
                navhtml.append('<li><a href="%s"%s>%s</a></li>' % (q["file"], cur, html.escape(q["title"])))
            navhtml.append("</ul></div>")
        if p["name"] == "index":
            page_content = content
            pager = ""
            tocaside = ""
            bodyclass = "home"
        else:
            idx = nav_pages.index(p)
            prev = nav_pages[idx - 1] if idx > 0 else None
            nxt = nav_pages[idx + 1] if idx + 1 < len(nav_pages) else None
            pager = '<nav class="pager" aria-label="Pages">%s%s</nav>' % (
                '<a class="prev" href="%s"><span>Previous</span>%s</a>' % (prev["file"], html.escape(prev["title"])) if prev else "<span></span>",
                '<a class="next" href="%s"><span>Next</span>%s</a>' % (nxt["file"], html.escape(nxt["title"])) if nxt else "")
            page_content = '<p class="eyebrow">%s</p><h1>%s</h1>%s%s' % (html.escape(p.get("section", "")), inline(p["title"]), '<p class="lede">%s</p>' % inline(p["summary"]) if p.get("summary") else "", content)
            tocaside = ('<aside class="toc" aria-label="On this page"><h2>On this page</h2><ul>%s</ul></aside>' % "".join('<li class="l%d"><a href="#%s">%s</a></li>' % (n, sid, html.escape(t)) for n, sid, t in toc)) if toc else ""
            bodyclass = "doc"
        page = TEMPLATE.format(title=html.escape(p["title"]), summary=html.escape(p.get("summary", "Teams of AI agents that build software, write theses and migrate systems.")),
                               repo=REPO_URL, nav="\n".join(navhtml), content=page_content, pager=pager, tocaside=tocaside, bodyclass=bodyclass)
        with open(os.path.join(outdir, p["file"]), "w", encoding="utf-8") as f:
            f.write(page)
        text = re.sub(r"<[^>]+>", " ", content)
        text = re.sub(r"\s+", " ", html.unescape(text)).strip()
        index.append({"t": p["title"], "u": p["file"], "s": p.get("summary", ""), "x": text[:6000],
                      "h": [{"id": sid, "t": t} for n, sid, t in toc]})
    with open(os.path.join(outdir, "assets", "search-index.js"), "w", encoding="utf-8") as f:
        f.write("window.SEARCH_INDEX = " + json.dumps(index, ensure_ascii=False) + ";\n")
    open(os.path.join(outdir, ".nojekyll"), "w").close()


def check(outdir):
    bad = []
    files = [f for f in os.listdir(outdir) if f.endswith(".html")]
    ids = {}
    for f in files:
        t = open(os.path.join(outdir, f), encoding="utf-8").read()
        ids[f] = set(re.findall(r'\bid="([^"]+)"', t))
    for f in files:
        t = open(os.path.join(outdir, f), encoding="utf-8").read()
        for kind, ref in re.findall(r'(href|src)="([^"]+)"', t):
            if re.match(r"^(https?:|mailto:|#$|data:)", ref):
                continue
            path, _, frag = ref.partition("#")
            if not path:
                if frag and frag not in ids[f]:
                    bad.append("%s: #%s has no target" % (f, frag))
                continue
            if not os.path.exists(os.path.join(outdir, path)):
                bad.append("%s: %s does not exist" % (f, ref))
            elif frag and path.endswith(".html") and frag not in ids.get(path, set()):
                bad.append("%s: %s has no target" % (f, ref))
    return bad


if __name__ == "__main__":
    pages = load_pages()
    if "--check" in sys.argv:
        tmp = tempfile.mkdtemp()
        render(pages, tmp)
        bad = check(tmp)
        shutil.rmtree(tmp)
        for b in bad:
            print("broken:", b)
        print("%d pages, %d problems" % (len(pages), len(bad)))
        sys.exit(1 if bad else 0)
    out = os.path.join(HERE, "dist")
    shutil.rmtree(out, ignore_errors=True)
    render(pages, out)
    print("built %d pages into %s" % (len(pages), out))
