package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// pgForTest is a throwaway database in the shared Sabit Hive Postgres. The tests that need it are skipped when
// Docker or that container is not there.
func pgForTest(t *testing.T) (*SubStore, string) {
	t.Helper()
	if _, err := exec.LookPath("docker"); err != nil {
		t.Skip("docker not found")
	}
	run := dockerPsql(sharedPgContainer)
	ctx := context.Background()
	if _, err := run(ctx, "postgres", "SELECT 1;", nil); err != nil {
		t.Skipf("the shared Postgres is not available: %v", err)
	}
	db := fmt.Sprintf("sabit_hive_test_%d", time.Now().UnixNano())
	t.Cleanup(func() {
		run(context.Background(), "postgres", fmt.Sprintf(`DROP DATABASE IF EXISTS "%s" WITH (FORCE);`, db), nil)
	})
	snap := filepath.Join(t.TempDir(), "conf", "subscribers.json")
	s := newSubStore(run, db, snap, false)
	// the database and the tables, without the one-time import of SWARM_EMAIL_TO (a test of its own does that)
	if _, err := run(ctx, "postgres", createDBSQL, map[string]string{"dbname": db}); err != nil {
		t.Fatal(err)
	}
	if _, err := run(ctx, db, schemaSQL, nil); err != nil {
		t.Fatal(err)
	}
	if err := s.Refresh(ctx); err != nil {
		t.Fatal(err)
	}
	return s, snap
}

func emails(l []Subscriber) string {
	var out []string
	for _, r := range l {
		out = append(out, r.Email)
	}
	return strings.Join(out, ",")
}

