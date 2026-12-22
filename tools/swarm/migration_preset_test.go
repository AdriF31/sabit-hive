package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestLegacyMigrationPreset(t *testing.T) {
	hive, _ := filepath.Abs(hiveRepo)
	p, err := loadPreset(hive, "legacy-migration")
	if err != nil {
		t.Fatal(err)
	}
	if got := strings.Join(p.allStages(), ","); got != "discover,capture,design,build,verify,review,done" {
		t.Fatalf("stage order %s", got)
	}
	if p.Database || p.Router != "swarm-lead" || p.Executor != "" || p.DefaultPipeline != "survey" || p.ReviewGate != nil || p.BlockersFrom != "discover" {
		t.Fatalf("preset %+v", p)
	}
	if len(p.Setup) != 2 || p.Setup[0][0] != "npm" {
		t.Fatalf("setup %v", p.Setup)
	}
	roles := map[string]bool{p.Router: true}
	for _, pl := range p.Pipelines {
		if pl.Start != nil {
			for _, o := range pl.Start.Owners {
				roles[o.Role] = true
			}
		}
	}
	all := []string{"swarm-archaeologist", "swarm-recorder", "swarm-architect", "swarm-builder", "swarm-parity"}
	for _, r := range all {
		roles[r] = true
	}
	if len(roles) != 6 {
		t.Fatalf("roles %v", roles)
	}
	base := filepath.Join(hive, "presets", "legacy-migration")
	for r := range roles {
		for _, f := range []string{"agents/" + r + ".json", "agents/prompts/" + r + ".md", "template/.agents/agents/" + r + "/agent.md"} {
			if _, err := os.Stat(filepath.Join(base, f)); err != nil {
				t.Errorf("%s: %v", r, err)
			}
		}
		var def struct {
			Name        string   `json:"name"`
			Prompt      string   `json:"prompt"`
			Resources   []string `json:"resources"`
			Permissions struct {
				Rules []struct {
					Capability string   `json:"capability"`
					Match      []string `json:"match"`
					Exclude    []string `json:"exclude"`
					Effect     string   `json:"effect"`
				} `json:"rules"`
			} `json:"permissions"`
		}
		if err := json.Unmarshal([]byte(mustRead(t, filepath.Join(base, "agents", r+".json"))), &def); err != nil || def.Name != r || def.Prompt != "file://./prompts/"+r+".md" {
			t.Errorf("%s definition: %+v %v", r, def, err)
		}
		for _, rule := range def.Permissions.Rules {
			if rule.Capability == "fs_write" && rule.Effect == "allow" {
				for _, m := range rule.Match {
					if strings.HasPrefix(m, "legacy") || m == "**" || m == "parity/**" {
						t.Errorf("%s may write %s", r, m)
					}
				}
			}
			// no role may run arbitrary build commands: only make targets and the parity scripts
			if rule.Capability == "shell" && rule.Effect == "allow" {
				for _, m := range rule.Match {
					if m == "*" || m == "make *" || strings.HasPrefix(m, "npm") || strings.HasPrefix(m, "node *") {
						t.Errorf("%s shell allow %q is too broad", r, m)
					}
				}
			}
		}
		for _, res := range def.Resources {
			rel := strings.TrimPrefix(res, "file://")
			if rel == res {
				continue
			}
			if _, err := os.Stat(filepath.Join(base, "template", rel)); err != nil {
				t.Errorf("%s resource %s: %v", r, res, err)
			}
		}
	}
	// only the recorder writes parity records, only the builder writes target code
	writers := func(path string) []string {
		var who []string
		for r := range roles {
			b := mustRead(t, filepath.Join(base, "agents", r+".json"))
			if strings.Contains(strings.SplitN(b, `"effect": "deny"`, 2)[0], `"`+path+`"`) {
				who = append(who, r)
			}
		}
		return who
	}
	if w := writers("parity/golden/**"); len(w) != 1 || w[0] != "swarm-recorder" {
		t.Errorf("golden writers %v", w)
	}
	if w := writers("target/**"); len(w) != 1 || w[0] != "swarm-builder" {
		t.Errorf("target writers %v", w)
	}
	tpl := parseItem("t.md", []byte(mustRead(t, filepath.Join(base, "template", "docs", "backlog", "_template.md"))))
	if tpl.Kind != "survey" || tpl.Stage != "discover" || tpl.Owner != "swarm-archaeologist" || len(tpl.Handoffs) != 0 {
		t.Fatalf("backlog template %+v", tpl)
	}
	for _, f := range []string{"AGENTS.md", "Makefile", ".gitignore", "legacy/README.md", "parity/manifest.json", "parity/api-cases.json", "docs/migration/inventory.json", "docs/migration/matrix.json",
		"tools/parity/capture.mjs", "tools/parity/compare.mjs", "tools/parity/api.mjs", "tools/parity/coverage.mjs", "tools/parity/survey.mjs", "tools/parity/package.json", "tools/parity/package-lock.json"} {
		if _, err := os.Stat(filepath.Join(base, "template", f)); err != nil {
			t.Errorf("template %s: %v", f, err)
		}
	}
	// the media folders the scheduler keeps out of git must be ignored by the template
	ign := mustRead(t, filepath.Join(base, "template", ".gitignore"))
	for _, m := range p.Media {
		if !strings.Contains(ign, strings.TrimSuffix(m, "/")+"/") {
			t.Errorf(".gitignore does not ignore %s", m)
		}
	}
	for _, f := range []string{"parity/manifest.json", "parity/api-cases.json", "docs/migration/inventory.json", "docs/migration/matrix.json"} {
		var v map[string]any
		if err := json.Unmarshal([]byte(mustRead(t, filepath.Join(base, "template", f))), &v); err != nil {
			t.Errorf("%s: %v", f, err)
		}
	}
	r := map[string]bool{"swarm-lead": true, "swarm-archaeologist": true, "swarm-recorder": true, "swarm-architect": true, "swarm-builder": true, "swarm-parity": true}
	if a := p.decide(Item{Kind: "survey", Stage: "capture", Owner: "swarm-recorder", Status: "ready"}, defaultConfig(), r); a.Kind != "run" || a.Agent != "swarm-recorder" || a.Mode != "work" {
		t.Fatalf("decide %+v", a)
	}
	if a := p.decide(Item{Kind: "migrate", Stage: "review", Owner: "swarm-lead", Status: "needs-review"}, defaultConfig(), r); a.Agent != "swarm-lead" || a.Mode != "approve" {
		t.Fatalf("lead approval %+v", a)
	}
	if g := p.guidance(Item{Kind: "fix", Stage: "build"}, Action{Mode: "work"}); !strings.Contains(g, "FIX item") {
		t.Fatalf("fix rules: %q", g)
	}
	if g := p.guidance(Item{Kind: "migrate", Stage: "build"}, Action{Mode: "work"}); g != "" {
		t.Fatalf("a migrate item got fix rules: %q", g)
	}
	if got := p.Models.pick("swarm-lead", "approve", 0).Model; got != "claude-haiku-5.5" {
		t.Errorf("lead approve: %s", got)
	}
	for _, role := range all {
		if got := p.Models.pick(role, "work", 0).Model; got != "auto" {
			t.Errorf("%s work: %s", role, got)
		}
	}
	for _, tier := range p.Models.Tiers {
		if tier.Model != "auto" && tier.Model != "claude-haiku-5.5" {
			t.Errorf("tier %s uses %s", tier.Name, tier.Model)
		}
	}
	for _, f := range []string{"agents/prompts/swarm-recorder.md", "agents/prompts/swarm-parity.md"} {
		if !strings.Contains(mustRead(t, filepath.Join(base, f)), "docs/media-index.md") {
			t.Errorf("%s does not say where media is", f)
		}
	}
}
