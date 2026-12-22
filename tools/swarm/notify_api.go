package main

import (
	"context"
	"errors"
	"net/http"
	"sort"
	"strconv"
	"time"
)

type smtpView struct {
	Configured bool   `json:"configured"`
	Host       string `json:"host,omitempty"`
	Port       string `json:"port,omitempty"`
	Security   string `json:"security,omitempty"`
	From       string `json:"from,omitempty"`
}

// notifyRoutes serves the email list for the monitor's Notifications dialog. The SMTP password is never sent.
func (v *Server) notifyRoutes(mux *http.ServeMux) {
	projects := func() []string {
		var names []string
		for _, p := range v.M.list() {
			names = append(names, p.Name)
		}
		sort.Strings(names)
		return names
	}
	known := func(name string) bool { return v.M.Get(name) != nil }
	fail := func(w http.ResponseWriter, err error) {
		var in inputError
		switch {
		case errors.As(err, &in):
			http.Error(w, err.Error(), http.StatusBadRequest)
		case errors.Is(err, ErrDuplicate):
			http.Error(w, err.Error(), http.StatusConflict)
		case errors.Is(err, ErrNotFound):
			http.Error(w, err.Error(), http.StatusNotFound)
		case errors.Is(err, ErrUnavailable):
			http.Error(w, err.Error(), http.StatusServiceUnavailable)
		default:
			http.Error(w, err.Error(), http.StatusInternalServerError)
		}
	}
	state := func() map[string]any {
		sm := smtpView{}
		if c := v.Email; c != nil {
			sm = smtpView{Configured: true, Host: c.Host, Port: c.Port, Security: c.Security, From: c.From}
		}
		subs := []Subscriber{}
		st := StoreStatus{Source: "none", Error: "the email list is not available"}
		if v.Subs != nil {
			subs, st = v.Subs.List(), v.Subs.Status()
		}
		return map[string]any{"smtp": sm, "store": st, "subscribers": subs, "projects": projects(), "readOnly": v.NoRun,
			"editable": !v.NoRun && st.OK && st.Source == "database"}
	}
	subID := func(w http.ResponseWriter, r *http.Request) (int64, bool) {
		id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil || id <= 0 {
			http.Error(w, "no such subscriber", http.StatusNotFound)
			return 0, false
		}
		return id, true
	}
	mux.HandleFunc("GET /api/notifications", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, state())
	})
	// Check the database now instead of waiting for the next background refresh.
	mux.HandleFunc("POST /api/notifications/refresh", func(w http.ResponseWriter, r *http.Request) {
		if v.Subs != nil {
			ctx, cancel := context.WithTimeout(r.Context(), 25*time.Second)
			defer cancel()
			if !v.Subs.Status().OK {
				v.Subs.Init(ctx, nil) // it may have come back without the tables
			}
			v.Subs.Refresh(ctx)
		}
		writeJSON(w, state())
	})
	mux.HandleFunc("POST /api/notifications/subscribers", func(w http.ResponseWriter, r *http.Request) {
		var in SubscriberInput
		if v.Subs == nil || !decode(w, r, &in) {
			return
		}
		if err := in.clean(known); err != nil {
			fail(w, err)
			return
		}
		sub, err := v.Subs.Add(r.Context(), in)
		if err != nil {
			fail(w, err)
			return
		}
		writeJSON(w, map[string]any{"subscriber": sub, "state": state()})
	})
	mux.HandleFunc("POST /api/notifications/subscribers/{id}", func(w http.ResponseWriter, r *http.Request) {
		id, ok := subID(w, r)
		var in SubscriberInput
		if !ok || v.Subs == nil || !decode(w, r, &in) {
			return
		}
		if err := in.clean(known); err != nil {
			fail(w, err)
			return
		}
		sub, err := v.Subs.Update(r.Context(), id, in)
		if err != nil {
			fail(w, err)
			return
		}
		writeJSON(w, map[string]any{"subscriber": sub, "state": state()})
	})
	mux.HandleFunc("POST /api/notifications/subscribers/{id}/delete", func(w http.ResponseWriter, r *http.Request) {
		id, ok := subID(w, r)
		if !ok || v.Subs == nil {
			return
		}
		if err := v.Subs.Delete(r.Context(), id); err != nil {
			fail(w, err)
			return
		}
		writeJSON(w, state())
	})
	mux.HandleFunc("POST /api/notifications/subscribers/{id}/test", func(w http.ResponseWriter, r *http.Request) {
		id, ok := subID(w, r)
		if !ok || v.Subs == nil {
			return
		}
		sub, found := v.Subs.Get(id)
		if !found {
			fail(w, ErrNotFound)
			return
		}
		if v.Email == nil {
			http.Error(w, "email is not set up: set SWARM_SMTP_HOST and SWARM_SMTP_FROM in the service settings and restart", http.StatusConflict)
			return
		}
		cc := *v.Email
		cc.To = []string{sub.Email}
		cc.backoff = nil
		ctx, cancel := context.WithTimeout(r.Context(), 90*time.Second)
		defer cancel()
		err := cc.SendTest(ctx)
		v.Subs.RecordResult(sub.ID, err)
		if err != nil {
			http.Error(w, "the test email was not sent: "+err.Error(), http.StatusBadGateway)
			return
		}
		writeJSON(w, state())
	})
}