func TestSubStoreAgainstPostgres(t *testing.T) {
	s, snap := pgForTest(t)
	ctx := context.Background()

	// first start: SWARM_EMAIL_TO is imported once, then ignored
	s2 := newSubStore(s.run, s.db, snap, false)
	if err := s2.Init(ctx, []string{"a@example.com", " B@example.com ", "not-an-address"}); err != nil {
		t.Fatal(err)
	}
	s2.Refresh(ctx)
	if got := emails(s2.List()); got != "a@example.com,B@example.com" {
		t.Fatalf("imported %q", got)
	}
	if err := s2.Init(ctx, []string{"c@example.com"}); err != nil {
		t.Fatal(err)
	}
	s2.Refresh(ctx)
	if got := emails(s2.List()); got != "a@example.com,B@example.com" {
		t.Fatalf("the variable was imported a second time: %q", got)
	}
	s = s2
	for _, r := range s.List() {
		if !r.Enabled || !r.AllProjects || len(r.Projects) != 0 {
			t.Fatalf("an imported address must get every project: %+v", r)
		}
	}

	// add, unique ignoring case, project choice
	c, err := s.Add(ctx, SubscriberInput{Email: "c@example.com", Name: "Cee", Enabled: true, Projects: []string{"p1"}})
	if err != nil || c.ID <= 0 || c.AllProjects || strings.Join(c.Projects, ",") != "p1" || c.Name != "Cee" {
		t.Fatalf("add %+v %v", c, err)
	}
	if _, err := s.Add(ctx, SubscriberInput{Email: "C@EXAMPLE.com", Enabled: true, AllProjects: true}); !errors.Is(err, ErrDuplicate) {
		t.Fatalf("duplicate: %v", err)
	}
	if got := emails(s.RecipientsFor("p1")); got != "a@example.com,B@example.com,c@example.com" {
		t.Fatalf("p1: %q", got)
	}
	if got := emails(s.RecipientsFor("p2")); got != "a@example.com,B@example.com" {
		t.Fatalf("p2: %q", got)
	}

	// disable, edit, move to all projects
	b, _ := s.Get(2)
	if b.Email != "B@example.com" {
		for _, r := range s.List() {
			if r.Email == "B@example.com" {
				b = r
			}
		}
	}
	if _, err := s.Update(ctx, b.ID, SubscriberInput{Email: b.Email, Enabled: false, AllProjects: true}); err != nil {
		t.Fatal(err)
	}
	if got := emails(s.RecipientsFor("p1")); got != "a@example.com,c@example.com" {
		t.Fatalf("disabled address still gets mail: %q", got)
	}
	c, err = s.Update(ctx, c.ID, SubscriberInput{Email: "c2@example.com", Name: "", Enabled: true, Projects: []string{"p2", "p3"}})
	if err != nil || c.Email != "c2@example.com" || strings.Join(c.Projects, ",") != "p2,p3" {
		t.Fatalf("update %+v %v", c, err)
	}
	if _, err := s.Update(ctx, 9999, SubscriberInput{Email: "x@example.com", Enabled: true, AllProjects: true}); !errors.Is(err, ErrNotFound) {
		t.Fatalf("update of a missing row: %v", err)
	}
	if _, err := s.Update(ctx, c.ID, SubscriberInput{Email: "a@example.com", Enabled: true, AllProjects: true}); !errors.Is(err, ErrDuplicate) {
		t.Fatalf("an edit may not take another subscriber's address: %v", err)
	}

	// values are never spliced into the SQL
	evil := `x'); DROP TABLE notify_subscribers; --`
	d, err := s.Add(ctx, SubscriberInput{Email: "d@example.com", Name: evil, Enabled: true, Projects: []string{`p"1`, `p'2`}})
	if err != nil || d.Name != evil || strings.Join(d.Projects, ",") != `p"1,p'2` {
		t.Fatalf("quoting %+v %v", d, err)
	}
	if err := s.Refresh(ctx); err != nil || len(s.List()) != 4 {
		t.Fatalf("the table was damaged: %v %d", err, len(s.List()))
	}

	// a deleted project leaves every choice; delete
	s.ForgetProject("p2")
	if got, _ := s.Get(c.ID); strings.Join(got.Projects, ",") != "p3" {
		t.Fatalf("forget %+v", got)
	}
	if err := s.Delete(ctx, d.ID); err != nil {
		t.Fatal(err)
	}
	if err := s.Delete(ctx, d.ID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("second delete: %v", err)
	}
	out, err := s.run(ctx, s.db, `SELECT count(*) FROM notify_subscriber_projects WHERE subscriber_id = :'id'::bigint;`, map[string]string{"id": fmt.Sprint(d.ID)})
	if err != nil || strings.TrimSpace(out) != "0" {
		t.Fatalf("the project rows of a deleted subscriber stayed: %q %v", out, err)
	}

	// delivery results
	s.RecordResult(c.ID, errors.New("RCPT refused"))
	if got, _ := s.Get(c.ID); got.LastError != "RCPT refused" || got.LastSentAt != nil {
		t.Fatalf("failure %+v", got)
	}
	s.RecordResult(c.ID, nil)
	if got, _ := s.Get(c.ID); got.LastError != "" || got.LastSentAt == nil {
		t.Fatalf("success %+v", got)
	}
	s.Refresh(ctx)
	if got, _ := s.Get(c.ID); got.LastSentAt == nil {
		t.Fatal("the result was not saved in the database")
	}

	// the saved copy is private, and a new store that cannot reach the database starts from it
	fi, err := os.Stat(snap)
	if err != nil || fi.Mode().Perm() != 0o600 {
		t.Fatalf("snapshot %v %v", fi, err)
	}
	down := newSubStore(func(context.Context, string, string, map[string]string) (string, error) {
		return "", errors.New("docker: no such container")
	}, s.db, snap, false)
	down.LoadFallback([]string{"ignored@example.com"})
	if got := emails(down.RecipientsFor("p3")); got != "a@example.com,c2@example.com" {
		t.Fatalf("the saved copy was not used: %q", got)
	}
	if st := down.Status(); st.Source != "saved copy" {
		t.Fatalf("status %+v", st)
	}
}

func TestSubStoreWhileTheDatabaseIsDown(t *testing.T) {
	broken := func(context.Context, string, string, map[string]string) (string, error) {
		return "", errors.New("Cannot connect to the Docker daemon")
	}
	s := newSubStore(broken, "x", filepath.Join(t.TempDir(), "none.json"), false)
	s.LoadFallback([]string{"me@example.com", "you@example.com"})
	if got := emails(s.RecipientsFor("any")); got != "me@example.com,you@example.com" || s.Status().Source != "environment" {
		t.Fatalf("environment fallback %q %+v", got, s.Status())
	}
	if err := s.Refresh(context.Background()); !errors.Is(err, ErrUnavailable) {
		t.Fatalf("refresh: %v", err)
	}
	if st := s.Status(); st.OK || !strings.Contains(st.Error, "Docker daemon") {
		t.Fatalf("status %+v", st)
	}
	if got := emails(s.RecipientsFor("any")); got != "me@example.com,you@example.com" {
		t.Fatalf("a failed refresh must keep the last copy: %q", got)
	}
	if _, err := s.Add(context.Background(), SubscriberInput{Email: "n@example.com", Enabled: true, AllProjects: true}); !errors.Is(err, ErrUnavailable) {
		t.Fatalf("add while down: %v", err)
	}
	if err := s.Delete(context.Background(), 1); !errors.Is(err, ErrUnavailable) {
		t.Fatalf("delete while down: %v", err)
	}
	ro := newSubStore(broken, "x", "", true)
	if err := ro.Init(context.Background(), []string{"a@example.com"}); err != nil {
		t.Fatalf("a read-only store must not touch the database: %v", err)
	}
	if _, err := ro.Add(context.Background(), SubscriberInput{Email: "n@example.com"}); err == nil {
		t.Fatal("a read-only store accepted a change")
	}
}

