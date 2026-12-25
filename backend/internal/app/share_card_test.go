package app_test

// Share card (000060) integration tests: owner customises the
// "Bagikan Novel" card via PATCH /author/novels/{slug}/share-card,
// the result is readable on the public detail/list and author
// novels payloads, non-owners are refused, and invalid enum/length
// values are specific 400s. Shares the app_test server/schema.

import (
	"net/http"
	"strings"
	"testing"
)

// shareCardOf extracts novel.share_card from a {"novel": ...}
// response (detail / PATCH), failing on any other shape.
func shareCardOf(t *testing.T, res response) map[string]any {
	t.Helper()
	novel, _ := res.body["novel"].(map[string]any)
	card, _ := novel["share_card"].(map[string]any)
	if card == nil {
		t.Fatalf("novel.share_card missing: %d %s", res.status, res.raw)
	}
	return card
}

func wantShareCard(t *testing.T, card map[string]any, headline, quote, theme, layout string) {
	t.Helper()
	if card["headline"] != headline || card["quote"] != quote ||
		card["theme"] != theme || card["layout"] != layout {
		t.Fatalf("share_card = %v, want headline=%q quote=%q theme=%q layout=%q",
			card, headline, quote, theme, layout)
	}
}

func TestShareCardOwnerUpdateAndPublicDetail(t *testing.T) {
	setup(t)
	authorAccess, _, _ := register(t, "author", "id")
	slug := makeStudioNovel(t, authorAccess)

	// Defaults ride on the public detail before any customisation.
	res := do(t, "GET", "/api/v1/novels/"+slug, "", nil)
	if res.status != http.StatusOK {
		t.Fatalf("public detail: %d %s", res.status, res.raw)
	}
	wantShareCard(t, shareCardOf(t, res), "", "", "ice", "classic")

	// Owner updates all four fields; response is the updated novel
	// (same shape as PATCH /author/novels/{slug}).
	res = do(t, "PATCH", "/api/v1/author/novels/"+slug+"/share-card", authorAccess,
		map[string]any{
			"headline": "Laut yang Berdetak",
			"quote":    "Setiap ombak menyimpan satu rahasia.",
			"theme":    "rose",
			"layout":   "bold",
		})
	if res.status != http.StatusOK {
		t.Fatalf("patch share-card: %d %s", res.status, res.raw)
	}
	wantShareCard(t, shareCardOf(t, res),
		"Laut yang Berdetak", "Setiap ombak menyimpan satu rahasia.", "rose", "bold")

	// Readable anonymously on the public detail…
	res = do(t, "GET", "/api/v1/novels/"+slug, "", nil)
	wantShareCard(t, shareCardOf(t, res),
		"Laut yang Berdetak", "Setiap ombak menyimpan satu rahasia.", "rose", "bold")

	// …in the catalogue list…
	listed := findBySlug(novelsOf(t, do(t, "GET", "/api/v1/novels?q="+slug, "", nil)), slug)
	if listed == nil {
		t.Fatalf("catalogue missing %s", slug)
	}
	card, _ := listed["share_card"].(map[string]any)
	wantShareCard(t, card,
		"Laut yang Berdetak", "Setiap ombak menyimpan satu rahasia.", "rose", "bold")

	// …and in the author's own novel list.
	mine := findBySlug(itemsOf(t, do(t, "GET", "/api/v1/author/novels", authorAccess, nil), "novels"), slug)
	if mine == nil {
		t.Fatalf("author novels missing %s", slug)
	}
	card, _ = mine["share_card"].(map[string]any)
	wantShareCard(t, card,
		"Laut yang Berdetak", "Setiap ombak menyimpan satu rahasia.", "rose", "bold")

	// Partial update: only theme changes, the rest survive.
	res = do(t, "PATCH", "/api/v1/author/novels/"+slug+"/share-card", authorAccess,
		map[string]any{"theme": "graphite"})
	if res.status != http.StatusOK {
		t.Fatalf("partial patch: %d %s", res.status, res.raw)
	}
	wantShareCard(t, shareCardOf(t, res),
		"Laut yang Berdetak", "Setiap ombak menyimpan satu rahasia.", "graphite", "bold")

	// Explicit "" clears headline/quote without touching theme/layout.
	res = do(t, "PATCH", "/api/v1/author/novels/"+slug+"/share-card", authorAccess,
		map[string]any{"headline": "", "quote": ""})
	if res.status != http.StatusOK {
		t.Fatalf("clear patch: %d %s", res.status, res.raw)
	}
	wantShareCard(t, shareCardOf(t, res), "", "", "graphite", "bold")
}

