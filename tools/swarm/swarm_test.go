package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestFrontMatterAndTables(t *testing.T) {
	b, err := os.ReadFile("../../docs/backlog/_template.md")
	if err != nil {
		t.Fatal(err)
	}
	it := parseItem("x.md", b)
	if it.Stage != "spec" || it.Owner != "swarm-po" || it.Status != "ready" || it.Size != "M" {
		t.Fatalf("front matter: %+v", it)
	}
	if len(it.Handoffs) != 0 || len(it.Questions) != 0 {
		t.Fatalf("blank template rows must not count: %v %v", it.Handoffs, it.Questions)
	}
	out, err := appendRow(string(b), "Handoff log", "2025-01-01", "swarm-ba", "swarm-po", "REQ | drafted", "approve")
	if err != nil {
		t.Fatal(err)
	}
	out2, _ := appendRow(out, "Handoff log", "2025-01-02", "swarm-po", "swarm-ux", "ok", "go")
	it = parseItem("x.md", []byte(out2))
	if len(it.Handoffs) != 2 || it.Handoffs[0][3] != "REQ / drafted" || it.Handoffs[1][2] != "swarm-ux" {
		t.Fatalf("rows: %v", it.Handoffs)
	}
	if got := frontMatter(setFrontMatter(out2, "status", "blocked"))["status"]; got != "blocked" {
		t.Fatal(got)
	}
	if got := frontMatter(setFrontMatter(out2, "escalation", `"E1: x"`))["escalation"]; got != "E1: x" {
		t.Fatalf("insert key: %q", got)
	}
}

func TestDecide(t *testing.T) {
	roles := map[string]bool{"swarm-ba": true, "swarm-po": true}
	full, gated := Config{Autonomy: "full"}, Config{Autonomy: "gated"}
	cases := []struct {
		it   Item
		cfg  Config
		kind string
		ag   string
		mode string
	}{
		{Item{Status: "ready", Stage: "spec", Owner: "swarm-ba"}, full, "run", "swarm-ba", "work"},
		{Item{Status: "needs-review", Stage: "spec", Owner: "swarm-ba"}, full, "run", "swarm-po", "approve"},
		{Item{Status: "needs-review", Stage: "spec", Owner: "swarm-ba"}, gated, "escalate", "", ""},
		{Item{Status: "blocked", Stage: "api", Owner: "swarm-ba"}, full, "run", "swarm-po", "route"},
		{Item{Status: "escalated"}, full, "wait", "", ""},
		{Item{Status: "done"}, full, "skip", "", ""},
		{Item{Status: "ready", Stage: "done"}, full, "skip", "", ""},
		{Item{Status: "ready", Stage: "api", Owner: "ghost"}, full, "run", "swarm-po", "route"},
		{Item{Status: "weird", Stage: "api", Owner: "swarm-ba"}, full, "run", "swarm-po", "route"},
		{Item{Status: "ready", Stage: "build", Owner: "swarm-master"}, full, "run", "swarm-master", "execute"},
	}
	roles["swarm-master"] = true
	for i, c := range cases {
		a := decide(c.it, c.cfg, roles)
		if a.Kind != c.kind || a.Agent != c.ag || a.Mode != c.mode {
			t.Errorf("case %d: got %+v", i, a)
		}
	}
}

func TestParseStream(t *testing.T) {
	f, err := os.Open("testdata/stream.jsonl")
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	var evs []Event
	res := parseStream(f, Event{Run: "r1", Agent: "swarm-qa"}, func(e Event) { evs = append(evs, e) })
	if !res.OK || res.Credits != 0.25 || res.Final != "DONE" {
		t.Fatalf("result %+v", res)
	}
	var kinds []string
	for _, e := range evs {
		kinds = append(kinds, e.Kind)
	}
	want := "message,tool,tool_result,message"
	if strings.Join(kinds, ",") != want {
		t.Fatalf("kinds %v want %s", kinds, want)
	}
	if evs[0].Text != "Reading the item first." || evs[1].Detail != "ls docs/backlog" || !strings.Contains(evs[2].Detail, "_template.md") {
		t.Fatalf("events %+v", evs)
	}
}

// repo builds a throwaway repository with the real backlog template and agent names.
func repo(t *testing.T) string {
	t.Helper()
	root := t.TempDir()
	must := func(err error) {
		if err != nil {
			t.Fatal(err)
		}
	}
	must(os.MkdirAll(filepath.Join(root, ".kiro", "agents"), 0o755))
	for _, r := range []string{"po", "ba", "ux", "architect", "backend", "frontend", "qa", "tech-writer"} {
		must(os.WriteFile(filepath.Join(root, ".kiro", "agents", "swarm-"+r+".json"), []byte("{}"), 0o644))
	}
	must(os.MkdirAll(filepath.Join(root, "docs", "backlog"), 0o755))
	b, err := os.ReadFile("../../docs/backlog/_template.md")
	must(err)
	must(os.WriteFile(filepath.Join(root, "docs", "backlog", "_template.md"), b, 0o644))
	return root
}

