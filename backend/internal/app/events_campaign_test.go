package app_test

// Campaign reusable admin (000079): kontes fansart syarat like
// (peringkat dari like asli, bayar pemenang sekali klik
// idempoten), campaign jenis baru + audiens/template/berulang,
// hapus permanen vs nonaktif, toggle check-in/referral/streak.

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"
)

func TestReusableCampaignsAndFansartContest(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	ownerAccess, _ := makeStaff(t, "super_admin")
	authorToken, _, _ := register(t, "author", "id")
	creatorToken, _, _ := register(t, "reader", "id")
	likerToken, _, _ := register(t, "reader", "id")
	liker2Token, _, _ := register(t, "reader", "id")
	suffix := fmt.Sprintf("%d", time.Now().UnixNano()%100000000)
	now := time.Now()

	slug := makeNovel(t, authorToken, []int{5}, []bool{false})
	if res := do(t, "PATCH", "/api/v1/author/novels/"+slug, authorToken,
		map[string]any{"is_public": true}); res.status != 200 {
		t.Fatalf("toggle public: %d %s", res.status, res.raw)
	}
	novelRes := do(t, "GET", "/api/v1/novels/"+slug, "", nil)
	novel, _ := novelRes.body["novel"].(map[string]any)
	novelID, _ := novel["id"].(string)

	up := cpUploadImage(t, creatorToken)
	imageURL, _ := up.body["image_url"].(string)
	post := cpCreate(t, creatorToken, map[string]any{
		"body": "Fansart kontes " + suffix, "kind": "fansart",
		"image_url": imageURL, "novel_slug": slug,
	})
	postID, _ := post["id"].(string)
	for _, tok := range []string{likerToken, liker2Token} {
		if res := do(t, "POST", "/api/v1/posts/"+postID+"/like", tok,
			map[string]any{}); res.status != 200 {
			t.Fatalf("like post: %d %s", res.status, res.raw)
		}
	}

	create := func(body map[string]any) map[string]any {
		t.Helper()
		res := do(t, "POST", "/api/v1/admin/coin-events", ownerAccess, body)
		if res.status != 201 {
			t.Fatalf("create event: %d %s", res.status, res.raw)
		}
		ev, _ := res.body["event"].(map[string]any)
		return ev
	}

	// Kontes fansart syarat like, terikat novel, sudah berakhir.
	contest := create(map[string]any{
		"title_id": "Kontes Fansart " + suffix, "event_type": "fansart_contest",
		"audience": "reader", "template": "banner", "category": "lomba",
		"contest_metric": "likes", "contest_novel_id": novelID,
		"winner_count": 1, "target": 1, "reward_coins": 50,
		"starts_at": now.Add(-48 * time.Hour).Format(time.RFC3339),
		"ends_at":   now.Add(time.Hour).Format(time.RFC3339),
	})
	contestID, _ := contest["id"].(string)
	if contest["contest_metric"] != "likes" ||
		contest["template"] != "banner" {
		t.Fatalf("contest shape: %v", contest)
	}
	// Peringkat: 2 like asli, peringkat 1.
	res := do(t, "GET", "/api/v1/admin/coin-events/"+contestID+"/contest",
		ownerAccess, nil)
	entries, _ := res.body["entries"].([]any)
	if res.status != 200 || len(entries) != 1 {
		t.Fatalf("contest ranking: %d %s", res.status, res.raw)
	}
	entry, _ := entries[0].(map[string]any)
	if entry["rank"] != float64(1) || entry["metric_value"] != float64(2) ||
		entry["post_id"] != postID {
		t.Fatalf("contest entry: %v", entry)
	}
	// Admin mengakhiri periode, lalu bayar pemenang. Jeda agar
	// post+like benar-benar di dalam periode yang diakhiri.
	time.Sleep(3 * time.Second)
	if res := do(t, "PATCH", "/api/v1/admin/coin-events/"+contestID,
		ownerAccess, map[string]any{
			"ends_at": time.Now().Add(-time.Second).Format(time.RFC3339),
		}); res.status != 200 {
		t.Fatalf("end contest: %d %s", res.status, res.raw)
	}
	// Klaim sendiri ditolak; admin bayar sekali, klik ulang idempoten.
	if res := do(t, "POST", "/api/v1/coins/events/"+contestID+"/claim",
		creatorToken, map[string]any{}); res.status != 409 {
		t.Fatalf("contest self-claim: %d %s, want 409", res.status, res.raw)
	}
	balanceOf := func(token string) float64 {
		t.Helper()
		res := do(t, "GET", "/api/v1/me/coins", token, nil)
		bal, _ := res.body["balance"].(float64)
		return bal
	}
	before := balanceOf(creatorToken)
	for i := 0; i < 2; i++ {
		res := do(t, "POST",
			"/api/v1/admin/coin-events/"+contestID+"/pay-winners",
			ownerAccess, map[string]any{})
		if res.status != 200 {
			t.Fatalf("pay winners #%d: %d %s", i, res.status, res.raw)
		}
	}
	if got := balanceOf(creatorToken); got != before+50 {
		t.Fatalf("winner balance = %v, want %v (paid once)", got, before+50)
	}

	// Campaign berulang jenis baru tampil untuk pembaca saja.
	weekly := create(map[string]any{
		"title_id": "Like Mingguan " + suffix, "event_type": "give_likes",
		"audience": "reader", "template": "row", "recurrence": "weekly",
		"max_participants": 1, "target": 1, "reward_coins": 5,
		"starts_at": now.Add(-time.Hour).Format(time.RFC3339),
		"ends_at":   now.Add(7 * 24 * time.Hour).Format(time.RFC3339),
	})
	weeklyID, _ := weekly["id"].(string)
	list := catalogEvents(t, do(t, "GET",
		"/api/v1/coins/events?status=ongoing&audience=reader&q="+suffix,
		likerToken, nil))
	found := false
	for _, ev := range list {
		if ev["id"] == weeklyID {
			found = true
			if ev["progress"] != float64(1) || ev["template"] != "row" {
				t.Fatalf("weekly like progress: %v", ev)
			}
		}
	}
	if !found {
		t.Fatal("weekly campaign missing from reader list")
	}
	creatorList := catalogEvents(t, do(t, "GET",
		"/api/v1/coins/events?status=ongoing&audience=creator&q="+suffix,
		likerToken, nil))
	for _, ev := range creatorList {
		if ev["id"] == weeklyID {
			t.Fatal("reader campaign leaked into creator audience")
		}
	}
	// Batas peserta 1: peserta kedua ditolak penuh.
	if res := do(t, "POST", "/api/v1/coins/events/"+weeklyID+"/join",
		likerToken, map[string]any{}); res.status != 200 {
		t.Fatalf("join first: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/coins/events/"+weeklyID+"/join",
		liker2Token, map[string]any{}); res.status != 409 ||
		!strings.Contains(res.raw, "event_full") {
		t.Fatalf("join over limit: %d %s, want event_full", res.status, res.raw)
	}
	// Klaim mingguan sekali per periode.
	if res := do(t, "POST", "/api/v1/coins/events/"+weeklyID+"/claim",
		likerToken, map[string]any{}); res.status != 200 {
		t.Fatalf("claim weekly: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/coins/events/"+weeklyID+"/claim",
		likerToken, map[string]any{}); res.status != 409 {
		t.Fatalf("reclaim same period: %d %s, want 409", res.status, res.raw)
	}
	// Sudah ada klaim: hapus hanya menonaktifkan.
	res = do(t, "DELETE", "/api/v1/admin/coin-events/"+weeklyID,
		ownerAccess, nil)
	if res.status != 200 || res.body["deleted"] != false ||
		res.body["deactivated"] != true {
		t.Fatalf("delete claimed event: %d %s", res.status, res.raw)
	}

	// Toggle campaign bawaan: check-in berhenti, saldo utuh,
	// lalu diadakan lagi.
	setRates := func(body map[string]any) {
		t.Helper()
		if res := do(t, "PATCH", "/api/v1/admin/rates", ownerAccess,
			body); res.status != 200 {
			t.Fatalf("patch rates: %d %s", res.status, res.raw)
		}
	}
	setRates(map[string]any{"checkin_enabled": false,
		"referral_enabled": false, "streak_enabled": false})
	freshToken, _, _ := register(t, "reader", "id")
	before = balanceOf(freshToken)
	res = do(t, "POST", "/api/v1/me/streak/check-in", freshToken,
		map[string]any{})
	if res.status != 200 || res.body["checkin_coins"] != float64(0) {
		t.Fatalf("check-in disabled: %d %s", res.status, res.raw)
	}
	if got := balanceOf(freshToken); got != before {
		t.Fatalf("disabled check-in paid: %v -> %v", before, got)
	}
	if res := do(t, "POST", "/api/v1/me/referral/redeem", freshToken,
		map[string]any{"code": "NVL-XXXXXX"}); res.status != 409 ||
		!strings.Contains(res.raw, "referral_disabled") {
		t.Fatalf("referral disabled: %d %s", res.status, res.raw)
	}
	setRates(map[string]any{"checkin_enabled": true,
		"referral_enabled": true, "streak_enabled": true})
	var enabled bool
	if err := testPool.QueryRow(context.Background(),
		`SELECT checkin_enabled AND referral_enabled AND streak_enabled
		   FROM platform_settings WHERE id = 1`).Scan(&enabled); err != nil ||
		!enabled {
		t.Fatalf("toggles restored: %v %v", enabled, err)
	}
}
