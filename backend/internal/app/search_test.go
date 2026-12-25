package app_test

// Search-card backend tests: query logging (anonymous + attributed),
// normalization feeding the popular aggregation, validation, and the
// seeded popular terms on a fresh database.

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"
)

func popularQueries(t *testing.T, path string) []map[string]any {
	t.Helper()
	return itemsOf(t, do(t, "GET", path, "", nil), "queries")
}

func TestSearchLogAndPopular(t *testing.T) {
	setup(t)
	token, _, user := register(t, "reader", "id")
	term := fmt.Sprintf("uji-cari-%d", time.Now().UnixNano())

	// Anonymous log works; normalization trims/lowercases/collapses.
	res := do(t, "POST", "/api/v1/search/log", "", map[string]any{
		"query": "  " + strings.ToUpper(term) + "   Novel ",
	})
	if res.status != 201 || res.body["ok"] != true ||
		res.body["query"] != term+" novel" {
		t.Fatalf("anonymous log: %d %s", res.status, res.raw)
	}

	// Logged-in log is attributed to the user.
	res = do(t, "POST", "/api/v1/search/log", token, map[string]any{"query": term})
	if res.status != 201 {
		t.Fatalf("authed log: %d %s", res.status, res.raw)
	}
	var attributed int
	err := testPool.QueryRow(context.Background(),
		`SELECT count(*) FROM search_queries WHERE query = $1 AND user_id = $2`,
		term, user["id"]).Scan(&attributed)
	if err != nil || attributed != 1 {
		t.Fatalf("attributed rows = %d, err = %v; want 1", attributed, err)
	}

	// Repeat the term so it outranks one-off queries, then aggregate.
	for i := 0; i < 4; i++ {
		if res := do(t, "POST", "/api/v1/search/log", "", map[string]any{
			"query": term,
		}); res.status != 201 {
			t.Fatalf("repeat log #%d: %d %s", i, res.status, res.raw)
		}
	}
	found := false
	for _, q := range popularQueries(t, "/api/v1/search/popular?limit=20") {
		if q["query"] == term {
			found = true
			if q["count"] != float64(5) {
				t.Fatalf("popular count for %q = %v, want 5", term, q["count"])
			}
		}
	}
	if !found {
		t.Fatalf("term %q missing from popular list", term)
	}

	// Seed terms keep a fresh database's section non-empty.
	seeded := false
	for _, q := range popularQueries(t, "/api/v1/search/popular?limit=20") {
		if q["query"] == "senja" {
			seeded = true
		}
	}
	if !seeded {
		t.Fatal("seed term 'senja' missing from popular list")
	}
}

func TestSearchLogValidation(t *testing.T) {
	setup(t)
	for _, tc := range []struct {
		name    string
		payload map[string]any
	}{
		{"empty", map[string]any{"query": ""}},
		{"whitespace only", map[string]any{"query": "   "}},
		{"too long", map[string]any{"query": strings.Repeat("a", 81)}},
		{"unknown field", map[string]any{"query": "senja", "amount": 9999}},
	} {
		res := do(t, "POST", "/api/v1/search/log", "", tc.payload)
		if res.status != 400 {
			t.Fatalf("%s: %d %s, want 400", tc.name, res.status, res.raw)
		}
	}

	// Exactly 80 runes is accepted.
	res := do(t, "POST", "/api/v1/search/log", "", map[string]any{
		"query": strings.Repeat("b", 80),
	})
	if res.status != 201 {
		t.Fatalf("80-rune query: %d %s, want 201", res.status, res.raw)
	}

	// Bad limit values are rejected; limit caps the list.
	if res := do(t, "GET", "/api/v1/search/popular?limit=0", "", nil); res.status != 400 {
		t.Fatalf("limit=0: %d, want 400", res.status)
	}
	if res := do(t, "GET", "/api/v1/search/popular?limit=abc", "", nil); res.status != 400 {
		t.Fatalf("limit=abc: %d, want 400", res.status)
	}
	if got := popularQueries(t, "/api/v1/search/popular?limit=3"); len(got) > 3 {
		t.Fatalf("limit=3 returned %d queries", len(got))
	}
}
