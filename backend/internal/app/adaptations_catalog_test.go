package app

import (
	"encoding/json"
	"net/url"
	"strings"
	"testing"
)

// Filter mapping: each ?kind= pulls exactly its sources. Fanfic is
// the only kind fed by two tables (accepted fanfic novels +
// published fanfic adaptations); translation never appears.
func TestCatalogSourcesForKind(t *testing.T) {
	cases := map[string]catalogSources{
		"novel":     {Novels: true},
		"comic":     {Comic: true},
		"audiobook": {Audiobook: true},
		"fanfic":    {FanficNovels: true, FanficAdaptations: true},
		"all": {Novels: true, FanficNovels: true, Comic: true,
			Audiobook: true, FanficAdaptations: true},
	}
	for kind, want := range cases {
		if got := sourcesForKind(kind); got != want {
			t.Errorf("sourcesForKind(%q) = %+v, want %+v", kind, got, want)
		}
	}
}

// The assembled UNION must contain exactly the branches for the
// kind, and every branch must carry the adult gate — a branch
// without it would leak 18+ works into the catalogue.
func TestCatalogUnionBranchesAndAdultGate(t *testing.T) {
	branchCount := func(kind string) int {
		return strings.Count(catalogUnion(kind), "UNION ALL") + 1
	}
	for kind, want := range map[string]int{
		"novel": 1, "comic": 1, "audiobook": 1, "fanfic": 2, "all": 5,
	} {
		if got := branchCount(kind); got != want {
			t.Errorf("catalogUnion(%q) branches = %d, want %d", kind, got, want)
		}
		union := catalogUnion(kind)
		if gates := strings.Count(union, "($1 OR NOT "+adultNovelPredicate+")"); gates != want {
			t.Errorf("catalogUnion(%q) adult gates = %d, want %d (one per branch)",
				kind, gates, want)
		}
		if strings.Contains(union, "translation") {
			t.Errorf("catalogUnion(%q) must not surface translations", kind)
		}
		// The outer SELECT reads work_kind/id/... by name, and
		// Postgres takes UNION column names from the FIRST branch —
		// so every branch that can come first needs the aliases.
		for _, alias := range []string{
			"AS work_kind", "AS slug_or_id", "AS creator_name",
			"AS source_novel_title", "AS chapter_count",
		} {
			if !strings.Contains(union, alias) {
				t.Errorf("catalogUnion(%q) missing column alias %q", kind, alias)
			}
		}
	}

	novel := catalogUnion("novel")
	for _, want := range []string{
		"n.fanfic_of_novel_id IS NULL",
		"n.original_novel_id IS NULL",
		publicNovelPredicate,
	} {
		if !strings.Contains(novel, want) {
			t.Errorf("novel branch missing %q", want)
		}
	}
	comic := catalogUnion("comic")
	for _, want := range []string{
		"a.kind = 'comic'", "a.status = 'published'",
		"a.price_per_chapter", "a.is_recommended",
		"adaptation_chapters", publicNovelPredicate,
	} {
		if !strings.Contains(comic, want) {
			t.Errorf("comic branch missing %q", want)
		}
	}
	fanfic := catalogUnion("fanfic")
	for _, want := range []string{
		"n.fanfic_status = 'accepted'", "a.kind = 'fanfic'",
	} {
		if !strings.Contains(fanfic, want) {
			t.Errorf("fanfic union missing %q", want)
		}
	}
}

