package app

// Synopsis cap (200 words): whitespace-split counting, shared by
// create novel, patch novel, and fanfic creation.

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestSynopsisWordCount(t *testing.T) {
	if maxSynopsisWords != 200 {
		t.Fatalf("maxSynopsisWords = %d, want 200", maxSynopsisWords)
	}
	cases := map[string]int{
		"":                              0,
		"   \n\t  ":                     0,
		"satu":                          1,
		"  satu   dua\n\ntiga\tempat  ": 4,
		"satu-dua tiga.":                2,
	}
	for in, want := range cases {
		if got := synopsisWordCount(in); got != want {
			t.Errorf("synopsisWordCount(%q) = %d, want %d", in, got, want)
		}
	}
}

func TestRejectSynopsisTooLong(t *testing.T) {
	words := func(n int) string {
		return strings.TrimSpace(strings.Repeat("kata ", n))
	}
	for _, n := range []int{0, 199, 200} {
		rec := httptest.NewRecorder()
		if rejectSynopsisTooLong(rec, words(n)) {
			t.Errorf("%d words: rejected, want allowed", n)
		}
	}
	rec := httptest.NewRecorder()
	if !rejectSynopsisTooLong(rec, words(201)) {
		t.Fatal("201 words: allowed, want rejected")
	}
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400", rec.Code)
	}
	var body map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body["error"] != "synopsis_too_long" || body["words"] != float64(201) ||
		body["max_words"] != float64(200) {
		t.Fatalf("body = %v, want synopsis_too_long words=201 max_words=200", body)
	}
	if msg, _ := body["message"].(string); !strings.Contains(msg, "200 kata") {
		t.Fatalf("message = %q, want it to name the 200-word cap", msg)
	}
}
