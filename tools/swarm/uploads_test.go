package main

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func fakeDocx(t *testing.T) []byte {
	t.Helper()
	var b bytes.Buffer
	zw := zip.NewWriter(&b)
	for _, n := range []string{"[Content_Types].xml", "word/document.xml"} {
		w, _ := zw.Create(n)
		w.Write([]byte("<x/>"))
	}
	zw.Close()
	return b.Bytes()
}

type upEnv struct {
	t    *testing.T
	h    http.Handler
	root string
}

func newUpEnv(t *testing.T) *upEnv {
	t.Helper()
	m := testManager(t)
	m.PGDir = filepath.Join(t.TempDir(), "pg-must-stay-unused")
	m.Setup = func(*Project) error { return nil }
	p, err := m.CreateWith("thesis-one", "thesis")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { m.stop(p) })
	return &upEnv{t: t, h: (&Server{M: m, Loopback: true}).Handler(), root: p.Root}
}

func (e *upEnv) do(method, path string, body []byte, ctype string, header bool) (int, []byte) {
	r := httptest.NewRequest(method, path, bytes.NewReader(body))
	r.Host = "localhost:1"
	if header {
		r.Header.Set("X-Swarm", "1")
	}
	if ctype != "" {
		r.Header.Set("Content-Type", ctype)
	}
	w := httptest.NewRecorder()
	e.h.ServeHTTP(w, r)
	return w.Code, w.Body.Bytes()
}

func multi(t *testing.T, files map[string][]byte) ([]byte, string) {
	t.Helper()
	var b bytes.Buffer
	mw := multipart.NewWriter(&b)
	for name, data := range files {
		fw, _ := mw.CreateFormFile("file", name)
		fw.Write(data)
	}
	mw.Close()
	return b.Bytes(), mw.FormDataContentType()
}

type upResp struct {
	Saved  []savedUpload
	Errors []struct{ Name, Error string }
	Files  []uploadedFile
}

func (e *upEnv) upload(slot string, files map[string][]byte) (int, upResp) {
	body, ct := multi(e.t, files)
	code, out := e.do("POST", "/api/projects/thesis-one/uploads/"+slot, body, ct, true)
	var r upResp
	json.Unmarshal(out, &r)
	return code, r
}