func TestSubscriberInputIsCleaned(t *testing.T) {
	known := func(n string) bool { return n == "p1" || n == "p2" }
	ok := func(in SubscriberInput) SubscriberInput {
		t.Helper()
		if err := in.clean(known); err != nil {
			t.Fatalf("%+v: %v", in, err)
		}
		return in
	}
	got := ok(SubscriberInput{Email: "  Me@Example.com ", Name: " Me ", Enabled: true, Projects: []string{"p2", "p1", "p1", " "}})
	if got.Email != "Me@Example.com" || got.Name != "Me" || strings.Join(got.Projects, ",") != "p1,p2" {
		t.Fatalf("%+v", got)
	}
	if got := ok(SubscriberInput{Email: "a@b.co", AllProjects: true, Projects: []string{"p1"}}); len(got.Projects) != 0 {
		t.Fatalf("all projects must drop the list: %+v", got)
	}
	for name, in := range map[string]SubscriberInput{
		"empty":            {},
		"no at":            {Email: "nope", AllProjects: true},
		"display name":     {Email: "Me <me@example.com>", AllProjects: true},
		"two addresses":    {Email: "a@b.co,c@d.co", AllProjects: true},
		"header injection": {Email: "a@b.co\r\nBcc: x@y.z", AllProjects: true},
		"space":            {Email: "a b@c.co", AllProjects: true},
		"unknown project":  {Email: "a@b.co", Projects: []string{"nope"}},
		"no project":       {Email: "a@b.co"},
		"control in name":  {Email: "a@b.co", AllProjects: true, Name: "a\x00b"},
		"long name":        {Email: "a@b.co", AllProjects: true, Name: strings.Repeat("x", 81)},
	} {
		if err := in.clean(known); err == nil {
			t.Errorf("%s accepted", name)
		} else {
			var ie inputError
			if !errors.As(err, &ie) {
				t.Errorf("%s: %T is not an inputError", name, err)
			}
		}
	}
}

func TestNotifierWritesToEachSubscriberAboutTheirProjects(t *testing.T) {
	root, _ := escalatedRepo(t)
	f := newFakeSMTP(t, "none")
	c := f.config("none")
	s := startSched(t, root, defaultConfig(), "happy")
	store := newSubStore(func(context.Context, string, string, map[string]string) (string, error) {
		return "", errors.New("down")
	}, "x", "", true)
	store.mu.Lock()
	store.subs = []Subscriber{
		{ID: 1, Email: "all@example.com", Enabled: true, AllProjects: true},
		{ID: 2, Email: "demo@example.com", Enabled: true, Projects: []string{"demo"}},
		{ID: 3, Email: "other@example.com", Enabled: true, Projects: []string{"elsewhere"}},
		{ID: 4, Email: "off@example.com", Enabled: false, AllProjects: true},
	}
	store.mu.Unlock()
	n := newEmailNotifier(managerFor(root, s), c)
	n.Store = store
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	n.sync(ctx)
	time.Sleep(50 * time.Millisecond)

	s.Hub.Emit(Event{Item: "BL-001", Kind: "escalation", Text: "E2: needs the production API key"})
	got := f.waitFor(t, 2)
	time.Sleep(300 * time.Millisecond)
	got = f.got()
	if len(got) != 2 {
		t.Fatalf("want one mail each for all@ and demo@, got %d", len(got))
	}
	seen := map[string]bool{}
	for _, m := range got {
		if len(m.To) != 1 {
			t.Fatalf("a message must go to one person: %v", m.To)
		}
		seen[m.To[0]] = true
		h, _, _ := parts(t, m.Data)
		if h.Get("To") != m.To[0] {
			t.Fatalf("To header %q shows more than the recipient %q", h.Get("To"), m.To[0])
		}
	}
	if !seen["all@example.com"] || !seen["demo@example.com"] {
		t.Fatalf("recipients %v", seen)
	}

	// the same event again is a duplicate for them, but someone added since gets it
	s.Hub.Emit(Event{Item: "BL-001", Kind: "escalation", Text: "E2: needs the production API key"})
	store.mu.Lock()
	store.subs = append(store.subs, Subscriber{ID: 5, Email: "new@example.com", Enabled: true, AllProjects: true})
	store.mu.Unlock()
	s.Hub.Emit(Event{Item: "BL-001", Kind: "escalation", Text: "E2: needs the production API key"})
	f.waitFor(t, 3)
	time.Sleep(300 * time.Millisecond)
	if got := f.got(); len(got) != 3 || got[2].To[0] != "new@example.com" {
		t.Fatalf("after adding a subscriber: %d mails", len(got))
	}
}

