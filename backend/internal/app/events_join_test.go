package app_test

// Event page cards (000070, Maulana 2026-12-17): admin banner,
// participants + idempotent join, pure status=ended tab, and the
// community post share counter.

import (
	"fmt"
	"net/url"
	"strings"
	"testing"
	"time"
)

func TestCoinEventBannerJoinAndEnded(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	ownerAccess, _ := makeStaff(t, "super_admin")
	readerAccess, _, _ := register(t, "reader", "id")
	otherAccess, _, _ := register(t, "reader", "id")

	suffix := fmt.Sprintf("%d", time.Now().UnixNano()%100000000)
	now := time.Now()
	banner := "/uploads/banners/" + strings.Repeat("a", 32) + ".jpg"

	create := func(title string, starts, ends time.Time, extra map[string]any) map[string]any {
		t.Helper()
		body := map[string]any{
			"title_id": title, "event_type": "checkin_days",
			"target": 1, "reward_coins": 10,
			"starts_at": starts.Format(time.RFC3339),
			"ends_at":   ends.Format(time.RFC3339),
		}
		for k, v := range extra {
			body[k] = v
		}
		res := do(t, "POST", "/api/v1/admin/coin-events", ownerAccess, body)
		if res.status != 201 {
			t.Fatalf("create %s: %d %s", title, res.status, res.raw)
		}
		ev, _ := res.body["event"].(map[string]any)
		return ev
	}

	ongoing := create("JoinOngoing"+suffix, now.Add(-time.Hour),
		now.Add(48*time.Hour), map[string]any{"banner_url": banner})
	if ongoing["banner_url"] != banner {
		t.Fatalf("banner_url = %v, want %s", ongoing["banner_url"], banner)
	}
	upcoming := create("JoinUpcoming"+suffix, now.Add(24*time.Hour),
		now.Add(72*time.Hour), nil)
	ended := create("JoinEnded"+suffix, now.Add(-72*time.Hour),
		now.Add(-time.Hour), nil)

	// External banner hotlinks are rejected.
	bad := do(t, "POST", "/api/v1/admin/coin-events", ownerAccess,
		map[string]any{
			"title_id": "JoinBad" + suffix, "event_type": "checkin_days",
			"target": 1, "reward_coins": 10,
			"starts_at":  now.Add(-time.Hour).Format(time.RFC3339),
			"ends_at":    now.Add(time.Hour).Format(time.RFC3339),
			"banner_url": "https://example.com/banner.jpg",
		})
	if bad.status != 400 {
		t.Errorf("external banner: %d %s, want 400", bad.status, bad.raw)
	}

	join := func(access, id string) response {
		t.Helper()
		return do(t, "POST", "/api/v1/coins/events/"+id+"/join", access,
			map[string]any{})
	}

	// Join ongoing twice: idempotent, count stays 1.
	for i := 0; i < 2; i++ {
		res := join(readerAccess, ongoing["id"].(string))
		if res.status != 200 || res.body["joined"] != true ||
			res.body["participants_count"] != float64(1) {
			t.Fatalf("join ongoing #%d: %d %s", i, res.status, res.raw)
		}
	}
	// A second participant raises the count.
	if res := join(otherAccess, ongoing["id"].(string)); res.status != 200 ||
		res.body["participants_count"] != float64(2) {
		t.Fatalf("join other: %d %s", res.status, res.raw)
	}
	// Upcoming may be joined early; ended rejects; staff join
	// like members (upcoming, so ongoing counts stay put).
	if res := join(readerAccess, upcoming["id"].(string)); res.status != 200 {
		t.Errorf("join upcoming: %d %s, want 200", res.status, res.raw)
	}
	if res := join(readerAccess, ended["id"].(string)); res.status != 409 ||
		res.body["error"] != "event_ended" {
		t.Errorf("join ended: %d %s, want 409 event_ended", res.status, res.raw)
	}
	if res := join(ownerAccess, upcoming["id"].(string)); res.status != 200 ||
		res.body["joined"] != true {
		t.Errorf("staff join: %d %s, want 200 joined", res.status, res.raw)
	}

	list := func(status string) []map[string]any {
		t.Helper()
		params := url.Values{
			"status": {status}, "q": {suffix}, "limit": {"50"},
		}
		return catalogEvents(t, do(t, "GET",
			"/api/v1/coins/events?"+params.Encode(), readerAccess, nil))
	}
	byID := func(events []map[string]any, id string) map[string]any {
		for _, ev := range events {
			if ev["id"] == id {
				return ev
			}
		}
		return nil
	}

	// Ongoing list carries banner, participants, joined.
	ev := byID(list("ongoing"), ongoing["id"].(string))
	if ev == nil {
		t.Fatal("ongoing event missing from ongoing list")
	}
	if ev["banner_url"] != banner || ev["participants_count"] != float64(2) ||
		ev["joined"] != true {
		t.Errorf("ongoing card fields: %v", ev)
	}
	// status=ended is pure ends_at < now: only the ended event,
	// even though the reader also joined ongoing/upcoming ones.
	endedList := list("ended")
	if len(endedList) != 1 || endedList[0]["id"] != ended["id"] {
		t.Errorf("ended list = %v, want only the ended event", catalogIDs(endedList))
	}
	if ev := byID(list("upcoming"), upcoming["id"].(string)); ev == nil ||
		ev["joined"] != true {
		t.Errorf("upcoming joined state: %v", ev)
	}
}

func TestPostShareCount(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorAccess, _, _ := register(t, "reader", "id")

	res := do(t, "POST", "/api/v1/posts", authorAccess,
		map[string]any{"body": "Rekomendasi novel untuk dibagikan"})
	if res.status != 201 && res.status != 200 {
		t.Fatalf("create post: %d %s", res.status, res.raw)
	}
	post, _ := res.body["post"].(map[string]any)
	if post == nil {
		post = res.body
	}
	id, _ := post["id"].(string)
	if id == "" {
		t.Fatalf("post id missing: %s", res.raw)
	}
	if post["share_count"] != float64(0) {
		t.Errorf("initial share_count = %v, want 0", post["share_count"])
	}
	// Guests may share the public feed; each press counts once.
	for want := 1; want <= 2; want++ {
		res := do(t, "POST", "/api/v1/posts/"+id+"/share", "",
			map[string]any{})
		if res.status != 200 || res.body["share_count"] != float64(want) {
			t.Fatalf("share #%d: %d %s", want, res.status, res.raw)
		}
	}
	res = do(t, "GET", "/api/v1/posts/"+id, "", nil)
	post, _ = res.body["post"].(map[string]any)
	if post == nil || post["share_count"] != float64(2) {
		t.Errorf("detail share_count: %s", res.raw)
	}
}