func startSched(t *testing.T, root string, cfg Config, scenario string) *Sched {
	t.Helper()
	fake, _ := filepath.Abs("testdata/fake-kiro.py")
	t.Setenv("SWARM_KIRO_BIN", fake)
	t.Setenv("FAKE_SCENARIO", scenario)
	hub, err := newHub(root)
	if err != nil {
		t.Fatal(err)
	}
	return newSched(root, cfg, hub, newKiroRunner(root))
}

func drive(t *testing.T, s *Sched, ticks int) {
	t.Helper()
	for i := 0; i < ticks; i++ {
		s.Tick(context.Background())
		s.wg.Wait()
	}
}

func status(t *testing.T, root string) Item {
	t.Helper()
	items, err := loadItems(root)
	if err != nil || len(items) != 1 {
		t.Fatalf("items %v %v", items, err)
	}
	return items[0]
}

func TestGoalToDoneWithoutTheUser(t *testing.T) {
	root := repo(t)
	cfg := defaultConfig()
	s := startSched(t, root, cfg, "happy")
	if _, err := s.AddGoal("Build a thing"); err != nil {
		t.Fatal(err)
	}
	drive(t, s, 12)
	it := status(t, root)
	if it.Status != "done" || it.Stage != "done" {
		t.Fatalf("not finished: %+v", it)
	}
	var handoffs, esc int
	agents := map[string]bool{}
	for _, e := range s.Hub.Since(0, 0) {
		switch e.Kind {
		case "handoff":
			handoffs++
		case "escalation":
			esc++
		case "run_start":
			agents[e.Agent] = true
		}
	}
	if esc != 0 {
		t.Fatalf("user was bothered %d times", esc)
	}
	if handoffs < 5 {
		t.Fatalf("expected handoff events, got %d", handoffs)
	}
	for _, a := range []string{"swarm-po", "swarm-ba", "swarm-architect", "swarm-qa", "swarm-tech-writer"} {
		if !agents[a] {
			t.Errorf("%s never ran", a)
		}
	}
	if s.credits <= 0 {
		t.Fatal("credits not counted")
	}
}

func TestGatedModeStopsAtApproval(t *testing.T) {
	root := repo(t)
	cfg := defaultConfig()
	cfg.Autonomy = "gated"
	s := startSched(t, root, cfg, "happy")
	s.AddGoal("Build a thing")
	drive(t, s, 6)
	it := status(t, root)
	if it.Status != "escalated" || !strings.Contains(it.Escalation, "gated") {
		t.Fatalf("expected escalation, got %+v", it)
	}
	if err := s.Answer(it.ID, "approved, carry on"); err != nil {
		t.Fatal(err)
	}
	it = status(t, root)
	if it.Status != "ready" || it.Owner != "swarm-po" || len(it.Handoffs) == 0 || it.Handoffs[len(it.Handoffs)-1][1] != "user" {
		t.Fatalf("answer not recorded: %+v", it)
	}
}

func TestReplyIsExecutedByMaster(t *testing.T) {
	root := repo(t)
	if err := os.WriteFile(filepath.Join(root, ".kiro", "agents", "swarm-master.json"), []byte("{}"), 0o644); err != nil {
		t.Fatal(err)
	}
	cfg := defaultConfig()
	cfg.Autonomy = "gated"
	s := startSched(t, root, cfg, "happy")
	s.AddGoal("Build a thing")
	drive(t, s, 6)
	it := status(t, root)
	if it.Status != "escalated" {
		t.Fatalf("expected escalation, got %+v", it)
	}
	if err := s.Answer(it.ID, "approved, carry on"); err != nil {
		t.Fatal(err)
	}
	it = status(t, root)
	last := it.Handoffs[len(it.Handoffs)-1]
	if it.Owner != "swarm-master" || it.Status != "ready" || last[2] != "swarm-master" || !strings.Contains(last[3], "gated") {
		t.Fatalf("reply not handed to master with its escalation: %+v", it)
	}
	drive(t, s, 1)
	it = status(t, root)
	last = it.Handoffs[len(it.Handoffs)-1]
	if it.Owner != "swarm-po" || it.Status != "ready" || last[1] != "swarm-master" {
		t.Fatalf("master did not hand back to the PO: %+v", it)
	}
	ran := false
	for _, e := range s.Hub.Since(0, 0) {
		if e.Kind == "run_start" && e.Agent == "swarm-master" && e.Text == "execute" {
			ran = true
		}
	}
	if !ran {
		t.Fatal("swarm-master never ran in execute mode")
	}
}

func TestQuestionIsRoutedByPO(t *testing.T) {
	root := repo(t)
	s := startSched(t, root, defaultConfig(), "question")
	s.AddGoal("Build a thing")
	drive(t, s, 14)
	it := status(t, root)
	if it.Status != "done" {
		t.Fatalf("item %+v", it)
	}
	var q, a int
	for _, e := range s.Hub.Since(0, 0) {
		if e.Kind == "question" {
			q++
		}
		if e.Kind == "answer" {
			a++
		}
	}
	if q != 1 || a != 1 {
		t.Fatalf("question/answer events %d/%d", q, a)
	}
}