// ---------- the API ----------

type notifyEnv struct {
	t     *testing.T
	h     http.Handler
	store *SubStore
	smtp  *fakeSMTP
}

func newNotifyEnv(t *testing.T, noRun bool) *notifyEnv {
	t.Helper()
	s, _ := pgForTest(t)
	root := repo(t)
	sch := startSched(t, root, defaultConfig(), "happy")
	f := newFakeSMTP(t, "none")
	srv := &Server{M: managerFor(root, sch), Subs: s, Email: f.config("none"), Loopback: true, NoRun: noRun}
	return &notifyEnv{t: t, h: srv.Handler(), store: s, smtp: f}
}

func (e *notifyEnv) do(method, path, body string, header bool) (int, string) {
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	r.Host = "localhost:1"
	if header {
		r.Header.Set("X-Swarm", "1")
	}
	w := httptest.NewRecorder()
	e.h.ServeHTTP(w, r)
	return w.Code, w.Body.String()
}

func TestNotificationsAPI(t *testing.T) {
	e := newNotifyEnv(t, false)
	code, body := e.do("GET", "/api/notifications", "", false)
	var st struct {
		Smtp        smtpView
		Store       StoreStatus
		Subscribers []Subscriber
		Projects    []string
		Editable    bool
	}
	if code != 200 || json.Unmarshal([]byte(body), &st) != nil || !st.Smtp.Configured || !st.Store.OK || !st.Editable || len(st.Projects) != 1 || st.Projects[0] != "demo" {
		t.Fatalf("state %d %s", code, body)
	}
	if strings.Contains(body, "pass") || strings.Contains(strings.ToLower(body), "password") {
		t.Fatalf("the state mentions a password: %s", body)
	}

	if code, _ := e.do("POST", "/api/notifications/subscribers", `{"email":"a@example.com","enabled":true,"allProjects":true}`, false); code != http.StatusForbidden {
		t.Errorf("a write without the X-Swarm header: %d", code)
	}
	for name, b := range map[string]string{
		"not an address":  `{"email":"nope","enabled":true,"allProjects":true}`,
		"unknown project": `{"email":"a@example.com","enabled":true,"projects":["ghost"]}`,
		"no project":      `{"email":"a@example.com","enabled":true}`,
		"bad json":        `{`,
	} {
		if code, _ := e.do("POST", "/api/notifications/subscribers", b, true); code != http.StatusBadRequest {
			t.Errorf("%s: %d", name, code)
		}
	}
	code, body = e.do("POST", "/api/notifications/subscribers", `{"email":"a@example.com","name":"Ay","enabled":true,"allProjects":false,"projects":["demo"]}`, true)
	var created struct{ Subscriber Subscriber }
	if code != 200 || json.Unmarshal([]byte(body), &created) != nil || created.Subscriber.ID <= 0 || strings.Join(created.Subscriber.Projects, ",") != "demo" {
		t.Fatalf("create %d %s", code, body)
	}
	id := created.Subscriber.ID
	if code, _ := e.do("POST", "/api/notifications/subscribers", `{"email":"A@example.com","enabled":true,"allProjects":true}`, true); code != http.StatusConflict {
		t.Errorf("duplicate: %d", code)
	}
	code, body = e.do("POST", fmt.Sprintf("/api/notifications/subscribers/%d", id), `{"email":"a@example.com","name":"Ay","enabled":false,"allProjects":true}`, true)
	if code != 200 || !strings.Contains(body, `"enabled":false`) || !strings.Contains(body, `"allProjects":true`) {
		t.Fatalf("update %d %s", code, body)
	}
	if code, _ := e.do("POST", "/api/notifications/subscribers/99999", `{"email":"z@example.com","enabled":true,"allProjects":true}`, true); code != http.StatusNotFound {
		t.Errorf("update of a missing subscriber: %d", code)
	}
	if code, _ := e.do("POST", "/api/notifications/subscribers/abc/delete", ``, true); code != http.StatusNotFound {
		t.Errorf("bad id: %d", code)
	}

	// a test mail goes to that one person
	code, body = e.do("POST", fmt.Sprintf("/api/notifications/subscribers/%d/test", id), ``, true)
	if code != 200 {
		t.Fatalf("test mail %d %s", code, body)
	}
	m := e.smtp.waitFor(t, 1)
	if len(m) != 1 || len(m[0].To) != 1 || m[0].To[0] != "a@example.com" {
		t.Fatalf("test mail went to %v", m)
	}
	if got, _ := e.store.Get(id); got.LastSentAt == nil || got.LastError != "" {
		t.Fatalf("the test result was not recorded: %+v", got)
	}

	if code, _ := e.do("POST", fmt.Sprintf("/api/notifications/subscribers/%d/delete", id), ``, true); code != 200 {
		t.Errorf("delete: %d", code)
	}
	if code, _ := e.do("POST", fmt.Sprintf("/api/notifications/subscribers/%d/delete", id), ``, true); code != http.StatusNotFound {
		t.Errorf("second delete: %d", code)
	}
	if code, body := e.do("POST", "/api/notifications/refresh", ``, true); code != 200 || !strings.Contains(body, `"ok":true`) {
		t.Errorf("refresh %d %s", code, body)
	}
}

