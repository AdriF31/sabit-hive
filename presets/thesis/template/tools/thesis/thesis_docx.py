#!/usr/bin/env python3
"""Thesis .docx tool: build, check, format, edit, outline.

Every command writes a NEW file and never touches its input. Every written file is
checked by `integrity` (package, XML, relationships, ids, fields, tables, element order)
before the command reports success. A file that fails the integrity check is deleted.

    thesis_docx.py build   [--rules R] [--content DIR] [--out FILE]
    thesis_docx.py check   FILE [--rules R] [--json] [--fail-on error|warn]
    thesis_docx.py format  FILE --out FILE [--rules R] [--strip-paragraphs] [--remove-empty]
    thesis_docx.py apply   FILE --ops OPS.json --out FILE [--rules R]
    thesis_docx.py outline FILE [--all]
    thesis_docx.py gaps    FILE [--rules R] [--json]   # mechanical gap scan for the auditor
    thesis_docx.py numbering FILE                    # the heading numbers Word will show, and what is wrong with them
    thesis_docx.py format  FILE --out FILE --numbering typed   # remove Word list numbering from headings, renumber typed numbers
    thesis_docx.py compare OLD NEW     # text differences between two documents
    thesis_docx.py extract FILE        # print the text of a guideline (.docx .pdf .md .txt)

Python 3.8+, python-docx, lxml. Word itself is not available here, so "Word-safe" means:
the file passes the structural checks below, which target the known causes of Word's
"unreadable content" repair prompt. Open the result in Word once before submitting.
"""
import argparse
import copy
import hashlib
import io
import json
import os
import re
import sys
import zipfile
import posixpath

from lxml import etree
from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.style import WD_STYLE_TYPE
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_ALIGNMENT, WD_TAB_LEADER
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
NS = {"w": W, "r": R,
      "wp": "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"}

# ---------------------------------------------------------------------------
# Rules
# ---------------------------------------------------------------------------

DEFAULT_RULES = {
    "language": "id-ID",
    "metadata": {"title": "", "author": "", "subject": ""},
    "page": {"size": "A4", "margins_cm": {"top": 3.0, "bottom": 3.0, "left": 4.0, "right": 3.0}},
    "font": {"name": "Times New Roman", "size_pt": 12, "allowed_other": []},
    "body": {"align": "justify", "line_spacing": 1.5, "first_line_indent_cm": 1.25,
             "space_before_pt": 0, "space_after_pt": 0},
    "headings": {
        "1": {"size_pt": 14, "bold": True, "italic": False, "caps": True, "align": "center",
              "line_spacing": 1.5, "space_before_pt": 0, "space_after_pt": 12,
              "page_break_before": True, "prefix": "BAB {roman}", "break_after_prefix": True},
        "2": {"size_pt": 12, "bold": True, "italic": False, "caps": False, "align": "left",
              "line_spacing": 1.5, "space_before_pt": 12, "space_after_pt": 6,
              "number": "{c}.{s}", "left_indent_cm": 0, "first_line_indent_cm": 0},
        "3": {"size_pt": 12, "bold": True, "italic": False, "caps": False, "align": "left",
              "line_spacing": 1.5, "space_before_pt": 6, "space_after_pt": 6,
              "number": "{c}.{s}.{ss}", "left_indent_cm": 0, "first_line_indent_cm": 0},
        "4": {"size_pt": 12, "bold": False, "italic": True, "caps": False, "align": "left",
              "line_spacing": 1.5, "space_before_pt": 6, "space_after_pt": 6,
              "number": "{c}.{s}.{ss}.{sss}", "left_indent_cm": 0, "first_line_indent_cm": 0},
    },
    "front_heading": {"size_pt": 14, "bold": True, "caps": True, "align": "center",
                      "space_before_pt": 0, "space_after_pt": 12},
    "caption": {"size_pt": 11, "bold": False, "italic": False, "align": "center",
                "line_spacing": 1.0, "space_before_pt": 6, "space_after_pt": 6,
                "table_label": "Tabel", "figure_label": "Gambar"},
    "table": {"font_size_pt": 11, "line_spacing": 1.0, "style": "Table Grid",
              "header_fill": "D9D9D9"},
    "quote": {"left_indent_cm": 1.25, "right_indent_cm": 1.25, "line_spacing": 1.0,
              "italic": False, "space_after_pt": 6},
    "reference": {"line_spacing": 1.0, "hanging_indent_cm": 1.25, "space_after_pt": 6,
                  "align": "left"},
    "list": {"left_indent_cm": 1.9, "hanging_cm": 0.63, "line_spacing": 1.5},
    "page_numbers": {"front": "lowerRoman", "body": "decimal", "cover_unnumbered": True},
    "toc": {"levels": 3, "required": True, "update_on_open": True},
    "structure": {
        "required_sections": ["pendahuluan|introduction", "latar belakang|background",
                              "rumusan masalah|problem statement|research question",
                              "tujuan|objective|aim", "tinjauan pustaka|kajian pustaka|literature review",
                              "metode|method", "hasil|result|finding", "pembahasan|discussion",
                              "kesimpulan|conclusion", "daftar pustaka|references|bibliography"],
        "min_words_per_section": 40,
        "max_source_age_years": 10,
        "bibliography_heading": "daftar pustaka|references|bibliography|referensi",
    },
}


