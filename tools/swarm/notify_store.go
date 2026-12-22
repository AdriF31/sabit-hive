package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
)

// The email list lives in the shared Sabit Hive Postgres, in its own database (hiveDBName), next to the projects'
// databases. The hive talks to it the way it already does for project databases: `docker exec <container> psql`,
// so there is no Go driver and no stored password.
//
// The notifier must still work when that database is down, because "Docker or the database is broken" (E7) is one
// of the things people want emailed about. So every successful read is also written to a snapshot file, the
// notifier reads an in-memory copy, and the copy is refreshed in the background. While the database is down the
// list can be read and used but not changed.

const (
	sharedPgContainer = "sabit-hive-postgres"
	hiveDBName        = "sabit_hive"
	maxSubscribers    = 200
	storeRefreshEvery = 30 * time.Second
)

var validDBName = regexp.MustCompile(`^[a-z][a-z0-9_]{2,40}$`)

// hiveDB is the database that holds the email list. SWARM_NOTIFY_DB overrides it, for a second hive on the same
// Postgres or for tests.
func hiveDB() string {
	if v := os.Getenv("SWARM_NOTIFY_DB"); validDBName.MatchString(v) {
		return v
	}
	return hiveDBName
}

var (
	ErrUnavailable = errors.New("the database is not reachable")
	ErrNotFound    = errors.New("no such subscriber")
	ErrDuplicate   = errors.New("that address is already on the list")
)

// inputError is a problem with what the user sent. The message is safe to show.
type inputError string

func (e inputError) Error() string { return string(e) }

type Subscriber struct {
	ID          int64    `json:"id"`
	Email       string   `json:"email"`
	Name        string   `json:"name"`
	Enabled     bool     `json:"enabled"`
	AllProjects bool     `json:"allProjects"`
	Projects    []string `json:"projects"`
	CreatedAt   string   `json:"createdAt"`
	LastSentAt  *string  `json:"lastSentAt"`
	LastError   string   `json:"lastError"`
}

// SubscriberInput is what the interface sends for an add or an edit.
type SubscriberInput struct {
	Email       string   `json:"email"`
	Name        string   `json:"name"`
	Enabled     bool     `json:"enabled"`
	AllProjects bool     `json:"allProjects"`
	Projects    []string `json:"projects"`
}

// clean validates and normalizes the input. known says whether a project name exists.
func (in *SubscriberInput) clean(known func(string) bool) error {
	in.Email = strings.TrimSpace(in.Email)
	if in.Email == "" {
		return inputError("an email address is required")
	}
	if len(in.Email) > 254 || !addrOnly.MatchString(in.Email) {
		return inputError(fmt.Sprintf("%q is not an email address (write it as name@example.com)", clip(in.Email, 60)))
	}
	in.Name = strings.TrimSpace(in.Name)
	if len([]rune(in.Name)) > 80 {
		return inputError("the name is longer than 80 characters")
	}
	for _, r := range in.Name {
		if unicode.IsControl(r) {
			return inputError("the name contains a control character")
		}
	}
	seen := map[string]bool{}
	var projects []string
	for _, p := range in.Projects {
		p = strings.TrimSpace(p)
		if p == "" || seen[p] {
			continue
		}
		if !known(p) {
			return inputError(fmt.Sprintf("there is no project %q", clip(p, 40)))
		}
		seen[p] = true
		projects = append(projects, p)
	}
	sort.Strings(projects)
	if len(projects) > 500 {
		return inputError("too many projects")
	}
	if in.AllProjects {
		projects = nil
	} else if len(projects) == 0 {
		return inputError("choose at least one project, or choose all projects")
	}
	in.Projects = projects
	return nil
}

// pgRun runs SQL read from stdin against a database and returns what psql printed. vars become psql variables,
// used in the SQL as :'name', which psql quotes as a literal itself: values never get spliced into the text.
type pgRun func(ctx context.Context, db, sql string, vars map[string]string) (string, error)

