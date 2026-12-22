package main

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"
	"unicode/utf8"
)

// UploadSlot is a place in a project where the monitor accepts files from the user. A preset declares its slots;
// the folder is fixed by the preset, never by the request.
type UploadSlot struct {
	Name   string   `json:"name"`
	Title  string   `json:"title"`
	Hint   string   `json:"hint,omitempty"`
	Dir    string   `json:"dir"`             // relative to the project root
	Accept []string `json:"accept"`          // extensions with the dot: .docx .pdf .md .txt
	MaxMB  int      `json:"maxMB,omitempty"` // per file, default 25
	Text   bool     `json:"text,omitempty"`  // also accept pasted text, saved as Markdown
	Multi  bool     `json:"multi,omitempty"` // more than one file may be chosen at once
}

// UploadGoal is the goal the monitor suggests after files were uploaded.
type UploadGoal struct {
	Mode string `json:"mode"`
	Text string `json:"text"`
}

const (
	defaultUploadMB = 25
	maxPasteBytes   = 1 << 20
	maxZipBytes     = 1 << 30 // uncompressed size of a .docx that is still believable
)

var (
	slotName    = regexp.MustCompile(`^[a-z][a-z0-9-]{0,30}$`)
	uploadKinds = map[string]bool{".docx": true, ".pdf": true, ".md": true, ".txt": true}
	unsafeChars = regexp.MustCompile(`[^A-Za-z0-9._-]+`)
	errTooLarge = errors.New("too large")
)

func (u UploadSlot) maxBytes() int64 {
	if u.MaxMB <= 0 {
		return defaultUploadMB << 20
	}
	return int64(u.MaxMB) << 20
}

func (u UploadSlot) accepts(ext string) bool {
	for _, a := range u.Accept {
		if a == ext {
			return true
		}
	}
	return false
}