func TestShareCardForbiddenAndValidation(t *testing.T) {
	setup(t)
	authorAccess, _, _ := register(t, "author", "id")
	otherAccess, _, _ := register(t, "author", "id")
	readerAccess, _, _ := register(t, "reader", "id")
	slug := makeStudioNovel(t, authorAccess)
	path := "/api/v1/author/novels/" + slug + "/share-card"

	// Non-owners (another author, a reader) are refused; anonymous
	// gets 401 from requireAuth; unknown slug is a clean 404.
	for name, token := range map[string]string{"other author": otherAccess, "reader": readerAccess} {
		res := do(t, "PATCH", path, token, map[string]any{"headline": "Bajakan"})
		if res.status != http.StatusForbidden || res.body["error"] != "forbidden" {
			t.Fatalf("%s patch: %d %s, want 403 forbidden", name, res.status, res.raw)
		}
	}
	if res := do(t, "PATCH", path, "", map[string]any{"headline": "x"}); res.status != http.StatusUnauthorized {
		t.Fatalf("anonymous patch: %d %s, want 401", res.status, res.raw)
	}
	res := do(t, "PATCH", "/api/v1/author/novels/tidak-ada-novel-ini/share-card",
		authorAccess, map[string]any{"headline": "x"})
	if res.status != http.StatusNotFound || res.body["error"] != "novel_not_found" {
		t.Fatalf("unknown slug: %d %s, want 404 novel_not_found", res.status, res.raw)
	}

	// Invalid enum / over-length values: specific 400 codes, and
	// nothing is written (checked via detail below).
	invalid := []struct {
		name string
		body map[string]any
		code string
	}{
		{"theme", map[string]any{"theme": "neon"}, "invalid_share_theme"},
		{"layout", map[string]any{"layout": "fancy"}, "invalid_share_layout"},
		{"empty theme", map[string]any{"theme": ""}, "invalid_share_theme"},
		{"headline 81 runes", map[string]any{"headline": strings.Repeat("é", 81)}, "share_headline_too_long"},
		{"quote 201 runes", map[string]any{"quote": strings.Repeat("é", 201)}, "share_quote_too_long"},
		{"empty body", map[string]any{}, "invalid_body"},
		{"unknown field", map[string]any{"warna": "ice"}, "invalid_body"},
	}
	for _, tc := range invalid {
		res := do(t, "PATCH", path, authorAccess, tc.body)
		if res.status != http.StatusBadRequest || res.body["error"] != tc.code {
			t.Fatalf("invalid %s: %d %s, want 400 %s", tc.name, res.status, res.raw, tc.code)
		}
	}
	res = do(t, "GET", "/api/v1/novels/"+slug, "", nil)
	wantShareCard(t, shareCardOf(t, res), "", "", "ice", "classic")

	// Boundary lengths (80 / 200 runes, multibyte) are accepted.
	res = do(t, "PATCH", path, authorAccess, map[string]any{
		"headline": strings.Repeat("é", 80),
		"quote":    strings.Repeat("é", 200),
		"theme":    "paper",
		"layout":   "minimal",
	})
	if res.status != http.StatusOK {
		t.Fatalf("boundary patch: %d %s", res.status, res.raw)
	}
	wantShareCard(t, shareCardOf(t, res),
		strings.Repeat("é", 80), strings.Repeat("é", 200), "paper", "minimal")
}
