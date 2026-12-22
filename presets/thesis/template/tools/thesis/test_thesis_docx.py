"""Run: .venv/bin/python -m unittest discover -s tools/thesis -v"""
import hashlib
import json
import os
import re
import shutil
import struct
import sys
import tempfile
import unittest
import zipfile
import zlib

sys.path.insert(0, os.path.dirname(__file__))
import thesis_docx as T  # noqa: E402
from docx import Document  # noqa: E402
from docx.shared import Pt  # noqa: E402

CONTENT = {
    "00-front-cover.md": "-> **JUDUL** <-\n\n-> Budi <-\n",
    "01-front-abstract.md": "# ABSTRAK {-}\n\nIni abstrak dengan **tebal** dan *miring*.\n",
    "02-front-toc.md": '<!-- toc "DAFTAR ISI" -->\n',
    "10-ch1.md": (
        "# PENDAHULUAN\n\n## Latar Belakang\n\nIsi paragraf pertama tentang masalah.\n\n"
        "### Rumusan\n\n- satu\n- dua\n\n1. a\n2. b\n\nTable: Hasil\n| N | V |\n|---|---|\n| A | 1 |\n\n"
        "Setelah tabel.\n\n![Gambar uji](img/a.png)\n\n> kutipan\n\n"
        "# METODE\n\n## Desain\n\nIsi desain.\n\nTable: Kedua\n| X | Y |\n|---|---|\n| 1 | 2 |\n"),
    "90-back-ref.md": "# DAFTAR PUSTAKA {-}\n\n@ref Santoso, B. (2020). *Buku*. Jakarta.\n",
}


