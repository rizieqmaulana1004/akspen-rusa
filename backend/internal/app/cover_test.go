package app_test

// Illustrator + cover commission integration tests: capability/profile
// activation and validation, job → bid → accept with real escrow hold,
// deliver → reject → redeliver → accept (cover applied, illustrator
// paid minus platform fee), insufficient-balance rollback, and cancel
// refund. Shares the app_test server/schema and studio/marketplace
// helpers (fund, balanceOf, platformID).

import (
	"fmt"
	"testing"
)

func makeIllustrator(t *testing.T) (token string, user map[string]any) {
	t.Helper()
	token, _, user = register(t, "reader", "id")
	res := do(t, "PUT", "/api/v1/me/illustrator-profile", token, map[string]any{
		"portfolio_urls": []string{"https://example.com/portofolio"},
		"styles":         []string{"anime", "watercolor"},
		"bio":            "ilustrator sampul tes",
	})
	if res.status != 200 {
		t.Fatalf("illustrator profile setup: %d %s", res.status, res.raw)
	}
	return token, user
}

func postCoverJob(t *testing.T, authorToken, slug string, budget int) map[string]any {
	t.Helper()
	res := do(t, "POST", "/api/v1/cover-jobs", authorToken, map[string]any{
		"novel_slug": slug, "brief": "sampul fantasi hangat",
		"style_notes": "anime lembut", "budget_coins": budget,
	})
	job, _ := res.body["job"].(map[string]any)
	if res.status != 201 || job == nil {
		t.Fatalf("post cover job: %d %s", res.status, res.raw)
	}
	return job
}

func TestIllustratorProfileAndCapability(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	token, _, _ := register(t, "reader", "id")

	res := do(t, "GET", "/api/v1/me/illustrator-profile", token, nil)
	if res.status != 200 || res.body["profile"] != nil {
		t.Fatalf("empty illustrator profile: %d %s", res.status, res.raw)
	}
	// Direct capability registration accepts illustrator (9th role).
	setCapability(t, token, "illustrator")
	caps := itemsOf(t, do(t, "GET", "/api/v1/me/capabilities", token, nil), "capabilities")
	found := false
	for _, c := range caps {
		if c["capability"] == "illustrator" {
			found = true
		}
	}
	if !found {
		t.Fatalf("illustrator capability missing: %v", caps)
	}

	// Profile PUT validation: https only, at most 12 URLs/styles.
	for _, payload := range []map[string]any{
		{"portfolio_urls": []string{"http://example.com/x"}},
		{"portfolio_urls": []string{"javascript:alert(1)"}},
		{"portfolio_urls": []string{"bukan-url"}},
		{"styles": []string{""}},
	} {
		if res := do(t, "PUT", "/api/v1/me/illustrator-profile", token,
			payload); res.status != 400 {
			t.Fatalf("invalid profile %v: %d, want 400", payload, res.status)
		}
	}
	manyURLs := make([]string, 0, 13)
	for i := 0; i < 13; i++ {
		manyURLs = append(manyURLs, fmt.Sprintf("https://example.com/%d", i))
	}
	if res := do(t, "PUT", "/api/v1/me/illustrator-profile", token,
		map[string]any{"portfolio_urls": manyURLs}); res.status != 400 {
		t.Fatalf("13 portfolio urls: %d, want 400", res.status)
	}

	// Saving a profile activates the capability for a fresh user.
	freshToken, _ := makeIllustrator(t)
	caps = itemsOf(t, do(t, "GET", "/api/v1/me/capabilities", freshToken, nil), "capabilities")
	found = false
	for _, c := range caps {
		if c["capability"] == "illustrator" {
			found = true
		}
	}
	if !found {
		t.Fatalf("profile PUT did not activate illustrator: %v", caps)
	}
	res = do(t, "GET", "/api/v1/me/illustrator-profile", freshToken, nil)
	profile, _ := res.body["profile"].(map[string]any)
	// URL lama disatukan ke galeri pribadi (000088), kolom kosong.
	if profile == nil || len(profile["portfolio_urls"].([]any)) != 0 ||
		len(profile["styles"].([]any)) != 2 || profile["updated_at"] == nil {
		t.Fatalf("illustrator profile = %s", res.raw)
	}
}

