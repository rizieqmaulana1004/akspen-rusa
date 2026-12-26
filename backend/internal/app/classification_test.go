package app_test

// Classification system tests (migration 000006): taxonomy endpoint,
// facet-tag AND filtering, status/country filters, rating/latest sort,
// author tag assignment + validation, PATCH replace semantics.

import (
	"fmt"
	"math"
	"net/http"
	"strings"
	"testing"
	"time"
)

func slugsOf(novels []map[string]any) map[string]bool {
	out := map[string]bool{}
	for _, n := range novels {
		if slug, ok := n["slug"].(string); ok {
			out[slug] = true
		}
	}
	return out
}

func TestClassificationTaxonomyAndFilters(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)

	// Taxonomy: grouped by facet in display order, bilingual labels.
	res := do(t, "GET", "/api/v1/tags", "", nil)
	if res.status != 200 {
		t.Fatalf("list tags: %d %s", res.status, res.raw)
	}
	facets, _ := res.body["facets"].([]any)
	// 000047: genre is a dynamic facet too, listed first.
	if len(facets) != 12 {
		t.Fatalf("facets = %d, want 12: %s", len(facets), res.raw)
	}
	first := facets[0].(map[string]any)
	if first["facet"] != "genre" {
		t.Fatalf("first facet = %v, want genre", first["facet"])
	}
	foundBadass := false
	totalTags := 0
	for _, f := range facets {
		group := f.(map[string]any)
		for _, raw := range group["tags"].([]any) {
			tag := raw.(map[string]any)
			totalTags++
			if tag["slug"] == "badass" && tag["facet"] == "mc_type" &&
				tag["label_id"] == "Sangar" && tag["label_en"] == "Badass" {
				foundBadass = true
			}
			if tag["label_id"] == "" || tag["label_en"] == "" {
				t.Fatalf("tag missing bilingual label: %v", tag)
			}
		}
	}
	if !foundBadass || totalTags < 60 {
		t.Fatalf("taxonomy incomplete: badass=%v total=%d", foundBadass, totalTags)
	}

	// Seed novel detail carries country + tags with labels.
	res = do(t, "GET", "/api/v1/novels/senja-di-pelabuhan-sunda", "", nil)
	novel, _ := res.body["novel"].(map[string]any)
	if res.status != 200 || novel["country"] != "ID" {
		t.Fatalf("senja country: %d %s", res.status, res.raw)
	}
	tagSlugs := map[string]bool{}
	for _, raw := range novel["tags"].([]any) {
		tagSlugs[raw.(map[string]any)["slug"].(string)] = true
	}
	for _, want := range []string{"quiet", "family", "port-city", "female-lead", "age-13"} {
		if !tagSlugs[want] {
			t.Fatalf("senja tags missing %q: %v", want, tagSlugs)
		}
	}

	// Unique tag isolates exactly one seed novel.
	got := novelsOf(t, do(t, "GET", "/api/v1/novels?tags=port-city", "", nil))
	if len(got) != 1 || got[0]["slug"] != "senja-di-pelabuhan-sunda" {
		t.Fatalf("tags=port-city: %v", slugsOf(got))
	}

	// AND semantics across facets.
	got = novelsOf(t, do(t, "GET",
		"/api/v1/novels?tags=second-chance,heartwarming&country=ID", "", nil))
	slugs := slugsOf(got)
	for _, want := range []string{
		"surat-untuk-nirmala", "gema-lembah-anai", "peron-terakhir-pukul-enam",
	} {
		if !slugs[want] {
			t.Fatalf("second-chance+heartwarming missing %s: %v", want, slugs)
		}
	}
	if slugs["senja-di-pelabuhan-sunda"] {
		t.Fatalf("AND filter leaked senja (no second-chance): %v", slugs)
	}

	// Primary categories combine: completed Indonesian romance = Nirmala.
	got = novelsOf(t, do(t, "GET",
		"/api/v1/novels?status=completed&country=ID&genre=romance", "", nil))
	if len(got) != 1 || got[0]["slug"] != "surat-untuk-nirmala" {
		t.Fatalf("status+country+genre: %v", slugsOf(got))
	}
	// Ongoing + daily update frequency = Peron + Tinta among seeds.
	got = novelsOf(t, do(t, "GET",
		"/api/v1/novels?status=ongoing&tags=daily&country=ID&language=id", "", nil))
	slugs = slugsOf(got)
	if !slugs["peron-terakhir-pukul-enam"] || !slugs["tinta-di-tengah-malam"] ||
		slugs["senja-di-pelabuhan-sunda"] {
		t.Fatalf("ongoing+daily: %v", slugs)
	}

	// Unknown (well-formed) tag slug: clean empty result, not an error.
	got = novelsOf(t, do(t, "GET", "/api/v1/novels?tags=tag-yang-tidak-ada", "", nil))
	if len(got) != 0 {
		t.Fatalf("unknown tag filter: %d novels, want 0", len(got))
	}
	// Malformed filter values are 400.
	for _, path := range []string{
		"/api/v1/novels?tags=Bad_Tag!",
		"/api/v1/novels?status=finished",
		"/api/v1/novels?country=Indonesia",
		"/api/v1/novels?country=I1",
	} {
		if res := do(t, "GET", path, "", nil); res.status != 400 {
			t.Fatalf("%s: %d, want 400", path, res.status)
		}
	}

	// Sorts: rating = Wilson lower bound of likes/reads descending
	// (000013, no longer legacy rating_avg); latest is accepted.
	got = novelsOf(t, do(t, "GET", "/api/v1/novels?sort=rating&country=ID", "", nil))
	if len(got) < 2 {
		t.Fatalf("sort=rating: %d novels", len(got))
	}
	wilson := func(n map[string]any) float64 {
		reads, _ := n["reads_count"].(float64)
		likes, _ := n["likes_count"].(float64)
		if reads == 0 {
			return -1
		}
		p := math.Min(1, likes/reads)
		z := 1.96
		return (p + z*z/(2*reads) -
			z*math.Sqrt((p*(1-p)+z*z/(4*reads))/reads)) / (1 + z*z/reads)
	}
	for i := 1; i < len(got); i++ {
		if wilson(got[i]) > wilson(got[i-1])+1e-9 {
			t.Fatalf("sort=rating not Wilson-descending at %d: %v > %v",
				i, wilson(got[i]), wilson(got[i-1]))
		}
	}
	if res := do(t, "GET", "/api/v1/novels?sort=latest", "", nil); res.status != 200 {
		t.Fatalf("sort=latest: %d %s", res.status, res.raw)
	}
}