func dockerPsql(container string) pgRun {
	return func(ctx context.Context, db, sql string, vars map[string]string) (string, error) {
		args := []string{"exec", "-i", container, "psql", "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", "-U", "hive", "-d", db}
		keys := make([]string, 0, len(vars))
		for k := range vars {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		for _, k := range keys {
			args = append(args, "-v", k+"="+vars[k])
		}
		args = append(args, "-f", "-")
		cmd := exec.CommandContext(ctx, "docker", args...)
		cmd.Stdin = strings.NewReader(sql)
		var out, errb bytes.Buffer
		cmd.Stdout, cmd.Stderr = &out, &errb
		if err := cmd.Run(); err != nil {
			msg := strings.TrimSpace(errb.String())
			if msg == "" {
				msg = err.Error()
			}
			return out.String(), fmt.Errorf("%s", clip(msg, 400))
		}
		return out.String(), nil
	}
}

type StoreStatus struct {
	OK        bool   `json:"ok"`
	Error     string `json:"error,omitempty"`
	Database  string `json:"database"`
	Source    string `json:"source"` // database | saved copy | environment | none
	CheckedAt string `json:"checkedAt,omitempty"`
}

// SubStore is the email list.
type SubStore struct {
	run      pgRun
	db       string
	snapshot string
	readOnly bool // monitor-only mode: never create or change anything

	mu      sync.RWMutex
	subs    []Subscriber
	status  StoreStatus
	changed chan struct{}
}

func newSubStore(run pgRun, db, snapshot string, readOnly bool) *SubStore {
	return &SubStore{run: run, db: db, snapshot: snapshot, readOnly: readOnly, changed: make(chan struct{}, 1),
		status: StoreStatus{Database: db, Source: "none", Error: "not checked yet"}}
}

// hiveConfigDir is where the service keeps its settings (the same folder as its env file).
func hiveConfigDir() string {
	if d := os.Getenv("XDG_CONFIG_HOME"); d != "" {
		return filepath.Join(d, "sabit-hive")
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, ".config", "sabit-hive")
}

const schemaSQL = `
CREATE TABLE IF NOT EXISTS notify_subscribers (
  id           BIGSERIAL PRIMARY KEY,
  email        TEXT NOT NULL CHECK (email ~ '^[^[:space:]<>@,;"]+@[^[:space:]<>@,;"]+$'),
  name         TEXT NOT NULL DEFAULT '',
  enabled      BOOLEAN NOT NULL DEFAULT true,
  all_projects BOOLEAN NOT NULL DEFAULT true,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_sent_at TIMESTAMPTZ,
  last_error   TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS notify_subscribers_email_key ON notify_subscribers (lower(email));
CREATE TABLE IF NOT EXISTS notify_subscriber_projects (
  subscriber_id BIGINT NOT NULL REFERENCES notify_subscribers(id) ON DELETE CASCADE,
  project       TEXT NOT NULL,
  PRIMARY KEY (subscriber_id, project)
);
CREATE TABLE IF NOT EXISTS hive_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`

const createDBSQL = `
SELECT format('CREATE DATABASE %I', :'dbname') WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = :'dbname') \gexec
SELECT format('REVOKE CONNECT ON DATABASE %I FROM PUBLIC', :'dbname') \gexec
`

const listSQL = `
SELECT COALESCE(json_agg(s ORDER BY lower(s.email)), '[]'::json) FROM (
  SELECT n.id, n.email, n.name, n.enabled, n.all_projects AS "allProjects",
         COALESCE((SELECT json_agg(p.project ORDER BY p.project) FROM notify_subscriber_projects p WHERE p.subscriber_id = n.id), '[]'::json) AS projects,
         to_char(n.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "createdAt",
         to_char(n.last_sent_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "lastSentAt",
         n.last_error AS "lastError"
  FROM notify_subscribers n) s;
`

// Init creates the database and the tables, and imports the addresses of SWARM_EMAIL_TO once. After that the
// database is the only source: the variable is not read again.
func (s *SubStore) Init(ctx context.Context, seed []string) error {
	if s.readOnly {
		return nil
	}
	cctx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	if _, err := s.run(cctx, "postgres", createDBSQL, map[string]string{"dbname": s.db}); err != nil {
		return fmt.Errorf("create the database: %w", err)
	}
	if _, err := s.run(cctx, s.db, schemaSQL, nil); err != nil {
		return fmt.Errorf("create the tables: %w", err)
	}
	clean := []string{}
	for _, a := range seed {
		if a = strings.TrimSpace(a); a != "" && addrOnly.MatchString(a) {
			clean = append(clean, a)
		}
	}
	js, _ := json.Marshal(clean)
	out, err := s.run(cctx, s.db, `
WITH marker AS (INSERT INTO hive_meta (key, value) VALUES ('imported_email_to', 'done') ON CONFLICT DO NOTHING RETURNING 1),
     ins AS (INSERT INTO notify_subscribers (email) SELECT e FROM jsonb_array_elements_text(:'emails'::jsonb) AS e, marker ON CONFLICT DO NOTHING RETURNING 1)
SELECT (SELECT count(*) FROM marker) || ' ' || (SELECT count(*) FROM ins);
`, map[string]string{"emails": string(js)})
	if err != nil {
		return fmt.Errorf("import SWARM_EMAIL_TO: %w", err)
	}
	if f := strings.Fields(out); len(f) == 2 && f[0] == "1" {
		log.Printf("email list: imported %s address(es) from SWARM_EMAIL_TO into database %s; from now on the list is managed in the monitor and the variable is ignored", f[1], s.db)
	}
	return nil
}

// Refresh reads the list from the database. On failure the last good copy stays in use.
func (s *SubStore) Refresh(ctx context.Context) error {
	cctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	out, err := s.run(cctx, s.db, listSQL, nil)
	now := time.Now().UTC().Format(time.RFC3339)
	if err == nil {
		var subs []Subscriber
		if err = json.Unmarshal([]byte(strings.TrimSpace(out)), &subs); err != nil {
			err = fmt.Errorf("unexpected answer from the database: %w", err)
		} else {
			for i := range subs {
				if subs[i].Projects == nil {
					subs[i].Projects = []string{}
				}
			}
			s.mu.Lock()
			s.subs = subs
			s.status = StoreStatus{OK: true, Database: s.db, Source: "database", CheckedAt: now}
			s.mu.Unlock()
			s.writeSnapshot(subs)
			return nil
		}
	}
	s.mu.Lock()
	src := s.status.Source
	if src == "database" {
		src = "saved copy"
	}
	s.status = StoreStatus{OK: false, Error: err.Error(), Database: s.db, Source: src, CheckedAt: now}
	s.mu.Unlock()
	return fmt.Errorf("%w: %v", ErrUnavailable, err)
}

func (s *SubStore) writeSnapshot(subs []Subscriber) {
	if s.snapshot == "" || s.readOnly {
		return
	}
	b, _ := json.MarshalIndent(subs, "", "  ")
	if err := os.MkdirAll(filepath.Dir(s.snapshot), 0o700); err != nil {
		log.Printf("email list: cannot save a copy: %v", err)
		return
	}
	tmp := s.snapshot + ".tmp"
	if err := os.WriteFile(tmp, append(b, '\n'), 0o600); err == nil {
		err = os.Rename(tmp, s.snapshot)
	}
}

// LoadFallback fills the in-memory copy from the saved snapshot, or from SWARM_EMAIL_TO when there is none, so a
// hive that starts while the database is down still knows whom to write to.
func (s *SubStore) LoadFallback(envTo []string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.subs) > 0 {
		return
	}
	if b, err := os.ReadFile(s.snapshot); err == nil {
		var subs []Subscriber
		if json.Unmarshal(b, &subs) == nil {
			s.subs = subs
			s.status.Source = "saved copy"
			return
		}
	}
	for i, a := range envTo {
		if a = strings.TrimSpace(a); a != "" && addrOnly.MatchString(a) {
			s.subs = append(s.subs, Subscriber{ID: int64(-1 - i), Email: a, Enabled: true, AllProjects: true, Projects: []string{}})
		}
	}
	if len(s.subs) > 0 {
		s.status.Source = "environment"
	}
}

