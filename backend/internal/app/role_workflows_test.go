package app_test

// Role workflow completion (000055): editor chapter handover, cover
// sketch tranche, voice counter-offer + complete-releases-escrow,
// studio-deal messages/extensions/document, bid withdrawal, and
// talent packages/availability.

import (
	"net/http"
	"strings"
	"testing"
)

func TestEditorChapterHandover(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, _ := register(t, "author", "id")
	editorToken, _, _ := register(t, "reader", "id")
	slug := makeNovel(t, authorToken, []int{100, 100}, []bool{false, false})
	job := postJob(t, authorToken, map[string]any{
		"novel_slug": slug, "type": "editor", "scheme": "revenue_share",
		"revenue_share_percent": 10, "chapters_count": 2,
		"revisions_included": 1,
	})
	setCapability(t, editorToken, "editor")
	contract := bidAndAccept(t, authorToken, editorToken, job["id"].(string),
		map[string]any{"revenue_share_percent": 10})
	contractID := contract["id"].(string)
	submitPath := "/api/v1/marketplace/contracts/" + contractID + "/editor-reviews"

	// Writer cannot submit; editor cannot submit a missing chapter.
	if res := do(t, "POST", submitPath, authorToken,
		map[string]any{"chapter_number": 1}); res.status != 403 {
		t.Fatalf("writer submits review: %d, want 403", res.status)
	}
	if res := do(t, "POST", submitPath, editorToken,
		map[string]any{"chapter_number": 99}); res.status != 404 {
		t.Fatalf("missing chapter submit: %d, want 404", res.status)
	}
	res := do(t, "POST", submitPath, editorToken,
		map[string]any{"chapter_number": 1, "note": "sudah dirapikan"})
	review, _ := res.body["review"].(map[string]any)
	if res.status != 201 || review["status"] != "submitted" {
		t.Fatalf("submit review: %d %s", res.status, res.raw)
	}
	reviewID := review["id"].(string)
	reviewPath := submitPath + "/" + reviewID + "/review"

	// Revision needs a reason; one revision is included.
	if res := do(t, "POST", reviewPath, authorToken,
		map[string]any{"decision": "revision"}); res.status != 400 {
		t.Fatalf("revision without reason: %d, want 400", res.status)
	}
	res = do(t, "POST", reviewPath, authorToken,
		map[string]any{"decision": "revision", "reason": "dialog bab ini masih kaku"})
	if res.status != 200 ||
		res.body["review"].(map[string]any)["revision_count"] != float64(1) {
		t.Fatalf("request revision: %d %s", res.status, res.raw)
	}
	// Resubmit, then a second revision exceeds the allowance.
	res = do(t, "POST", submitPath, editorToken,
		map[string]any{"chapter_number": 1, "note": "dialog diperbaiki"})
	if res.status != 201 {
		t.Fatalf("resubmit: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", reviewPath, authorToken,
		map[string]any{"decision": "revision", "reason": "masih kurang"})
	if res.status != 409 || res.body["error"] != "revisions_exhausted" {
		t.Fatalf("second revision: %d %s, want 409 revisions_exhausted",
			res.status, res.raw)
	}
	// Accept is final; contract payload carries the handover rows.
	res = do(t, "POST", reviewPath, authorToken,
		map[string]any{"decision": "accept"})
	if res.status != 200 ||
		res.body["review"].(map[string]any)["status"] != "accepted" {
		t.Fatalf("accept review: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", submitPath, editorToken,
		map[string]any{"chapter_number": 1}); res.status != 409 {
		t.Fatalf("resubmit accepted: %d, want 409", res.status)
	}
	res = do(t, "GET", "/api/v1/marketplace/contracts/"+contractID,
		authorToken, nil)
	rawReviews, _ := res.body["contract"].(map[string]any)["editor_reviews"].([]any)
	reviews := make([]map[string]any, 0, len(rawReviews))
	for _, item := range rawReviews {
		reviews = append(reviews, item.(map[string]any))
	}
	if len(reviews) != 1 || reviews[0]["status"] != "accepted" {
		t.Fatalf("contract editor_reviews = %v", reviews)
	}
	// Queue + stats reflect the handover.
	res = do(t, "GET", "/api/v1/me/editor/queue", editorToken, nil)
	found := false
	for _, q := range itemsOf(t, res, "queue") {
		if q["chapter_number"] == float64(1) && q["review_status"] == "accepted" {
			found = true
		}
	}
	if !found {
		t.Fatalf("queue review_status missing: %s", res.raw)
	}
	res = do(t, "GET", "/api/v1/me/editor/stats", editorToken, nil)
	stats := res.body["stats"].(map[string]any)
	if stats["chapters_submitted"] != float64(1) ||
		stats["chapters_accepted"] != float64(1) {
		t.Fatalf("editor stats = %v", stats)
	}
}

func TestCoverSketchTrancheAndStudioDealExtras(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	illustratorToken, illustrator := makeIllustrator(t)
	slug := makeStudioNovel(t, authorToken)
	fund(t, author["id"].(string), 1000)
	job := postCoverJob(t, authorToken, slug, 300)
	jobID := job["id"].(string)

	// Withdraw: own pending bid only, then re-bid is allowed.
	res := do(t, "POST", "/api/v1/cover-jobs/"+jobID+"/bids",
		illustratorToken, map[string]any{"price_coins": 200})
	bidID := res.body["bid"].(map[string]any)["id"].(string)
	if res := do(t, "POST",
		"/api/v1/cover-jobs/"+jobID+"/bids/"+bidID+"/withdraw",
		authorToken, map[string]any{}); res.status != 409 {
		t.Fatalf("writer withdraws illustrator bid: %d, want 409", res.status)
	}
	res = do(t, "POST",
		"/api/v1/cover-jobs/"+jobID+"/bids/"+bidID+"/withdraw",
		illustratorToken, map[string]any{})
	if res.status != 200 || res.body["status"] != "withdrawn" {
		t.Fatalf("withdraw bid: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/cover-jobs/"+jobID+"/bids",
		illustratorToken, map[string]any{"price_coins": 200})
	if res.status != 201 {
		t.Fatalf("re-bid after withdraw: %d %s", res.status, res.raw)
	}
	bidID = res.body["bid"].(map[string]any)["id"].(string)
	res = do(t, "POST",
		"/api/v1/cover-jobs/"+jobID+"/bids/"+bidID+"/accept",
		authorToken, map[string]any{})
	contract := res.body["contract"].(map[string]any)
	contractID := contract["id"].(string)
	if res.status != 201 || contract["sketch"] != nil {
		t.Fatalf("accept cover bid: %d %s", res.status, res.raw)
	}

	// Sketch submit blocks final delivery until approved.
	sketchPath := "/api/v1/cover-contracts/" + contractID + "/sketch"
	res = do(t, "POST", sketchPath, illustratorToken,
		map[string]any{"cover_url": "https://example.com/sketch.jpg"})
	sketch, _ := res.body["contract"].(map[string]any)["sketch"].(map[string]any)
	if res.status != 201 || sketch["status"] != "submitted" {
		t.Fatalf("submit sketch: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/cover-contracts/"+contractID+"/deliver",
		illustratorToken,
		map[string]any{"cover_url": "https://example.com/final.jpg"})
	if res.status != 409 || res.body["error"] != "sketch_not_approved" {
		t.Fatalf("final before sketch approval: %d %s", res.status, res.raw)
	}
	// Writer view of the sketch is a watermarked preview, not the file.
	contracts := itemsOf(t,
		do(t, "GET", "/api/v1/me/cover-contracts", authorToken, nil),
		"contracts")
	for _, c := range contracts {
		if c["id"] == contractID {
			sk := c["sketch"].(map[string]any)
			if sk["cover_url"] != nil || sk["preview_url"] == nil {
				t.Fatalf("writer sketch redaction: %v", sk)
			}
		}
	}

	// Approve sketch: 30% of 200 = 60 gross, illustrator 42 (70%).
	before := balanceOf(t, illustrator["id"].(string))
	res = do(t, "POST", sketchPath+"/review", authorToken,
		map[string]any{"decision": "approve"})
	if res.status != 200 || res.body["released_coins"] != float64(60) {
		t.Fatalf("approve sketch: %d %s", res.status, res.raw)
	}
	if got := balanceOf(t, illustrator["id"].(string)) - before; got != 42 {
		t.Fatalf("illustrator sketch tranche = %d, want 42", got)
	}
	// Final delivery + accept releases the remaining 140 (98 net).
	res = do(t, "POST", "/api/v1/cover-contracts/"+contractID+"/deliver",
		illustratorToken,
		map[string]any{"cover_url": "https://example.com/final.jpg"})
	if res.status != 200 {
		t.Fatalf("deliver final: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/cover-contracts/"+contractID+"/accept",
		authorToken, map[string]any{})
	done := res.body["contract"].(map[string]any)
	if res.status != 200 || done["status"] != "completed" ||
		done["escrow"].(map[string]any)["released"] != float64(200) ||
		done["escrow"].(map[string]any)["held"] != float64(0) {
		t.Fatalf("accept final: %d %s", res.status, res.raw)
	}
	if got := balanceOf(t, illustrator["id"].(string)) - before; got != 140 {
		t.Fatalf("illustrator total = %d, want 140 (200 - 30%% fee)", got)
	}

	// Studio-deal extras: messages, document, history, extension guard.
	dealPath := "/api/v1/studio-deals/cover_contract/" + contractID
	res = do(t, "POST", dealPath+"/messages", illustratorToken,
		map[string]any{"body": "cover final sudah terpasang ya"})
	if res.status != 201 {
		t.Fatalf("deal message: %d %s", res.status, res.raw)
	}
	msgs := itemsOf(t, do(t, "GET", dealPath+"/messages", authorToken, nil),
		"messages")
	if len(msgs) != 1 {
		t.Fatalf("deal messages = %v", msgs)
	}
	res = do(t, "GET", dealPath+"/document", authorToken, nil)
	if res.status != 200 || !strings.Contains(res.raw, "Ilustrasi cover") {
		t.Fatalf("deal document: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", dealPath+"/history", authorToken, nil)
	if res.status != 200 || len(itemsOf(t, res, "events")) < 2 {
		t.Fatalf("deal history: %d %s", res.status, res.raw)
	}
	// Completed deals cannot extend.
	if res := do(t, "POST", dealPath+"/deadline-extension",
		illustratorToken,
		map[string]any{"days": 3, "reason": "butuh waktu"}); res.status != 409 {
		t.Fatalf("extend completed deal: %d, want 409", res.status)
	}
	// Outsider cannot read the thread.
	outsiderToken, _, _ := register(t, "reader", "id")
	if res := do(t, "GET", dealPath+"/messages", outsiderToken, nil); res.status != 403 {
		t.Fatalf("outsider deal messages: %d, want 403", res.status)
	}
}

func TestVoiceCounterOfferCompleteReleasesEscrow(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	voiceToken, voice := makeVoiceActor(t)
	slug := makeStudioNovel(t, authorToken)
	fund(t, author["id"].(string), 1000)

	res := do(t, "POST", "/api/v1/audiobook/jobs", authorToken, map[string]any{
		"novel_slug": slug, "scheme": "direct", "price_coins": 500,
		"chapters_count": 2, "language": "id", "deadline_days": 14,
		"revisions_included": 1,
	})
	jobID := res.body["job"].(map[string]any)["id"].(string)

	// Counter-offer below the stated price (at the tier-0 voice
	// rate cap of 200); withdraw + re-apply works.
	res = do(t, "POST", "/api/v1/audiobook/jobs/"+jobID+"/apply",
		voiceToken, map[string]any{
			"message": "bisa 200", "proposed_price_coins": 200,
		})
	app := res.body["application"].(map[string]any)
	if res.status != 201 || app["proposed_price_coins"] != float64(200) {
		t.Fatalf("counter apply: %d %s", res.status, res.raw)
	}
	appID := app["id"].(string)
	res = do(t, "POST",
		"/api/v1/audiobook/jobs/"+jobID+"/applications/"+appID+"/withdraw",
		voiceToken, map[string]any{})
	if res.status != 200 {
		t.Fatalf("withdraw application: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/audiobook/jobs/"+jobID+"/apply",
		voiceToken, map[string]any{
			"message": "tetap 200", "proposed_price_coins": 200,
		})
	appID = res.body["application"].(map[string]any)["id"].(string)
	res = do(t, "POST",
		"/api/v1/audiobook/jobs/"+jobID+"/applications/"+appID+"/accept",
		authorToken, map[string]any{})
	project := res.body["project"].(map[string]any)
	projectID := project["id"].(string)
	if res.status != 201 || project["price_coins"] != float64(200) ||
		project["escrow_total"] != float64(200) {
		t.Fatalf("accept counter-offer: %d %s", res.status, res.raw)
	}
	if got := balanceOf(t, author["id"].(string)); got != 800 {
		t.Fatalf("author after counter escrow = %d, want 800", got)
	}

	// Deadline extension: worker requests, writer approves.
	dealPath := "/api/v1/studio-deals/audiobook_project/" + projectID
	res = do(t, "POST", dealPath+"/deadline-extension", voiceToken,
		map[string]any{"days": 7, "reason": "studio penuh minggu ini"})
	ext := res.body["extension"].(map[string]any)
	if res.status != 201 || ext["status"] != "pending" {
		t.Fatalf("request extension: %d %s", res.status, res.raw)
	}
	extID := ext["id"].(string)
	if res := do(t, "POST",
		dealPath+"/deadline-extension/"+extID+"/approve",
		voiceToken, map[string]any{}); res.status != 403 {
		t.Fatalf("requester approves own extension: %d, want 403", res.status)
	}
	res = do(t, "POST", dealPath+"/deadline-extension/"+extID+"/approve",
		authorToken, map[string]any{})
	if res.status != 200 || res.body["status"] != "approved" {
		t.Fatalf("approve extension: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", dealPath+"/deadline-extensions", authorToken, nil)
	if res.body["deadline_at"] == nil {
		t.Fatalf("deadline after extension: %s", res.raw)
	}

	// Completing with held escrow releases it (200 gross, 140 net)
	// instead of stranding the coins.
	before := balanceOf(t, voice["id"].(string))
	res = do(t, "POST", "/api/v1/audiobook/projects/"+projectID+"/complete",
		authorToken, map[string]any{})
	done := res.body["project"].(map[string]any)
	if res.status != http.StatusOK || done["status"] != "completed" ||
		done["escrow_released"] != float64(200) {
		t.Fatalf("complete project: %d %s", res.status, res.raw)
	}
	if got := balanceOf(t, voice["id"].(string)) - before; got != 140 {
		t.Fatalf("voice complete release = %d, want 140", got)
	}
	// Stats count the earnings.
	res = do(t, "GET", "/api/v1/me/voice/stats", voiceToken, nil)
	if res.body["stats"].(map[string]any)["earnings_coins"] != float64(140) {
		t.Fatalf("voice stats: %s", res.raw)
	}
}

func TestTalentPackagesAvailabilityAndSearch(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	editorToken, _, editor := register(t, "reader", "id")
	res := do(t, "PUT", "/api/v1/me/worker-profile/editor", editorToken,
		map[string]any{
			"headline": "Editor fantasi", "specialties": "fantasi, dialog",
			"languages": "id", "accepting_jobs": true,
			"packages": []map[string]any{{
				"name": "Edit bab", "description": "per bab",
				"price_coins": 50, "unit": "per_chapter",
			}},
			"available_from": "2027-01-05", "weekly_hours": 10,
		})
	profile := res.body["profile"].(map[string]any)
	pkgs, _ := profile["packages"].([]any)
	if res.status != 200 || len(pkgs) != 1 ||
		profile["available_from"] != "2027-01-05" ||
		profile["weekly_hours"] != float64(10) {
		t.Fatalf("worker packages: %d %s", res.status, res.raw)
	}
	// Invalid package unit / date rejected.
	for _, payload := range []map[string]any{
		{"packages": []map[string]any{
			{"name": "x", "price_coins": 10, "unit": "per_jam"}}},
		{"available_from": "05-01-2027"},
		{"weekly_hours": 999},
	} {
		if res := do(t, "PUT", "/api/v1/me/worker-profile/editor",
			editorToken, payload); res.status != 400 {
			t.Fatalf("invalid availability %v: %d, want 400", payload, res.status)
		}
	}
	// Talent search finds them by keyword and carries packages.
	res = do(t, "GET",
		"/api/v1/talent?capability=editor&q=fantasi&accepting=1",
		editorToken, nil)
	found := false
	for _, card := range itemsOf(t, res, "talent") {
		if card["user_id"] == editor["id"] {
			found = true
			if len(card["packages"].([]any)) != 1 ||
				card["available_from"] != "2027-01-05" {
				t.Fatalf("talent card packages: %v", card)
			}
		}
	}
	if !found {
		t.Fatalf("talent search q=fantasi missing editor: %s", res.raw)
	}
	// Public profile exposes the packages too.
	res = do(t, "GET", "/api/v1/users/"+editor["id"].(string)+"/profile",
		"", nil)
	rawWorkers, _ := res.body["profile"].(map[string]any)["worker_profiles"].([]any)
	workers := make([]map[string]any, 0, len(rawWorkers))
	for _, item := range rawWorkers {
		workers = append(workers, item.(map[string]any))
	}
	if len(workers) != 1 || len(workers[0]["packages"].([]any)) != 1 {
		t.Fatalf("public worker profile: %s", res.raw)
	}
}