func TestUploadThesisAndGuidelines(t *testing.T) {
	e := newUpEnv(t)

	code, out := e.do("GET", "/api/projects/thesis-one/uploads", nil, "", false)
	var list struct {
		Slots []slotView
		Goal  *UploadGoal
	}
	if code != 200 || json.Unmarshal(out, &list) != nil || len(list.Slots) != 2 || list.Goal == nil || list.Goal.Mode != "import" {
		t.Fatalf("list %d %s", code, out)
	}

	// the thesis: a real .docx is stored under the slot's folder, the name is made safe, and an existing file is never replaced
	code, r := e.upload("thesis", map[string][]byte{"My Thesis (final).docx": fakeDocx(t)})
	if code != 200 || len(r.Saved) != 1 || r.Saved[0].Name != "My-Thesis-final.docx" {
		t.Fatalf("thesis upload %d %+v", code, r)
	}
	if _, err := os.Stat(filepath.Join(e.root, "thesis", "source", "My-Thesis-final.docx")); err != nil {
		t.Fatal(err)
	}
	_, r = e.upload("thesis", map[string][]byte{"My Thesis (final).docx": fakeDocx(t)})
	if len(r.Saved) != 1 || r.Saved[0].Name != "My-Thesis-final-2.docx" || len(r.Files) != 2 {
		t.Fatalf("second upload %+v", r)
	}

	// content must match the extension
	for name, data := range map[string][]byte{
		"fake.docx": []byte("plain text pretending to be Word"),
		"nodoc.docx": func() []byte {
			var b bytes.Buffer
			zw := zip.NewWriter(&b)
			zw.Create("other.txt")
			zw.Close()
			return b.Bytes()
		}(),
		"old.doc":    []byte("x"),
		"thesis.pdf": []byte("%PDF-1.4 /Font"),
		"noext":      []byte("x"),
	} {
		code, r := e.upload("thesis", map[string][]byte{name: data})
		if code != 400 || len(r.Saved) != 0 || len(r.Errors) != 1 {
			t.Errorf("%s was accepted by the thesis slot: %d %+v", name, code, r)
		}
	}
	if _, r = e.upload("thesis", map[string][]byte{"a.docx": fakeDocx(t), "b.docx": fakeDocx(t)}); len(r.Saved) != 1 || len(r.Errors) != 1 {
		t.Errorf("thesis slot took two files at once: %+v", r)
	}

	// the guideline: pdf, md, txt, pasted text
	_, r = e.upload("guidelines", map[string][]byte{"guide.pdf": []byte("%PDF-1.7\n1 0 obj << /Type /Font >>\n%%EOF")})
	if len(r.Saved) != 1 || len(r.Saved[0].Warnings) != 0 {
		t.Fatalf("text pdf %+v", r)
	}
	_, r = e.upload("guidelines", map[string][]byte{"scan.pdf": []byte("%PDF-1.7\n1 0 obj << /Type /XObject /Subtype /Image >>\n%%EOF")})
	if len(r.Saved) != 1 || len(r.Saved[0].Warnings) != 1 || !strings.Contains(r.Saved[0].Warnings[0], "no text layer") {
		t.Fatalf("scanned pdf %+v", r)
	}
	_, r = e.upload("guidelines", map[string][]byte{"enc.pdf": []byte("%PDF-1.7 /Font /Encrypt")})
	if len(r.Saved) != 1 || !strings.Contains(strings.Join(r.Saved[0].Warnings, " "), "encrypted") {
		t.Fatalf("encrypted pdf %+v", r)
	}
	_, r = e.upload("guidelines", map[string][]byte{"rules.md": []byte("# Rules\n\nMargins 4 3 3 3 cm\n"), "extra.txt": []byte("Font Times 12")})
	if len(r.Saved) != 2 {
		t.Fatalf("md and txt %+v", r)
	}
	for name, data := range map[string][]byte{"utf16.md": []byte("a\x00b"), "empty.md": []byte("  \n"), "fake.pdf": []byte("hello")} {
		if _, r := e.upload("guidelines", map[string][]byte{name: data}); len(r.Saved) != 0 || len(r.Errors) != 1 {
			t.Errorf("%s accepted: %+v", name, r)
		}
	}
	code, out = e.do("POST", "/api/projects/thesis-one/uploads/guidelines/text", []byte(`{"text":"Margins: 4 cm left.\nFont: Times New Roman 12."}`), "application/json", true)
	var tr upResp
	json.Unmarshal(out, &tr)
	if code != 200 || len(tr.Saved) != 1 || !strings.HasPrefix(tr.Saved[0].Name, "pasted-guidelines-") || !strings.HasSuffix(tr.Saved[0].Name, ".md") {
		t.Fatalf("pasted text %d %s", code, out)
	}
	if b, _ := os.ReadFile(filepath.Join(e.root, "thesis", "guidelines", tr.Saved[0].Name)); !strings.Contains(string(b), "Times New Roman") {
		t.Fatalf("pasted text not stored: %q", b)
	}
	if code, _ = e.do("POST", "/api/projects/thesis-one/uploads/guidelines/text", []byte(`{"text":"   "}`), "application/json", true); code != 400 {
		t.Errorf("blank text %d", code)
	}
	if code, _ = e.do("POST", "/api/projects/thesis-one/uploads/thesis/text", []byte(`{"text":"hello"}`), "application/json", true); code != 400 {
		t.Errorf("the thesis slot took pasted text: %d", code)
	}
}

