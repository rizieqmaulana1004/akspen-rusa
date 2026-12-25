package app

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestServerErrorClassification(t *testing.T) {
	s := &server{}

	// Client disconnect: no response is attempted (and, by
	// construction in serverError, nothing is logged).
	rec := httptest.NewRecorder()
	s.serverError(rec, fmt.Errorf("query: %w", context.Canceled))
	if rec.Code != 499 || rec.Body.Len() != 0 {
		t.Errorf("canceled = %d body %q, want silent 499", rec.Code, rec.Body)
	}

	rec = httptest.NewRecorder()
	s.serverError(rec, fmt.Errorf("query: %w", context.DeadlineExceeded))
	if rec.Code != http.StatusServiceUnavailable {
		t.Errorf("deadline = %d, want 503", rec.Code)
	}
	if got := rec.Header().Get("Retry-After"); got != "2" {
		t.Errorf("Retry-After = %q, want 2", got)
	}

	rec = httptest.NewRecorder()
	s.serverError(rec, errors.New("boom"))
	if rec.Code != http.StatusInternalServerError {
		t.Errorf("generic = %d, want 500", rec.Code)
	}
}
