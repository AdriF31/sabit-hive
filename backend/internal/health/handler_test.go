package health_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"example.com/app/backend/internal/health"
)

func TestGetHealth_REQ000_ReturnsOK(t *testing.T) {
	mux := http.NewServeMux()
	health.NewHandler().Register(mux)

	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/v1/health", nil))

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
	if got := strings.TrimSpace(rec.Body.String()); got != `{"status":"ok"}` {
		t.Fatalf("body = %s", got)
	}
}