func TestAuthorTagAssignmentAndPatch(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorAccess, _, _ := register(t, "author", "id")
	otherAccess, _, _ := register(t, "author", "id")

	title := fmt.Sprintf("Klasifikasi Tes %d", time.Now().UnixNano()%1000000)
	res := do(t, "POST", "/api/v1/author/novels", authorAccess, map[string]any{
		"title": title, "genre": "fantasy", "language": "id", "country": "jp",
		"synopsis": "MC badass balas dendam.", "status": "ongoing",
		"tags": []string{"badass", "revenge", "age-18", "badass"},
	})
	novel, _ := res.body["novel"].(map[string]any)
	if res.status != http.StatusCreated || novel["country"] != "JP" {
		t.Fatalf("create with tags/country: %d %s", res.status, res.raw)
	}
	slug, _ := novel["slug"].(string)
	if tags, _ := novel["tags"].([]any); len(tags) != 3 {
		t.Fatalf("created novel tags = %v, want 3 deduped", novel["tags"])
	}

	if res := do(t, "PATCH", "/api/v1/author/novels/"+slug, authorAccess,
		map[string]any{"is_public": true}); res.status != 200 {
		t.Fatalf("toggle public: %d %s", res.status, res.raw)
	}
	// Filters find it by country + AND tags; a non-matching tag excludes it.
	// The novel is age-18, so the catalogue only shows it to a viewer
	// who opted in to adult content (000050) — guests never see it.
	if got := novelsOf(t, do(t, "GET",
		"/api/v1/novels?country=JP&tags=badass,revenge", "", nil)); slugsOf(got)[slug] {
		t.Fatalf("guest catalogue contains age-18 novel %s", slug)
	}
	if res := do(t, "PATCH", "/api/v1/me/profile", authorAccess,
		map[string]any{"show_adult_content": true}); res.status != 200 {
		t.Fatalf("opt in adult content: %d %s", res.status, res.raw)
	}
	got := novelsOf(t, do(t, "GET",
		"/api/v1/novels?country=JP&tags=badass,revenge", authorAccess, nil))
	if !slugsOf(got)[slug] {
		t.Fatalf("country=JP&tags=badass,revenge missing %s: %v", slug, slugsOf(got))
	}
	got = novelsOf(t, do(t, "GET", "/api/v1/novels?tags=badass,fluffy", authorAccess, nil))
	if slugsOf(got)[slug] {
		t.Fatalf("badass+fluffy must exclude %s (AND semantics)", slug)
	}

	// Unknown tag on create: 400 naming the slug, novel not created.
	res = do(t, "POST", "/api/v1/author/novels", authorAccess, map[string]any{
		"title": title + " Dua", "genre": "fantasy", "language": "id",
		"synopsis": "x", "tags": []string{"badass", "tag-ngawur"},
	})
	if res.status != 400 || !strings.Contains(res.raw, "tag-ngawur") {
		t.Fatalf("create unknown tag: %d %s, want 400 naming slug", res.status, res.raw)
	}
	// Invalid country on create: 400.
	res = do(t, "POST", "/api/v1/author/novels", authorAccess, map[string]any{
		"title": title + " Tiga", "genre": "fantasy", "language": "id",
		"country": "JPN", "synopsis": "x",
	})
	if res.status != 400 {
		t.Fatalf("create invalid country: %d, want 400", res.status)
	}

	// PATCH replaces the whole tag set + country (own novel only).
	res = do(t, "PATCH", "/api/v1/author/novels/"+slug, otherAccess, map[string]any{
		"tags": []string{"cold"},
	})
	if res.status != 403 {
		t.Fatalf("other author patch: %d, want 403", res.status)
	}
	res = do(t, "PATCH", "/api/v1/author/novels/"+slug, authorAccess, map[string]any{
		"country": "kr", "tags": []string{"cold", "ceo"},
	})
	novel, _ = res.body["novel"].(map[string]any)
	if res.status != 200 || novel["country"] != "KR" {
		t.Fatalf("patch country/tags: %d %s", res.status, res.raw)
	}
	if tags, _ := novel["tags"].([]any); len(tags) != 2 {
		t.Fatalf("patched tags = %v, want exactly cold+ceo", novel["tags"])
	}
	got = novelsOf(t, do(t, "GET", "/api/v1/novels?tags=badass&country=KR", "", nil))
	if slugsOf(got)[slug] {
		t.Fatalf("replaced tags still match old badass filter")
	}
	got = novelsOf(t, do(t, "GET", "/api/v1/novels?tags=cold,ceo&country=KR", "", nil))
	if !slugsOf(got)[slug] {
		t.Fatalf("patched novel not found by new tags/country")
	}
	// PATCH with unknown tag: 400, set unchanged.
	res = do(t, "PATCH", "/api/v1/author/novels/"+slug, authorAccess, map[string]any{
		"tags": []string{"tidak-ada-tag-ini"},
	})
	if res.status != 400 {
		t.Fatalf("patch unknown tag: %d, want 400", res.status)
	}
}