// Run keeps the copy fresh and notices when the database comes back.
func (s *SubStore) Run(ctx context.Context, seed []string) {
	s.LoadFallback(seed)
	wasUp := false
	for ctx.Err() == nil {
		if !wasUp {
			if err := s.Init(ctx, seed); err != nil {
				s.setDown(err)
			}
		}
		err := s.Refresh(ctx)
		if err != nil && wasUp {
			log.Printf("email list: %v. The last copy keeps being used.", err)
		} else if err == nil && !wasUp {
			n := len(s.List())
			log.Printf("email list: %d subscriber(s) in database %s", n, s.db)
		} else if err != nil && !wasUp {
			log.Printf("email list: %v. Using the %s until the database is back.", err, s.Status().Source)
		}
		wasUp = err == nil
		select {
		case <-ctx.Done():
			return
		case <-time.After(storeRefreshEvery):
		case <-s.changed:
		}
	}
}

func (s *SubStore) setDown(err error) {
	s.mu.Lock()
	s.status.OK, s.status.Error = false, err.Error()
	s.status.CheckedAt = time.Now().UTC().Format(time.RFC3339)
	s.mu.Unlock()
}

func (s *SubStore) Status() StoreStatus {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.status
}

func (s *SubStore) List() []Subscriber {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return append([]Subscriber{}, s.subs...)
}