func TestCoverCommissionFlow(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	plainToken, _, _ := register(t, "reader", "id")
	illustratorToken, illustrator := makeIllustrator(t)
	illustrator2Token, _ := makeIllustrator(t)
	slug := makeStudioNovel(t, authorToken)
	fund(t, author["id"].(string), 1000)
	// Bids stay at/under the tier-0 illustrator rate cap (200).
	platformBefore := balanceOf(t, platformID)

	// Reader cannot post; author posts with budget 300.
	if res := do(t, "POST", "/api/v1/cover-jobs", plainToken, map[string]any{
		"novel_slug": slug, "brief": "x", "budget_coins": 300,
	}); res.status != 403 {
		t.Fatalf("reader posts cover job: %d, want 403", res.status)
	}
	job := postCoverJob(t, authorToken, slug, 300)
	jobID := job["id"].(string)
	if job["status"] != "open" || job["budget_coins"] != float64(300) ||
		job["brief"] != "sampul fantasi hangat" ||
		job["novel"].(map[string]any)["slug"] != slug ||
		job["writer"].(map[string]any)["id"] != author["id"] {
		t.Fatalf("cover job = %v", job)
	}
	open := itemsOf(t, do(t, "GET", "/api/v1/cover-jobs", illustratorToken, nil), "jobs")
	foundOpen := false
	for _, j := range open {
		if j["id"] == jobID {
			foundOpen = true
		}
	}
	if !foundOpen {
		t.Fatalf("open cover jobs missing %s", jobID)
	}

	// No activation: a plain user's first bid auto-grants illustrator.
	res := do(t, "POST", "/api/v1/cover-jobs/"+jobID+"/bids", plainToken,
		map[string]any{"price_coins": 190, "message": "saya bisa"})
	if res.status != 201 {
		t.Fatalf("plain user first bid (auto role): %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/cover-jobs/"+jobID+"/bids", authorToken,
		map[string]any{"price_coins": 200}); res.status != 403 {
		t.Fatalf("bid own job: %d, want 403", res.status)
	}
	res = do(t, "POST", "/api/v1/cover-jobs/"+jobID+"/bids", illustratorToken,
		map[string]any{"price_coins": 200, "message": "gaya anime hangat"})
	bid, _ := res.body["bid"].(map[string]any)
	if res.status != 201 || bid["status"] != "pending" ||
		bid["price_coins"] != float64(200) ||
		bid["bidder"].(map[string]any)["id"] != illustrator["id"] {
		t.Fatalf("bid: %d %s", res.status, res.raw)
	}
	bidID := bid["id"].(string)
	res = do(t, "POST", "/api/v1/cover-jobs/"+jobID+"/bids", illustratorToken,
		map[string]any{"price_coins": 180})
	if res.status != 409 || res.body["error"] != "already_applied" {
		t.Fatalf("duplicate bid: %d %s, want 409 already_applied", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/cover-jobs/"+jobID+"/bids", illustrator2Token,
		map[string]any{"price_coins": 170, "message": "lebih murah"}); res.status != 201 {
		t.Fatalf("second bid: %d %s", res.status, res.raw)
	}

	// Bid privacy: outsider none, bidder own, writer all.
	outsiderToken, _, _ := register(t, "reader", "id")
	res = do(t, "GET", "/api/v1/cover-jobs/"+jobID, outsiderToken, nil)
	if bids := itemsOf(t, res, "bids"); len(bids) != 0 {
		t.Fatalf("outsider sees bids: %v", bids)
	}
	res = do(t, "GET", "/api/v1/cover-jobs/"+jobID, illustratorToken, nil)
	if bids := itemsOf(t, res, "bids"); len(bids) != 1 || bids[0]["id"] != bidID {
		t.Fatalf("bidder bids = %v", bids)
	}
	res = do(t, "GET", "/api/v1/cover-jobs/"+jobID, authorToken, nil)
	if bids := itemsOf(t, res, "bids"); len(bids) != 3 ||
		res.body["job"].(map[string]any)["bid_count"] != float64(3) {
		t.Fatalf("writer bids = %s", res.raw)
	}

	// Accept: writer only; escrow 200 held from writer.
	acceptPath := "/api/v1/cover-jobs/" + jobID + "/bids/" + bidID + "/accept"
	if res := do(t, "POST", acceptPath, illustratorToken, map[string]any{}); res.status != 403 {
		t.Fatalf("illustrator accepts own bid: %d, want 403", res.status)
	}
	res = do(t, "POST", acceptPath, authorToken, map[string]any{})
	contract, _ := res.body["contract"].(map[string]any)
	escrow, _ := contract["escrow"].(map[string]any)
	if res.status != 201 || contract["status"] != "active" ||
		contract["price_coins"] != float64(200) ||
		escrow["total"] != float64(200) || escrow["held"] != float64(200) ||
		escrow["released"] != float64(0) || escrow["refunded"] != float64(0) ||
		contract["illustrator"].(map[string]any)["id"] != illustrator["id"] ||
		contract["delivered_cover_url"] != nil {
		t.Fatalf("accept bid: %d %s", res.status, res.raw)
	}
	contractID := contract["id"].(string)
	if got := balanceOf(t, author["id"].(string)); got != 800 {
		t.Fatalf("writer balance after escrow hold = %d, want 800", got)
	}
	res = do(t, "GET", "/api/v1/cover-jobs/"+jobID, authorToken, nil)
	if res.body["job"].(map[string]any)["status"] != "filled" {
		t.Fatalf("job after accept: %s", res.raw)
	}
	for _, tok := range []string{authorToken, illustratorToken} {
		contracts := itemsOf(t, do(t, "GET", "/api/v1/me/cover-contracts", tok, nil), "contracts")
		found := false
		for _, c := range contracts {
			if c["id"] == contractID {
				found = true
			}
		}
		if !found {
			t.Fatalf("cover contract not listed for party")
		}
	}

	// Deliver: illustrator only, https only.
	deliverPath := "/api/v1/cover-contracts/" + contractID + "/deliver"
	if res := do(t, "POST", deliverPath, authorToken,
		map[string]any{"cover_url": "https://example.com/cover-v1.jpg"}); res.status != 403 {
		t.Fatalf("writer delivers: %d, want 403", res.status)
	}
	if res := do(t, "POST", deliverPath, illustratorToken,
		map[string]any{"cover_url": "http://example.com/cover-v1.jpg"}); res.status != 400 {
		t.Fatalf("http cover url: %d, want 400", res.status)
	}
	res = do(t, "POST", deliverPath, illustratorToken,
		map[string]any{"cover_url": "https://example.com/cover-v1.jpg"})
	if res.status != 200 ||
		res.body["contract"].(map[string]any)["status"] != "delivered" ||
		res.body["contract"].(map[string]any)["delivered_cover_url"] !=
			"https://example.com/cover-v1.jpg" {
		t.Fatalf("deliver: %d %s", res.status, res.raw)
	}

	// Writer rejects → back to active, URL cleared, escrow still held.
	res = do(t, "POST", "/api/v1/cover-contracts/"+contractID+"/reject",
		authorToken, map[string]any{"reason": "komposisi belum sesuai brief"})
	rejected, _ := res.body["contract"].(map[string]any)
	if res.status != 200 || rejected["status"] != "active" ||
		rejected["delivered_cover_url"] != nil ||
		rejected["escrow"].(map[string]any)["held"] != float64(200) {
		t.Fatalf("reject delivery: %d %s", res.status, res.raw)
	}
	// Accepting with nothing delivered is a state error.
	if res := do(t, "POST", "/api/v1/cover-contracts/"+contractID+"/accept",
		authorToken, map[string]any{}); res.status != 409 {
		t.Fatalf("accept without delivery: %d, want 409", res.status)
	}

	// Redeliver v2; writer accepts → cover applied, escrow released
	// minus 30% fee: illustrator 140, platform 60.
	res = do(t, "POST", deliverPath, illustratorToken,
		map[string]any{"cover_url": "https://example.com/cover-v2.jpg"})
	if res.status != 200 {
		t.Fatalf("redeliver: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/cover-contracts/"+contractID+"/accept",
		authorToken, map[string]any{})
	done, _ := res.body["contract"].(map[string]any)
	if res.status != 200 || done["status"] != "completed" ||
		done["escrow"].(map[string]any)["released"] != float64(200) ||
		done["escrow"].(map[string]any)["held"] != float64(0) ||
		done["novel"].(map[string]any)["cover_url"] != "https://example.com/cover-v2.jpg" {
		t.Fatalf("accept delivery: %d %s", res.status, res.raw)
	}
	if got := balanceOf(t, illustrator["id"].(string)); got != 140 {
		t.Fatalf("illustrator balance = %d, want 140 (200 - 30%% fee)", got)
	}
	if got := balanceOf(t, platformID) - platformBefore; got != 60 {
		t.Fatalf("platform fee = %d, want 60", got)
	}
	res = do(t, "GET", "/api/v1/novels/"+slug, "", nil)
	if res.body["novel"].(map[string]any)["cover_url"] != "https://example.com/cover-v2.jpg" {
		t.Fatalf("novel cover_url not applied: %s", res.raw)
	}
	// Double-accept cannot release twice.
	if res := do(t, "POST", "/api/v1/cover-contracts/"+contractID+"/accept",
		authorToken, map[string]any{}); res.status != 409 {
		t.Fatalf("double accept: %d, want 409", res.status)
	}
	if got := balanceOf(t, illustrator["id"].(string)); got != 140 {
		t.Fatalf("illustrator balance after double accept = %d, want 140", got)
	}
	// Earnings breakdown classifies the release as illustrator income.
	res = do(t, "GET", "/api/v1/me/earnings/breakdown", illustratorToken, nil)
	byRole := res.body["breakdown"].(map[string]any)["by_role"].(map[string]any)
	if byRole["illustrator"] != float64(140) || byRole["translator"] != float64(0) {
		t.Fatalf("by_role = %v, want illustrator 140", byRole)
	}
}

func TestCoverInsufficientBalanceAndCancelRefund(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	illustratorToken, _ := makeIllustrator(t)
	slug := makeStudioNovel(t, authorToken)

	// No funds: accepting a 100-coin bid fails cleanly, nothing moves.
	job := postCoverJob(t, authorToken, slug, 100)
	jobID := job["id"].(string)
	res := do(t, "POST", "/api/v1/cover-jobs/"+jobID+"/bids", illustratorToken,
		map[string]any{"price_coins": 100})
	bidID := res.body["bid"].(map[string]any)["id"].(string)
	res = do(t, "POST", "/api/v1/cover-jobs/"+jobID+"/bids/"+bidID+"/accept",
		authorToken, map[string]any{})
	if res.status != 409 || res.body["error"] != "insufficient_balance" {
		t.Fatalf("accept without funds: %d %s, want 409 insufficient_balance",
			res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/cover-jobs/"+jobID, authorToken, nil)
	if res.body["job"].(map[string]any)["status"] != "open" {
		t.Fatalf("job must stay open after failed accept: %s", res.raw)
	}
	bids := itemsOf(t, res, "bids")
	if len(bids) != 1 || bids[0]["status"] != "pending" {
		t.Fatalf("bid must stay pending after failed accept: %v", bids)
	}
	if contracts := itemsOf(t,
		do(t, "GET", "/api/v1/me/cover-contracts", authorToken, nil),
		"contracts"); len(contracts) != 0 {
		t.Fatalf("contract created despite insufficient balance: %v", contracts)
	}

	// Fund, accept, deliver, then illustrator cancels → full refund.
	fund(t, author["id"].(string), 500)
	res = do(t, "POST", "/api/v1/cover-jobs/"+jobID+"/bids/"+bidID+"/accept",
		authorToken, map[string]any{})
	if res.status != 201 {
		t.Fatalf("accept after funding: %d %s", res.status, res.raw)
	}
	contractID := res.body["contract"].(map[string]any)["id"].(string)
	if got := balanceOf(t, author["id"].(string)); got != 400 {
		t.Fatalf("writer balance after hold = %d, want 400", got)
	}
	res = do(t, "POST", "/api/v1/cover-contracts/"+contractID+"/deliver",
		illustratorToken, map[string]any{"cover_url": "https://example.com/c.jpg"})
	if res.status != 200 {
		t.Fatalf("deliver: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/cover-contracts/"+contractID+"/cancel",
		illustratorToken, map[string]any{})
	cancelled, _ := res.body["contract"].(map[string]any)
	if res.status != 200 || cancelled["status"] != "cancelled" ||
		cancelled["escrow"].(map[string]any)["refunded"] != float64(100) ||
		cancelled["escrow"].(map[string]any)["held"] != float64(0) {
		t.Fatalf("cancel: %d %s", res.status, res.raw)
	}
	if got := balanceOf(t, author["id"].(string)); got != 500 {
		t.Fatalf("writer balance after refund = %d, want 500", got)
	}
	if res := do(t, "POST", "/api/v1/cover-contracts/"+contractID+"/cancel",
		authorToken, map[string]any{}); res.status != 409 {
		t.Fatalf("re-cancel: %d, want 409", res.status)
	}
}