func TestAgentEscalationAndStuckItem(t *testing.T) {
	root := repo(t)
	s := startSched(t, root, defaultConfig(), "escalate")
	s.AddGoal("x")
	drive(t, s, 3)
	it := status(t, root)
	if it.Status != "escalated" || !strings.HasPrefix(it.Escalation, "E2") {
		t.Fatalf("%+v", it)
	}

	root = repo(t)
	s = startSched(t, root, defaultConfig(), "stuck")
	s.AddGoal("x")
	drive(t, s, 8)
	it = status(t, root)
	if it.Status != "escalated" || !strings.HasPrefix(it.Escalation, "E5") {
		t.Fatalf("stuck item should escalate with E5: %+v", it)
	}
}

func TestBudgetPausesTheSwarm(t *testing.T) {
	root := repo(t)
	cfg := defaultConfig()
	cfg.MaxCredits = 1
	s := startSched(t, root, cfg, "happy")
	s.AddGoal("x")
	drive(t, s, 10)
	if !s.paused || !strings.HasPrefix(s.pauseReason, "E6") {
		t.Fatalf("paused=%v reason=%q", s.paused, s.pauseReason)
	}
}

func TestHTTPGuards(t *testing.T) {
	root := repo(t)
	s := startSched(t, root, defaultConfig(), "happy")
	srv := &Server{S: s, Loopback: true}
	h := srv.Handler()
	do := func(method, path, host string, hdr map[string]string) int {
		r := httptest.NewRequest(method, path, strings.NewReader(`{"text":"hello"}`))
		r.Host = host
		for k, v := range hdr {
			r.Header.Set(k, v)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w.Code
	}
	if c := do("GET", "/api/state", "localhost:7777", nil); c != http.StatusOK {
		t.Errorf("state %d", c)
	}
	if c := do("GET", "/", "localhost:7777", nil); c != http.StatusOK {
		t.Errorf("index %d", c)
	}
	if c := do("GET", "/api/state", "evil.example:7777", nil); c != http.StatusForbidden {
		t.Errorf("rebinding host must be refused, got %d", c)
	}
	if c := do("POST", "/api/goals", "localhost:7777", nil); c != http.StatusForbidden {
		t.Errorf("POST without header must be refused, got %d", c)
	}
	if c := do("POST", "/api/goals", "localhost:7777", map[string]string{"X-Swarm": "1"}); c != http.StatusOK {
		t.Errorf("POST with header %d", c)
	}
	srv.Token = "secret"
	if c := do("GET", "/api/state", "localhost:7777", nil); c != http.StatusUnauthorized {
		t.Errorf("token required, got %d", c)
	}
	if c := do("GET", "/api/state", "localhost:7777", map[string]string{"Cookie": "swarm_token=secret"}); c != http.StatusOK {
		t.Errorf("cookie accepted, got %d", c)
	}
	srv.Token, srv.NoRun = "", true
	if c := do("POST", "/api/pause", "localhost:7777", map[string]string{"X-Swarm": "1"}); c != http.StatusForbidden {
		t.Errorf("monitor-only must refuse writes, got %d", c)
	}
}

func TestStateJSONHasNoNulls(t *testing.T) {
	root := repo(t)
	s := startSched(t, root, defaultConfig(), "happy")
	srv := &Server{S: s, Loopback: true}
	r := httptest.NewRequest("GET", "/api/state", nil)
	r.Host = "localhost:1"
	w := httptest.NewRecorder()
	srv.Handler().ServeHTTP(w, r)
	for _, k := range []string{`"items":null`, `"runs":null`, `"decisions":null`, `"goals":null`, `"handoffs":null`, `"questions":null`} {
		if strings.Contains(w.Body.String(), k) {
			t.Errorf("state contains %s", k)
		}
	}
}

func TestUnplannableGoalStopsAndCanBeRetried(t *testing.T) {
	root := repo(t)
	s := startSched(t, root, defaultConfig(), "nogoal")
	name, _ := s.AddGoal("x")
	drive(t, s, 6)
	runs := 0
	for _, e := range s.Hub.Since(0, 0) {
		if e.Kind == "run_start" {
			runs++
		}
	}
	if runs != 3 {
		t.Fatalf("goal run must stop after maxAttempts, got %d runs", runs)
	}
	g := loadGoals(root)
	if len(g) != 1 || g[0].Status != "stuck" {
		t.Fatalf("goal state %+v", g)
	}
	if err := s.RetryGoal("../x.md"); err == nil {
		t.Fatal("path traversal accepted")
	}
	if err := s.RetryGoal(name); err != nil {
		t.Fatal(err)
	}
	if loadGoals(root)[0].Status != "new" {
		t.Fatal("retry did not requeue")
	}
}
