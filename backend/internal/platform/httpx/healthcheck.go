package httpx

import (
	"context"
	"fmt"
	"net/http"
	"time"
)

// Healthcheck GETs url and returns an error unless it answers 200 within timeout.
// The API binary exposes it as `api healthcheck` so a distroless container (no shell, no curl)
// can declare a Docker HEALTHCHECK.
func Healthcheck(url string, timeout time.Duration) error {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return err
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("healthcheck %s: status %d", url, resp.StatusCode)
	}
	return nil
}