func (u UploadSlot) validate() error {
	if !slotName.MatchString(u.Name) {
		return fmt.Errorf("upload slot name %q must be lowercase letters, digits and hyphens", u.Name)
	}
	if strings.TrimSpace(u.Title) == "" {
		return fmt.Errorf("upload slot %q needs a title", u.Name)
	}
	clean := path.Clean(u.Dir)
	if u.Dir == "" || path.IsAbs(u.Dir) || clean == "." || clean == ".." || strings.HasPrefix(clean, "../") || strings.Contains(u.Dir, `\`) {
		return fmt.Errorf("upload slot %q: dir %q must be a folder inside the project", u.Name, u.Dir)
	}
	if len(u.Accept) == 0 {
		return fmt.Errorf("upload slot %q accepts no file type", u.Name)
	}
	for _, a := range u.Accept {
		if !uploadKinds[a] {
			return fmt.Errorf("upload slot %q: %q is not one of .docx .pdf .md .txt", u.Name, a)
		}
	}
	if u.MaxMB < 0 || u.MaxMB > 200 {
		return fmt.Errorf("upload slot %q: maxMB must be between 1 and 200", u.Name)
	}
	if u.Text && !u.accepts(".md") && !u.accepts(".txt") {
		return fmt.Errorf("upload slot %q takes pasted text but accepts neither .md nor .txt", u.Name)
	}
	return nil
}

func (p *Preset) upload(name string) *UploadSlot {
	for i := range p.Uploads {
		if p.Uploads[i].Name == name {
			return &p.Uploads[i]
		}
	}
	return nil
}

// slotDir returns the slot's folder inside root, created when missing. It refuses a folder that leaves the project
// through a symbolic link.
func slotDir(root string, u *UploadSlot) (string, error) {
	dir := filepath.Join(root, filepath.FromSlash(u.Dir))
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	realRoot, err := filepath.EvalSymlinks(root)
	if err != nil {
		return "", err
	}
	realDir, err := filepath.EvalSymlinks(dir)
	if err != nil {
		return "", err
	}
	if realDir != realRoot && !strings.HasPrefix(realDir, realRoot+string(filepath.Separator)) {
		return "", errors.New("the upload folder is outside the project")
	}
	return dir, nil
}

// safeUploadName keeps the user's file name readable and removes anything that could address another path.
func safeUploadName(raw string, u *UploadSlot) (string, error) {
	base := path.Base(strings.ReplaceAll(raw, `\`, "/"))
	ext := strings.ToLower(filepath.Ext(base))
	if !u.accepts(ext) {
		return "", fmt.Errorf("%s files are not accepted here (use %s)", orNone(ext), strings.Join(u.Accept, ", "))
	}
	stem := strings.TrimSuffix(base, filepath.Ext(base))
	stem = strings.Trim(unsafeChars.ReplaceAllString(stem, "-"), ".-_")
	if stem == "" {
		stem = "upload"
	}
	if len(stem) > 80 {
		stem = stem[:80]
	}
	return stem + ext, nil
}

func orNone(ext string) string {
	if ext == "" {
		return "files without an extension"
	}
	return ext
}

// validateUpload checks that the bytes are what the extension says, and returns warnings for things that will
// make the team's work harder. A file that cannot work is an error.
func validateUpload(ext string, data []byte) ([]string, error) {
	switch ext {
	case ".docx":
		zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
		if err != nil {
			return nil, errors.New("not a Word .docx file. A password-protected file or an old .doc file must be saved as a plain .docx in Word first")
		}
		var total uint64
		var content, doc bool
		for _, f := range zr.File {
			total += f.UncompressedSize64
			content = content || f.Name == "[Content_Types].xml"
			doc = doc || f.Name == "word/document.xml"
		}
		if !content || !doc {
			return nil, errors.New("this zip file is not a Word document (word/document.xml is missing)")
		}
		if total > maxZipBytes {
			return nil, errors.New("the document expands to an unreasonable size")
		}
		return nil, nil
	case ".pdf":
		head := data
		if len(head) > 1024 {
			head = head[:1024]
		}
		if !bytes.Contains(head, []byte("%PDF-")) {
			return nil, errors.New("not a PDF file")
		}
		var warn []string
		if bytes.Contains(data, []byte("/Encrypt")) {
			warn = append(warn, "this PDF is encrypted, so the team may not be able to read it. Export an unprotected copy if it fails")
		}
		if !bytes.Contains(data, []byte("/Font")) {
			warn = append(warn, "this PDF has no text layer (a scan?). The team cannot read scanned pages: paste the rules as text or upload a text PDF")
		}
		return warn, nil
	case ".md", ".txt":
		if bytes.IndexByte(data, 0) >= 0 || !utf8.Valid(data) {
			return nil, errors.New("not a UTF-8 text file. Save it as UTF-8 and upload again")
		}
		if len(bytes.TrimSpace(data)) == 0 {
			return nil, errors.New("the file is empty")
		}
		return nil, nil
	}
	return nil, fmt.Errorf("unsupported type %s", ext)
}

type savedUpload struct {
	Name     string   `json:"name"`
	Size     int64    `json:"size"`
	Warnings []string `json:"warnings,omitempty"`
}

// storeUpload validates data and writes it under a name that does not exist yet. An existing file is never replaced.
func storeUpload(dir, name string, data []byte, u *UploadSlot) (savedUpload, error) {
	ext := strings.ToLower(filepath.Ext(name))
	warn, err := validateUpload(ext, data)
	if err != nil {
		return savedUpload{}, err
	}
	tmp, err := os.CreateTemp(dir, ".upload-*")
	if err != nil {
		return savedUpload{}, err
	}
	defer os.Remove(tmp.Name())
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		return savedUpload{}, err
	}
	if err := tmp.Close(); err != nil {
		return savedUpload{}, err
	}
	stem := strings.TrimSuffix(name, ext)
	for i := 1; i < 1000; i++ {
		cand := name
		if i > 1 {
			cand = fmt.Sprintf("%s-%d%s", stem, i, ext)
		}
		// os.Link fails when the target exists, so two uploads can never overwrite each other or an earlier file
		if err := os.Link(tmp.Name(), filepath.Join(dir, cand)); err == nil {
			os.Chmod(filepath.Join(dir, cand), 0o644)
			return savedUpload{Name: cand, Size: int64(len(data)), Warnings: warn}, nil
		} else if !os.IsExist(err) {
			return savedUpload{}, err
		}
	}
	return savedUpload{}, errors.New("too many files with this name")
}

type uploadedFile struct {
	Name     string    `json:"name"`
	Size     int64     `json:"size"`
	Modified time.Time `json:"modified"`
}

type slotView struct {
	UploadSlot
	Files []uploadedFile `json:"files"`
}

func listSlotFiles(root string, u *UploadSlot) []uploadedFile {
	out := []uploadedFile{}
	ents, err := os.ReadDir(filepath.Join(root, filepath.FromSlash(u.Dir)))
	if err != nil {
		return out
	}
	for _, e := range ents {
		if e.IsDir() || strings.HasPrefix(e.Name(), ".") || !u.accepts(strings.ToLower(filepath.Ext(e.Name()))) {
			continue
		}
		info, err := e.Info()
		if err != nil || !info.Mode().IsRegular() {
			continue
		}
		out = append(out, uploadedFile{Name: e.Name(), Size: info.Size(), Modified: info.ModTime().UTC()})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Modified.After(out[j].Modified) })
	return out
}

func listUploads(p *Project) []slotView {
	out := []slotView{}
	for i := range p.S.P.Uploads {
		u := &p.S.P.Uploads[i]
		out = append(out, slotView{UploadSlot: *u, Files: listSlotFiles(p.Root, u)})
	}
	return out
}

func (v *Server) uploadRoutes(mux *http.ServeMux, pj func(func(*Project, http.ResponseWriter, *http.Request)) http.HandlerFunc) {
	slot := func(p *Project, w http.ResponseWriter, r *http.Request) *UploadSlot {
		u := p.S.P.upload(r.PathValue("slot"))
		if u == nil {
			http.Error(w, "this project has no upload slot "+r.PathValue("slot"), http.StatusNotFound)
		}
		return u
	}
	emit := func(p *Project, text string) {
		p.S.Hub.Emit(Event{Kind: "system", Text: text})
	}
	mux.HandleFunc("GET /api/projects/{p}/uploads", pj(func(p *Project, w http.ResponseWriter, r *http.Request) {
		writeJSON(w, map[string]any{"slots": listUploads(p), "goal": p.S.P.UploadGoal})
	}))
	mux.HandleFunc("POST /api/projects/{p}/uploads/{slot}", pj(func(p *Project, w http.ResponseWriter, r *http.Request) {
		u := slot(p, w, r)
		if u == nil {
			return
		}
		dir, err := slotDir(p.Root, u)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		limit := u.maxBytes()
		r.Body = http.MaxBytesReader(w, r.Body, limit*5+(1<<20))
		mr, err := r.MultipartReader()
		if err != nil {
			http.Error(w, "send the file as multipart/form-data", http.StatusBadRequest)
			return
		}
		type failed struct {
			Name  string `json:"name"`
			Error string `json:"error"`
		}
		saved, errs := []savedUpload{}, []failed{}
		parts := 0
		for {
			part, err := mr.NextPart()
			if err == io.EOF {
				break
			}
			if err != nil {
				errs = append(errs, failed{"", "the upload was cut off or is too large"})
				break
			}
			if part.FormName() != "file" || part.FileName() == "" {
				continue
			}
			parts++
			orig := part.FileName()
			if parts > 10 || (!u.Multi && parts > 1) {
				errs = append(errs, failed{orig, "only one file at a time here"})
				continue
			}
			name, err := safeUploadName(orig, u)
			if err != nil {
				errs = append(errs, failed{orig, err.Error()})
				continue
			}
			data, err := io.ReadAll(io.LimitReader(part, limit+1))
			if err != nil {
				errs = append(errs, failed{orig, "the upload was cut off"})
				continue
			}
			if int64(len(data)) > limit {
				errs = append(errs, failed{orig, fmt.Sprintf("larger than %d MB", limit>>20)})
				continue
			}
			s, err := storeUpload(dir, name, data, u)
			if err != nil {
				errs = append(errs, failed{orig, err.Error()})
				continue
			}
			saved = append(saved, s)
			emit(p, fmt.Sprintf("uploaded %s/%s (%s)", u.Dir, s.Name, humanSize(s.Size)))
		}
		if parts == 0 && len(errs) == 0 {
			http.Error(w, "no file in the request", http.StatusBadRequest)
			return
		}
		if len(saved) == 0 {
			w.WriteHeader(http.StatusBadRequest)
		}
		writeJSON(w, map[string]any{"saved": saved, "errors": errs, "files": listSlotFiles(p.Root, u)})
	}))
	mux.HandleFunc("POST /api/projects/{p}/uploads/{slot}/text", pj(func(p *Project, w http.ResponseWriter, r *http.Request) {
		u := slot(p, w, r)
		if u == nil {
			return
		}
		if !u.Text {
			http.Error(w, "this slot takes files only", http.StatusBadRequest)
			return
		}
		var in struct{ Name, Text string }
		r.Body = http.MaxBytesReader(w, r.Body, maxPasteBytes+(16<<10))
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
			http.Error(w, "the text is larger than 1 MB or not valid", http.StatusBadRequest)
			return
		}
		ext := ".md"
		if !u.accepts(".md") {
			ext = ".txt"
		}
		name := strings.TrimSpace(in.Name)
		if name == "" {
			name = fmt.Sprintf("pasted-%s-%s", u.Name, time.Now().Format("20060102-150405"))
		}
		name = strings.TrimSuffix(strings.TrimSuffix(name, ".md"), ".txt") + ext
		safe, err := safeUploadName(name, u)
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		dir, err := slotDir(p.Root, u)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		s, err := storeUpload(dir, safe, []byte(in.Text), u)
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		emit(p, fmt.Sprintf("saved pasted text as %s/%s (%s)", u.Dir, s.Name, humanSize(s.Size)))
		writeJSON(w, map[string]any{"saved": []savedUpload{s}, "errors": []string{}, "files": listSlotFiles(p.Root, u)})
	}))
	mux.HandleFunc("POST /api/projects/{p}/uploads/{slot}/{file}/delete", pj(func(p *Project, w http.ResponseWriter, r *http.Request) {
		u := slot(p, w, r)
		if u == nil {
			return
		}
		name := r.PathValue("file")
		if name != filepath.Base(name) || strings.HasPrefix(name, ".") || !u.accepts(strings.ToLower(filepath.Ext(name))) {
			http.Error(w, "no such file", http.StatusNotFound)
			return
		}
		dir, err := slotDir(p.Root, u)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		info, err := os.Lstat(filepath.Join(dir, name))
		if err != nil || !info.Mode().IsRegular() {
			http.Error(w, "no such file", http.StatusNotFound)
			return
		}
		if err := os.Remove(filepath.Join(dir, name)); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		emit(p, fmt.Sprintf("deleted upload %s/%s", u.Dir, name))
		writeJSON(w, map[string]any{"files": listSlotFiles(p.Root, u)})
	}))
}

func humanSize(n int64) string {
	switch {
	case n >= 1<<20:
		return fmt.Sprintf("%.1f MB", float64(n)/(1<<20))
	case n >= 1<<10:
		return fmt.Sprintf("%.0f KB", float64(n)/(1<<10))
	}
	return fmt.Sprintf("%d B", n)
}