def deep_merge(base, over):
    out = copy.deepcopy(base)
    for k, v in (over or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = deep_merge(out[k], v)
        else:
            out[k] = copy.deepcopy(v)
    return out


def load_rules(path):
    if path and os.path.exists(path):
        with open(path, encoding="utf-8") as fh:
            return deep_merge(DEFAULT_RULES, json.load(fh))
    return copy.deepcopy(DEFAULT_RULES)


# ---------------------------------------------------------------------------
# OOXML element order (children out of order are a classic cause of Word repair)
# ---------------------------------------------------------------------------

ORDER = {
    "pPr": ["pStyle", "keepNext", "keepLines", "pageBreakBefore", "framePr", "widowControl",
            "numPr", "suppressLineNumbers", "pBdr", "shd", "tabs", "suppressAutoHyphens",
            "kinsoku", "wordWrap", "overflowPunct", "topLinePunct", "autoSpaceDE",
            "autoSpaceDN", "bidi", "adjustRightInd", "snapToGrid", "spacing", "ind",
            "contextualSpacing", "mirrorIndents", "suppressOverlap", "jc", "textDirection",
            "textAlignment", "textboxTightWrap", "outlineLvl", "divId", "cnfStyle", "rPr",
            "sectPr", "pPrChange"],
    "rPr": ["rStyle", "rFonts", "b", "bCs", "i", "iCs", "caps", "smallCaps", "strike",
            "dstrike", "outline", "shadow", "emboss", "imprint", "noProof", "snapToGrid",
            "vanish", "webHidden", "color", "spacing", "w", "kern", "position", "sz", "szCs",
            "highlight", "u", "effect", "bdr", "shd", "fitText", "vertAlign", "rtl", "cs",
            "em", "lang", "eastAsianLayout", "specVanish", "oMath"],
    "sectPr": ["headerReference", "footerReference", "footnotePr", "endnotePr", "type", "pgSz",
               "pgMar", "paperSrc", "pgBorders", "lnNumType", "pgNumType", "cols", "formProt",
               "vAlign", "noEndnote", "titlePg", "textDirection", "bidi", "rtlGutter",
               "docGrid", "printerSettings", "sectPrChange"],
    "tblPr": ["tblStyle", "tblpPr", "tblOverlap", "bidiVisual", "tblStyleRowBandSize",
              "tblStyleColBandSize", "tblW", "jc", "tblCellSpacing", "tblInd", "tblBorders",
              "shd", "tblLayout", "tblCellMar", "tblLook", "tblCaption", "tblDescription"],
    "tcPr": ["cnfStyle", "tcW", "gridSpan", "hMerge", "vMerge", "tcBorders", "shd", "noWrap",
             "tcMar", "textDirection", "tcFitText", "vAlign", "hideMark"],
    "settings": ["writeProtection", "view", "zoom", "removePersonalInformation",
                 "removeDateAndTime", "doNotDisplayPageBoundaries", "displayBackgroundShape",
                 "printPostScriptOverText", "printFractionalCharacterWidth",
                 "printFormsData", "embedTrueTypeFonts", "embedSystemFonts",
                 "saveSubsetFonts", "saveFormsData", "mirrorMargins", "alignBordersAndEdges",
                 "bordersDoNotSurroundHeader", "bordersDoNotSurroundFooter", "gutterAtTop",
                 "hideSpellingErrors", "hideGrammaticalErrors", "activeWritingStyle",
                 "proofState", "formsDesign", "attachedTemplate", "linkStyles",
                 "stylePaneFormatFilter", "stylePaneSortMethod", "documentType", "mailMerge",
                 "revisionView", "trackRevisions", "doNotTrackMoves", "doNotTrackFormatting",
                 "documentProtection", "autoFormatOverride", "styleLockTheme",
                 "styleLockQFSet", "defaultTabStop", "autoHyphenation",
                 "consecutiveHyphenLimit", "hyphenationZone", "doNotHyphenateCaps",
                 "showEnvelope", "summaryLength", "clickAndTypeStyle",
                 "defaultTableStyle", "evenAndOddHeaders", "bookFoldRevPrinting",
                 "bookFoldPrinting", "bookFoldPrintingSheets", "drawingGridHorizontalSpacing",
                 "drawingGridVerticalSpacing", "displayHorizontalDrawingGridEvery",
                 "displayVerticalDrawingGridEvery", "doNotUseMarginsForDrawingGridOrigin",
                 "drawingGridHorizontalOrigin", "drawingGridVerticalOrigin",
                 "doNotShadeFormData", "noPunctuationKerning", "characterSpacingControl",
                 "printTwoOnOne", "strictFirstAndLastChars", "noLineBreaksAfter",
                 "noLineBreaksBefore", "savePreviewPicture", "doNotValidateAgainstSchema",
                 "saveInvalidXml", "ignoreMixedContent", "alwaysShowPlaceholderText",
                 "doNotDemarcateInvalidXml", "saveXmlDataOnly", "useXSLTWhenSaving",
                 "saveThroughXslt", "showXMLTags", "alwaysMergeEmptyNamespace",
                 "updateFields", "hdrShapeDefaults", "footnotePr", "endnotePr", "compat",
                 "docVars", "rsids", "mathPr", "attachedSchema", "themeFontLang",
                 "clrSchemeMapping", "doNotIncludeSubdocsInStats",
                 "doNotAutoCompressPictures", "forceUpgrade", "captions",
                 "readModeInkLockDown", "smartTagType", "schemaLibrary", "shapeDefaults",
                 "doNotEmbedSmartTags", "decimalSymbol", "listSeparator"],
}
# headerReference and footerReference are one group in sectPr
_SECTPR_GROUP = {"footerReference": "headerReference"}


def _local(el):
    return etree.QName(el).localname if isinstance(el.tag, str) else None


def _rank(group, name):
    order = ORDER[group]
    if group == "sectPr":
        name = _SECTPR_GROUP.get(name, name)
    return order.index(name) if name in order else None


def insert_ordered(parent, child, group):
    rank = _rank(group, _local(child))
    for i, sib in enumerate(parent):
        ln = _local(sib)
        r = _rank(group, ln) if ln else None
        if r is not None and r > rank:
            parent.insert(i, child)
            return child
    parent.append(child)
    return child


# ---------------------------------------------------------------------------
# Style helpers
# ---------------------------------------------------------------------------

ALIGN = {"left": WD_ALIGN_PARAGRAPH.LEFT, "center": WD_ALIGN_PARAGRAPH.CENTER,
         "right": WD_ALIGN_PARAGRAPH.RIGHT, "justify": WD_ALIGN_PARAGRAPH.JUSTIFY}
THEME_ATTRS = ("asciiTheme", "hAnsiTheme", "eastAsiaTheme", "cstheme")


def roman(n):
    out = ""
    for v, s in ((1000, "M"), (900, "CM"), (500, "D"), (400, "CD"), (100, "C"), (90, "XC"),
                 (50, "L"), (40, "XL"), (10, "X"), (9, "IX"), (5, "V"), (4, "IV"), (1, "I")):
        while n >= v:
            out += s
            n -= v
    return out


def set_rfonts(rfonts, name):
    for a in list(rfonts.attrib):
        del rfonts.attrib[a]
    for a in ("ascii", "hAnsi", "cs", "eastAsia"):
        rfonts.set(qn("w:" + a), name)


def font_props(style, name, size, bold=None, italic=None, caps=None):
    f = style.font
    f.name = name
    set_rfonts(style.element.get_or_add_rPr().find(qn("w:rFonts")), name)
    f.size = Pt(size)
    rpr = style.element.get_or_add_rPr()
    szcs = rpr.find(qn("w:szCs"))
    if szcs is None:
        szcs = OxmlElement("w:szCs")
        insert_ordered(rpr, szcs, "rPr")
    szcs.set(qn("w:val"), str(int(round(size * 2))))
    col = rpr.find(qn("w:color"))
    if col is not None:
        rpr.remove(col)
    f.color.rgb = RGBColor(0, 0, 0)
    for attr, val in (("bold", bold), ("italic", italic), ("all_caps", caps)):
        if val is not None:
            setattr(f, attr, bool(val))
    for tag in ("w:bCs", "w:iCs"):  # keep complex-script flags aligned with b/i
        el = rpr.find(qn(tag))
        if el is not None:
            rpr.remove(el)


RESET = {"align": "left", "line_spacing": 1.0, "first_line_indent_cm": 0, "left_indent_cm": 0,
         "right_indent_cm": 0, "space_before_pt": 0, "space_after_pt": 0}


def para_props(style, spec, reset=True):
    s = deep_merge(RESET, {}) if reset else {}
    s.update(spec)
    pf = style.paragraph_format
    if "align" in s:
        pf.alignment = ALIGN[s["align"]]
    if "line_spacing" in s:
        pf.line_spacing = float(s["line_spacing"])
    if "first_line_indent_cm" in s:
        pf.first_line_indent = Cm(s["first_line_indent_cm"])
    if "left_indent_cm" in s:
        pf.left_indent = Cm(s["left_indent_cm"])
    if "right_indent_cm" in s:
        pf.right_indent = Cm(s["right_indent_cm"])
    if "space_before_pt" in s:
        pf.space_before = Pt(s["space_before_pt"])
    if "space_after_pt" in s:
        pf.space_after = Pt(s["space_after_pt"])
    if "keep_with_next" in s:
        pf.keep_with_next = bool(s["keep_with_next"])
    if "page_break_before" in s:
        pf.page_break_before = bool(s["page_break_before"])
    pf.widow_control = True


def get_style(doc, name, base="Normal"):
    try:
        return doc.styles[name]
    except KeyError:
        st = doc.styles.add_style(name, WD_STYLE_TYPE.PARAGRAPH)
        if base:
            st.base_style = doc.styles[base]
        st.quick_style = True
        return st


def set_outline(style, level):
    ppr = style.element.get_or_add_pPr()
    for el in ppr.findall(qn("w:outlineLvl")):
        ppr.remove(el)
    if level is not None:
        el = OxmlElement("w:outlineLvl")
        el.set(qn("w:val"), str(level))
        insert_ordered(ppr, el, "pPr")


def usable_width_cm(rules):
    w = 21.0 if rules["page"]["size"].upper() == "A4" else 21.59
    m = rules["page"]["margins_cm"]
    return w - m["left"] - m["right"]


def apply_rules(doc, rules):
    """Make styles, page setup and document defaults follow the rules. Idempotent."""
    font = rules["font"]
    name, size = font["name"], font["size_pt"]

    # document defaults: remove theme fonts and the 10pt-after, 1.15 spacing of the template
    dd = doc.styles.element.find(qn("w:docDefaults"))
    if dd is not None:
        rfonts = dd.find(".//" + qn("w:rPrDefault") + "/" + qn("w:rPr") + "/" + qn("w:rFonts"))
        if rfonts is not None:
            set_rfonts(rfonts, name)
        for tag in ("w:sz", "w:szCs"):
            el = dd.find(".//" + qn("w:rPrDefault") + "/" + qn("w:rPr") + "/" + qn(tag))
            if el is not None:
                el.set(qn("w:val"), str(int(round(size * 2))))
        lang = dd.find(".//" + qn("w:rPrDefault") + "/" + qn("w:rPr") + "/" + qn("w:lang"))
        if lang is not None:
            lang.set(qn("w:val"), rules["language"])
            lang.set(qn("w:eastAsia"), rules["language"])
        sp = dd.find(".//" + qn("w:pPrDefault") + "/" + qn("w:pPr") + "/" + qn("w:spacing"))
        if sp is not None:
            sp.set(qn("w:after"), "0")
            sp.set(qn("w:line"), "240")
            sp.set(qn("w:lineRule"), "auto")

    body = rules["body"]
    normal = doc.styles["Normal"]
    font_props(normal, name, size, bold=False, italic=False, caps=False)
    para_props(normal, body)

    for lvl, h in rules["headings"].items():
        st = get_style(doc, "Heading " + lvl)
        font_props(st, name, h["size_pt"], h.get("bold"), h.get("italic"), h.get("caps"))
        spec = {k: v for k, v in h.items() if k in RESET or k in ("keep_with_next",
                                                               "page_break_before")}
        spec.setdefault("keep_with_next", True)
        spec.setdefault("page_break_before", False)
        para_props(st, spec)
        st.next_paragraph_style = normal
        set_outline(st, int(lvl) - 1)

    fh = rules["front_heading"]
    st = get_style(doc, "Front Heading")
    font_props(st, name, fh["size_pt"], fh.get("bold"), False, fh.get("caps"))
    para_props(st, dict(fh, keep_with_next=True, page_break_before=True))
    st.next_paragraph_style = normal
    set_outline(st, None)

    cap = rules["caption"]
    st = get_style(doc, "Caption")
    font_props(st, name, cap["size_pt"], cap.get("bold"), cap.get("italic"), False)
    para_props(st, cap)

    tbl = rules["table"]
    st = get_style(doc, "Table Text")
    font_props(st, name, tbl["font_size_pt"], False, False, False)
    para_props(st, {"line_spacing": tbl["line_spacing"]})

    st = get_style(doc, "Figure")
    font_props(st, name, size, False, False, False)
    para_props(st, {"align": "center", "keep_with_next": True, "space_before_pt": 6})

    st = get_style(doc, "Cover")
    font_props(st, name, size, False, False, False)
    para_props(st, {"align": "center", "line_spacing": 1.15, "space_after_pt": 6})

    q = rules["quote"]
    st = get_style(doc, "Quote")
    font_props(st, name, size, False, q.get("italic", False), False)
    para_props(st, q)

    ref = rules["reference"]
    st = get_style(doc, "Reference")
    font_props(st, name, size, False, False, False)
    para_props(st, {"align": ref["align"], "line_spacing": ref["line_spacing"],
                    "left_indent_cm": ref["hanging_indent_cm"],
                    "first_line_indent_cm": -ref["hanging_indent_cm"],
                    "space_after_pt": ref["space_after_pt"]})

    lst = rules["list"]
    st = get_style(doc, "Thesis List")
    font_props(st, name, size, False, False, False)
    para_props(st, {"align": body["align"], "line_spacing": lst["line_spacing"]})

    text_w = usable_width_cm(rules)
    for i in range(1, rules["toc"]["levels"] + 1):
        st = get_style(doc, "toc %d" % i)
        st.element.set(qn("w:styleId"), "TOC%d" % i)
        font_props(st, name, size, False, False, False)
        para_props(st, {"line_spacing": 1.15, "left_indent_cm": 0.6 * (i - 1),
                        "space_after_pt": 3})
        pf = st.paragraph_format
        for ts in list(pf.tab_stops):
            pass
        ppr = st.element.get_or_add_pPr()
        for el in ppr.findall(qn("w:tabs")):
            ppr.remove(el)
        pf.tab_stops.add_tab_stop(Cm(text_w), WD_TAB_ALIGNMENT.RIGHT, WD_TAB_LEADER.DOTS)

    for nm in ("Header", "Footer"):
        st = get_style(doc, nm)
        font_props(st, name, size - 1 if size > 10 else size, False, False, False)
        para_props(st, {"align": "center"})
        ppr = st.element.get_or_add_pPr()
        for el in ppr.findall(qn("w:tabs")):
            ppr.remove(el)

    for sec in doc.sections:
        set_page(sec, rules)

    lang = rules["language"]
    if doc.core_properties.language != lang:
        doc.core_properties.language = lang
    md = rules["metadata"]
    if md.get("title"):
        doc.core_properties.title = md["title"]
    if md.get("author"):
        doc.core_properties.author = md["author"]
    if md.get("subject"):
        doc.core_properties.subject = md["subject"]


def set_page(sec, rules):
    land = sec.page_width is not None and sec.page_height is not None and sec.page_width > sec.page_height
    if rules["page"]["size"].upper() == "A4":
        w, h = Cm(21.0), Cm(29.7)
    else:  # Letter
        w, h = Cm(21.59), Cm(27.94)
    if land:  # a landscape section (wide table, figure) stays landscape
        sec.page_width, sec.page_height = h, w
    else:
        sec.page_width, sec.page_height = w, h
    m = rules["page"]["margins_cm"]
    sec.top_margin, sec.bottom_margin = Cm(m["top"]), Cm(m["bottom"])
    sec.left_margin, sec.right_margin = Cm(m["left"]), Cm(m["right"])
    sec.header_distance = sec.footer_distance = Cm(1.25)
    sec.gutter = Cm(0)


def set_pgnum(sec, fmt, start=1):
    sp = sec._sectPr
    for el in sp.findall(qn("w:pgNumType")):
        sp.remove(el)
    el = OxmlElement("w:pgNumType")
    el.set(qn("w:fmt"), fmt)
    el.set(qn("w:start"), str(start))
    insert_ordered(sp, el, "sectPr")


# ---------------------------------------------------------------------------
# Fields, lists, inline markup
# ---------------------------------------------------------------------------

def add_field(par, instr, placeholder="", dirty=False):
    def fld(kind):
        run = par.add_run()
        fc = OxmlElement("w:fldChar")
        fc.set(qn("w:fldCharType"), kind)
        if dirty and kind == "begin":
            fc.set(qn("w:dirty"), "true")
        run._r.append(fc)
    fld("begin")
    run = par.add_run()
    it = OxmlElement("w:instrText")
    it.set(qn("xml:space"), "preserve")
    it.text = " %s " % instr
    run._r.append(it)
    fld("separate")
    par.add_run(placeholder)
    fld("end")


INLINE = re.compile(r"(\*\*[^*\n]+\*\*|\*[^*\n]+\*)")


def add_inline(par, text):
    for part in INLINE.split(text):
        if not part:
            continue
        if part.startswith("**") and part.endswith("**") and len(part) > 4:
            par.add_run(part[2:-2]).bold = True
        elif part.startswith("*") and part.endswith("*") and len(part) > 2:
            par.add_run(part[1:-1]).italic = True
        else:
            par.add_run(part)


def _abstract_num(numbering, kind, rules):
    """Add (once per kind) an abstractNum for bullets or decimals; return its id."""
    marker = "thesis-" + kind
    for an in numbering.findall(qn("w:abstractNum")):
        nm = an.find(qn("w:name"))
        if nm is not None and nm.get(qn("w:val")) == marker:
            return int(an.get(qn("w:abstractNumId")))
    ids = [int(a.get(qn("w:abstractNumId"))) for a in numbering.findall(qn("w:abstractNum"))]
    new_id = max(ids + [-1]) + 1
    lst = rules["list"]
    left = int(round(lst["left_indent_cm"] / 2.54 * 1440))
    hang = int(round(lst["hanging_cm"] / 2.54 * 1440))
    fmt, text = ("bullet", "\u2022") if kind == "bullet" else ("decimal", "%1.")
    xml = (
        '<w:abstractNum xmlns:w="%s" w:abstractNumId="%d">'
        '<w:multiLevelType w:val="singleLevel"/><w:name w:val="%s"/>'
        '<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="%s"/>'
        '<w:lvlText w:val="%s"/><w:lvlJc w:val="left"/>'
        '<w:pPr><w:ind w:left="%d" w:hanging="%d"/></w:pPr>'
        '<w:rPr><w:rFonts w:ascii="%s" w:hAnsi="%s" w:cs="%s"/></w:rPr></w:lvl>'
        "</w:abstractNum>" % (W, new_id, marker, fmt, text, left, hang,
                              rules["font"]["name"], rules["font"]["name"],
                              rules["font"]["name"]))
    an = etree.fromstring(xml)
    first_num = numbering.find(qn("w:num"))
    if first_num is not None:
        first_num.addprevious(an)
    else:
        numbering.append(an)
    return new_id


def new_num(doc, kind, rules):
    """A fresh w:num so every numbered list restarts at 1. Returns numId."""
    numbering = doc.part.numbering_part.element
    abs_id = _abstract_num(numbering, kind, rules)
    ids = [int(n.get(qn("w:numId"))) for n in numbering.findall(qn("w:num"))]
    num_id = max(ids + [0]) + 1
    xml = ('<w:num xmlns:w="%s" w:numId="%d"><w:abstractNumId w:val="%d"/>'
           '<w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>'
           % (W, num_id, abs_id))
    numbering.append(etree.fromstring(xml))
    return num_id


def set_num(par, num_id):
    ppr = par._p.get_or_add_pPr()
    numpr = ppr.get_or_add_numPr()
    numpr.get_or_add_ilvl().val = 0
    numpr.get_or_add_numId().val = num_id


def set_update_fields(doc):
    settings = doc.settings.element
    for el in settings.findall(qn("w:updateFields")):
        settings.remove(el)
    el = OxmlElement("w:updateFields")
    el.set(qn("w:val"), "true")
    insert_ordered(settings, el, "settings")


# ---------------------------------------------------------------------------
# Build from Markdown
# ---------------------------------------------------------------------------

HEADING = re.compile(r"^(#{1,4})\s+(.*?)(\s*\{-\})?\s*$")
IMAGE = re.compile(r"^!\[(.*?)\]\((.+?)\)\s*$")
BULLET = re.compile(r"^\s*[-*]\s+(.*)$")
NUMBERED = re.compile(r"^\s*\d+[.)]\s+(.*)$")
COVER = re.compile(r"^->\s*(.*?)\s*<-$")
FRONT_FILE = re.compile(r"^\d*[-_]?front", re.I)
DIRECTIVE = re.compile(r"^<!--\s*(pagebreak|toc)(?:\s+\"(.*?)\")?\s*-->$")


class Builder:
    def __init__(self, rules, base_dir):
        self.rules = rules
        self.base_dir = base_dir
        self.doc = Document()
        apply_rules(self.doc, rules)
        self.in_body = False
        self.chapter = self.sec = self.subsec = self.subsub = 0
        self.numbered_ctx = False
        self.tcount = self.fcount = 0
        self.toc_used = False
        self.after_table = False
        self.warnings = []
        self._front_sec_done = False
        self.pending_break = False

    def par(self, style="Normal"):
        """New paragraph. A pending <!-- pagebreak --> becomes page-break-before on it,
        so no near-empty paragraph holding a break is left behind."""
        p = self.doc.add_paragraph(style=style)
        if self.pending_break:
            p.paragraph_format.page_break_before = True
            self.pending_break = False
        return p

    # ----- sections -----
    def _front_footer(self, sec):
        pn = self.rules["page_numbers"]
        set_pgnum(sec, pn["front"], 1)
        if pn.get("cover_unnumbered", True):
            sec.different_first_page_header_footer = True
        sec.footer.is_linked_to_previous = False
        par = sec.footer.paragraphs[0]
        par.style = self.doc.styles["Footer"]
        add_field(par, "PAGE", "i")

    def _start_body(self):
        pn = self.rules["page_numbers"]
        if self._front_sec_done:
            sec = self.doc.add_section(WD_SECTION.NEW_PAGE)
            sec.different_first_page_header_footer = False
            set_page(sec, self.rules)
        else:
            sec = self.doc.sections[0]
        set_pgnum(sec, pn["body"], 1)
        sec.footer.is_linked_to_previous = False
        par = sec.footer.paragraphs[0]
        par.style = self.doc.styles["Footer"]
        for r in list(par.runs):
            r._r.getparent().remove(r._r)
        add_field(par, "PAGE", "1")
        self.in_body = True

    # ----- blocks -----
    def heading(self, level, text, unnumbered):
        h = self.rules["headings"]
        numbered = self.in_body and not unnumbered
        par = self.par(style="Heading %d" % level)
        if level == 1:
            self.numbered_ctx = numbered
            if numbered:
                self.chapter += 1
                self.sec = self.subsec = self.subsub = 0
                self.tcount = self.fcount = 0
                prefix = h["1"]["prefix"].format(roman=roman(self.chapter), n=self.chapter)
                par.add_run(prefix)
                if h["1"].get("break_after_prefix", True):
                    par.add_run().add_break()
                else:
                    par.add_run(" ")
            par.add_run(text)
            return
        if not self.numbered_ctx:
            par.add_run(text)
            return
        if level == 2:
            self.sec += 1
            self.subsec = self.subsub = 0
        elif level == 3:
            self.subsec += 1
            self.subsub = 0
        else:
            self.subsub += 1
        label = h[str(level)]["number"].format(c=self.chapter, s=self.sec, ss=self.subsec,
                                               sss=self.subsub)
        par.add_run(label + " " + text)

    def caption(self, kind, text):
        cap = self.rules["caption"]
        label = cap["table_label" if kind == "table" else "figure_label"]
        if kind == "table":
            self.tcount += 1
            n = self.tcount
        else:
            self.fcount += 1
            n = self.fcount
        num = "%d.%d" % (self.chapter, n) if self.numbered_ctx and self.chapter else str(n)
        par = self.par(style="Caption")
        par.add_run("%s %s " % (label, num))
        add_inline(par, text)
        return par

    def table(self, rows, caption):
        if caption:
            self.caption("table", caption).paragraph_format.keep_with_next = True
        ncols = max(len(r) for r in rows)
        tbl = self.doc.add_table(rows=len(rows), cols=ncols)
        tbl.style = self.doc.styles[self.rules["table"]["style"]]
        tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
        tbl.autofit = False
        width = Cm(usable_width_cm(self.rules) / ncols)
        fill = self.rules["table"].get("header_fill")
        for ri, row in enumerate(rows):
            for ci in range(ncols):
                cell = tbl.cell(ri, ci)
                cell.width = width
                par = cell.paragraphs[0]
                par.style = self.doc.styles["Table Text"]
                txt = row[ci] if ci < len(row) else ""
                if ri == 0:
                    run = par.add_run(txt)
                    run.bold = True
                    if fill:
                        shd = OxmlElement("w:shd")
                        shd.set(qn("w:val"), "clear")
                        shd.set(qn("w:color"), "auto")
                        shd.set(qn("w:fill"), fill)
                        insert_ordered(cell._tc.get_or_add_tcPr(), shd, "tcPr")
                else:
                    add_inline(par, txt)
        for ri, tr in enumerate(tbl._tbl.tr_lst):
            trpr = tr.get_or_add_trPr()
            cs = OxmlElement("w:cantSplit")
            trpr.append(cs)
            if ri == 0:
                trpr.append(OxmlElement("w:tblHeader"))
        self.after_table = True

    def image(self, alt, rel):
        path = rel if os.path.isabs(rel) else os.path.join(self.base_dir, rel)
        if not os.path.exists(path):
            raise BuildError("image not found: %s" % rel)
        par = self.par(style="Figure")
        run = par.add_run()
        run.add_picture(path, width=Cm(min(usable_width_cm(self.rules), 14.0)))
        for dp in run._r.xpath(".//wp:docPr"):
            dp.set("descr", alt or os.path.basename(rel))
        self.caption("figure", alt)

    def toc(self, title):
        par = self.par(style="Front Heading")
        par.add_run(title or "DAFTAR ISI")
        levels = self.rules["toc"]["levels"]
        tp = self.par(style="toc 1")
        add_field(tp, 'TOC \\o "1-%d" \\h \\z \\u' % levels,
                  "Klik kanan lalu pilih Update Field untuk membuat daftar isi.")
        self.toc_used = True
        if self.rules["toc"].get("update_on_open", True):
            set_update_fields(self.doc)

    # ----- parsing -----
    def add_markdown(self, text, source):
        lines = text.splitlines()
        i, n = 0, len(lines)
        buf = []
        pending_table_caption = None

        def flush():
            if buf:
                par = self.par(style="Normal")
                if self.after_table:
                    par.paragraph_format.space_before = Pt(8)
                    self.after_table = False
                add_inline(par, " ".join(s.strip() for s in buf))
                del buf[:]

        while i < n:
            line = lines[i]
            s = line.strip()
            i += 1
            if not s:
                flush()
                continue
            m = DIRECTIVE.match(s)
            if m:
                flush()
                if m.group(1) == "pagebreak":
                    self.pending_break = True
                else:
                    self.toc(m.group(2))
                continue
            m = HEADING.match(s)
            if m:
                flush()
                self.heading(len(m.group(1)), m.group(2).strip(), bool(m.group(3)))
                self.after_table = False
                continue
            if s.lower().startswith("table:"):
                flush()
                pending_table_caption = s[6:].strip()
                continue
            if s.startswith("|"):
                flush()
                rows = []
                i -= 1
                while i < n and lines[i].strip().startswith("|"):
                    cells = [c.strip() for c in lines[i].strip().strip("|").split("|")]
                    i += 1
                    if all(re.fullmatch(r":?-{2,}:?", c) for c in cells if c):
                        continue
                    rows.append(cells)
                if rows:
                    self.table(rows, pending_table_caption)
                pending_table_caption = None
                continue
            m = IMAGE.match(s)
            if m:
                flush()
                self.image(m.group(1), m.group(2))
                continue
            m = COVER.match(s)
            if m:
                flush()
                add_inline(self.par(style="Cover"), m.group(1))
                continue
            if s.startswith("@ref "):
                flush()
                add_inline(self.par(style="Reference"), s[5:])
                continue
            if s.startswith(">"):
                flush()
                add_inline(self.par(style="Quote"), s.lstrip("> ").strip())
                continue
            bm, nm = BULLET.match(line), NUMBERED.match(line)
            if bm or nm:
                flush()
                kind = "bullet" if bm else "number"
                num_id = new_num(self.doc, kind, self.rules)
                while i - 1 < n:
                    cur = lines[i - 1]
                    mm = (BULLET if kind == "bullet" else NUMBERED).match(cur)
                    if not mm:
                        break
                    par = self.par(style="Thesis List")
                    set_num(par, num_id)
                    add_inline(par, mm.group(1))
                    i += 1
                i -= 1
                continue
            buf.append(s)
        flush()

    def build(self, content_dir):
        files = sorted(f for f in os.listdir(content_dir) if f.lower().endswith(".md"))
        if not files:
            raise BuildError("no .md files in %s" % content_dir)
        for name in files:
            front = bool(FRONT_FILE.match(name))
            if front and self.in_body:
                self.warnings.append("%s: front matter after body matter, treated as body" % name)
                front = False
            if front and not self._front_sec_done:
                self._front_footer(self.doc.sections[0])
                self._front_sec_done = True
            if not front and not self.in_body:
                self._start_body()
            with open(os.path.join(content_dir, name), encoding="utf-8") as fh:
                self.add_markdown(fh.read(), name)
        if self.rules["toc"]["required"] and not self.toc_used:
            self.warnings.append('no <!-- toc --> directive found; add one to a front file')
        return self.doc


class BuildError(Exception):
    pass


# ---------------------------------------------------------------------------
# Integrity check (does the file open in Word without repair)
# ---------------------------------------------------------------------------

class Findings:
    def __init__(self):
        self.items = []

    def add(self, sev, code, msg):
        self.items.append({"severity": sev, "code": code, "message": msg})

    def errors(self):
        return [f for f in self.items if f["severity"] == "error"]

    def warns(self):
        return [f for f in self.items if f["severity"] == "warn"]


def _rel_target(source_part, target):
    if target.startswith("/"):
        return target.lstrip("/")
    base = posixpath.dirname(source_part)
    return posixpath.normpath(posixpath.join(base, target))


def integrity(path, F):
    try:
        if not zipfile.is_zipfile(path):
            F.add("error", "zip", "not a zip package")
            return
        z = zipfile.ZipFile(path)
    except Exception as e:  # noqa
        F.add("error", "zip", "cannot open package: %s" % e)
        return
    bad = z.testzip()
    if bad:
        F.add("error", "zip", "corrupt entry %s" % bad)
    names = z.namelist()
    if len(names) != len(set(names)):
        F.add("error", "zip", "duplicate entries in package")
    for req in ("[Content_Types].xml", "_rels/.rels", "word/document.xml"):
        if req not in names:
            F.add("error", "package", "missing %s" % req)
    if F.errors():
        return

    trees = {}
    for nm in names:
        if nm.endswith((".xml", ".rels")):
            try:
                trees[nm] = etree.fromstring(z.read(nm))
            except etree.XMLSyntaxError as e:
                F.add("error", "xml", "%s is not well-formed: %s" % (nm, e))
    if F.errors():
        return

    # content types
    ct = trees["[Content_Types].xml"]
    defaults = {d.get("Extension").lower() for d in ct if _local(d) == "Default"}
    overrides = {o.get("PartName").lstrip("/") for o in ct if _local(o) == "Override"}
    for nm in names:
        if nm == "[Content_Types].xml" or nm.endswith("/"):
            continue
        ext = nm.rsplit(".", 1)[-1].lower() if "." in nm else ""
        if nm not in overrides and ext not in defaults:
            F.add("error", "content-type", "no content type for %s" % nm)
    for o in overrides:
        if o not in names:
            F.add("error", "content-type", "Override for missing part %s" % o)

    # relationships
    rels_ids = {}
    for nm, tree in trees.items():
        if not nm.endswith(".rels"):
            continue
        src_dir = posixpath.dirname(posixpath.dirname(nm))
        src = posixpath.join(src_dir, posixpath.basename(nm)[:-5]).lstrip("/")
        ids = set()
        for rel in tree:
            rid = rel.get("Id")
            if rid in ids:
                F.add("error", "relationship", "%s: duplicate Id %s" % (nm, rid))
            ids.add(rid)
            if rel.get("TargetMode") == "External":
                continue
            tgt = _rel_target(src if posixpath.basename(nm) != ".rels" else "x", rel.get("Target"))
            if posixpath.basename(nm) == ".rels":
                tgt = rel.get("Target").lstrip("/")
            if tgt not in names:
                F.add("error", "relationship", "%s: target %s does not exist" % (nm, tgt))
        rels_ids[src] = ids
    for part, tree in trees.items():
        if part.endswith(".rels") or part == "[Content_Types].xml":
            continue
        used = set()
        for el in tree.iter():
            for k, v in el.attrib.items():
                if k.startswith("{%s}" % R):
                    used.add(v)
        missing = used - rels_ids.get(part, set())
        if missing:
            F.add("error", "relationship", "%s references missing relationship ids %s"
                  % (part, sorted(missing)))

    # styles
    style_ids = set()
    styles = trees.get("word/styles.xml")
    if styles is not None:
        for st in styles.findall("{%s}style" % W):
            sid = st.get("{%s}styleId" % W)
            if sid in style_ids:
                F.add("error", "style", "duplicate styleId %s" % sid)
            style_ids.add(sid)
        for st in styles.findall("{%s}style" % W):
            for tag in ("basedOn", "next", "link"):
                ref = st.find("{%s}%s" % (W, tag))
                if ref is not None and ref.get("{%s}val" % W) not in style_ids:
                    F.add("error", "style", "style %s %s -> missing %s"
                          % (st.get("{%s}styleId" % W), tag, ref.get("{%s}val" % W)))
    numbering = trees.get("word/numbering.xml")
    num_ids, abs_ids = set(), set()
    if numbering is not None:
        abs_ids = {a.get("{%s}abstractNumId" % W) for a in numbering.findall("{%s}abstractNum" % W)}
        for nn in numbering.findall("{%s}num" % W):
            num_ids.add(nn.get("{%s}numId" % W))
            ref = nn.find("{%s}abstractNumId" % W)
            if ref is not None and ref.get("{%s}val" % W) not in abs_ids:
                F.add("error", "numbering", "num %s -> missing abstractNum" % nn.get("{%s}numId" % W))
        kids = [_local(c) for c in numbering]
        if "abstractNum" in kids and "num" in kids:
            last_abs = max(i for i, k in enumerate(kids) if k == "abstractNum")
            first_num = min(i for i, k in enumerate(kids) if k == "num")
            if last_abs > first_num:
                F.add("error", "numbering", "abstractNum elements must precede num elements")

    doc_parts = [p for p in trees if p.startswith("word/") and p.endswith(".xml")
                 and not p.startswith("word/theme")]
    docpr, bookmarks = {}, {}
    for part in doc_parts:
        tree = trees[part]
        for tag, group in (("pPr", "pPr"), ("rPr", "rPr"), ("sectPr", "sectPr"),
                           ("tblPr", "tblPr"), ("tcPr", "tcPr")):
            if part == "word/styles.xml" and tag == "sectPr":
                continue
            for el in tree.iter("{%s}%s" % (W, tag)):
                last = -1
                for ch in el:
                    ln = _local(ch)
                    r = _rank(group, ln) if ln else None
                    if r is None:
                        continue
                    if r < last:
                        F.add("error", "order", "%s: <w:%s> has <w:%s> out of schema order"
                              % (part, tag, ln))
                        break
                    last = r
        for ps in tree.iter("{%s}pStyle" % W, "{%s}rStyle" % W, "{%s}tblStyle" % W):
            v = ps.get("{%s}val" % W)
            if style_ids and v not in style_ids:
                F.add("error", "style", "%s uses undefined style %s" % (part, v))
        for ni in tree.iter("{%s}numId" % W):
            v = ni.get("{%s}val" % W)
            if v != "0" and v not in num_ids:
                F.add("error", "numbering", "%s uses undefined numId %s" % (part, v))
        for dp in tree.iter("{%s}docPr" % NS["wp"]):
            i = dp.get("id")
            if i in docpr:
                F.add("error", "ids", "duplicate drawing id %s (%s, %s)" % (i, docpr[i], part))
            docpr[i] = part
        starts, ends = set(), set()
        for b in tree.iter("{%s}bookmarkStart" % W):
            bid = b.get("{%s}id" % W)
            if bid in starts:
                F.add("error", "ids", "duplicate bookmark id %s in %s" % (bid, part))
            starts.add(bid)
        for b in tree.iter("{%s}bookmarkEnd" % W):
            ends.add(b.get("{%s}id" % W))
        if starts != ends:
            F.add("error", "ids", "%s: bookmark start/end mismatch %s" % (part, sorted(starts ^ ends)))
        depth = 0
        stage = []
        for fc in tree.iter("{%s}fldChar" % W):
            t = fc.get("{%s}fldCharType" % W)
            if t == "begin":
                stage.append("begin")
            elif t == "separate":
                if not stage or stage[-1] != "begin":
                    F.add("error", "field", "%s: field separator without begin" % part)
                else:
                    stage[-1] = "sep"
            elif t == "end":
                if not stage:
                    F.add("error", "field", "%s: field end without begin" % part)
                else:
                    stage.pop()
        if stage:
            F.add("error", "field", "%s: %d field(s) never closed" % (part, len(stage)))
        for tbl in tree.iter("{%s}tbl" % W):
            grid = tbl.find("{%s}tblGrid" % W)
            if grid is None:
                F.add("error", "table", "%s: table without tblGrid" % part)
                continue
            ncols = len(grid.findall("{%s}gridCol" % W))
            for ri, tr in enumerate(tbl.findall("{%s}tr" % W)):
                span = 0
                for tc in tr.findall("{%s}tc" % W):
                    gs = tc.find("{%s}tcPr/{%s}gridSpan" % (W, W))
                    span += int(gs.get("{%s}val" % W)) if gs is not None else 1
                    kids = [_local(c) for c in tc if _local(c) != "tcPr"]
                    if not kids or kids[-1] != "p":
                        F.add("error", "table", "%s: table cell must end with a paragraph" % part)
                if span != ncols:
                    F.add("error", "table", "%s: table row %d spans %d of %d columns"
                          % (part, ri + 1, span, ncols))
        if part == "word/document.xml":
            body = tree.find("{%s}body" % W)
            kids = [_local(c) for c in body]
            if not kids or kids[-1] != "sectPr":
                F.add("error", "body", "document body must end with sectPr")
            if "sectPr" in kids[:-1]:
                F.add("error", "body", "sectPr must be the last body child")
            if not any(k in ("p", "tbl") for k in kids):
                F.add("error", "body", "document has no content")
            hf = rels_ids.get("word/document.xml", set())
            for ref in tree.iter("{%s}headerReference" % W, "{%s}footerReference" % W):
                if ref.get("{%s}id" % R) not in hf:
                    F.add("error", "relationship", "section references missing header/footer")

    if not F.errors():
        try:
            d = Document(path)
            buf = io.BytesIO()
            d.save(buf)
            Document(io.BytesIO(buf.getvalue()))
        except Exception as e:  # noqa
            F.add("error", "roundtrip", "python-docx cannot open and re-save the file: %s" % e)



# ---------------------------------------------------------------------------
# Heading numbering: what Word shows, and repairing it
# ---------------------------------------------------------------------------

def _val(el, tag):
    x = el.find(qn("w:" + tag)) if el is not None else None
    return x.get(qn("w:val")) if x is not None else None


def _fmt_num(n, f):
    if f == "upperRoman":
        return roman(n)
    if f == "lowerRoman":
        return roman(n).lower()
    if f == "upperLetter":
        return chr(64 + ((n - 1) % 26) + 1)
    if f == "lowerLetter":
        return chr(96 + ((n - 1) % 26) + 1)
    if f in ("none", "bullet"):
        return ""
    return str(n)


def looks_like_body(text):
    """A heading paragraph that is really a sentence: long, or ending with a full stop."""
    t = text.strip()
    return len(t.split()) > 15 or (t.endswith(".") and len(t.split()) > 4)


TYPED_NUM = re.compile(r"^\s*((?:BAB|Bab|CHAPTER|Chapter)\s+[IVXLC0-9]+\b|\d+(?:\.\d+)*\.?)(?=\s|$)")


def heading_level(doc, p):
    """1..9 for a heading paragraph (by style chain or outline level), else None."""
    st = p.style
    seen = 0
    while st is not None and seen < 20:
        m = re.match(r"^heading (\d)$", (st.name or "").lower())
        if m:
            return int(m.group(1))
        st = st.base_style
        seen += 1
    return None


def list_labels(doc):
    """For every body paragraph that Word numbers automatically: (index in doc.paragraphs, numId, ilvl, label).
    Mirrors how Word counts multilevel lists: one counter set per abstract list, deeper levels reset."""
    part = doc.part.numbering_part if doc.part._rels and any(
        r.reltype.endswith("/numbering") for r in doc.part.rels.values()) else None
    if part is None:
        return []
    numbering = part.element
    nums = {n.get(qn("w:numId")): n for n in numbering.findall(qn("w:num"))}
    absn = {a.get(qn("w:abstractNumId")): a for a in numbering.findall(qn("w:abstractNum"))}
    style_num = {}
    for st in doc.styles.element.findall(qn("w:style")):
        np_ = st.find(qn("w:pPr") + "/" + qn("w:numPr"))
        if np_ is not None:
            style_num[st.get(qn("w:styleId"))] = (_val(np_, "numId"), _val(np_, "ilvl"))

    def style_chain_num(p):
        st = p.style
        seen = 0
        while st is not None and seen < 20:
            if st.style_id in style_num:
                return style_num[st.style_id]
            st = st.base_style
            seen += 1
        return (None, None)

    counters, out = {}, []
    for idx, p in enumerate(doc.paragraphs):
        ppr = p._p.pPr
        np_ = ppr.find(qn("w:numPr")) if ppr is not None else None
        num_id = ilvl = None
        if np_ is not None:
            num_id, ilvl = _val(np_, "numId"), _val(np_, "ilvl")
        if num_id is None:
            sn, si = style_chain_num(p)
            num_id = sn
            ilvl = ilvl if ilvl is not None else si
        if not num_id or num_id == "0" or num_id not in nums:
            continue
        n = nums[num_id]
        a = absn.get(_val(n, "abstractNumId"))
        if a is None:
            continue
        levels = {l.get(qn("w:ilvl")): l for l in a.findall(qn("w:lvl"))}
        if ilvl is None:
            ilvl = next((k for k, l in levels.items() if _val(l, "pStyle") == p.style.style_id), "0")
        lvl = levels.get(ilvl)
        if lvl is None:
            continue
        key = a.get(qn("w:abstractNumId"))
        c = counters.setdefault(key, [0] * 9)
        i = int(ilvl)
        c[i] += 1
        for j in range(i + 1, 9):
            c[j] = 0
        legal = lvl.find(qn("w:isLgl")) is not None

        def sub(m):
            k = int(m.group(1)) - 1
            ll = levels.get(str(k))
            start = int(_val(ll, "start") or 1) if ll is not None else 1
            # a level that was never used counts as 0, which is the "0.1" Word shows
            return _fmt_num(c[k] + start - 1 if c[k] else 0, "decimal" if legal else _val(ll, "numFmt"))
        fmt = _val(lvl, "numFmt")
        label = "" if fmt in ("none", "bullet") else re.sub(r"%(\d)", sub, _val(lvl, "lvlText") or "")
        out.append((idx, num_id, int(ilvl), label))
    return out


def numbering_report(doc):
    """Rows for every heading, and problems: auto number on top of a typed one, a 0 counter, gaps."""
    # keyed by position: lxml makes a new proxy object per access, so id() of an element is not stable
    auto = {idx: (num, ilvl, label) for idx, num, ilvl, label in list_labels(doc)}
    rows, problems = [], []
    chap = 0
    expect = [0] * 9
    in_numbered = False
    for i, p in enumerate(doc.paragraphs):
        lvl = heading_level(doc, p)
        if lvl is None:
            continue
        text = p.text.replace("\n", " ").strip()
        a = auto.get(i)
        m = TYPED_NUM.match(text)
        typed = m.group(1) if m else ""
        rows.append({"index": i, "level": lvl, "auto": a[2] if a else "", "typed": typed, "text": text})
        if a and a[2]:
            if typed:
                problems.append(("error", "double-number", i, "Word adds %r in front of the typed %r: '%s'" % (a[2], typed, text[:60])))
            if re.match(r"^0(\.|$)", a[2]) or ".0." in a[2]:
                problems.append(("error", "zero-number", i, "Word shows %r: a higher level of its list is never used, so it counts from 0: '%s'" % (a[2], text[:60])))
        if lvl == 1:
            mm = re.match(r"^(?:BAB|Bab|CHAPTER|Chapter)\s+([IVXLC]+|\d+)\b", text)
            in_numbered = bool(mm)
            if mm:
                chap += 1
                expect = [chap] + [0] * 8
                got = mm.group(1)
                want_r, want_d = roman(chap), str(chap)
                if got not in (want_r, want_d):
                    problems.append(("error", "typed-sequence", i, "chapter %s should be %s: '%s'" % (got, want_r, text[:60])))
            continue
        if in_numbered and re.match(r"^\d+(\.\d+)+\.?$", typed or ""):
            parts = [int(x) for x in typed.rstrip(".").split(".")]
            depth = len(parts) - 1
            expect[depth] += 1
            for j in range(depth + 1, 9):
                expect[j] = 0
            want = ".".join(str(x) for x in expect[:depth + 1])
            if ".".join(str(x) for x in parts) != want:
                problems.append(("error", "typed-sequence", i, "typed %s should be %s: '%s'" % (typed, want, text[:60])))
            if depth + 1 != lvl:
                problems.append(("warn", "typed-level", i, "typed %s has %d part(s) but the paragraph is Heading %d: '%s'" % (typed, depth + 1, lvl, text[:60])))
        if looks_like_body(text):
            problems.append(("warn", "body-as-heading", i, "Heading %d with %d words looks like body text: '%s'" % (lvl, len(text.split()), text[:60])))
    return rows, problems


def _set_leading(p, old_len, new):
    """Replace the first old_len characters of the paragraph text (across runs) with new."""
    left = old_len
    first = True
    for r in p.runs:
        if left <= 0 and not first:
            break
        t = r.text
        if first:
            take = min(len(t), left)
            r.text = new + t[take:]
            left -= take
            first = False
        else:
            take = min(len(t), left)
            r.text = t[take:]
            left -= take
    if first:  # no runs at all
        p.add_run(new)


def numbering_typed(doc, rules):
    """Make typed numbers the only heading numbers: remove Word list numbering from heading styles and
    heading paragraphs, then write the typed chapter and section numbers in order. Returns a log."""
    log = []
    # styles: drop numPr from any heading style, and from styles they are based on
    for st in doc.styles:
        if st.type != WD_STYLE_TYPE.PARAGRAPH:
            continue
        if re.match(r"^heading \d$", (st.name or "").lower()):
            ppr = st.element.pPr
            if ppr is not None:
                for np_ in ppr.findall(qn("w:numPr")):
                    ppr.remove(np_)
                    log.append("style %s: removed automatic list numbering" % st.name)
    # list levels linked to heading styles keep a pStyle link that re-attaches them in Word: unlink
    part = doc.part.numbering_part if any(r.reltype.endswith("/numbering") for r in doc.part.rels.values()) else None
    heading_ids = {s.style_id for s in doc.styles if s.type == WD_STYLE_TYPE.PARAGRAPH and re.match(r"^heading \d$", (s.name or "").lower())}
    if part is not None:
        for lvl in part.element.iter(qn("w:lvl")):
            ps = lvl.find(qn("w:pStyle"))
            if ps is not None and ps.get(qn("w:val")) in heading_ids:
                lvl.remove(ps)
                log.append("list level %s: unlinked from style %s" % (lvl.get(qn("w:ilvl")), ps.get(qn("w:val"))))
    h = rules["headings"]
    chap = 0
    cnt = [0] * 9
    in_numbered = False
    for i, p in enumerate(doc.paragraphs):
        lvl = heading_level(doc, p)
        if lvl is None:
            continue
        ppr = p._p.pPr
        if ppr is not None:
            for np_ in ppr.findall(qn("w:numPr")):
                ppr.remove(np_)
                log.append("p%d: removed automatic list numbering" % i)
            # numId 0 explicitly switches a style's list off; harmless, but nothing left to switch off
        text = p.text
        stripped = text.replace("\n", " ").strip()
        if looks_like_body(stripped):
            continue  # body text styled as a heading: never renumber it
        if lvl == 1:
            mm = re.match(r"^\s*(BAB|Bab|CHAPTER|Chapter)\s+([IVXLC]+|\d+)\b", text)
            in_numbered = bool(mm)
            if mm:
                chap += 1
                cnt = [chap] + [0] * 8
                want = "%s %s" % (mm.group(1), roman(chap))
                if mm.group(0).strip() != want:
                    _set_leading(p, len(mm.group(0)), (mm.group(0)[:len(mm.group(0)) - len(mm.group(0).lstrip())]) + want)
                    log.append("p%d: chapter label -> %s" % (i, want))
            continue
        if not in_numbered or str(lvl) not in h or lvl > 4:
            continue
        depth = lvl - 1
        cnt[depth] += 1
        for j in range(depth + 1, 9):
            cnt[j] = 0
        want = h[str(lvl)].get("number", "{c}.{s}").format(c=cnt[0], s=cnt[1], ss=cnt[2], sss=cnt[3])
        m = re.match(r"^\s*\d+(?:\.\d+)*\.?(?=\s|$)\s*", text)
        if m:
            if m.group(0).strip() != want:
                _set_leading(p, len(m.group(0)), want + " ")
                log.append("p%d: %s -> %s" % (i, m.group(0).strip(), want))
        else:
            _set_leading(p, 0, want + " ")
            log.append("p%d: added %s" % (i, want))
    return log


def cmd_numbering(a):
    doc = Document(a.file)
    rows, problems = numbering_report(doc)
    for r in rows:
        shown = ((r["auto"] + " ") if r["auto"] else "") + r["text"]
        print("%4d  H%d  %s" % (r["index"], r["level"], shown[:100]))
    print()
    for sev, code, i, msg in problems:
        print("%-5s %-16s p%-5d %s" % (sev.upper(), code, i, msg))
    errs = sum(1 for x in problems if x[0] == "error")
    print("%s: %d heading(s), %d with Word list numbers, %d error(s), %d warning(s)" % (
        a.file, len(rows), sum(1 for r in rows if r["auto"]), errs, len(problems) - errs))
    if errs:
        print("Fix: format FILE --out NEW --numbering typed   (removes Word list numbering from headings, renumbers the typed numbers)")
    return 1 if errs else 0

# ---------------------------------------------------------------------------
# Rule compliance
# ---------------------------------------------------------------------------

def chain(style):
    seen = 0
    while style is not None and seen < 20:
        yield style
        style = style.base_style
        seen += 1


def eff(style, getter):
    for st in chain(style):
        v = getter(st)
        if v is not None:
            return v
    return None


def eff_font_name(doc, style):
    def g(st):
        rpr = st.element.rPr
        if rpr is not None:
            rf = rpr.find(qn("w:rFonts"))
            if rf is not None and rf.get(qn("w:ascii")):
                return rf.get(qn("w:ascii"))
            if rf is not None and rf.get(qn("w:asciiTheme")):
                return "theme:" + rf.get(qn("w:asciiTheme"))
        return None
    v = eff(style, g)
    if v is None:
        dd = doc.styles.element.find(".//" + qn("w:rPrDefault") + "//" + qn("w:rFonts"))
        if dd is not None:
            v = dd.get(qn("w:ascii")) or ("theme:" + (dd.get(qn("w:asciiTheme")) or "?"))
    return v


def eff_size(doc, style):
    v = eff(style, lambda st: st.font.size)
    if v is None:
        dd = doc.styles.element.find(".//" + qn("w:rPrDefault") + "//" + qn("w:sz"))
        return int(dd.get(qn("w:val"))) / 2.0 if dd is not None else None
    return v.pt


def _near(a, b, tol=0.02):
    return a is not None and abs(float(a) - float(b)) <= tol


def check_style(doc, F, name, expect):
    try:
        st = doc.styles[name]
    except KeyError:
        F.add("error", "style-missing", "style '%s' is not defined" % name)
        return
    rules_font = expect["font_name"]
    fn = eff_font_name(doc, st)
    if fn != rules_font:
        F.add("error", "style-font", "style '%s' font is %s, rules say %s" % (name, fn, rules_font))
    sz = eff_size(doc, st)
    if not _near(sz, expect["size"], 0.01):
        F.add("error", "style-size", "style '%s' size is %s pt, rules say %s pt"
              % (name, sz, expect["size"]))
    for key, getter in (("bold", lambda s: s.font.bold), ("italic", lambda s: s.font.italic),
                        ("caps", lambda s: s.font.all_caps)):
        if key in expect and expect[key] is not None:
            v = bool(eff(st, getter))
            if v != bool(expect[key]):
                F.add("error", "style-" + key, "style '%s' %s is %s, rules say %s"
                      % (name, key, v, bool(expect[key])))
    pf = lambda attr: eff(st, lambda s: getattr(s.paragraph_format, attr))  # noqa
    if "align" in expect:
        a = pf("alignment")
        want = ALIGN[expect["align"]]
        got = a if a is not None else WD_ALIGN_PARAGRAPH.LEFT
        if got != want:
            F.add("error", "style-align", "style '%s' alignment is %s, rules say %s"
                  % (name, got, expect["align"]))
    if "line_spacing" in expect:
        ls = pf("line_spacing")
        if not isinstance(ls, float) and not isinstance(ls, int) or not _near(ls, expect["line_spacing"], 0.01):
            F.add("error", "style-spacing", "style '%s' line spacing is %s, rules say %s"
                  % (name, ls, expect["line_spacing"]))
    for key, attr in (("first_line_indent_cm", "first_line_indent"), ("left_indent_cm", "left_indent")):
        if key in expect:
            v = pf(attr)
            cm = v.cm if v is not None else 0.0
            if not _near(cm, expect[key], 0.03):
                F.add("error", "style-indent", "style '%s' %s is %.2f cm, rules say %s"
                      % (name, key[:-3], cm, expect[key]))
    for key, attr in (("space_before_pt", "space_before"), ("space_after_pt", "space_after")):
        if key in expect:
            v = pf(attr)
            pt = v.pt if v is not None else 0.0
            if not _near(pt, expect[key], 0.1):
                F.add("error", "style-spacing", "style '%s' %s is %.1f pt, rules say %s"
                      % (name, key[:-3], pt, expect[key]))


def compliance(path, rules, F):
    doc = Document(path)
    fname = rules["font"]["name"]
    base = rules["font"]["size_pt"]
    body = rules["body"]
    check_style(doc, F, "Normal", dict(body, font_name=fname, size=base, bold=False, italic=False))
    for lvl, h in rules["headings"].items():
        if any(p.style.name == "Heading " + lvl for p in doc.paragraphs):
            exp = dict(h, font_name=fname, size=h["size_pt"])
            exp.pop("first_line_indent_cm", None) if lvl == "1" else None
            check_style(doc, F, "Heading " + lvl, exp)
    used = {p.style.name for p in doc.paragraphs}
    cap = rules["caption"]
    if "Caption" in used:
        check_style(doc, F, "Caption", dict(cap, font_name=fname, size=cap["size_pt"]))
    if "Reference" in used:
        r = rules["reference"]
        check_style(doc, F, "Reference", {"font_name": fname, "size": base, "align": r["align"],
                                          "line_spacing": r["line_spacing"]})
    managed = {"Normal", "Caption", "Quote", "Reference", "Table Text", "Figure", "Cover",
               "Thesis List", "Front Heading", "Header", "Footer", "List Paragraph"} | \
              {"Heading %s" % k for k in rules["headings"]} | \
              {"toc %d" % i for i in range(1, 10)} | {"TOC Heading"}
    for nm in sorted(used - managed):
        F.add("warn", "unmanaged-style", "paragraph style '%s' is not covered by the rules" % nm)

    # page setup
    want = rules["page"]
    w, h = (21.0, 29.7) if want["size"].upper() == "A4" else (21.59, 27.94)
    for i, sec in enumerate(doc.sections, 1):
        sw, sh = sorted((sec.page_width.cm, sec.page_height.cm))
        if not (_near(sw, min(w, h), 0.05) and _near(sh, max(w, h), 0.05)):
            F.add("error", "page-size", "section %d page is %.2f x %.2f cm, rules say %s"
                  % (i, sec.page_width.cm, sec.page_height.cm, want["size"]))
        for side, val in (("top", sec.top_margin), ("bottom", sec.bottom_margin),
                          ("left", sec.left_margin), ("right", sec.right_margin)):
            exp = want["margins_cm"][side]
            if not _near(val.cm, exp, 0.05):
                F.add("error", "margin", "section %d %s margin is %.2f cm, rules say %s"
                      % (i, side, val.cm, exp))
        foot = sec._sectPr.findall(qn("w:footerReference"))
        if not foot and not sec.footer.is_linked_to_previous:
            pass
        has_page = any("PAGE" in (t.text or "") for t in sec.footer._element.iter(qn("w:instrText")))
        if i == 1 and not has_page and len(doc.sections) == 1:
            F.add("warn", "page-number", "no PAGE field in the footer")
        if i > 1 and sec.footer.is_linked_to_previous is False and not has_page:
            F.add("warn", "page-number", "section %d footer has no PAGE field" % i)

    # direct formatting and structure
    body_el = doc.element.body
    prev_level = 0
    empty_run = 0
    overrides = {"font": [], "size": [], "line": [], "align": [], "indent": []}
    counters = {"chapter": 0, "tables": {}, "figures": {}}
    toc_found = False
    all_pars = list(doc.paragraphs)
    for idx, p in enumerate(all_pars):
        text = p.text.strip()
        el = p._p
        instr = " ".join(t.text or "" for t in el.iter(qn("w:instrText")))
        if "TOC" in instr:
            toc_found = True
        has_obj = bool(el.xpath(".//w:drawing | .//w:pict | .//w:fldChar | .//w:br | .//w:sectPr"))
        if not text and not has_obj:
            empty_run += 1
            if empty_run == 1:
                F.add("warn", "empty-paragraph", "paragraph %d is empty (use spacing, not blank lines)" % idx)
        else:
            empty_run = 0
        sname = p.style.name
        if sname.startswith("Heading "):
            try:
                lvl = int(sname.split()[1])
            except ValueError:
                lvl = None
            if lvl:
                if not text:
                    F.add("error", "empty-heading", "paragraph %d: empty %s" % (idx, sname))
                if prev_level and lvl > prev_level + 1:
                    F.add("warn", "heading-skip", "paragraph %d: %s follows Heading %d" % (idx, sname, prev_level))
                prev_level = lvl
                if lvl == 1:
                    m = re.match(r"^BAB\s+([IVXLC]+)", text.replace("\n", " "))
                    if m:
                        counters["chapter"] += 1
                        if m.group(1) != roman(counters["chapter"]):
                            F.add("error", "heading-number", "chapter %s should be %s"
                                  % (m.group(1), roman(counters["chapter"])))
        pstyle_size = eff_size(doc, p.style)
        for r in p.runs:
            rpr = r._r.rPr
            if rpr is None:
                continue
            rf = rpr.find(qn("w:rFonts"))
            if rf is not None and rf.get(qn("w:ascii")) and rf.get(qn("w:ascii")) != fname \
                    and rf.get(qn("w:ascii")) not in rules["font"].get("allowed_other", []) \
                    and not rf.get(qn("w:ascii")).lower().startswith(PRESERVE_FONTS):
                overrides["font"].append((idx, rf.get(qn("w:ascii"))))
            if r.font.size is not None and pstyle_size is not None and abs(r.font.size.pt - pstyle_size) > 0.01:
                overrides["size"].append((idx, "%.1fpt" % r.font.size.pt))
        ppr = el.pPr
        if ppr is not None and sname in ("Normal",) :
            sp = ppr.find(qn("w:spacing"))
            if sp is not None and sp.get(qn("w:line")) is not None:
                overrides["line"].append((idx, sp.get(qn("w:line"))))
            if ppr.find(qn("w:jc")) is not None:
                overrides["align"].append((idx, ppr.find(qn("w:jc")).get(qn("w:val"))))
            ind = ppr.find(qn("w:ind"))
            if ind is not None and (ind.get(qn("w:firstLine")) is not None or ind.get(qn("w:left")) is not None):
                overrides["indent"].append((idx, "manual indent"))
        m = re.match(r"^(%s|%s)\s+(\d+)(?:\.(\d+))?" % (re.escape(cap["table_label"]), re.escape(cap["figure_label"])), text) \
            if sname == "Caption" else None
        if m:
            kind = "tables" if m.group(1) == cap["table_label"] else "figures"
            chap = m.group(2) if m.group(3) else "0"
            n = int(m.group(3) or m.group(2))
            last = counters[kind].get(chap, 0)
            if n != last + 1:
                F.add("error", "caption-number", "caption '%s' follows number %s" % (text[:40], last))
            counters[kind][chap] = n
    labels = {"font": "direct font name", "size": "direct font size",
              "line": "direct line spacing", "align": "direct alignment on body text",
              "indent": "manual indent on body text"}
    for k, items in overrides.items():
        if items:
            ex = ", ".join("p%d=%s" % (i, v) for i, v in items[:3])
            F.add("warn", "direct-format", "%d paragraph(s) with %s (e.g. %s). Fix with the format command"
                  % (len(items), labels[k], ex))

    for sev, code, i, msg in numbering_report(doc)[1]:
        F.add(sev, code, "p%d: %s" % (i, msg))
    if rules["toc"]["required"] and not toc_found:
        F.add("warn", "toc", "no table of contents field found")
    for ti, t in enumerate(doc.tables, 1):
        trs = t._tbl.tr_lst
        if trs and trs[0].trPr is None or (trs and trs[0].trPr is not None and trs[0].trPr.find(qn("w:tblHeader")) is None):
            F.add("warn", "table-header", "table %d: first row is not marked as a repeating header" % ti)
    for pic in doc.element.body.iter("{%s}docPr" % NS["wp"]):
        if not (pic.get("descr") or "").strip():
            F.add("warn", "alt-text", "picture '%s' has no alt text" % pic.get("name"))
    if not (doc.core_properties.title or "").strip():
        F.add("warn", "metadata", "document title property is empty (set metadata.title in rules.json)")


# ---------------------------------------------------------------------------
# Formatting an existing document
# ---------------------------------------------------------------------------

PRESERVE_FONTS = ("symbol", "wingdings", "webdings", "cambria math", "mt extra")
MATH_NS = "http://schemas.openxmlformats.org/officeDocument/2006/math"


def strip_direct(doc, strip_paragraphs, keep_fonts=()):
    n = 0
    keep = tuple(f.lower() for f in keep_fonts)
    for part_el in [doc.element.body]:
        for rpr in part_el.iter(qn("w:rPr")):
            if rpr.getparent().tag == qn("w:pPr"):
                continue  # paragraph-mark properties
            if any(a.tag.startswith("{%s}" % MATH_NS) for a in rpr.iterancestors()):
                continue  # equations keep their own font and size
            rf = rpr.find(qn("w:rFonts"))
            fname = ((rf.get(qn("w:ascii")) or "") if rf is not None else "").lower()
            if fname.startswith(PRESERVE_FONTS) or fname in keep:
                continue  # symbol fonts and fonts the rules allow stay
            for tag in ("w:rFonts", "w:sz", "w:szCs"):
                for el in rpr.findall(qn(tag)):
                    rpr.remove(el)
                    n += 1
    if strip_paragraphs:
        for ppr in doc.element.body.iter(qn("w:pPr")):
            style = ppr.find(qn("w:pStyle"))
            if style is not None and style.get(qn("w:val")) not in ("Normal", "BodyText"):
                continue
            sp = ppr.find(qn("w:spacing"))
            if sp is not None:
                for a in ("line", "lineRule"):
                    if sp.get(qn("w:" + a)) is not None:
                        del sp.attrib[qn("w:" + a)]
                        n += 1
            ind = ppr.find(qn("w:ind"))
            if ind is not None:
                for a in ("firstLine", "firstLineChars"):
                    if ind.get(qn("w:" + a)) is not None:
                        del ind.attrib[qn("w:" + a)]
                        n += 1
    return n


def remove_empty_paragraphs(doc):
    """Delete body paragraphs that are blank and hold nothing (no break, field, picture,
    bookmark or section). Blank lines used as spacing are the usual cause of layout drift."""
    n = 0
    for p in list(doc.element.body.findall(qn("w:p"))):
        if "".join(t.text or "" for t in p.iter(qn("w:t"))).strip():
            continue
        if p.xpath(".//w:drawing | .//w:pict | .//w:object | .//w:fldChar | .//w:br | .//w:sectPr "
                   "| .//w:bookmarkStart | .//w:sym | .//w:tab | .//w:fldSimple | .//w:hyperlink"):
            continue
        p.getparent().remove(p)
        n += 1
    return n


def ensure_page_numbers(doc):
    """Give a section a centered PAGE field when neither it nor a section before it has one."""
    n = 0
    seen = False
    for i, sec in enumerate(doc.sections):
        if sec.footer.is_linked_to_previous and i > 0:
            continue
        has = any("PAGE" in (t.text or "") for t in sec.footer._element.iter(qn("w:instrText"))) \
            or bool(list(sec.footer._element.iter(qn("w:fldSimple"))))
        if has:
            seen = True
            continue
        sec.footer.is_linked_to_previous = False
        par = sec.footer.paragraphs[0]
        par.style = doc.styles["Footer"]
        add_field(par, "PAGE", "1")
        n += 1
    return n


# ---------------------------------------------------------------------------
# Editing an existing document
# ---------------------------------------------------------------------------

class OpError(Exception):
    pass


def body_paragraphs(doc):
    return list(doc.paragraphs)


def locate(doc, target):
    pars = body_paragraphs(doc)
    if "index" in target:
        i = int(target["index"])
        if not 0 <= i < len(pars):
            raise OpError("paragraph index %d out of range 0..%d" % (i, len(pars) - 1))
        exp = target.get("expect")
        if exp is None or not pars[i].text.strip().startswith(exp):
            raise OpError("index %d needs an 'expect' prefix matching its text (found %r)"
                          % (i, pars[i].text[:50]))
        return pars[i]
    key = "heading" if "heading" in target else "text"
    if key not in target:
        raise OpError("target needs index+expect, heading or text")
    want = target[key].strip()
    hits = [p for p in pars if p.text.strip().startswith(want)
            and (key == "text" or p.style.name.startswith("Heading"))]
    if len(hits) != 1:
        raise OpError("%s %r matches %d paragraphs, need exactly 1" % (key, want, len(hits)))
    return hits[0]


def is_plain_run(r):
    return all(_local(c) in ("rPr", "t", "tab", "br") for c in r._r)


def guard_removable(p, force=False):
    el = p._p
    if el.xpath("./w:pPr/w:sectPr"):
        raise OpError("paragraph %r holds a section break; refusing" % p.text[:40])
    if not force and el.xpath(".//w:fldChar | .//w:drawing | .//w:pict | .//w:object"):
        raise OpError("paragraph %r holds a field, picture or object; refusing "
                      "(add \"force\": true to override)" % p.text[:40])


def replace_text(doc, op, log):
    find, repl = op["find"], op.get("replace", "")
    if not find:
        raise OpError("replace_text needs a non-empty find")
    total = 0
    for p in body_paragraphs(doc) + [q for t in doc.tables for row in t.rows for c in row.cells for q in c.paragraphs]:
        while True:
            runs = p.runs
            joined = "".join(r.text if is_plain_run(r) else "\x00" for r in runs)
            pos = joined.find(find)
            if pos < 0:
                break
            end = pos + len(find)
            acc, first = 0, True
            for r in runs:
                t = r.text if is_plain_run(r) else "\x00"
                a, b = acc, acc + len(t)
                acc = b
                if b <= pos or a >= end:
                    continue
                lo, hi = max(pos, a) - a, min(end, b) - a
                r.text = t[:lo] + (repl if first else "") + t[hi:]
                first = False
            total += 1
            if repl and find in repl:
                break
    exp = op.get("expect", 1)
    if total == 0:
        raise OpError("replace_text: %r not found" % find)
    if not op.get("all") and total != exp:
        raise OpError("replace_text: %r found %d times, expected %d (set \"expect\" or \"all\": true)"
                      % (find, total, exp))
    log.append("replace_text %r -> %r (%d)" % (find, repl, total))


def new_par_after(doc, anchor, text, style, before=False):
    if style not in [s.name for s in doc.styles]:
        raise OpError("style %r does not exist in the document" % style)
    par = doc.add_paragraph(style=style)
    add_inline(par, text)
    (anchor._p.addprevious if before else anchor._p.addnext)(par._p)
    return par


def apply_ops(doc, ops, log):
    for n, op in enumerate(ops, 1):
        kind = op.get("op")
        try:
            if kind == "replace_text":
                replace_text(doc, op, log)
            elif kind in ("insert_after", "insert_before"):
                anchor = locate(doc, op["target"])
                new_par_after(doc, anchor, op["text"], op.get("style", "Normal"),
                              before=(kind == "insert_before"))
                log.append("%s %r" % (kind, op["text"][:40]))
            elif kind == "modify_paragraph":
                p = locate(doc, op["target"])
                guard_removable(p)
                if not all(is_plain_run(r) for r in p.runs) or p._p.xpath("./w:hyperlink"):
                    raise OpError("paragraph has hyperlinks or complex runs; use replace_text")
                first = p.runs[0] if p.runs else None
                base_rpr = copy.deepcopy(first._r.rPr) if first is not None and first._r.rPr is not None else None
                for r in list(p.runs):
                    r._r.getparent().remove(r._r)
                add_inline(p, op["text"])
                if base_rpr is not None:
                    for r in p.runs:
                        if r._r.rPr is None:
                            r._r.insert(0, copy.deepcopy(base_rpr))
                log.append("modify_paragraph -> %r" % op["text"][:40])
            elif kind == "insert_toc":
                for need in ("Front Heading", "toc 1"):
                    if need not in [s.name for s in doc.styles]:
                        raise OpError("style %r is missing: run the format command first" % need)
                if doc.element.body.xpath(".//w:instrText[contains(., 'TOC')]"):
                    raise OpError("the document already has a table of contents")
                anchor = locate(doc, op["target"])
                head = new_par_after(doc, anchor, op.get("title", "DAFTAR ISI"), "Front Heading",
                                     before=op.get("position", "before") == "before")
                tp = doc.add_paragraph(style="toc 1")
                add_field(tp, 'TOC \\o "1-%d" \\h \\z \\u' % int(op.get("levels", 3)),
                          "Klik kanan lalu pilih Update Field untuk membuat daftar isi.")
                head._p.addnext(tp._p)
                set_update_fields(doc)
                log.append("insert_toc")
            elif kind == "set_style":
                p = locate(doc, op["target"])
                if op["style"] not in [s.name for s in doc.styles]:
                    raise OpError("style %r does not exist in the document" % op["style"])
                p.style = doc.styles[op["style"]]
                log.append("set_style %r -> %s" % (p.text[:30], op["style"]))
            elif kind == "delete_paragraph":
                p = locate(doc, op["target"])
                guard_removable(p, op.get("force", False))
                txt = p.text[:40]
                p._p.getparent().remove(p._p)
                log.append("delete_paragraph %r" % txt)
            elif kind == "delete_section":
                head = locate(doc, {"heading": op["heading"]})
                lvl = int(head.style.name.split()[1])
                els = [head._p]
                nxt = head._p.getnext()
                while nxt is not None and _local(nxt) != "sectPr":
                    if _local(nxt) == "p":
                        st = nxt.xpath("./w:pPr/w:pStyle/@w:val")
                        if st and re.match(r"Heading(\d)", st[0]) and int(st[0][7:]) <= lvl:
                            break
                    els.append(nxt)
                    nxt = nxt.getnext()
                from docx.text.paragraph import Paragraph
                for e in els:
                    if _local(e) == "p":
                        guard_removable(Paragraph(e, head._parent), op.get("force", False))
                for e in els:
                    e.getparent().remove(e)
                log.append("delete_section %r (%d blocks)" % (op["heading"][:40], len(els)))
            else:
                raise OpError("unknown op %r" % kind)
        except (OpError, KeyError) as e:
            raise OpError("op %d (%s): %s" % (n, kind, e))


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------

def sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        h.update(fh.read())
    return h.hexdigest()


def report(F, as_json, fail_on, label):
    if as_json:
        print(json.dumps({"file": label, "findings": F.items}, indent=2))
    else:
        for f in F.items:
            print("%-5s %-16s %s" % (f["severity"].upper(), f["code"], f["message"]))
        print("%s: %d error(s), %d warning(s)" % (label, len(F.errors()), len(F.warns())))
    bad = F.errors() or (F.warns() if fail_on == "warn" else [])
    return 1 if bad else 0


def save_checked(doc, out, rules):
    """Save to out, run integrity, delete the file when it is not Word-safe."""
    tmp = out + ".tmp"
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    doc.save(tmp)
    F = Findings()
    integrity(tmp, F)
    if F.errors():
        os.remove(tmp)
        for f in F.errors():
            print("ERROR %-14s %s" % (f["code"], f["message"]), file=sys.stderr)
        raise SystemExit("refusing to write %s: it would not be a safe Word file" % out)
    os.replace(tmp, out)
    return out


def cmd_build(a):
    rules = load_rules(a.rules)
    base = os.path.dirname(os.path.abspath(a.content))
    b = Builder(rules, base)
    try:
        doc = b.build(a.content)
    except BuildError as e:
        print("build failed: %s" % e, file=sys.stderr)
        return 2
    save_checked(doc, a.out, rules)
    for w in b.warnings:
        print("WARN  %s" % w)
    F = Findings()
    integrity(a.out, F)
    compliance(a.out, rules, F)
    print("built %s" % a.out)
    return report(F, False, a.fail_on, a.out)


def cmd_check(a):
    rules = load_rules(a.rules)
    F = Findings()
    integrity(a.file, F)
    if not F.errors():
        try:
            compliance(a.file, rules, F)
        except Exception as e:  # noqa
            F.add("error", "check", "rule check crashed: %s" % e)
    return report(F, a.json, a.fail_on, a.file)


def cmd_format(a):
    if os.path.abspath(a.file) == os.path.abspath(a.out):
        print("--out must differ from the input", file=sys.stderr)
        return 2
    rules = load_rules(a.rules)
    before = sha(a.file)
    doc = Document(a.file)
    apply_rules(doc, rules)
    n = strip_direct(doc, a.strip_paragraphs, rules['font'].get('allowed_other', []))
    nlog = numbering_typed(doc, rules) if a.numbering == "typed" else []
    for line in nlog:
        print("numbering  " + line)
    pn = ensure_page_numbers(doc)
    ne = remove_empty_paragraphs(doc) if a.remove_empty else 0
    save_checked(doc, a.out, rules)
    assert sha(a.file) == before, "input changed"
    print("formatted %s (%d direct overrides removed, %d page-number footer(s) added, %d empty paragraph(s) removed)"
          % (a.out, n, pn, ne))
    F = Findings()
    integrity(a.out, F)
    compliance(a.out, rules, F)
    return report(F, False, a.fail_on, a.out)


def cmd_apply(a):
    if os.path.abspath(a.file) == os.path.abspath(a.out):
        print("--out must differ from the input", file=sys.stderr)
        return 2
    rules = load_rules(a.rules)
    with open(a.ops, encoding="utf-8") as fh:
        ops = json.load(fh)
    before = sha(a.file)
    doc = Document(a.file)
    log = []
    try:
        apply_ops(doc, ops, log)
    except OpError as e:
        print("no file written. %s" % e, file=sys.stderr)
        return 2
    save_checked(doc, a.out, rules)
    assert sha(a.file) == before, "input changed"
    for line in log:
        print("done  " + line)
    F = Findings()
    integrity(a.out, F)
    compliance(a.out, rules, F)
    return report(F, False, a.fail_on, a.out)


def cmd_outline(a):
    doc = Document(a.file)
    for i, p in enumerate(doc.paragraphs):
        if a.all or p.style.name.startswith(("Heading", "Title", "Front Heading", "Caption")):
            print("%4d  %-14s %s" % (i, p.style.name, p.text.replace("\n", " ")[:90]))
    print("\n%d paragraphs, %d tables, %d sections" % (len(doc.paragraphs), len(doc.tables), len(doc.sections)))
    return 0


def cmd_extract(a):
    ext = a.file.lower().rsplit(".", 1)[-1]
    if ext == "docx":
        doc = Document(a.file)
        body = doc.element.body
        from docx.table import Table
        from docx.text.paragraph import Paragraph
        for el in body.iterchildren():
            if _local(el) == "p":
                p = Paragraph(el, doc)
                if p.text.strip():
                    tag = p.style.name if p.style.name.startswith("Heading") else ""
                    print(("[%s] " % tag if tag else "") + p.text)
            elif _local(el) == "tbl":
                for row in Table(el, doc).rows:
                    print(" | ".join(c.text.strip().replace("\n", " ") for c in row.cells))
    elif ext == "pdf":
        try:
            from pypdf import PdfReader
        except ImportError:
            print("pypdf is not installed: run .venv/bin/pip install pypdf", file=sys.stderr)
            return 2
        for i, page in enumerate(PdfReader(a.file).pages, 1):
            print("--- page %d ---" % i)
            print(page.extract_text() or "(no text layer on this page: scanned image, ask the user to retype the rules)")
    elif ext in ("md", "txt"):
        with open(a.file, encoding="utf-8", errors="replace") as fh:
            sys.stdout.write(fh.read())
    else:
        print("unsupported type .%s" % ext, file=sys.stderr)
        return 2
    return 0


CITE_AY = re.compile(r"([A-Z][\w'\-]+)(?:\s+(?:dan|and|&|et al\.?)(?:\s+[A-Z][\w'\-]+)?)?,?\s+\(?((?:19|20)\d{2})[a-z]?\)?")
CITE_NUM = re.compile(r"\[(\d+(?:\s*[,\u2013\-]\s*\d+)*)\]")
CLAIM = re.compile(r"\d+[.,]?\d*\s*(?:%|persen|percent|juta|miliar|million|billion|ribu)|"
                   r"\b(?:menurut|according to|studies show|penelitian menunjukkan|research shows)\b", re.I)


def gap_scan(path, rules):
    st = rules["structure"]
    doc = Document(path)
    pars = list(doc.paragraphs)
    gaps = []

    def add(kind, sev, where, msg):
        gaps.append({"kind": kind, "severity": sev, "where": where, "message": msg})

    heads = []
    for i, p in enumerate(pars):
        m = re.match(r"Heading (\d)", p.style.name)
        if m and p.text.strip():
            heads.append((i, int(m.group(1)), p.text.replace("\n", " ").strip()))
    titles = " | ".join(h[2].lower() for h in heads)
    for pat in st["required_sections"]:
        if not re.search(pat, titles):
            add("missing-section", "high", "document", "no heading matches '%s'" % pat)

    bib_re = re.compile(st["bibliography_heading"], re.I)
    bib_start = next((h[0] for h in heads if h[1] == 1 and bib_re.search(h[2])), None)
    bib_end = len(pars)
    if bib_start is not None:
        nxt = [h[0] for h in heads if h[0] > bib_start and h[1] == 1]
        bib_end = nxt[0] if nxt else len(pars)

    # thin or empty sections
    for n, (i, lvl, title) in enumerate(heads):
        if bib_start is not None and i >= bib_start and i < bib_end:
            continue
        stop = next((j for j, l2, _t in heads[n + 1:] if l2 <= lvl), len(pars))
        words = sum(len(p.text.split()) for p in pars[i + 1:stop] if not p.style.name.startswith(("Heading", "Caption")))
        child = any(l2 > lvl for j, l2, _t in heads[n + 1:] if j < stop)
        if words < st["min_words_per_section"] and not child and lvl >= 2:
            add("thin-section", "medium", "p%d '%s'" % (i, title[:50]), "only %d words" % words)

    # citations against bibliography
    body_text = [(i, p.text) for i, p in enumerate(pars) if not (bib_start is not None and bib_start <= i < bib_end)
                 and not p.style.name.startswith(("Heading", "Caption", "toc"))]
    bib_entries = [(i, pars[i].text.strip()) for i in range(bib_start + 1, bib_end) if pars[i].text.strip()] \
        if bib_start is not None else []
    if bib_start is None:
        add("no-bibliography", "high", "document", "no bibliography heading found")
    bib_keys = set()
    for _i, t in bib_entries:
        m = re.match(r"\s*(?:\[\d+\]\s*)?([A-Z][\w'\-]+)[^\d]{0,160}?\(?((?:19|20)\d{2})", t)
        if m:
            bib_keys.add((m.group(1).lower(), m.group(2)))
        elif t:
            add("bibliography-entry", "low", "bibliography", "cannot read author and year in: %s" % t[:60])
    cited = {}
    for i, t in body_text:
        for m in CITE_AY.finditer(t):
            cited.setdefault((m.group(1).lower(), m.group(2)), []).append(i)
    for key, where in sorted(cited.items()):
        if bib_keys and key not in bib_keys and not any(k[0] == key[0] and k[1][:4] == key[1] for k in bib_keys):
            add("cited-not-listed", "high", "p%d" % where[0], "%s (%s) is cited but not in the bibliography" % (key[0].title(), key[1]))
    for key in sorted(bib_keys):
        if cited and key not in cited:
            add("listed-not-cited", "medium", "bibliography", "%s (%s) is listed but never cited" % (key[0].title(), key[1]))
    nums = set()
    for _i, t in body_text:
        for m in CITE_NUM.finditer(t):
            for part in re.split(r"\s*,\s*", m.group(1)):
                if re.fullmatch(r"\d+", part):
                    nums.add(int(part))
    if nums and max(nums) > len(bib_entries):
        add("cited-not-listed", "high", "bibliography", "citation [%d] but only %d entries" % (max(nums), len(bib_entries)))

    # claims without a nearby citation, markers, source age
    for i, t in body_text:
        for sent in re.split(r"(?<=[.!?])\s+", t):
            if CLAIM.search(sent) and not CITE_AY.search(sent) and not CITE_NUM.search(sent) and len(sent) > 30:
                add("uncited-claim", "medium", "p%d" % i, sent.strip()[:110])
        if re.search(r"\[TODO|TODO:|XXX|lorem ipsum|\?\?\?", t, re.I):
            add("placeholder", "high", "p%d" % i, t.strip()[:100])
    import datetime
    year = datetime.date.today().year
    old = sorted(k for k in bib_keys if year - int(k[1]) > st["max_source_age_years"])
    if bib_keys and len(old) * 2 > len(bib_keys):
        add("old-sources", "medium", "bibliography", "%d of %d entries are older than %d years"
            % (len(old), len(bib_keys), st["max_source_age_years"]))
    # tables and figures that the text never mentions
    caps = [(i, p.text) for i, p in enumerate(pars) if p.style.name == "Caption"]
    full = " ".join(t for _i, t in body_text)
    for i, c in caps:
        m = re.match(r"(\S+)\s+([\d.]+)", c.strip())
        if m and not re.search(re.escape(m.group(1)) + r"\s+" + re.escape(m.group(2)), full):
            add("unreferenced-caption", "low", "p%d" % i, "%s %s is never mentioned in the text" % (m.group(1), m.group(2)))
    return gaps


def cmd_gaps(a):
    rules = load_rules(a.rules)
    gaps = gap_scan(a.file, rules)
    if a.json:
        print(json.dumps(gaps, indent=2, ensure_ascii=False))
    else:
        order = {"high": 0, "medium": 1, "low": 2}
        for g in sorted(gaps, key=lambda g: (order[g["severity"]], g["kind"])):
            print("%-6s %-20s %-28s %s" % (g["severity"].upper(), g["kind"], g["where"], g["message"]))
        print("%s: %d gap(s) (%d high)" % (a.file, len(gaps), sum(1 for g in gaps if g["severity"] == "high")))
    return 0


def doc_texts(path):
    d = Document(path)
    out = [p.text.replace("\n", " ").strip() for p in d.paragraphs if p.text.strip()]
    for ti, t in enumerate(d.tables, 1):
        for row in t.rows:
            out.append("[table %d] " % ti + " | ".join(c.text.strip() for c in row.cells))
    return out


def cmd_compare(a):
    import difflib
    old, new = doc_texts(a.old), doc_texts(a.new)
    diff = [l for l in difflib.unified_diff(old, new, "old", "new", n=0, lineterm="")
            if not l.startswith(("---", "+++", "@@"))]
    for l in diff:
        print(l[:200])
    print("%d paragraph/rows removed, %d added" % (
        sum(1 for l in diff if l.startswith("-")), sum(1 for l in diff if l.startswith("+"))))
    return 0 if not diff else (3 if a.fail_on_diff else 0)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)

    def common(p):
        p.add_argument("--rules", default="thesis/rules.json")
        p.add_argument("--fail-on", choices=("error", "warn"), default="error")

    p = sub.add_parser("build")
    common(p)
    p.add_argument("--content", default="thesis/content")
    p.add_argument("--out", default="thesis/out/thesis.docx")
    p.set_defaults(fn=cmd_build)
    p = sub.add_parser("check")
    common(p)
    p.add_argument("file")
    p.add_argument("--json", action="store_true")
    p.set_defaults(fn=cmd_check)
    p = sub.add_parser("format")
    common(p)
    p.add_argument("file")
    p.add_argument("--out", required=True)
    p.add_argument("--strip-paragraphs", action="store_true")
    p.add_argument("--remove-empty", action="store_true")
    p.add_argument("--numbering", choices=("keep", "typed"), default="keep",
                   help="typed: remove Word list numbering from headings and renumber the typed numbers")
    p.set_defaults(fn=cmd_format)
    p = sub.add_parser("apply")
    common(p)
    p.add_argument("file")
    p.add_argument("--ops", required=True)
    p.add_argument("--out", required=True)
    p.set_defaults(fn=cmd_apply)
    p = sub.add_parser("outline")
    p.add_argument("file")
    p.add_argument("--all", action="store_true")
    p.set_defaults(fn=cmd_outline)
    p = sub.add_parser("numbering")
    p.add_argument("file")
    p.set_defaults(fn=cmd_numbering)
    p = sub.add_parser("gaps")
    p.add_argument("file")
    p.add_argument("--rules", default="thesis/rules.json")
    p.add_argument("--json", action="store_true")
    p.set_defaults(fn=cmd_gaps)
    p = sub.add_parser("compare")
    p.add_argument("old")
    p.add_argument("new")
    p.add_argument("--fail-on-diff", action="store_true")
    p.set_defaults(fn=cmd_compare)
    p = sub.add_parser("extract")
    p.add_argument("file")
    p.set_defaults(fn=cmd_extract)
    a = ap.parse_args(argv)
    return a.fn(a)


if __name__ == "__main__":
    sys.exit(main())
