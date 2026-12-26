package app_test

// Acara catalogue (000061): dynamic events with category/genre
// slugs — admin create/patch normalisation + validation, and the
// GET /coins/events q/category/genre/status/sort/pagination/facets
// contract. Fixtures use run-unique slugs/titles so assertions stay
// exact even when other tests' events share the database.

import (
	"fmt"
	"net/url"
	"strings"
	"testing"
	"time"
)

func catalogEvents(t *testing.T, res response) []map[string]any {
	t.Helper()
	if res.status != 200 {
		t.Fatalf("list events: %d %s", res.status, res.raw)
	}
	raw, _ := res.body["events"].([]any)
	events := make([]map[string]any, 0, len(raw))
	for _, item := range raw {
		ev, _ := item.(map[string]any)
		events = append(events, ev)
	}
	return events
}

func catalogIDs(events []map[string]any) []string {
	ids := make([]string, 0, len(events))
	for _, ev := range events {
		id, _ := ev["id"].(string)
		ids = append(ids, id)
	}
	return ids
}

func facetCount(t *testing.T, res response, kind, value string) (float64, bool) {
	t.Helper()
	facets, _ := res.body["facets"].(map[string]any)
	list, _ := facets[kind].([]any)
	prevCount := float64(1 << 62)
	prevValue := ""
	for _, item := range list {
		f, _ := item.(map[string]any)
		v, _ := f["value"].(string)
		c, _ := f["count"].(float64)
		// Facets are ordered count desc, then value asc.
		if c > prevCount || (c == prevCount && prevValue != "" && v < prevValue) {
			t.Errorf("facets %s out of order at %q/%v after %q/%v: %s",
				kind, v, c, prevValue, prevCount, res.raw)
		}
		prevCount, prevValue = c, v
		if v == value {
			return c, true
		}
	}
	return 0, false
}