func TestParseCatalogParams(t *testing.T) {
	ok := []struct {
		query string
		want  catalogParams
	}{
		{"", catalogParams{Kind: "all", Limit: 20}},
		{"kind=comic", catalogParams{Kind: "comic", Limit: 20}},
		{"kind=FANFIC&language=EN", catalogParams{Kind: "fanfic", Language: "en", Limit: 20}},
		{"kind=audiobook&language=pt-br&limit=60&offset=120",
			catalogParams{Kind: "audiobook", Language: "pt-br", Limit: 60, Offset: 120}},
		// limit above the cap clamps to 60, it is not an error.
		{"limit=500", catalogParams{Kind: "all", Limit: catalogMaxLimit}},
		{"limit=61", catalogParams{Kind: "all", Limit: catalogMaxLimit}},
	}
	for _, c := range ok {
		q, _ := url.ParseQuery(c.query)
		got, valid := parseCatalogParams(q)
		if !valid || got != c.want {
			t.Errorf("parseCatalogParams(%q) = %+v, %v; want %+v, true",
				c.query, got, valid, c.want)
		}
	}
	for _, query := range []string{
		"kind=translation", "kind=manga", "kind=novels",
		"language=english!", "language=e", "language=123",
		"limit=0", "limit=-5", "limit=abc",
		"offset=-1", "offset=abc", "offset=100001",
	} {
		q, _ := url.ParseQuery(query)
		if _, valid := parseCatalogParams(q); valid {
			t.Errorf("parseCatalogParams(%q) valid, want invalid", query)
		}
	}
}

func TestValidComicPages(t *testing.T) {
	upload := "/uploads/comics/" + strings.Repeat("a", 32) + ".jpg"
	coverUpload := "/uploads/covers/" + strings.Repeat("0123456789abcdef", 2) + ".webp"
	valid := [][]string{
		{upload},
		{coverUpload, "https://cdn.example.com/comic/p2.png"},
		{"https://cdn.example.com/comic/p1.JPG?w=1200"}, // signed CDN query ok
		{"https://images.example.co.id/abc123"},          // extensionless CDN ok
		{"https://localhost:8443/pages/p1.jpeg"},         // dev host
	}
	for _, pages := range valid {
		if !validComicPages(pages) {
			t.Errorf("validComicPages(%q) = false, want true", pages)
		}
	}
	// Exactly at the cap is fine, one over is not.
	atCap := make([]string, maxComicPages)
	for i := range atCap {
		atCap[i] = upload
	}
	if !validComicPages(atCap) {
		t.Errorf("validComicPages(%d pages) = false, want true", maxComicPages)
	}
	if validComicPages(append(atCap, upload)) {
		t.Errorf("validComicPages(%d pages) = true, want false", maxComicPages+1)
	}

	invalid := [][]string{
		nil,
		{},
		{""},
		{" " + upload},
		{"http://cdn.example.com/p1.jpg"},              // https only
		{"//cdn.example.com/p1.jpg"},                   // protocol-relative
		{"javascript:alert(1)"},
		{"data:image/png;base64,iVBORw0KGgo="},
		{"https://user:pass@cdn.example.com/p1.jpg"},   // credentials
		{"https://intranet/p1.jpg"},                    // bare hostname
		{"https://cdn.example.com/p1.svg"},             // scriptable image
		{"https://cdn.example.com/p1.html"},
		{"https://cdn.example.com/p1.php"},
		{"/uploads/comics/../../etc/passwd"},           // traversal
		{"/uploads/comics/" + strings.Repeat("a", 32) + ".svg"},
		{"/uploads/comics/" + strings.Repeat("a", 32) + ".php"},
		{"/uploads/comics/page1.jpg"},                  // invented name
		{"/uploads/comics/" + strings.Repeat("A", 32) + ".jpg"}, // uploads are lowercase hex
		{"/etc/passwd"},
		{upload, "http://cdn.example.com/p2.jpg"}, // one bad page poisons the list
		{"https://cdn.example.com/" + strings.Repeat("a", 2048) + ".jpg"}, // too long
	}
	for _, pages := range invalid {
		if validComicPages(pages) {
			t.Errorf("validComicPages(%q) = true, want false", pages)
		}
	}
}

func TestValidComicPagesJSON(t *testing.T) {
	upload := "/uploads/comics/" + strings.Repeat("b", 32) + ".png"
	good, _ := json.Marshal([]string{upload})
	if !validComicPagesJSON(good) {
		t.Errorf("validComicPagesJSON(%s) = false, want true", good)
	}
	for _, raw := range []string{
		``, `null`, `[]`, `{}`, `"x"`, `[123]`, `[null]`,
		`["http://cdn.example.com/p1.jpg"]`,
	} {
		if validComicPagesJSON(json.RawMessage(raw)) {
			t.Errorf("validComicPagesJSON(%s) = true, want false", raw)
		}
	}
}
