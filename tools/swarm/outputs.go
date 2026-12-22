package main

import (
	"fmt"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
)

// OutputSlot is a folder of finished or uploaded files that the monitor lists, previews and lets the user download.
type OutputSlot struct {
	Name   string   `json:"name"`
	Title  string   `json:"title"`
	Hint   string   `json:"hint,omitempty"`
	Dir    string   `json:"dir"`    // relative to the project root
	Accept []string `json:"accept"` // extensions with the dot: .docx .pdf .md .txt
}

func (o OutputSlot) validate() error {
	// the same folder and type rules as an upload slot
	return UploadSlot{Name: o.Name, Title: o.Title, Dir: o.Dir, Accept: o.Accept}.validate()
}

func (p *Preset) output(name string) *OutputSlot {
	for i := range p.Outputs {
		if p.Outputs[i].Name == name {
			return &p.Outputs[i]
		}
	}
	return nil
}

func (o *OutputSlot) asUpload() *UploadSlot {
	return &UploadSlot{Name: o.Name, Title: o.Title, Dir: o.Dir, Accept: o.Accept}
}

type outputView struct {
	OutputSlot
	Files []uploadedFile `json:"files"`
}

var outputTypes = map[string]string{
	".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	".pdf":  "application/pdf",
	".md":   "text/plain; charset=utf-8",
	".txt":  "text/plain; charset=utf-8",
}

func (v *Server) outputRoutes(mux *http.ServeMux, pj func(func(*Project, http.ResponseWriter, *http.Request)) http.HandlerFunc) {
	mux.HandleFunc("GET /api/projects/{p}/outputs", pj(func(p *Project, w http.ResponseWriter, r *http.Request) {
		out := []outputView{}
		for i := range p.S.P.Outputs {
			o := &p.S.P.Outputs[i]
			out = append(out, outputView{OutputSlot: *o, Files: listSlotFiles(p.Root, o.asUpload())})
		}
		writeJSON(w, map[string]any{"slots": out})
	}))
	mux.HandleFunc("GET /api/projects/{p}/outputs/{slot}/{file}", pj(func(p *Project, w http.ResponseWriter, r *http.Request) {
		o := p.S.P.output(r.PathValue("slot"))
		name := r.PathValue("file")
		ext := strings.ToLower(filepath.Ext(name))
		if o == nil || name != path.Base(name) || strings.HasPrefix(name, ".") || !o.asUpload().accepts(ext) {
			http.Error(w, "no such file", http.StatusNotFound)
			return
		}
		// the folder is resolved without creating it, and a symbolic link out of the project is refused
		dir := filepath.Join(p.Root, filepath.FromSlash(o.Dir))
		realRoot, err1 := filepath.EvalSymlinks(p.Root)
		realDir, err2 := filepath.EvalSymlinks(dir)
		if err1 != nil || err2 != nil || (realDir != realRoot && !strings.HasPrefix(realDir, realRoot+string(filepath.Separator))) {
			http.Error(w, "no such file", http.StatusNotFound)
			return
		}
		full := filepath.Join(realDir, name)
		info, err := os.Lstat(full)
		if err != nil || !info.Mode().IsRegular() {
			http.Error(w, "no such file", http.StatusNotFound)
			return
		}
		f, err := os.Open(full)
		if err != nil {
			http.Error(w, "no such file", http.StatusNotFound)
			return
		}
		defer f.Close()
		w.Header().Set("Content-Type", outputTypes[ext])
		w.Header().Set("Cache-Control", "no-store")
		if r.URL.Query().Get("download") == "1" {
			w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, name))
		} else {
			w.Header().Set("Content-Disposition", "inline")
		}
		http.ServeContent(w, r, name, info.ModTime(), f)
	}))
}

// serveDocxView is the page that draws a .docx. It runs in a sandboxed iframe without network or same-origin
// rights, and gets the file as bytes by postMessage, so a hostile document cannot reach the monitor.
func serveDocxView(w http.ResponseWriter, r *http.Request) {
	page, err1 := vendorFS.ReadFile("vendor/docxview.html")
	zip, err2 := vendorFS.ReadFile("vendor/jszip.min.js")
	lib, err3 := vendorFS.ReadFile("vendor/docx-preview.min.js")
	if err1 != nil || err2 != nil || err3 != nil {
		http.Error(w, "document viewer missing", http.StatusInternalServerError)
		return
	}
	esc := func(b []byte) string { return strings.ReplaceAll(string(b), "</script", "<\\/script") }
	out := strings.Replace(string(page), "<!--LIBS-->", "<script>"+esc(zip)+"</script><script>"+esc(lib)+"</script>", 1)
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "private, max-age=3600")
	w.Header().Set("Content-Security-Policy", "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data: blob:; frame-ancestors 'self'")
	w.Write([]byte(out))
}