func TestCoinEventCatalog(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	ownerAccess, _ := makeStaff(t, "super_admin")
	readerAccess, _, _ := register(t, "reader", "id")

	suffix := fmt.Sprintf("%d", time.Now().UnixNano()%100000000)
	cat := "lomba-" + suffix // created via "Lomba <suffix>"
	genreFantasi := "fantasi-" + suffix
	genreRomansa := "romansa-" + suffix
	genreInactive := "arsip-" + suffix
	marker := "Katalog" + suffix
	now := time.Now()

	create := func(body map[string]any) map[string]any {
		t.Helper()
		res := do(t, "POST", "/api/v1/admin/coin-events", ownerAccess, body)
		if res.status != 201 {
			t.Fatalf("create event %v: %d %s", body["title_id"], res.status, res.raw)
		}
		ev, _ := res.body["event"].(map[string]any)
		return ev
	}
	base := func(title string, reward int, starts, ends time.Time) map[string]any {
		return map[string]any{
			"title_id": title, "event_type": "checkin_days",
			"target": 1, "reward_coins": reward,
			"starts_at": starts.Format(time.RFC3339),
			"ends_at":   ends.Format(time.RFC3339),
		}
	}

	// 1: ongoing lomba/fantasi (raw slugs need normalising).
	b1 := base(marker+" Lomba Fantasi", 50, now.Add(-time.Hour), now.Add(48*time.Hour))
	b1["description_id"] = "Tulis cerita naga terbaikmu"
	b1["category"] = "Lomba " + suffix
	b1["genre"] = "Fantasi_" + suffix
	ev1 := create(b1)
	if ev1["category"] != cat || ev1["genre"] != genreFantasi {
		t.Fatalf("normalised slugs: %v, want %s/%s", ev1, cat, genreFantasi)
	}
	// 2: ongoing lomba/romansa, highest reward, ends sooner.
	b2 := base(marker+" Lomba Romansa", 200, now.Add(-time.Hour), now.Add(24*time.Hour))
	b2["category"] = cat
	b2["genre"] = genreRomansa
	ev2 := create(b2)
	// 3: upcoming lomba/fantasi.
	b3 := base(marker+" Lomba Fantasi Berikutnya", 100,
		now.Add(24*time.Hour), now.Add(72*time.Hour))
	b3["category"] = cat
	b3["genre"] = genreFantasi
	ev3 := create(b3)
	// 4: ended lomba/fantasi.
	b4 := base(marker+" Lomba Fantasi Lalu", 10,
		now.Add(-72*time.Hour), now.Add(-24*time.Hour))
	b4["category"] = cat
	b4["genre"] = genreFantasi
	ev4 := create(b4)
	// 5: no category/genre sent -> defaults 'koin' / ''.
	ev5 := create(base(marker+" Koin Harian", 5,
		now.Add(-time.Hour), now.Add(24*time.Hour)))
	if ev5["category"] != "koin" || ev5["genre"] != "" {
		t.Fatalf("default slugs: %v, want koin/''", ev5)
	}
	// 6: inactive — invisible in list and facets.
	b6 := base(marker+" Arsip", 10, now.Add(-time.Hour), now.Add(24*time.Hour))
	b6["category"] = cat
	b6["genre"] = genreInactive
	b6["is_active"] = false
	create(b6)

	// Invalid slugs are rejected like any other invalid body.
	for name, patch := range map[string]map[string]any{
		"category punctuation": {"category": "lomba!"},
		"category empty":       {"category": ""},
		"category too long":    {"category": strings.Repeat("a", 61)},
		"genre punctuation":    {"genre": "fantasi!"},
	} {
		body := base(marker+" Invalid", 10, now.Add(-time.Hour), now.Add(time.Hour))
		for k, v := range patch {
			body[k] = v
		}
		if res := do(t, "POST", "/api/v1/admin/coin-events", ownerAccess,
			body); res.status != 400 {
			t.Errorf("create %s: %d %s, want 400", name, res.status, res.raw)
		}
	}

	// Reader checks in (progress 1) and claims event 1: it becomes
	// "done" for them while still ongoing by the clock.
	if res := do(t, "POST", "/api/v1/coins/check-in", readerAccess,
		map[string]any{}); res.status != 200 {
		t.Fatalf("check-in: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/coins/events/"+ev1["id"].(string)+"/claim",
		readerAccess, map[string]any{}); res.status != 200 {
		t.Fatalf("claim event1: %d %s", res.status, res.raw)
	}
	// Upcoming events still cannot be claimed.
	if res := do(t, "POST", "/api/v1/coins/events/"+ev3["id"].(string)+"/claim",
		readerAccess, map[string]any{}); res.status != 409 ||
		res.body["error"] != "event_not_started" {
		t.Errorf("claim upcoming: %d %s, want 409 event_not_started",
			res.status, res.raw)
	}

	list := func(params url.Values) response {
		t.Helper()
		path := "/api/v1/coins/events"
		if len(params) > 0 {
			path += "?" + params.Encode()
		}
		return do(t, "GET", path, readerAccess, nil)
	}
	ids := func(params url.Values) []string {
		t.Helper()
		return catalogIDs(catalogEvents(t, list(params)))
	}
	eq := func(name string, got, want []string) {
		t.Helper()
		if strings.Join(got, ",") != strings.Join(want, ",") {
			t.Errorf("%s: ids %v, want %v", name, got, want)
		}
	}
	id := func(ev map[string]any) string { s, _ := ev["id"].(string); return s }

	// Category filter (also normalised from the query side) and
	// the recommended order: ongoing ending soonest (2, 1), then
	// upcoming (3), then finished (4). Inactive 6 never appears.
	eq("category+recommended",
		ids(url.Values{"category": {"Lomba " + suffix}}),
		[]string{id(ev2), id(ev1), id(ev3), id(ev4)})
	// Genre filter across statuses.
	res := list(url.Values{"genre": {genreFantasi}})
	eq("genre", catalogIDs(catalogEvents(t, res)),
		[]string{id(ev1), id(ev3), id(ev4)})
	if res.body["total"] != float64(3) {
		t.Errorf("genre total: %s, want 3", res.raw)
	}
	// q: title marker (case-insensitive), description, genre slug.
	eq("q title", ids(url.Values{"q": {strings.ToUpper(marker)},
		"category": {cat}}),
		[]string{id(ev2), id(ev1), id(ev3), id(ev4)})
	eq("q description", ids(url.Values{"q": {"naga"}}), []string{id(ev1)})
	eq("q genre", ids(url.Values{"q": {genreRomansa}}), []string{id(ev2)})

	// Statuses within the category.
	eq("status ongoing", ids(url.Values{"category": {cat},
		"status": {"ongoing"}}), []string{id(ev2), id(ev1)})
	eq("status upcoming", ids(url.Values{"category": {cat},
		"status": {"upcoming"}}), []string{id(ev3)})
	// Done = ended (4) OR already claimed (1), recommended order
	// puts the claimed-but-ongoing one first.
	eq("status done", ids(url.Values{"category": {cat},
		"status": {"done"}}), []string{id(ev1), id(ev4)})
	// Claimable = ongoing + unclaimed + progress >= target: only 2
	// (1 already claimed, 3 upcoming, 4 ended).
	claimable := catalogEvents(t, list(url.Values{"category": {cat},
		"status": {"claimable"}}))
	eq("status claimable", catalogIDs(claimable), []string{id(ev2)})
	if len(claimable) == 1 && claimable[0]["progress"] != float64(1) {
		t.Errorf("claimable progress: %v, want 1", claimable[0])
	}

	// Sort by reward, then pagination over the same ordering.
	eq("sort reward", ids(url.Values{"category": {cat},
		"sort": {"reward"}}),
		[]string{id(ev2), id(ev3), id(ev1), id(ev4)})
	page1 := list(url.Values{"category": {cat}, "sort": {"reward"},
		"limit": {"2"}, "offset": {"0"}})
	eq("page 1", catalogIDs(catalogEvents(t, page1)),
		[]string{id(ev2), id(ev3)})
	if page1.body["total"] != float64(4) || page1.body["limit"] != float64(2) ||
		page1.body["offset"] != float64(0) {
		t.Errorf("page 1 meta: %s, want total 4 limit 2 offset 0", page1.raw)
	}
	page2 := list(url.Values{"category": {cat}, "sort": {"reward"},
		"limit": {"2"}, "offset": {"2"}})
	eq("page 2", catalogIDs(catalogEvents(t, page2)),
		[]string{id(ev1), id(ev4)})
	past := list(url.Values{"category": {cat}, "limit": {"2"},
		"offset": {"4"}})
	if got := catalogEvents(t, past); len(got) != 0 ||
		past.body["total"] != float64(4) {
		t.Errorf("past-end page: %s, want 0 events total 4", past.raw)
	}
	// limit/offset clamp instead of erroring.
	clamped := list(url.Values{"category": {cat}, "limit": {"999"},
		"offset": {"-3"}})
	if clamped.body["limit"] != float64(50) ||
		clamped.body["offset"] != float64(0) {
		t.Errorf("clamped meta: %s, want limit 50 offset 0", clamped.raw)
	}
	clamped = list(url.Values{"category": {cat}, "limit": {"0"}})
	if clamped.body["limit"] != float64(1) ||
		len(catalogEvents(t, clamped)) != 1 {
		t.Errorf("limit 0 clamp: %s, want limit 1, one event", clamped.raw)
	}

	// Facets ignore the filters above: counts over all active
	// events, inactive excluded, empty genre excluded.
	if c, ok := facetCount(t, page1, "categories", cat); !ok || c != 4 {
		t.Errorf("facet category %s: %v/%v, want 4 (inactive excluded)",
			cat, c, ok)
	}
	if c, ok := facetCount(t, page1, "genres", genreFantasi); !ok || c != 3 {
		t.Errorf("facet genre %s: %v/%v, want 3", genreFantasi, c, ok)
	}
	if c, ok := facetCount(t, page1, "genres", genreRomansa); !ok || c != 1 {
		t.Errorf("facet genre %s: %v/%v, want 1", genreRomansa, c, ok)
	}
	if _, ok := facetCount(t, page1, "genres", genreInactive); ok {
		t.Errorf("facet genre %s present, want inactive excluded", genreInactive)
	}
	if _, ok := facetCount(t, page1, "genres", ""); ok {
		t.Error("empty genre facet present, want excluded")
	}
	// Event rows carry the new fields.
	if ev := catalogEvents(t, page1)[0]; ev["category"] != cat ||
		ev["genre"] != genreRomansa {
		t.Errorf("event category/genre fields: %v", ev)
	}

	// Unknown status/sort and non-numeric paging are 400s.
	for name, params := range map[string]url.Values{
		"status": {"status": {"live"}},
		"sort":   {"sort": {"popular"}},
		"limit":  {"limit": {"abc"}},
		"offset": {"offset": {"1.5"}},
	} {
		res := list(params)
		want := "invalid_" + name
		if name == "limit" || name == "offset" {
			want = "invalid_query"
		}
		if res.status != 400 || res.body["error"] != want {
			t.Errorf("bad %s: %d %s, want 400 %s", name, res.status, res.raw, want)
		}
	}

	// PATCH is partial: genre only, category/title survive; the
	// new genre is normalised and filterable.
	genreDrama := "drama-" + suffix
	res = do(t, "PATCH", "/api/v1/admin/coin-events/"+id(ev2), ownerAccess,
		map[string]any{"genre": "Drama " + suffix})
	if res.status != 200 {
		t.Fatalf("patch genre: %d %s", res.status, res.raw)
	}
	patched, _ := res.body["event"].(map[string]any)
	if patched["genre"] != genreDrama || patched["category"] != cat ||
		patched["title_id"] != ev2["title_id"] {
		t.Errorf("patched event: %v, want genre %s, category/title kept",
			patched, genreDrama)
	}
	eq("genre after patch", ids(url.Values{"genre": {genreDrama}}),
		[]string{id(ev2)})
	// Invalid PATCH slug rejected, stored value untouched.
	if res := do(t, "PATCH", "/api/v1/admin/coin-events/"+id(ev2),
		ownerAccess, map[string]any{"category": "lomba!"}); res.status != 400 {
		t.Errorf("patch invalid category: %d %s, want 400", res.status, res.raw)
	}
	eq("category after invalid patch", ids(url.Values{"genre": {genreDrama}}),
		[]string{id(ev2)})
}
