package app_test

// Fase 2 marketplace integration tests: bidding→escrow→deliver→release,
// revenue-share split on unlock (writer/translator/editor/platform),
// editor retainer idempotency + insufficient-balance path, escrow refund
// on cancel, party-only contract access, one-rating-per-contract.

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"
)

func fund(t *testing.T, userID string, amount int64) {
	t.Helper()
	ctx := context.Background()
	if _, err := testPool.Exec(ctx,
		`INSERT INTO coin_balances (user_id, balance) VALUES ($1,$2)
		 ON CONFLICT (user_id) DO UPDATE SET balance = coin_balances.balance + $2`,
		userID, amount); err != nil {
		t.Fatalf("fund balance: %v", err)
	}
	var bal int64
	if err := testPool.QueryRow(ctx,
		`SELECT balance FROM coin_balances WHERE user_id=$1`, userID).Scan(&bal); err != nil {
		t.Fatalf("fund read: %v", err)
	}
	if _, err := testPool.Exec(ctx,
		`INSERT INTO coin_ledger (user_id, amount, kind, idempotency_key, balance_after)
		 VALUES ($1,$2,'purchase',$3,$4)`,
		userID, amount, fmt.Sprintf("test-fund:%s:%d", userID, time.Now().UnixNano()), bal); err != nil {
		t.Fatalf("fund ledger: %v", err)
	}
}

func balanceOf(t *testing.T, userID string) int64 {
	t.Helper()
	var bal int64
	err := testPool.QueryRow(context.Background(),
		`SELECT COALESCE((SELECT balance FROM coin_balances WHERE user_id=$1),0)`,
		userID).Scan(&bal)
	if err != nil {
		t.Fatalf("balanceOf: %v", err)
	}
	return bal
}

const platformID = "00000000-0000-4000-8000-000000000001"

// makeNovel creates an author novel with published chapters of the given
// word counts; locked[i] marks chapter i+1 locked at cost 100.
func makeNovel(t *testing.T, authorToken string, words []int, locked []bool) string {
	t.Helper()
	slug := fmt.Sprintf("novel-tes-%d", time.Now().UnixNano())
	res := do(t, "POST", "/api/v1/author/novels", authorToken, map[string]any{
		"title": "Novel Tes " + slug, "slug": slug, "genre": "fantasy",
		"language": "id", "synopsis": "sinopsis",
	})
	if res.status != http.StatusCreated {
		t.Fatalf("create novel: %d %s", res.status, res.raw)
	}
	for i, wc := range words {
		res = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters", authorToken,
			map[string]any{
				"number": i + 1, "title": fmt.Sprintf("Bab %d", i+1),
				"body":         strings.Repeat("kata ", wc),
				"is_locked":    locked[i],
				"is_published": true,
			})
		if res.status != http.StatusCreated {
			t.Fatalf("create chapter %d: %d %s", i+1, res.status, res.raw)
		}
	}
	if len(locked) > 0 {
		// Unlock price is server-default 10 via API; tests want 100 for
		// clean split math, so set it directly.
		if _, err := testPool.Exec(context.Background(),
			`UPDATE chapters SET unlock_cost_coins=100
			  WHERE novel_id=(SELECT id FROM novels WHERE slug=$1) AND is_locked`, slug); err != nil {
			t.Fatalf("set unlock cost: %v", err)
		}
	}
	return slug
}

func setCapability(t *testing.T, token, capability string) {
	t.Helper()
	res := do(t, "POST", "/api/v1/me/capabilities", token, map[string]any{
		"capability": capability, "bio": "bio tes",
	})
	if res.status != http.StatusCreated {
		t.Fatalf("set capability %s: %d %s", capability, res.status, res.raw)
	}
}

func postJob(t *testing.T, token string, payload map[string]any) map[string]any {
	t.Helper()
	res := do(t, "POST", "/api/v1/marketplace/jobs", token, payload)
	if res.status != http.StatusCreated {
		t.Fatalf("post job: %d %s", res.status, res.raw)
	}
	job, _ := res.body["job"].(map[string]any)
	return job
}

