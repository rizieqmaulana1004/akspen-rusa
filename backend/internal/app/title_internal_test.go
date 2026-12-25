package app

// Title cap (15 words): whitespace-split counting, shared by
// create novel, patch novel, and fanfic creation.

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestTitleWordCount(t *testing.T) {
	if maxTitleWords != 15 {
		t.Fatalf("maxTitleWords = %d, want 15", maxTitleWords)
	}
	cases := map[string]int{
		"":                              0,
		"   \n\t  ":                     0,
		"Senja":                         1,
		"  Senja   di\nPeron\tTua  ":    4,
		"Satu-Dua Tiga.":                2,
		"Twenty Thousand Leagues Under": 4,
	}
	for in, want := range cases {
		if got := titleWordCount(in); got != want {
			t.Errorf("titleWordCount(%q) = %d, want %d", in, got, want)
		}
	}
}

func TestRejectTitleTooLong(t *testing.T) {
	words := func(n int) string {
		return strings.TrimSpace(strings.Repeat("kata ", n))
	}
	for _, n := range []int{0, 1, 14, 15} {
		rec := httptest.NewRecorder()
		if rejectTitleTooLong(rec, words(n)) {
			t.Errorf("%d words: rejected, want allowed", n)
		}
	}
	rec := httptest.NewRecorder()
	if !rejectTitleTooLong(rec, words(16)) {
		t.Fatal("16 words: allowed, want rejected")
	}
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400", rec.Code)
	}
	var body map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body["error"] != "title_too_long" || body["words"] != float64(16) ||
		body["max_words"] != float64(15) {
		t.Fatalf("body = %v, want title_too_long words=16 max_words=15", body)
	}
	if msg, _ := body["message"].(string); !strings.Contains(msg, "15 kata") {
		t.Fatalf("message = %q, want it to name the 15-word cap", msg)
	}
}
