// Package health is the smallest example module: handler only, no service or store.
package health

import (
	"net/http"

	"example.com/app/backend/internal/platform/httpx"
)

// Handler serves the health endpoint.
type Handler struct{}

// NewHandler returns a Handler.
func NewHandler() *Handler { return &Handler{} }

// Register mounts the routes defined by operationId getHealth in docs/api/openapi.yaml.
func (h *Handler) Register(mux *http.ServeMux) {
	mux.HandleFunc("GET /v1/health", h.get)
}

func (h *Handler) get(w http.ResponseWriter, _ *http.Request) {
	httpx.WriteJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}