func bidAndAccept(t *testing.T, writerToken, workerToken, jobID string, bidPayload map[string]any) map[string]any {
	t.Helper()
	res := do(t, "POST", "/api/v1/marketplace/jobs/"+jobID+"/bids", workerToken, bidPayload)
	if res.status != http.StatusCreated {
		t.Fatalf("bid: %d %s", res.status, res.raw)
	}
	bid, _ := res.body["bid"].(map[string]any)
	res = do(t, "POST", fmt.Sprintf("/api/v1/marketplace/jobs/%s/bids/%s/accept",
		jobID, bid["id"]), writerToken, map[string]any{})
	if res.status != http.StatusCreated {
		t.Fatalf("accept bid: %d %s", res.status, res.raw)
	}
	contract, _ := res.body["contract"].(map[string]any)
	return contract
}

func TestTranslatorBiddingEscrowFlow(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	translatorToken, _, translator := register(t, "reader", "en")
	outsiderToken, _, _ := register(t, "reader", "id")
	slug := makeNovel(t, authorToken, []int{1500, 500}, []bool{false, true})
	fund(t, author["id"].(string), 1000)
	platformBefore := balanceOf(t, platformID)

	job := postJob(t, authorToken, map[string]any{
		"novel_slug": slug, "type": "translation", "scheme": "bidding",
		"target_language": "en", "chapters_count": 2,
		"description": "translate please",
	})
	setCapability(t, translatorToken, "translator")
	// Bid 40/1000 words: escrow = ceil(1500/1000)*40 + ceil(500/1000)*40 = 120.
	contract := bidAndAccept(t, authorToken, translatorToken, job["id"].(string),
		map[string]any{"price_per_1000_words": 40, "message": "I can do it"})
	escrow, _ := contract["escrow"].(map[string]any)
	if escrow["total"] != float64(120) || escrow["held"] != float64(120) {
		t.Fatalf("escrow after accept: %v", escrow)
	}
	if got := balanceOf(t, author["id"].(string)); got != 880 {
		t.Fatalf("author balance after hold = %d, want 880", got)
	}
	translated, _ := contract["translated_novel"].(map[string]any)
	if translated == nil || translated["language"] != "en" {
		t.Fatalf("translated novel: %v", contract["translated_novel"])
	}
	contractID := contract["id"].(string)

	// Outsider cannot see contract details.
	if res := do(t, "GET", "/api/v1/marketplace/contracts/"+contractID,
		outsiderToken, nil); res.status != http.StatusForbidden {
		t.Fatalf("outsider contract access: %d, want 403", res.status)
	}

	// Deliver chapter 1 (milestone 80), writer accepts: worker 56, fee 24 (30%).
	res := do(t, "POST", "/api/v1/marketplace/contracts/"+contractID+"/deliver",
		translatorToken, map[string]any{
			"chapter_number": 1, "title": "Chapter One",
			"body": strings.Repeat("word ", 1400),
		})
	if res.status != http.StatusCreated {
		t.Fatalf("deliver ch1: %d %s", res.status, res.raw)
	}
	milestone, _ := res.body["milestone"].(map[string]any)
	if milestone["amount_coins"] != float64(80) {
		t.Fatalf("milestone amount = %v, want 80", milestone["amount_coins"])
	}
	res = do(t, "POST", fmt.Sprintf("/api/v1/marketplace/contracts/%s/milestones/%s/accept",
		contractID, milestone["id"]), authorToken, map[string]any{})
	if res.status != http.StatusOK {
		t.Fatalf("accept milestone: %d %s", res.status, res.raw)
	}
	if got := balanceOf(t, translator["id"].(string)); got != 56 {
		t.Fatalf("translator balance = %d, want 56", got)
	}
	if got := balanceOf(t, platformID) - platformBefore; got != 24 {
		t.Fatalf("platform fee = %d, want 24", got)
	}

	// Chapter 2: reject, redeliver, accept → auto-complete.
	res = do(t, "POST", "/api/v1/marketplace/contracts/"+contractID+"/deliver",
		translatorToken, map[string]any{
			"chapter_number": 2, "title": "Chapter Two", "body": "short draft",
		})
	milestone, _ = res.body["milestone"].(map[string]any)
	res = do(t, "POST", fmt.Sprintf("/api/v1/marketplace/contracts/%s/milestones/%s/reject",
		contractID, milestone["id"]), authorToken, map[string]any{
		"reason": "istilah belum konsisten", "category": "terminology",
	})
	if res.status != http.StatusOK {
		t.Fatalf("reject milestone: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/marketplace/contracts/"+contractID+"/deliver",
		translatorToken, map[string]any{
			"chapter_number": 2, "title": "Chapter Two",
			"body": strings.Repeat("word ", 480),
		})
	if res.status != http.StatusCreated {
		t.Fatalf("redeliver ch2: %d %s", res.status, res.raw)
	}
	milestone, _ = res.body["milestone"].(map[string]any)
	res = do(t, "POST", fmt.Sprintf("/api/v1/marketplace/contracts/%s/milestones/%s/accept",
		contractID, milestone["id"]), authorToken, map[string]any{})
	if res.status != http.StatusOK {
		t.Fatalf("accept ch2: %d %s", res.status, res.raw)
	}
	updated, _ := res.body["contract"].(map[string]any)
	escrow, _ = updated["escrow"].(map[string]any)
	if updated["status"] != "completed" || escrow["held"] != float64(0) ||
		escrow["released"] != float64(120) {
		t.Fatalf("completed contract: status=%v escrow=%v", updated["status"], escrow)
	}
	if got := balanceOf(t, translator["id"].(string)); got != 84 {
		t.Fatalf("translator final = %d, want 84 (56+28)", got)
	}

	// Translated chapter 2 is published and locked like the original.
	res = do(t, "GET", "/api/v1/novels/"+translated["slug"].(string)+"/chapters", "", nil)
	chapters, _ := res.body["chapters"].([]any)
	if len(chapters) != 2 || chapters[1].(map[string]any)["is_locked"] != true {
		t.Fatalf("translated chapters: %s", res.raw)
	}

	// Ratings: once per party per contract.
	res = do(t, "POST", "/api/v1/marketplace/contracts/"+contractID+"/ratings",
		authorToken, map[string]any{"stars": 5, "comment": "great"})
	if res.status != http.StatusCreated {
		t.Fatalf("rate: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/marketplace/contracts/"+contractID+"/ratings",
		authorToken, map[string]any{"stars": 1})
	if res.status != http.StatusConflict || res.body["error"] != "already_rated" {
		t.Fatalf("second rating: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/users/"+translator["id"].(string)+"/profile",
		authorToken, nil)
	profile, _ := res.body["profile"].(map[string]any)
	rating, _ := profile["rating"].(map[string]any)
	if rating["average"] != float64(5) || rating["count"] != float64(1) {
		t.Fatalf("translator rating: %v", rating)
	}
}

func TestRevenueShareSplitAndRetainer(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	translatorToken, _, translator := register(t, "reader", "en")
	editorToken, _, editor := register(t, "reader", "en")
	readerToken, _, reader := register(t, "reader", "en")
	slug := makeNovel(t, authorToken, []int{1000}, []bool{true})
	fund(t, author["id"].(string), 100)
	fund(t, reader["id"].(string), 1000)
	platformBefore := balanceOf(t, platformID)

	// Translator revenue share 20%.
	job := postJob(t, authorToken, map[string]any{
		"novel_slug": slug, "type": "translation", "scheme": "revenue_share",
		"target_language": "en", "revenue_share_percent": 20, "chapters_count": 1,
	})
	setCapability(t, translatorToken, "translator")
	contract := bidAndAccept(t, authorToken, translatorToken, job["id"].(string),
		map[string]any{"revenue_share_percent": 20})
	contractID := contract["id"].(string)
	translated, _ := contract["translated_novel"].(map[string]any)

	res := do(t, "POST", "/api/v1/marketplace/contracts/"+contractID+"/deliver",
		translatorToken, map[string]any{
			"chapter_number": 1, "title": "Chapter One",
			"body": strings.Repeat("word ", 900),
		})
	milestone, _ := res.body["milestone"].(map[string]any)
	res = do(t, "POST", fmt.Sprintf("/api/v1/marketplace/contracts/%s/milestones/%s/accept",
		contractID, milestone["id"]), authorToken, map[string]any{})
	if res.status != http.StatusOK {
		t.Fatalf("accept translated ch1: %d %s", res.status, res.raw)
	}

	// Editor on the translated novel: 5% + 5 coins/month retainer.
	editorJob := postJob(t, authorToken, map[string]any{
		"novel_slug": translated["slug"], "type": "editor",
		"scheme": "revenue_share", "revenue_share_percent": 5,
		"retainer_coins_per_month": 5, "chapters_count": 1,
	})
	setCapability(t, editorToken, "editor")
	editorContract := bidAndAccept(t, authorToken, editorToken,
		editorJob["id"].(string),
		map[string]any{"revenue_share_percent": 5, "retainer_coins_per_month": 5})
	editorContractID := editorContract["id"].(string)

	// Reader unlocks translated chapter 1 for 100:
	// writer 45 + translator 20 + editor 5 + platform 30 = 100.
	chapterID := chapterIDByNumber(t, translated["slug"].(string), 1)
	verifyEmail(t, reader["id"].(string))
	authorBefore := balanceOf(t, author["id"].(string))
	res = do(t, "POST", "/api/v1/chapters/"+chapterID+"/unlock", readerToken,
		map[string]any{})
	if res.status != http.StatusOK {
		t.Fatalf("unlock: %d %s", res.status, res.raw)
	}
	if got := balanceOf(t, author["id"].(string)) - authorBefore; got != 45 {
		t.Fatalf("writer split = %d, want 45", got)
	}
	if got := balanceOf(t, translator["id"].(string)); got != 20 {
		t.Fatalf("translator split = %d, want 20", got)
	}
	if got := balanceOf(t, editor["id"].(string)); got != 5 {
		t.Fatalf("editor split = %d, want 5", got)
	}
	if got := balanceOf(t, platformID) - platformBefore; got != 30 {
		t.Fatalf("platform split = %d, want 30", got)
	}
	if got := balanceOf(t, reader["id"].(string)); got != 900 {
		t.Fatalf("reader balance = %d, want 900", got)
	}

	// Retainer: writer -5, editor +3, platform +2 (30% fee). Idempotent per month.
	authorBefore = balanceOf(t, author["id"].(string))
	res = do(t, "POST", "/api/v1/marketplace/contracts/"+editorContractID+"/retainer/charge",
		authorToken, map[string]any{})
	if res.status != http.StatusOK || res.body["charged"] != true {
		t.Fatalf("retainer charge: %d %s", res.status, res.raw)
	}
	if got := authorBefore - balanceOf(t, author["id"].(string)); got != 5 {
		t.Fatalf("writer retainer spend = %d, want 5", got)
	}
	if got := balanceOf(t, editor["id"].(string)); got != 8 {
		t.Fatalf("editor after retainer = %d, want 8 (5 split + 3 retainer)", got)
	}
	res = do(t, "POST", "/api/v1/marketplace/contracts/"+editorContractID+"/retainer/charge",
		authorToken, map[string]any{})
	if res.status != http.StatusOK || res.body["already_paid"] != true {
		t.Fatalf("retainer second charge: %d %s", res.status, res.raw)
	}
	if got := balanceOf(t, editor["id"].(string)); got != 8 {
		t.Fatalf("editor after double charge = %d, want 8", got)
	}
	// The contract payload carries the current-period paid state so
	// the UI can disable a second charge instead of silently no-oping.
	paidContract, _ := res.body["contract"].(map[string]any)
	if paidContract["retainer_current_period_paid"] != true ||
		paidContract["retainer_period_start"] == "" ||
		paidContract["retainer_period_start"] == nil {
		t.Fatalf("retainer paid state in contract: %s", res.raw)
	}

	// Earnings view for the translator.
	res = do(t, "GET", "/api/v1/me/earnings", translatorToken, nil)
	earnings, _ := res.body["earnings"].(map[string]any)
	if earnings["total_earned"] != float64(20) {
		t.Fatalf("translator earnings: %v", earnings)
	}
}

func TestEditorRetainerFailurePausesPermission(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	editorToken, _, _ := register(t, "reader", "id")
	strangerToken, _, _ := register(t, "reader", "id")
	slug := makeNovel(t, authorToken, []int{100}, []bool{false})
	fund(t, author["id"].(string), 10)

	job := postJob(t, authorToken, map[string]any{
		"novel_slug": slug, "type": "editor", "scheme": "revenue_share",
		"revenue_share_percent": 5, "retainer_coins_per_month": 50,
		"chapters_count": 1,
	})
	setCapability(t, editorToken, "editor")
	contract := bidAndAccept(t, authorToken, editorToken, job["id"].(string),
		map[string]any{"revenue_share_percent": 5, "retainer_coins_per_month": 50})
	contractID := contract["id"].(string)

	// Guest editor cannot edit directly even while active;
	// stranger cannot either.
	res := do(t, "PATCH", "/api/v1/author/novels/"+slug+"/chapters/1", editorToken,
		map[string]any{"title": "Bab 1 (edited)"})
	if res.status != http.StatusForbidden || res.body["error"] != "editor_suggestion_only" {
		t.Fatalf("editor patch: %d %s, want 403 editor_suggestion_only", res.status, res.raw)
	}
	res = do(t, "PATCH", "/api/v1/author/novels/"+slug+"/chapters/1", strangerToken,
		map[string]any{"title": "hacked"})
	if res.status != http.StatusForbidden {
		t.Fatalf("stranger patch: %d, want 403", res.status)
	}

	// Retainer 50 > balance 10 → payment_failed, permission paused.
	res = do(t, "POST", "/api/v1/marketplace/contracts/"+contractID+"/retainer/charge",
		authorToken, map[string]any{})
	if res.status != http.StatusConflict || res.body["error"] != "insufficient_balance" {
		t.Fatalf("retainer insufficient: %d %s", res.status, res.raw)
	}
	updated, _ := res.body["contract"].(map[string]any)
	if updated["status"] != "payment_failed" {
		t.Fatalf("contract status = %v, want payment_failed", updated["status"])
	}
	res = do(t, "PATCH", "/api/v1/author/novels/"+slug+"/chapters/1", editorToken,
		map[string]any{"title": "Bab 1 (again)"})
	if res.status != http.StatusForbidden {
		t.Fatalf("editor patch while payment_failed: %d, want 403", res.status)
	}

	// Top up and retry: charge succeeds, contract back to active.
	fund(t, author["id"].(string), 100)
	res = do(t, "POST", "/api/v1/marketplace/contracts/"+contractID+"/retainer/charge",
		authorToken, map[string]any{})
	if res.status != http.StatusOK || res.body["charged"] != true {
		t.Fatalf("retainer retry: %d %s", res.status, res.raw)
	}
	updated, _ = res.body["contract"].(map[string]any)
	if updated["status"] != "active" {
		t.Fatalf("contract status after retry = %v, want active", updated["status"])
	}
	res = do(t, "PATCH", "/api/v1/author/novels/"+slug+"/chapters/1", editorToken,
		map[string]any{"title": "Bab 1 (final)"})
	if res.status != http.StatusForbidden || res.body["error"] != "editor_suggestion_only" {
		t.Fatalf("editor patch after recovery: %d %s, want 403 editor_suggestion_only", res.status, res.raw)
	}
}

func TestCancelContractRefundsUndeliveredEscrow(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	translatorToken, _, translator := register(t, "reader", "en")
	slug := makeNovel(t, authorToken, []int{1000, 1000}, []bool{false, false})
	fund(t, author["id"].(string), 500)

	job := postJob(t, authorToken, map[string]any{
		"novel_slug": slug, "type": "translation", "scheme": "direct",
		"target_language": "en", "price_per_1000_words": 50, "chapters_count": 2,
	})
	setCapability(t, translatorToken, "translator")
	contract := bidAndAccept(t, authorToken, translatorToken, job["id"].(string),
		map[string]any{"message": "applying"})
	contractID := contract["id"].(string)
	if got := balanceOf(t, author["id"].(string)); got != 400 {
		t.Fatalf("author after hold = %d, want 400", got)
	}

	// Deliver + accept chapter 1 (release 50: worker 35, fee 15).
	res := do(t, "POST", "/api/v1/marketplace/contracts/"+contractID+"/deliver",
		translatorToken, map[string]any{
			"chapter_number": 1, "title": "One", "body": strings.Repeat("word ", 900),
		})
	milestone, _ := res.body["milestone"].(map[string]any)
	res = do(t, "POST", fmt.Sprintf("/api/v1/marketplace/contracts/%s/milestones/%s/accept",
		contractID, milestone["id"]), authorToken, map[string]any{})
	if res.status != http.StatusOK {
		t.Fatalf("accept ch1: %d %s", res.status, res.raw)
	}
	if got := balanceOf(t, translator["id"].(string)); got != 35 {
		t.Fatalf("translator = %d, want 35", got)
	}

	// Translator cancels: undelivered 50 refunds to writer.
	res = do(t, "POST", "/api/v1/marketplace/contracts/"+contractID+"/cancel",
		translatorToken, map[string]any{})
	if res.status != http.StatusOK {
		t.Fatalf("cancel: %d %s", res.status, res.raw)
	}
	updated, _ := res.body["contract"].(map[string]any)
	escrow, _ := updated["escrow"].(map[string]any)
	if updated["status"] != "cancelled" || escrow["refunded"] != float64(50) ||
		escrow["held"] != float64(0) {
		t.Fatalf("cancelled contract: status=%v escrow=%v", updated["status"], escrow)
	}
	if got := balanceOf(t, author["id"].(string)); got != 450 {
		t.Fatalf("author after refund = %d, want 450", got)
	}
}

func TestMarketplaceGuards(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	workerToken, _, _ := register(t, "reader", "en")
	slug := makeNovel(t, authorToken, []int{1000}, []bool{false})

	// Client-supplied amount field is rejected by strict decoding.
	res := do(t, "POST", "/api/v1/marketplace/jobs", authorToken, map[string]any{
		"novel_slug": slug, "type": "translation", "scheme": "direct",
		"target_language": "en", "price_per_1000_words": 50,
		"chapters_count": 1, "amount": 99999,
	})
	if res.status != http.StatusBadRequest {
		t.Fatalf("amount smuggling: %d, want 400", res.status)
	}

	// No activation: first bid auto-grants the translator role.
	job := postJob(t, authorToken, map[string]any{
		"novel_slug": slug, "type": "translation", "scheme": "direct",
		"target_language": "en", "price_per_1000_words": 50, "chapters_count": 1,
	})
	res = do(t, "POST", "/api/v1/marketplace/jobs/"+job["id"].(string)+"/bids",
		workerToken, map[string]any{"message": "hi"})
	if res.status != http.StatusCreated {
		t.Fatalf("first bid auto role: %d %s", res.status, res.raw)
	}

	// Accept with insufficient escrow → 409, job stays open, no contract.
	bid, _ := res.body["bid"].(map[string]any)
	res = do(t, "POST", fmt.Sprintf("/api/v1/marketplace/jobs/%s/bids/%s/accept",
		job["id"], bid["id"]), authorToken, map[string]any{})
	if res.status != http.StatusConflict || res.body["error"] != "insufficient_balance" {
		t.Fatalf("accept without funds: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/marketplace/jobs/"+job["id"].(string), authorToken, nil)
	gotJob, _ := res.body["job"].(map[string]any)
	if gotJob["status"] != "open" {
		t.Fatalf("job after failed accept = %v, want open", gotJob["status"])
	}
	_ = author

	// Split capacity: translator 60% on translated novel + editor 20%
	// would exceed 100 with the 30% platform fee.
	author2Token, _, author2 := register(t, "author", "id")
	slug2 := makeNovel(t, author2Token, []int{100}, []bool{false})
	fund(t, author2["id"].(string), 100)
	revJob := postJob(t, author2Token, map[string]any{
		"novel_slug": slug2, "type": "translation", "scheme": "revenue_share",
		"target_language": "en", "revenue_share_percent": 60, "chapters_count": 1,
	})
	contract := bidAndAccept(t, author2Token, workerToken, revJob["id"].(string),
		map[string]any{"revenue_share_percent": 60})
	translated, _ := contract["translated_novel"].(map[string]any)
	editorToken, _, _ := register(t, "reader", "en")
	setCapability(t, editorToken, "editor")
	editorJob := postJob(t, author2Token, map[string]any{
		"novel_slug": translated["slug"], "type": "editor",
		"scheme": "revenue_share", "revenue_share_percent": 20, "chapters_count": 1,
	})
	res = do(t, "POST", "/api/v1/marketplace/jobs/"+editorJob["id"].(string)+"/bids",
		editorToken, map[string]any{"revenue_share_percent": 20})
	bid, _ = res.body["bid"].(map[string]any)
	res = do(t, "POST", fmt.Sprintf("/api/v1/marketplace/jobs/%s/bids/%s/accept",
		editorJob["id"], bid["id"]), author2Token, map[string]any{})
	if res.status != http.StatusBadRequest || res.body["error"] != "split_exceeds_100" {
		t.Fatalf("split exceeds: %d %s", res.status, res.raw)
	}
}

// Adaptation cap for translation (Rizieq 2026-12-24): author takes
// at most 50%, platform 30%, translator the remainder. The percent
// is the TRANSLATOR's, so at the 30% fee a new revenue-share job or
// bid must carry 20..70; below 20 the author remainder would pass
// 50. Editor is a work contract and keeps small percents.
func TestTranslationAdaptationShareCap(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, _ := register(t, "author", "id")
	translatorToken, _, _ := register(t, "reader", "en")
	slug := makeNovel(t, authorToken, []int{900}, []bool{false})

	// Job below the translator floor: refused.
	res := do(t, "POST", "/api/v1/marketplace/jobs", authorToken, map[string]any{
		"novel_slug": slug, "type": "translation", "scheme": "revenue_share",
		"target_language": "en", "revenue_share_percent": 10, "chapters_count": 1,
	})
	if res.status != http.StatusBadRequest {
		t.Fatalf("translation job below cap floor: %d %s", res.status, res.raw)
	}
	// Job at the floor (author exactly 50): accepted.
	job := postJob(t, authorToken, map[string]any{
		"novel_slug": slug, "type": "translation", "scheme": "revenue_share",
		"target_language": "en", "revenue_share_percent": 20, "chapters_count": 1,
	})
	setCapability(t, translatorToken, "translator")
	// Bid below the floor: refused.
	res = do(t, "POST", "/api/v1/marketplace/jobs/"+job["id"].(string)+"/bids",
		translatorToken, map[string]any{"revenue_share_percent": 10})
	if res.status != http.StatusBadRequest {
		t.Fatalf("translation bid below cap floor: %d %s", res.status, res.raw)
	}
	// Bid above the ceiling (author remainder negative): refused.
	res = do(t, "POST", "/api/v1/marketplace/jobs/"+job["id"].(string)+"/bids",
		translatorToken, map[string]any{"revenue_share_percent": 71})
	if res.status != http.StatusBadRequest {
		t.Fatalf("translation bid above cap ceiling: %d %s", res.status, res.raw)
	}
	// Editor work contract at 5%: still fine.
	editorJob := postJob(t, authorToken, map[string]any{
		"novel_slug": slug, "type": "editor", "scheme": "revenue_share",
		"revenue_share_percent": 5, "chapters_count": 1,
	})
	if editorJob["id"] == nil {
		t.Fatalf("editor job: %v", editorJob)
	}
}
