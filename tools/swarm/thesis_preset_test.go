package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestThesisPreset(t *testing.T) {
	hive, _ := filepath.Abs(hiveRepo)
	p, err := loadPreset(hive, "thesis")
	if err != nil {
		t.Fatal(err)
	}
	if got := strings.Join(p.allStages(), ","); got != "intake,audit,research,outline,draft,format,review,done" {
		t.Fatalf("stage order %s", got)
	}
	if p.Database || p.Router != "swarm-chair" || p.Executor != "" || p.DefaultPipeline != "import" || p.ReviewGate != nil {
		t.Fatalf("preset %+v", p)
	}
	if len(p.Setup) != 2 || p.Setup[0][0] != "python3" {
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
	for _, r := range []string{"swarm-author", "swarm-typesetter", "swarm-checker", "swarm-auditor", "swarm-researcher"} {
		roles[r] = true
	}
	if len(roles) != 6 {
		t.Fatalf("roles %v", roles)
	}
	for r := range roles {
		for _, f := range []string{"agents/" + r + ".json", "agents/prompts/" + r + ".md", "template/.agents/agents/" + r + "/agent.md"} {
			if _, err := os.Stat(filepath.Join(hive, "presets", "thesis", f)); err != nil {
				t.Errorf("%s: %v", r, err)
			}
		}
		var def struct {
			Name        string `json:"name"`
			Prompt      string `json:"prompt"`
			Resources   []string
			Permissions struct {
				Rules []struct {
					Capability string   `json:"capability"`
					Match      []string `json:"match"`
					Effect     string   `json:"effect"`
				} `json:"rules"`
			} `json:"permissions"`
		}
		if err := json.Unmarshal([]byte(mustRead(t, filepath.Join(hive, "presets", "thesis", "agents", r+".json"))), &def); err != nil || def.Name != r || def.Prompt != "file://./prompts/"+r+".md" {
			t.Errorf("%s definition: %+v %v", r, def, err)
		}
		// no role may write the user's uploads
		for _, rule := range def.Permissions.Rules {
			if rule.Capability == "fs_write" && rule.Effect == "allow" {
				for _, m := range rule.Match {
					if strings.HasPrefix(m, "thesis/source") || strings.HasPrefix(m, "thesis/guidelines") || m == "**" {
						t.Errorf("%s may write %s", r, m)
					}
				}
			}
		}
		for _, res := range def.Resources {
			rel := strings.TrimPrefix(res, "file://")
			if rel == res {
				continue
			}
			if _, err := os.Stat(filepath.Join(hive, "presets", "thesis", "template", rel)); err != nil {
				t.Errorf("%s resource %s: %v", r, res, err)
			}
		}
	}
	tpl := parseItem("t.md", []byte(mustRead(t, filepath.Join(hive, "presets", "thesis", "template", "docs", "backlog", "_template.md"))))
	if tpl.Kind != "import" || tpl.Stage != "intake" || tpl.Owner != "swarm-typesetter" || len(tpl.Handoffs) != 0 {
		t.Fatalf("backlog template %+v", tpl)
	}
	for _, f := range []string{"thesis/rules.json", "thesis/source/.gitkeep", "thesis/guidelines/.gitkeep", "tools/thesis/thesis_docx.py", "tools/thesis/requirements.txt", "AGENTS.md"} {
		if _, err := os.Stat(filepath.Join(hive, "presets", "thesis", "template", f)); err != nil {
			t.Errorf("template %s: %v", f, err)
		}
	}
	var rules map[string]any
	if err := json.Unmarshal([]byte(mustRead(t, filepath.Join(hive, "presets", "thesis", "template", "thesis", "rules.json"))), &rules); err != nil {
		t.Fatal(err)
	}
	r := map[string]bool{"swarm-author": true, "swarm-typesetter": true, "swarm-checker": true, "swarm-chair": true, "swarm-auditor": true, "swarm-researcher": true}
	gaps := p.pipeline("gaps")
	if gaps == nil || strings.Join(gaps.Stages, ",") != "intake,audit,research,draft,format,review,done" {
		t.Fatalf("gaps pipeline %+v", gaps)
	}
	if a := p.decide(Item{Kind: "gaps", Stage: "research", Owner: "swarm-researcher", Status: "ready"}, defaultConfig(), r); a.Kind != "run" || a.Agent != "swarm-researcher" || a.Mode != "work" {
		t.Fatalf("researcher %+v", a)
	}
	// the researcher may search the web, the checker may not, and nobody but the researcher writes sources
	for role, want := range map[string]bool{"swarm-researcher": true, "swarm-checker": false, "swarm-author": false, "swarm-auditor": false} {
		if got := strings.Contains(mustRead(t, filepath.Join(hive, "presets", "thesis", "agents", role+".json")), `"web_search"`); got != want {
			t.Errorf("%s web_search = %v", role, got)
		}
	}
	if a := p.decide(Item{Kind: "import", Stage: "intake", Owner: "swarm-typesetter", Status: "ready"}, defaultConfig(), r); a.Kind != "run" || a.Agent != "swarm-typesetter" || a.Mode != "work" {
		t.Fatalf("decide %+v", a)
	}
	if a := p.decide(Item{Kind: "import", Stage: "review", Owner: "swarm-chair", Status: "needs-review"}, defaultConfig(), r); a.Agent != "swarm-chair" || a.Mode != "approve" {
		t.Fatalf("chair approval %+v", a)
	}
	if g := p.guidance(Item{Kind: "edit", Stage: "draft"}, Action{Mode: "work"}); !strings.Contains(g, "EDIT item") {
		t.Fatalf("edit rules: %q", g)
	}
	if g := p.guidance(Item{Kind: "import", Stage: "format"}, Action{Mode: "work"}); g != "" {
		t.Fatalf("an import item got edit or format rules: %q", g)
	}
	if g := p.guidance(Item{Kind: "write", Stage: "draft"}, Action{Mode: "work"}); g != "" {
		t.Fatalf("a write item got edit rules: %q", g)
	}
	for _, mode := range []string{"route", "repair", "goal"} {
		if got := p.Models.pick(p.Router, mode, 0).Model; got != "claude-haiku-5.5" {
			t.Errorf("%s: %s", mode, got)
		}
	}
	// cost: tool-driven roles start cheap, reasoning and writing roles use auto (1x), nothing is pricier than auto
	for role, want := range map[string]string{"swarm-typesetter": "claude-haiku-5.5", "swarm-author": "auto", "swarm-auditor": "auto", "swarm-researcher": "auto", "swarm-checker": "auto"} {
		if got := p.Models.pick(role, "work", 0).Model; got != want {
			t.Errorf("%s work: %s, want %s", role, got, want)
		}
	}
	if got := p.Models.pick("swarm-chair", "approve", 0).Model; got != "claude-haiku-5.5" {
		t.Errorf("chair approve: %s", got)
	}
	for _, tier := range p.Models.Tiers {
		if tier.Model != "auto" && tier.Model != "claude-haiku-5.5" {
			t.Errorf("tier %s uses %s", tier.Name, tier.Model)
		}
	}
}