func TestUploadCannotEscapeOrOverwrite(t *testing.T) {
	e := newUpEnv(t)
	for _, name := range []string{"../../../escape.md", `..\..\escape.md`, "/etc/passwd.md", ".hidden.md", "a/b/c.md"} {
		_, r := e.upload("guidelines", map[string][]byte{name: []byte("rules")})
		if len(r.Saved) == 1 {
			if strings.ContainsAny(r.Saved[0].Name, `/\`) || strings.HasPrefix(r.Saved[0].Name, ".") {
				t.Errorf("unsafe stored name %q for %q", r.Saved[0].Name, name)
			}
		}
	}
	for _, p := range []string{filepath.Join(e.root, "escape.md"), filepath.Join(filepath.Dir(e.root), "escape.md"), filepath.Join(e.root, "thesis", "escape.md")} {
		if _, err := os.Stat(p); err == nil {
			t.Errorf("%s was written", p)
		}
	}
	// the slot's folder cannot be a symlink out of the project
	outside := t.TempDir()
	dir := filepath.Join(e.root, "thesis", "guidelines")
	os.RemoveAll(dir)
	if err := os.Symlink(outside, dir); err != nil {
		t.Skip(err)
	}
	_, out := e.do("POST", "/api/projects/thesis-one/uploads/guidelines/text", []byte(`{"text":"rules"}`), "application/json", true)
	if !strings.Contains(string(out), "outside the project") {
		t.Errorf("symlinked folder accepted: %s", out)
	}
	if ents, _ := os.ReadDir(outside); len(ents) != 0 {
		t.Errorf("a file was written outside the project: %v", ents)
	}
}

func TestUploadLimitsAndGuards(t *testing.T) {
	e := newUpEnv(t)
	big := append([]byte("# x\n"), bytes.Repeat([]byte("a"), 26<<20)...)
	if _, r := e.upload("guidelines", map[string][]byte{"big.md": big}); len(r.Saved) != 0 || len(r.Errors) != 1 || !strings.Contains(r.Errors[0].Error, "larger than 25 MB") {
		t.Errorf("oversized file: %+v", r)
	}
	body, ct := multi(t, map[string][]byte{"rules.md": []byte("x")})
	if code, _ := e.do("POST", "/api/projects/thesis-one/uploads/guidelines", body, ct, false); code != http.StatusForbidden {
		t.Errorf("upload without the X-Swarm header: %d", code)
	}
	if code, _ := e.do("POST", "/api/projects/thesis-one/uploads/nope", body, ct, true); code != http.StatusNotFound {
		t.Errorf("unknown slot: %d", code)
	}
	if code, _ := e.do("POST", "/api/projects/ghost/uploads/guidelines", body, ct, true); code != http.StatusNotFound {
		t.Errorf("unknown project: %d", code)
	}
	if code, _ := e.do("POST", "/api/projects/thesis-one/uploads/guidelines", []byte(`{"a":1}`), "application/json", true); code != http.StatusBadRequest {
		t.Errorf("not multipart: %d", code)
	}
	// delete: only a file in the slot, by plain name
	_, r := e.upload("guidelines", map[string][]byte{"gone.md": []byte("rules")})
	if len(r.Saved) != 1 {
		t.Fatal(r)
	}
	for _, bad := range []string{"..%2F..%2FAGENTS.md", ".gitkeep", "missing.md", "gone.exe"} {
		if code, _ := e.do("POST", "/api/projects/thesis-one/uploads/guidelines/"+bad+"/delete", nil, "", true); code != http.StatusNotFound {
			t.Errorf("delete %s: %d", bad, code)
		}
	}
	if _, err := os.Stat(filepath.Join(e.root, "AGENTS.md")); err != nil {
		t.Fatal("AGENTS.md was removed")
	}
	if code, _ := e.do("POST", "/api/projects/thesis-one/uploads/guidelines/gone.md/delete", nil, "", true); code != 200 {
		t.Errorf("delete: %d", code)
	}
	if _, err := os.Stat(filepath.Join(e.root, "thesis", "guidelines", "gone.md")); err == nil {
		t.Error("file still there")
	}
}

func TestUploadSlotValidation(t *testing.T) {
	ok := UploadSlot{Name: "thesis", Title: "T", Dir: "thesis/source", Accept: []string{".docx"}}
	if err := ok.validate(); err != nil {
		t.Fatal(err)
	}
	bad := map[string]func(u *UploadSlot){
		"absolute dir":   func(u *UploadSlot) { u.Dir = "/etc" },
		"parent dir":     func(u *UploadSlot) { u.Dir = "../x" },
		"nested parent":  func(u *UploadSlot) { u.Dir = "a/../../x" },
		"dot dir":        func(u *UploadSlot) { u.Dir = "." },
		"backslash":      func(u *UploadSlot) { u.Dir = `a\b` },
		"no accept":      func(u *UploadSlot) { u.Accept = nil },
		"executable":     func(u *UploadSlot) { u.Accept = []string{".sh"} },
		"bad name":       func(u *UploadSlot) { u.Name = "Bad Name" },
		"huge":           func(u *UploadSlot) { u.MaxMB = 5000 },
		"text but no md": func(u *UploadSlot) { u.Text = true },
	}
	for name, mut := range bad {
		u := ok
		mut(&u)
		if err := u.validate(); err == nil {
			t.Errorf("%s accepted", name)
		}
	}
	p, err := loadPreset(func() string { a, _ := filepath.Abs(hiveRepo); return a }(), "thesis")
	if err != nil {
		t.Fatal(err)
	}
	if len(p.Uploads) != 2 || p.UploadGoal == nil || p.upload("thesis").Dir != "thesis/source" || p.upload("guidelines").Dir != "thesis/guidelines" {
		t.Fatalf("thesis preset uploads %+v", p.Uploads)
	}
}

func httpGet(e *upEnv, path string) *httptest.ResponseRecorder {
	r := httptest.NewRequest("GET", path, nil)
	r.Host = "localhost:1"
	w := httptest.NewRecorder()
	e.h.ServeHTTP(w, r)
	return w
}
