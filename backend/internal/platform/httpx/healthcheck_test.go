package httpx_test

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"example.com/app/backend/internal/platform/httpx"
)

func TestHealthcheck_REQ000(t *testing.T) {
	ok := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) }))
	defer ok.Close()
	bad := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusInternalServerError) }))
	defer bad.Close()

	if err := httpx.Healthcheck(ok.URL, time.Second); err != nil {
		t.Fatalf("200 should pass: %v", err)
	}
	if err := httpx.Healthcheck(bad.URL, time.Second); err == nil {
		t.Fatal("500 should fail")
	}
	if err := httpx.Healthcheck("http://127.0.0.1:1", 200*time.Millisecond); err == nil {
		t.Fatal("unreachable should fail")
	}
}