func TestNotificationsAPIWhenSMTPOrTheDatabaseIsMissing(t *testing.T) {
	e := newNotifyEnv(t, false)
	e.store.Add(context.Background(), SubscriberInput{Email: "a@example.com", Enabled: true, AllProjects: true})
	sub := e.store.List()[0]
	// SMTP not set up: the list is still managed, a test mail says why it cannot go
	srv := &Server{M: managerFor(repo(t), startSched(t, repo(t), defaultConfig(), "happy")), Subs: e.store, Loopback: true}
	h := srv.Handler()
	r := httptest.NewRequest("POST", fmt.Sprintf("/api/notifications/subscribers/%d/test", sub.ID), nil)
	r.Host, r.Header = "localhost:1", http.Header{"X-Swarm": {"1"}}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != http.StatusConflict || !strings.Contains(w.Body.String(), "SWARM_SMTP_HOST") {
		t.Errorf("test mail without SMTP: %d %s", w.Code, w.Body.String())
	}
	// database gone: the state says so, changes are refused with 503, the list is still there
	e.store.run = func(context.Context, string, string, map[string]string) (string, error) {
		return "", errors.New("container is not running")
	}
	e.store.Refresh(context.Background())
	code, body := e.do("GET", "/api/notifications", "", false)
	if code != 200 || !strings.Contains(body, `"editable":false`) || !strings.Contains(body, "a@example.com") || !strings.Contains(body, "saved copy") {
		t.Fatalf("state while down %d %s", code, body)
	}
	if code, _ := e.do("POST", "/api/notifications/subscribers", `{"email":"b@example.com","enabled":true,"allProjects":true}`, true); code != http.StatusServiceUnavailable {
		t.Errorf("add while down: %d", code)
	}
}

func TestNotificationsAreReadOnlyInMonitorOnlyMode(t *testing.T) {
	e := newNotifyEnv(t, true)
	if code, _ := e.do("GET", "/api/notifications", "", false); code != 200 {
		t.Errorf("read: %d", code)
	}
	if code, _ := e.do("POST", "/api/notifications/subscribers", `{"email":"a@example.com","enabled":true,"allProjects":true}`, true); code != http.StatusForbidden {
		t.Errorf("write in monitor-only mode: %d", code)
	}
}

func TestAProjectCannotTakeTheHivesOwnDatabaseName(t *testing.T) {
	m := testManager(t)
	m.PGDir = filepath.Join(t.TempDir(), "pg-must-stay-unused")
	if _, err := m.CreateWith("sabit-hive", ""); err == nil || !strings.Contains(err.Error(), "reserved") {
		t.Fatalf("project name %q must be reserved: %v", "sabit-hive", err)
	}
}
