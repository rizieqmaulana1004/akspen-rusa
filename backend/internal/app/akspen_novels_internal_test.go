package app

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestValidateAkspenChapterNumbers(t *testing.T) {
	publishable := map[int]string{1: "a", 2: "b", 5: "e"}
	if bad := validateAkspenChapterNumbers([]int{1, 5, 5}, publishable); len(bad) != 0 {
		t.Fatalf("valid numbers rejected: %v", bad)
	}
	bad := validateAkspenChapterNumbers([]int{1, 3, 4, 3}, publishable)
	if len(bad) != 2 || bad[0] != 3 || bad[1] != 4 {
		t.Fatalf("bad = %v, want [3 4]", bad)
	}
	if bad := validateAkspenChapterNumbers(nil, publishable); len(bad) != 0 {
		t.Fatalf("empty request must be valid (publish all): %v", bad)
	}
}

func TestValidAkspenRating(t *testing.T) {
	for rating, want := range map[int]bool{
		-1: false, 0: false, 1: true, 3: true, 5: true, 6: false,
	} {
		if got := validAkspenRating(rating); got != want {
			t.Errorf("rating %d = %v, want %v", rating, got, want)
		}
	}
}

func TestAkspenCatalogSortAllowlist(t *testing.T) {
	for _, sort := range []string{"", "latest", "newest", "popular",
		"likes", "rating", "title"} {
		if _, ok := akspenCatalogSort(sort); !ok {
			t.Errorf("sort %q must be allowed", sort)
		}
	}
	for _, sort := range []string{"reads_count; DROP TABLE novels",
		"random", "price"} {
		if _, ok := akspenCatalogSort(sort); ok {
			t.Errorf("sort %q must be rejected", sort)
		}
	}
}

func TestAkspenPublishedVisible(t *testing.T) {
	base := akspenNovelRow{PubStatus: "published"}
	if !base.publishedVisible() {
		t.Fatal("published novel must be visible")
	}
	for name, mutate := range map[string]func(*akspenNovelRow){
		"unpublished":     func(r *akspenNovelRow) { r.PubStatus = "unpublished" },
		"taken_down":      func(r *akspenNovelRow) { r.PubStatus = "taken_down" },
		"never":           func(r *akspenNovelRow) { r.PubStatus = "" },
		"deleted":         func(r *akspenNovelRow) { r.Deleted = true },
		"legacy_takedown": func(r *akspenNovelRow) { r.LegacyTakedown = true },
		"dev_seed":        func(r *akspenNovelRow) { r.DevSeed = true },
		"fanfic_blocked":  func(r *akspenNovelRow) { r.FanficBlocked = true },
		"author_gone":     func(r *akspenNovelRow) { r.AuthorGone = true },
	} {
		row := base
		mutate(&row)
		if row.publishedVisible() {
			t.Errorf("%s must not be visible", name)
		}
	}
}

func TestAkspenPaginationClamps(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet,
		"/api/v1/akspen-novels?limit=9999&offset=-5", nil)
	limit, offset := akspenPagination(req)
	if limit != 60 || offset != 0 {
		t.Fatalf("limit/offset = %d/%d, want 60/0", limit, offset)
	}
	req = httptest.NewRequest(http.MethodGet, "/api/v1/akspen-novels", nil)
	limit, offset = akspenPagination(req)
	if limit != 24 || offset != 0 {
		t.Fatalf("default limit/offset = %d/%d, want 24/0", limit, offset)
	}
}

func TestParseAkspenSchedule(t *testing.T) {
	now := time.Date(2026, 12, 28, 7, 0, 0, 0, time.UTC)
	valid := map[string]time.Time{
		"2026-12-28T07:00:01Z":      now.Add(time.Second),
		"2026-12-29T07:00:00.500Z":  now.Add(24*time.Hour + 500*time.Millisecond),
		"2026-12-29T14:00:00+07:00": now.Add(24 * time.Hour),
		// Tepat batas 366 hari masih boleh.
		now.Add(366 * 24 * time.Hour).Format(time.RFC3339): now.Add(366 * 24 * time.Hour),
	}
	for raw, want := range valid {
		got, ok := parseAkspenSchedule(raw, now)
		if !ok || !got.Equal(want) {
			t.Errorf("parseAkspenSchedule(%q) = %v, %v; want %v, true",
				raw, got, ok, want)
		}
	}
	for _, raw := range []string{
		"", "besok", "2026-12-29", "2026-12-29 07:00:00",
		"2026-12-28T07:00:00Z", // tepat now: bukan masa depan
		"2026-12-28T06:59:59Z", // masa lalu
		now.Add(366*24*time.Hour + time.Second).Format(time.RFC3339),
	} {
		if got, ok := parseAkspenSchedule(raw, now); ok {
			t.Errorf("parseAkspenSchedule(%q) = %v, true; want invalid",
				raw, got)
		}
	}
}