def write_png(path):
    w, h = 40, 20
    raw = b"".join(b"\x00" + bytes([200, 50, 50]) * w for _ in range(h))

    def ch(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    with open(path, "wb") as fh:
        fh.write(b"\x89PNG\r\n\x1a\n" + ch(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
                 + ch(b"IDAT", zlib.compress(raw)) + ch(b"IEND", b""))


def sha(p):
    return hashlib.sha256(open(p, "rb").read()).hexdigest()


def findings(path, rules=None):
    F = T.Findings()
    T.integrity(path, F)
    if not F.errors():
        T.compliance(path, rules or T.load_rules(None), F)
    return F


def codes(F, sev=None):
    return {f["code"] for f in F.items if sev is None or f["severity"] == sev}


def rewrite_zip(src, dst, part, fn):
    with zipfile.ZipFile(src) as zin, zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            data = zin.read(item.filename)
            if item.filename == part:
                data = fn(data.decode("utf-8")).encode("utf-8")
            zout.writestr(item, data)


class Base(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp()
        cdir = os.path.join(cls.tmp, "thesis", "content")
        os.makedirs(cdir)
        os.makedirs(os.path.join(cls.tmp, "thesis", "img"))
        write_png(os.path.join(cls.tmp, "thesis", "img", "a.png"))
        for k, v in CONTENT.items():
            with open(os.path.join(cdir, k), "w", encoding="utf-8") as fh:
                fh.write(v)
        cls.rules = T.load_rules(None)
        cls.rules["metadata"]["title"] = "Judul"
        cls.out = os.path.join(cls.tmp, "built.docx")
        b = T.Builder(cls.rules, os.path.join(cls.tmp, "thesis"))
        T.save_checked(b.build(cdir), cls.out, cls.rules)

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp)


class BuildTests(Base):
    def test_built_file_has_no_findings(self):
        F = findings(self.out, self.rules)
        self.assertEqual([], F.items)

    def test_structure(self):
        d = Document(self.out)
        heads = [p.text.replace("\n", " ") for p in d.paragraphs if p.style.name.startswith("Heading")]
        self.assertEqual(["ABSTRAK", "BAB I PENDAHULUAN", "1.1 Latar Belakang", "1.1.1 Rumusan",
                          "BAB II METODE", "2.1 Desain", "DAFTAR PUSTAKA"], heads)
        caps = [p.text for p in d.paragraphs if p.style.name == "Caption"]
        self.assertEqual(["Tabel 1.1 Hasil", "Gambar 1.1 Gambar uji", "Tabel 2.1 Kedua"], caps)
        self.assertEqual(2, len(d.sections))
        self.assertEqual(2, len(d.tables))

    def test_numbered_lists_restart_and_bullets_are_real_lists(self):
        d = Document(self.out)
        nums = [p._p.pPr.numPr.numId.val for p in d.paragraphs if p.style.name == "Thesis List"]
        self.assertEqual(4, len(nums))
        self.assertEqual(nums[0], nums[1])
        self.assertEqual(nums[2], nums[3])
        self.assertNotEqual(nums[1], nums[2])

    def test_page_setup_and_numbering(self):
        d = Document(self.out)
        s = d.sections[0]
        self.assertAlmostEqual(4.0, s.left_margin.cm, 2)
        self.assertAlmostEqual(3.0, s.top_margin.cm, 2)
        self.assertAlmostEqual(21.0, s.page_width.cm, 2)
        xml = zipfile.ZipFile(self.out).read("word/document.xml").decode()
        self.assertIn('w:fmt="lowerRoman"', xml)
        self.assertIn('w:fmt="decimal"', xml)

    def test_no_theme_fonts_left_in_managed_styles(self):
        st = zipfile.ZipFile(self.out).read("word/styles.xml").decode()
        for name in ("Normal", "Heading1", "Caption"):
            m = re.search(r'<w:style [^>]*w:styleId="%s".*?</w:style>' % name, st, re.S)
            self.assertIsNotNone(m, name)
            self.assertNotIn("Theme", m.group(0), name)

    def test_fields_update_on_open(self):
        xml = zipfile.ZipFile(self.out).read("word/settings.xml").decode()
        self.assertIn("updateFields", xml)

    def test_image_has_alt_text(self):
        xml = zipfile.ZipFile(self.out).read("word/document.xml").decode()
        self.assertIn('descr="Gambar uji"', xml)

    def test_missing_image_fails_build(self):
        b = T.Builder(self.rules, self.tmp)
        with self.assertRaises(T.BuildError):
            b.add_markdown("![x](nope.png)\n", "x")


class IntegrityTests(Base):
    def mutate(self, part, fn):
        dst = os.path.join(self.tmp, "mut.docx")
        rewrite_zip(self.out, dst, part, fn)
        return dst

    def test_garbage_file(self):
        p = os.path.join(self.tmp, "x.docx")
        open(p, "wb").write(b"not a zip")
        self.assertIn("zip", codes(findings(p)))

    def test_malformed_xml(self):
        p = self.mutate("word/document.xml", lambda x: x.replace("</w:body>", ""))
        self.assertIn("xml", codes(findings(p)))

    def test_undefined_style(self):
        p = self.mutate("word/document.xml", lambda x: x.replace('w:val="Caption"', 'w:val="NoSuch"', 1))
        self.assertIn("style", codes(findings(p)))

    def test_out_of_order_ppr(self):
        def swap(x):
            return re.sub(r'(<w:pPr>)(<w:pStyle w:val="Normal"/>)?', r'\1<w:jc w:val="left"/>\2', x, count=1) \
                if '<w:pStyle w:val="Normal"/>' in x else x.replace(
                    '<w:pPr><w:pStyle w:val="Heading1"/>', '<w:pPr><w:jc w:val="left"/><w:pStyle w:val="Heading1"/>', 1)
        p = self.mutate("word/document.xml", swap)
        self.assertIn("order", codes(findings(p)))

    def test_duplicate_drawing_ids(self):
        d = Document(self.out)
        # add the same picture twice through python-docx, then force identical ids
        d.add_picture(os.path.join(self.tmp, "thesis", "img", "a.png"))
        d.add_picture(os.path.join(self.tmp, "thesis", "img", "a.png"))
        p = os.path.join(self.tmp, "dup.docx")
        d.save(p)
        p2 = os.path.join(self.tmp, "dup2.docx")
        rewrite_zip(p, p2, "word/document.xml", lambda x: re.sub(r'<wp:docPr id="\d+"', '<wp:docPr id="7"', x))
        self.assertIn("ids", codes(findings(p2)))

    def test_missing_relationship_target(self):
        p = self.mutate("word/_rels/document.xml.rels", lambda x: x.replace("media/image1.png", "media/gone.png"))
        self.assertIn("relationship", codes(findings(p)))

    def test_unclosed_field(self):
        p = self.mutate("word/document.xml", lambda x: x.replace('<w:fldChar w:fldCharType="end"/>', "", 1))
        self.assertIn("field", codes(findings(p)))

    def test_table_cell_without_paragraph(self):
        p = self.mutate("word/document.xml", lambda x: re.sub(r"(<w:tc>.*?)<w:p>.*?</w:p>(</w:tc>)", r"\1\2", x, count=1, flags=re.S))
        self.assertIn("table", codes(findings(p)))

    def test_sectpr_not_last(self):
        d = Document(self.out)
        body = d.element.body
        sect = body[-1]
        body.remove(sect)
        body.insert(0, sect)
        p = os.path.join(self.tmp, "sect.docx")
        d.save(p)
        self.assertIn("body", codes(findings(p)))


class ComplianceTests(Base):
    def test_wrong_margin_and_font_are_errors(self):
        d = Document(self.out)
        d.sections[0].left_margin = Pt(10)
        d.styles["Normal"].font.name = "Arial"
        d.styles["Normal"].font.size = Pt(11)
        p = os.path.join(self.tmp, "bad.docx")
        d.save(p)
        c = codes(findings(p, self.rules), "error")
        self.assertTrue({"margin", "style-font", "style-size"} <= c, c)

    def test_wrong_chapter_number_and_caption_gap(self):
        d = Document(self.out)
        for par in d.paragraphs:
            if par.text.startswith("Tabel 2.1"):
                par.runs[0].text = "Tabel 2.4 "
        p = os.path.join(self.tmp, "cap.docx")
        d.save(p)
        self.assertIn("caption-number", codes(findings(p, self.rules), "error"))

    def test_direct_formatting_warned(self):
        d = Document(self.out)
        for par in d.paragraphs:
            if par.style.name == "Normal" and par.text.startswith("Isi paragraf"):
                par.runs[0].font.name = "Comic Sans MS"
                par.runs[0].font.size = Pt(9)
        p = os.path.join(self.tmp, "direct.docx")
        d.save(p)
        self.assertIn("direct-format", codes(findings(p, self.rules), "warn"))


class FormatTests(Base):
    def messy(self):
        d = Document(self.out)
        d.styles["Normal"].font.name = "Arial"
        d.styles["Normal"].font.size = Pt(10)
        d.sections[0].left_margin = Pt(20)
        d.sections[1].left_margin = Pt(20)
        for par in d.paragraphs:
            for r in par.runs:
                r.font.name = "Comic Sans MS"
                r.font.size = Pt(9)
        p = os.path.join(self.tmp, "messy.docx")
        d.save(p)
        return p

    def test_format_fixes_and_leaves_input_alone(self):
        src = self.messy()
        before = sha(src)
        dst = os.path.join(self.tmp, "fixed.docx")
        rc = T.main(["format", src, "--out", dst, "--rules", os.path.join(self.tmp, "none.json")])
        self.assertEqual(before, sha(src))
        F = findings(dst)
        self.assertEqual([], F.errors(), F.errors())
        self.assertNotIn("direct-format", codes(F))
        self.assertEqual(0, rc)

    def test_format_refuses_in_place(self):
        src = self.messy()
        self.assertEqual(2, T.main(["format", src, "--out", src]))


class OpsTests(Base):
    def run_ops(self, ops):
        o = os.path.join(self.tmp, "ops.json")
        json.dump(ops, open(o, "w"))
        dst = os.path.join(self.tmp, "edited.docx")
        if os.path.exists(dst):
            os.remove(dst)
        before = sha(self.out)
        rc = T.main(["apply", self.out, "--ops", o, "--out", dst, "--rules", os.path.join(self.tmp, "none.json")])
        self.assertEqual(before, sha(self.out))
        return rc, dst

    def texts(self, p):
        return [x.text for x in Document(p).paragraphs]

    def test_replace_across_runs(self):
        rc, dst = self.run_ops([{"op": "replace_text", "find": "dengan tebal dan", "replace": "dgn B dan"}])
        self.assertEqual(0, rc)
        t = [x for x in self.texts(dst) if x.startswith("Ini abstrak")][0]
        self.assertEqual("Ini abstrak dgn B dan miring.", t)
        d = Document(dst)
        par = [x for x in d.paragraphs if x.text.startswith("Ini abstrak")][0]
        self.assertTrue(any(r.italic for r in par.runs))

    def test_insert_modify_delete_set_style(self):
        rc, dst = self.run_ops([
            {"op": "insert_after", "target": {"text": "Isi paragraf pertama"}, "text": "Paragraf **baru**."},
            {"op": "modify_paragraph", "target": {"text": "Isi desain"}, "text": "Desain diubah."},
            {"op": "delete_paragraph", "target": {"text": "Setelah tabel"}},
            {"op": "set_style", "target": {"text": "Desain diubah"}, "style": "Quote"},
        ])
        self.assertEqual(0, rc)
        t = self.texts(dst)
        self.assertEqual(t.index("Paragraf baru."), t.index([x for x in t if x.startswith("Isi paragraf pertama")][0]) + 1)
        self.assertNotIn("Setelah tabel.", t)
        self.assertIn("Desain diubah.", t)

    def test_delete_section(self):
        rc, dst = self.run_ops([{"op": "delete_section", "heading": "2.1 Desain"}])
        self.assertEqual(0, rc)
        d = Document(dst)
        self.assertNotIn("2.1 Desain", [p.text for p in d.paragraphs])
        self.assertEqual(1, len(d.tables))

    def test_refuses_to_delete_toc_or_picture(self):
        rc, dst = self.run_ops([{"op": "delete_paragraph", "target": {"text": "Klik kanan"}}])
        self.assertEqual(2, rc)
        self.assertFalse(os.path.exists(dst))

    def test_ambiguous_and_wrong_count_are_rejected_atomically(self):
        rc, dst = self.run_ops([
            {"op": "insert_after", "target": {"text": "Isi"}, "text": "x"}])
        self.assertEqual(2, rc)
        self.assertFalse(os.path.exists(dst))
        rc, dst = self.run_ops([
            {"op": "delete_paragraph", "target": {"text": "Setelah tabel"}},
            {"op": "replace_text", "find": "tidak ada teks ini", "replace": "x"}])
        self.assertEqual(2, rc)
        self.assertFalse(os.path.exists(dst))

    def test_index_needs_expect(self):
        rc, dst = self.run_ops([{"op": "delete_paragraph", "target": {"index": 3}}])
        self.assertEqual(2, rc)


def numbered_thesis(path):
    """A thesis numbered the way Word users do it, then half-fixed by hand: the chapter paragraphs lost their
    list numbering, the section numbers were typed in, but the Heading 2 style still carries the list.
    Word then shows "0.1 1.1 Latar Belakang". A bullet list shares the numbering part and must not change."""
    from lxml import etree
    d = Document()
    numbering = d.part.numbering_part.element
    W_ = T.W
    numbering.insert(0, etree.fromstring(
        '<w:abstractNum xmlns:w="%s" w:abstractNumId="90"><w:multiLevelType w:val="multilevel"/>'
        '<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%%1."/></w:lvl>'
        '<w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:pStyle w:val="Heading2"/><w:lvlText w:val="%%1.%%2"/></w:lvl>'
        '<w:lvl w:ilvl="2"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%%1.%%2.%%3"/></w:lvl>'
        '</w:abstractNum>' % W_))
    numbering.append(etree.fromstring('<w:num xmlns:w="%s" w:numId="90"><w:abstractNumId w:val="90"/></w:num>' % W_))
    h2 = d.styles["Heading 2"].element.get_or_add_pPr()
    T.insert_ordered(h2, etree.fromstring('<w:numPr xmlns:w="%s"><w:ilvl w:val="1"/><w:numId w:val="90"/></w:numPr>' % W_), "pPr")
    bullets = T.new_num(d, "bullet", T.load_rules(None))
    d.add_paragraph("KATA PENGANTAR", style="Heading 1")
    d.add_paragraph("Terima kasih.")
    d.add_paragraph("BAB I PENDAHULUAN", style="Heading 1")
    d.add_paragraph("1.1 Latar Belakang", style="Heading 2")
    d.add_paragraph("Isi.")
    b = d.add_paragraph("butir satu", style="List Paragraph")
    T.set_num(b, bullets)
    d.add_paragraph("1.3 Tujuan", style="Heading 2")          # typed out of sequence: should be 1.2
    d.add_paragraph("1.3.1 Tujuan Umum", style="Heading 3")
    p = d.add_paragraph("BAB III METODE", style="Heading 1")  # should be BAB II
    p = d.add_paragraph("Desain", style="Heading 2")           # no typed number at all
    p.paragraph_format.keep_with_next = True
    d.add_paragraph("DAFTAR PUSTAKA", style="Heading 1")
    d.save(path)
    return path


class NumberingTests(Base):
    def test_report_sees_what_word_shows(self):
        src = numbered_thesis(os.path.join(self.tmp, "num.docx"))
        rows, problems = T.numbering_report(Document(src))
        shown = {r["text"]: r["auto"] for r in rows}
        self.assertEqual("0.1", shown["1.1 Latar Belakang"])
        self.assertEqual("0.2", shown["1.3 Tujuan"])
        self.assertEqual("", shown["BAB I PENDAHULUAN"])
        codes_ = {(c, rows_i) for _s, c, rows_i, _m in problems}
        kinds = {c for _s, c, _i, _m in problems}
        self.assertTrue({"double-number", "zero-number", "typed-sequence"} <= kinds, kinds)
        F = findings(src)
        self.assertIn("double-number", codes(F, "error"))

    def test_typed_fix_removes_word_numbers_and_renumbers(self):
        src = numbered_thesis(os.path.join(self.tmp, "num2.docx"))
        before = sha(src)
        dst = os.path.join(self.tmp, "num2-fixed.docx")
        rc = T.main(["format", src, "--out", dst, "--numbering", "typed", "--rules", os.path.join(self.tmp, "none.json")])
        self.assertEqual(before, sha(src))
        d = Document(dst)
        heads = [p.text for p in d.paragraphs if T.heading_level(d, p)]
        self.assertEqual(["KATA PENGANTAR", "BAB I PENDAHULUAN", "1.1 Latar Belakang", "1.2 Tujuan", "1.2.1 Tujuan Umum",
                          "BAB II METODE", "2.1 Desain", "DAFTAR PUSTAKA"], heads)
        rows, problems = T.numbering_report(d)
        self.assertEqual([], [r for r in rows if r["auto"]])
        self.assertEqual([], [x for x in problems if x[0] == "error"])
        # the bullet list keeps its numbering, and Word gets no style link back to the heading list
        labels = [lab for _i, _n, _l, lab in T.list_labels(d)]
        self.assertEqual(1, len(labels))
        self.assertNotIn('w:val="Heading2"', zipfile.ZipFile(dst).read("word/numbering.xml").decode())
        self.assertEqual([], findings(dst).errors())
        self.assertEqual(0, rc)

    def test_typed_fix_leaves_body_text_styled_as_heading_alone(self):
        d = Document()
        d.add_paragraph("BAB I PENDAHULUAN", style="Heading 1")
        long = "Pada tahapan ini dilakukan pembuatan konsep dasar dan ide dari permainan yang akan dibuat oleh penulis dalam penelitian ini"
        d.add_paragraph(long, style="Heading 3")
        src = os.path.join(self.tmp, "long.docx")
        d.save(src)
        dst = os.path.join(self.tmp, "long-out.docx")
        T.main(["format", src, "--out", dst, "--numbering", "typed", "--rules", os.path.join(self.tmp, "none.json")])
        self.assertIn(long, [p.text for p in Document(dst).paragraphs])
        self.assertIn("body-as-heading", {c for _s, c, _i, _m in T.numbering_report(Document(src))[1]})

    def test_numbering_command_exit_codes(self):
        import io
        from contextlib import redirect_stdout
        src = numbered_thesis(os.path.join(self.tmp, "num3.docx"))
        with redirect_stdout(io.StringIO()) as out:
            self.assertEqual(1, T.main(["numbering", src]))
        self.assertIn("0.1 1.1 Latar Belakang", out.getvalue())
        with redirect_stdout(io.StringIO()):
            self.assertEqual(0, T.main(["numbering", self.out]))


class GapTests(Base):
    def test_gap_scan_finds_the_planted_gaps(self):
        d = Document()
        d.add_paragraph("BAB I PENDAHULUAN", style="Heading 1")
        d.add_paragraph("1.1 Latar Belakang", style="Heading 2")
        d.add_paragraph("Menurut Santoso (2020) pasar tumbuh 40% setiap tahun. Penjualan naik 25 persen tanpa sumber.")
        d.add_paragraph("Hal ini juga dibahas oleh Wijaya (2018) dalam penelitiannya yang panjang sekali itu.")
        d.add_paragraph("1.2 Tujuan", style="Heading 2")
        d.add_paragraph("Singkat. [TODO: isi tujuan]")
        d.add_paragraph("DAFTAR PUSTAKA", style="Heading 1")
        d.add_paragraph("Santoso, B. (2020). Buku. Jakarta.")
        d.add_paragraph("Putri, A. (2019). Artikel tidak pernah dikutip. Jurnal.")
        p = os.path.join(self.tmp, "gaps.docx")
        d.save(p)
        kinds = {}
        for g in T.gap_scan(p, T.load_rules(None)):
            kinds.setdefault(g["kind"], []).append(g)
        self.assertIn("missing-section", kinds)
        self.assertTrue(any("metode" in g["message"] for g in kinds["missing-section"]))
        self.assertTrue(any("Wijaya" in g["message"] for g in kinds["cited-not-listed"]))
        self.assertFalse(any("Santoso" in g["message"] for g in kinds.get("cited-not-listed", [])))
        self.assertTrue(any("Putri" in g["message"] for g in kinds["listed-not-cited"]))
        self.assertGreaterEqual(len(kinds["uncited-claim"]), 1)
        self.assertIn("placeholder", kinds)
        self.assertIn("thin-section", kinds)

    def test_clean_built_thesis_has_no_citation_gaps(self):
        kinds = {g["kind"] for g in T.gap_scan(self.out, T.load_rules(None))}
        self.assertNotIn("cited-not-listed", kinds)
        self.assertNotIn("no-bibliography", kinds)


class UploadedThesisTests(Base):
    def upload(self):
        d = Document()
        d.add_paragraph("BAB I PENDAHULUAN", style="Heading 1")
        d.add_paragraph("1.1 Latar Belakang", style="Heading 2")
        for i in range(2):
            d.add_paragraph("Paragraf %d dengan teks." % i)
            d.add_paragraph("")
        p = os.path.join(self.tmp, "upload.docx")
        d.save(p)
        return p

    def test_format_adds_page_numbers_removes_blanks_and_toc_op_works(self):
        src = self.upload()
        dst = os.path.join(self.tmp, "up-fixed.docx")
        self.assertEqual(0, T.main(["format", src, "--out", dst, "--strip-paragraphs", "--remove-empty",
                                    "--rules", os.path.join(self.tmp, "none.json")]) or 0)
        F = findings(dst)
        self.assertNotIn("empty-paragraph", codes(F))
        self.assertNotIn("page-number", codes(F))
        ops = os.path.join(self.tmp, "toc.json")
        with open(ops, "w") as fh:
            json.dump([{"op": "insert_toc", "target": {"heading": "BAB I"}, "title": "DAFTAR ISI"}], fh)
        dst2 = os.path.join(self.tmp, "up-toc.docx")
        self.assertEqual(0, T.main(["apply", dst, "--ops", ops, "--out", dst2,
                                    "--rules", os.path.join(self.tmp, "none.json")]))
        F2 = findings(dst2)
        self.assertEqual([], F2.errors())
        self.assertNotIn("toc", codes(F2))
        texts = [x.text for x in Document(dst2).paragraphs]
        self.assertLess(texts.index("DAFTAR ISI"), texts.index("BAB I PENDAHULUAN"))
        # a second TOC is refused
        self.assertEqual(2, T.main(["apply", dst2, "--ops", ops, "--out", os.path.join(self.tmp, "up-toc2.docx"),
                                    "--rules", os.path.join(self.tmp, "none.json")]))


class PreserveTests(Base):
    def test_format_keeps_equations_symbol_fonts_and_landscape(self):
        from docx.enum.section import WD_ORIENT
        from lxml import etree
        d = Document(self.out)
        par = [x for x in d.paragraphs if x.text.startswith("Isi paragraf")][0]
        omml = etree.fromstring(
            '<m:oMath xmlns:m="%s" xmlns:w="%s"><m:r><w:rPr><w:rFonts w:ascii="Cambria Math" '
            'w:hAnsi="Cambria Math"/><w:sz w:val="40"/></w:rPr><m:t>x+1</m:t></m:r></m:oMath>' % (T.MATH_NS, T.W))
        par._p.append(omml)
        run = par.add_run("\uf0b7")
        run.font.name = "Symbol"
        sec = d.sections[1]
        sec.orientation = WD_ORIENT.LANDSCAPE
        sec.page_width, sec.page_height = sec.page_height, sec.page_width
        src = os.path.join(self.tmp, "keep.docx")
        d.save(src)
        dst = os.path.join(self.tmp, "keep-out.docx")
        rc = T.main(["format", src, "--out", dst, "--rules", os.path.join(self.tmp, "none.json")])
        self.assertEqual(0, rc)
        xml = zipfile.ZipFile(dst).read("word/document.xml").decode()
        self.assertIn('Cambria Math', xml)
        self.assertIn('w:val="40"', xml)
        self.assertIn('Symbol', xml)
        d2 = Document(dst)
        self.assertGreater(d2.sections[1].page_width, d2.sections[1].page_height)
        self.assertLess(d2.sections[0].page_width, d2.sections[0].page_height)


class CompareTests(Base):
    def test_format_keeps_text_and_edit_changes_it(self):
        import io
        from contextlib import redirect_stdout
        fixed = os.path.join(self.tmp, "cmp-fixed.docx")
        T.main(["format", self.out, "--out", fixed, "--rules", os.path.join(self.tmp, "none.json")])
        buf = io.StringIO()
        with redirect_stdout(buf):
            self.assertEqual(0, T.main(["compare", self.out, fixed, "--fail-on-diff"]))
        self.assertIn("0 paragraph/rows removed, 0 added", buf.getvalue())
        d = Document(self.out)
        d.paragraphs[4].runs[0].text = "Beda"
        changed = os.path.join(self.tmp, "cmp-changed.docx")
        d.save(changed)
        with redirect_stdout(io.StringIO()):
            self.assertEqual(3, T.main(["compare", self.out, changed, "--fail-on-diff"]))


class ExtractTests(Base):
    def test_extract_docx_and_md(self):
        import io
        from contextlib import redirect_stdout
        buf = io.StringIO()
        with redirect_stdout(buf):
            T.main(["extract", self.out])
        self.assertIn("BAB I", buf.getvalue().replace("\n", " "))
        self.assertIn("A | 1", buf.getvalue())


if __name__ == "__main__":
    unittest.main()