// RecipientsFor returns the enabled subscribers who want mail about this project.
func (s *SubStore) RecipientsFor(project string) []Subscriber {
	var out []Subscriber
	for _, r := range s.List() {
		if !r.Enabled {
			continue
		}
		if r.AllProjects {
			out = append(out, r)
			continue
		}
		for _, p := range r.Projects {
			if p == project {
				out = append(out, r)
				break
			}
		}
	}
	return out
}

func (s *SubStore) writable() error {
	if s.readOnly {
		return inputError("this monitor is read-only")
	}
	if st := s.Status(); !st.OK {
		return fmt.Errorf("%w: %s", ErrUnavailable, st.Error)
	}
	return nil
}

func boolStr(b bool) string { return strconv.FormatBool(b) }

func (s *SubStore) mutate(ctx context.Context, sql string, vars map[string]string) (string, error) {
	cctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	out, err := s.run(cctx, s.db, sql, vars)
	if err != nil {
		if strings.Contains(err.Error(), "notify_subscribers_email_key") || strings.Contains(err.Error(), "duplicate key") {
			return "", ErrDuplicate
		}
		return "", fmt.Errorf("%w: %v", ErrUnavailable, err)
	}
	return strings.TrimSpace(out), nil
}

func (s *SubStore) Add(ctx context.Context, in SubscriberInput) (Subscriber, error) {
	if err := s.writable(); err != nil {
		return Subscriber{}, err
	}
	if len(s.List()) >= maxSubscribers {
		return Subscriber{}, inputError(fmt.Sprintf("the list is full (%d addresses)", maxSubscribers))
	}
	js, _ := json.Marshal(append([]string{}, in.Projects...))
	out, err := s.mutate(ctx, `
WITH s AS (INSERT INTO notify_subscribers (email, name, enabled, all_projects)
           VALUES (:'email', :'name', :'enabled'::boolean, :'all'::boolean) RETURNING id),
     p AS (INSERT INTO notify_subscriber_projects (subscriber_id, project)
           SELECT s.id, x FROM s, jsonb_array_elements_text(:'projects'::jsonb) AS x ON CONFLICT DO NOTHING)
SELECT id FROM s;
`, map[string]string{"email": in.Email, "name": in.Name, "enabled": boolStr(in.Enabled), "all": boolStr(in.AllProjects), "projects": string(js)})
	if err != nil {
		return Subscriber{}, err
	}
	id, _ := strconv.ParseInt(strings.Fields(out + " 0")[0], 10, 64)
	return s.refreshAndGet(ctx, id)
}

