package main

import (
	"io/fs"
	"path"
	"regexp"
	"strings"
	"testing"
)

// The monitor is ES modules with no build step, so a wrong import path only shows up in a browser. This reads the
// embedded files and checks that every script and every import resolves.
func TestWebAssetsResolve(t *testing.T) {
	sub, err := fs.Sub(webFS, "web")
	if err != nil {
		t.Fatal(err)
	}
	read := func(p string) string {
		b, err := fs.ReadFile(sub, p)
		if err != nil {
			t.Fatalf("missing %s: %v", p, err)
		}
		return string(b)
	}
	index := read("index.html")
	scripts := regexp.MustCompile(`<script[^>]*\ssrc="([^"]+)"`).FindAllStringSubmatch(index, -1)
	if len(scripts) != 1 || scripts[0][1] != "js/main.js" || !strings.Contains(index, `type="module"`) {
		t.Fatalf("index.html must load only js/main.js as a module, got %v", scripts)
	}
	for _, m := range regexp.MustCompile(`(?:href|src)="([^"#:]+\.(?:css|js|woff2))"`).FindAllStringSubmatch(index, -1) {
		read(m[1])
	}
	imp := regexp.MustCompile(`(?m)^\s*(?:import|export)[^"';]*?from\s+"(\.[^"]+)"`)
	seen := map[string]bool{}
	var walk func(p string)
	walk = func(p string) {
		if seen[p] {
			return
		}
		seen[p] = true
		src := read(p)
		for _, m := range imp.FindAllStringSubmatch(src, -1) {
			if !strings.HasSuffix(m[1], ".js") {
				t.Errorf("%s imports %q without .js (browsers need the extension)", p, m[1])
				continue
			}
			walk(path.Join(path.Dir(p), m[1]))
		}
	}
	walk("js/main.js")
	if len(seen) < 20 {
		t.Fatalf("only %d modules reached from main.js", len(seen))
	}
	// Every module under js/ is reachable, apart from tests.
	fs.WalkDir(sub, "js", func(p string, d fs.DirEntry, err error) error {
		if err == nil && !d.IsDir() && strings.HasSuffix(p, ".js") && !seen[p] {
			t.Errorf("%s is not imported by anything", p)
		}
		return nil
	})
}

// A style attribute is blocked by the page's CSP, so no component may write one as markup.
func TestWebHasNoInlineStyleAttributes(t *testing.T) {
	sub, _ := fs.Sub(webFS, "web")
	fs.WalkDir(sub, ".", func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !(strings.HasSuffix(p, ".js") || strings.HasSuffix(p, ".html")) {
			return nil
		}
		b, _ := fs.ReadFile(sub, p)
		if regexp.MustCompile(`\bstyle\s*[:=]\s*["'{]|setAttribute\(\s*["']style["']`).Match(b) {
			t.Errorf("%s sets a style attribute; use el.style.x = ... instead", p)
		}
		return nil
	})
}
