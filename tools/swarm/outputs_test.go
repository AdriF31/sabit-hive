package main

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestOutputsListServeAndRefuse(t *testing.T) {
	e := newUpEnv(t)
	out := filepath.Join(e.root, "thesis", "out")
	os.MkdirAll(out, 0o755)
	docx := fakeDocx(t)
	os.WriteFile(filepath.Join(out, "thesis.formatted.docx"), docx, 0o644)
	os.WriteFile(filepath.Join(out, "notes.exe"), []byte("MZ"), 0o644)
	os.WriteFile(filepath.Join(out, ".hidden.docx"), docx, 0o644)
	os.WriteFile(filepath.Join(e.root, "AGENTS.md"), []byte("secret-ish"), 0o644)
	secret := filepath.Join(t.TempDir(), "outside.docx")
	os.WriteFile(secret, []byte("outside the project"), 0o644)
	os.Symlink(secret, filepath.Join(out, "link.docx"))

	code, body := e.do("GET", "/api/projects/thesis-one/outputs", nil, "", false)
	var l struct{ Slots []outputView }
	if code != 200 || json.Unmarshal(body, &l) != nil || len(l.Slots) != 3 {
		t.Fatalf("list %d %s", code, body)
	}
	names := map[string][]string{}
	for _, s := range l.Slots {
		for _, f := range s.Files {
			names[s.Name] = append(names[s.Name], f.Name)
		}
	}
	got := strings.Join(names["out"], ",")
	if !strings.Contains(got, "thesis.formatted.docx") || strings.Contains(got, "exe") || strings.Contains(got, ".hidden") {
		t.Errorf("listed files %q", got)
	}

	// served inline with the right type, or as a download on request
	r := httpGet(e, "/api/projects/thesis-one/outputs/out/thesis.formatted.docx")
	if r.Code != 200 || !strings.Contains(r.Header().Get("Content-Type"), "wordprocessingml.document") || r.Header().Get("Content-Disposition") != "inline" || r.Body.Len() != len(docx) {
		t.Fatalf("serve %d %v", r.Code, r.Header())
	}
	r = httpGet(e, "/api/projects/thesis-one/outputs/out/thesis.formatted.docx?download=1")
	if !strings.HasPrefix(r.Header().Get("Content-Disposition"), `attachment; filename="thesis.formatted.docx"`) {
		t.Errorf("download header %q", r.Header().Get("Content-Disposition"))
	}
	if r.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Error("no nosniff")
	}

	for _, bad := range []string{
		"/api/projects/thesis-one/outputs/out/notes.exe",
		"/api/projects/thesis-one/outputs/out/.hidden.docx",
		"/api/projects/thesis-one/outputs/out/link.docx",
		"/api/projects/thesis-one/outputs/out/missing.docx",
		"/api/projects/thesis-one/outputs/out/..%2F..%2FAGENTS.md",
		"/api/projects/thesis-one/outputs/out/..%2F..%2F..%2FAGENTS.md",
		"/api/projects/thesis-one/outputs/nope/thesis.formatted.docx",
		"/api/projects/ghost/outputs/out/thesis.formatted.docx",
	} {
		if r := httpGet(e, bad); r.Code != http.StatusNotFound {
			t.Errorf("%s: %d", bad, r.Code)
		}
	}
	if r := httpGet(e, "/api/projects/thesis-one/outputs/out/link.docx"); strings.Contains(r.Body.String(), "outside the project") {
		t.Error("a symlink out of the project was followed")
	}
}

func TestOutputsFolderSymlinkIsRefused(t *testing.T) {
	e := newUpEnv(t)
	outside := t.TempDir()
	os.WriteFile(filepath.Join(outside, "x.docx"), fakeDocx(t), 0o644)
	dir := filepath.Join(e.root, "thesis", "out")
	os.RemoveAll(dir)
	if err := os.Symlink(outside, dir); err != nil {
		t.Skip(err)
	}
	if r := httpGet(e, "/api/projects/thesis-one/outputs/out/x.docx"); r.Code != http.StatusNotFound {
		t.Errorf("served a file through a folder symlink: %d", r.Code)
	}
}

func TestDocxViewerPageIsSandboxed(t *testing.T) {
	e := newUpEnv(t)
	r := httpGet(e, "/docxview")
	csp := r.Header().Get("Content-Security-Policy")
	for _, want := range []string{"sandbox allow-scripts", "default-src 'none'", "frame-ancestors 'self'"} {
		if !strings.Contains(csp, want) {
			t.Errorf("CSP lacks %q: %s", want, csp)
		}
	}
	if strings.Contains(csp, "allow-same-origin") || strings.Contains(csp, "connect-src") {
		t.Errorf("CSP gives the viewer too much: %s", csp)
	}
	b := r.Body.String()
	if r.Code != 200 || !strings.Contains(b, "JSZip") || !strings.Contains(b, "renderAsync") || strings.Contains(b, "<!--LIBS-->") {
		t.Fatalf("viewer page incomplete: %d, %d bytes", r.Code, len(b))
	}
}

func TestOutputSlotValidation(t *testing.T) {
	ok := OutputSlot{Name: "out", Title: "Out", Dir: "thesis/out", Accept: []string{".docx"}}
	if err := ok.validate(); err != nil {
		t.Fatal(err)
	}
	for name, mut := range map[string]func(o *OutputSlot){
		"parent dir": func(o *OutputSlot) { o.Dir = "../x" },
		"absolute":   func(o *OutputSlot) { o.Dir = "/etc" },
		"exe":        func(o *OutputSlot) { o.Accept = []string{".exe"} },
		"no accept":  func(o *OutputSlot) { o.Accept = nil },
		"bad name":   func(o *OutputSlot) { o.Name = "A B" },
	} {
		o := ok
		mut(&o)
		if o.validate() == nil {
			t.Errorf("%s accepted", name)
		}
	}
	hive, _ := filepath.Abs(hiveRepo)
	p, err := loadPreset(hive, "thesis")
	if err != nil || len(p.Outputs) != 3 || p.output("out").Dir != "thesis/out" {
		t.Fatalf("thesis outputs %+v %v", p, err)
	}
}