func (s *SubStore) Update(ctx context.Context, id int64, in SubscriberInput) (Subscriber, error) {
	if err := s.writable(); err != nil {
		return Subscriber{}, err
	}
	js, _ := json.Marshal(append([]string{}, in.Projects...))
	out, err := s.mutate(ctx, `
SELECT count(*) = 1 AS found FROM notify_subscribers WHERE id = :'id'::bigint \gset
\if :found
BEGIN;
UPDATE notify_subscribers SET email = :'email', name = :'name', enabled = :'enabled'::boolean, all_projects = :'all'::boolean WHERE id = :'id'::bigint;
DELETE FROM notify_subscriber_projects WHERE subscriber_id = :'id'::bigint;
INSERT INTO notify_subscriber_projects (subscriber_id, project)
  SELECT :'id'::bigint, x FROM jsonb_array_elements_text(:'projects'::jsonb) AS x ON CONFLICT DO NOTHING;
COMMIT;
\echo UPDATED
\else
\echo NOTFOUND
\endif
`, map[string]string{"id": strconv.FormatInt(id, 10), "email": in.Email, "name": in.Name, "enabled": boolStr(in.Enabled), "all": boolStr(in.AllProjects), "projects": string(js)})
	if err != nil {
		return Subscriber{}, err
	}
	if !strings.Contains(out, "UPDATED") {
		return Subscriber{}, ErrNotFound
	}
	return s.refreshAndGet(ctx, id)
}

func (s *SubStore) Delete(ctx context.Context, id int64) error {
	if err := s.writable(); err != nil {
		return err
	}
	out, err := s.mutate(ctx, `DELETE FROM notify_subscribers WHERE id = :'id'::bigint RETURNING id;`, map[string]string{"id": strconv.FormatInt(id, 10)})
	if err != nil {
		return err
	}
	if out == "" {
		return ErrNotFound
	}
	s.Refresh(ctx)
	return nil
}

func (s *SubStore) refreshAndGet(ctx context.Context, id int64) (Subscriber, error) {
	if err := s.Refresh(ctx); err != nil {
		return Subscriber{}, err
	}
	for _, r := range s.List() {
		if r.ID == id {
			return r, nil
		}
	}
	return Subscriber{}, ErrNotFound
}

func (s *SubStore) Get(id int64) (Subscriber, bool) {
	for _, r := range s.List() {
		if r.ID == id {
			return r, true
		}
	}
	return Subscriber{}, false
}

// RecordResult notes the outcome of a delivery on the subscriber. It never blocks mail: a database that is down
// just means the note is lost.
func (s *SubStore) RecordResult(id int64, sendErr error) {
	if id <= 0 || s.readOnly || !s.Status().OK {
		return
	}
	msg := ""
	if sendErr != nil {
		msg = clip(sendErr.Error(), 400)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if _, err := s.run(ctx, s.db, `
UPDATE notify_subscribers SET last_error = :'err',
  last_sent_at = CASE WHEN :'err' = '' THEN now() ELSE last_sent_at END WHERE id = :'id'::bigint;
`, map[string]string{"id": strconv.FormatInt(id, 10), "err": msg}); err != nil {
		return
	}
	s.mu.Lock()
	for i := range s.subs {
		if s.subs[i].ID == id {
			s.subs[i].LastError = msg
			if msg == "" {
				now := time.Now().UTC().Format(time.RFC3339)
				s.subs[i].LastSentAt = &now
			}
		}
	}
	s.mu.Unlock()
}

// ForgetProject removes a deleted project from every "only these projects" choice.
func (s *SubStore) ForgetProject(project string) {
	if s.readOnly || !s.Status().OK {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if _, err := s.run(ctx, s.db, `DELETE FROM notify_subscriber_projects WHERE project = :'project';`, map[string]string{"project": project}); err == nil {
		s.Refresh(ctx)
	}
}

// Poke makes the background loop refresh now.
func (s *SubStore) Poke() {
	select {
	case s.changed <- struct{}{}:
	default:
	}
}
