package app_test

// Fanfic licensing tests (000014): 20-published-chapter eligibility,
// counter-offer negotiation (propose -> counter -> accept), draft-only
// until agreement, author-set unlock price at publish, and the unlock
// split paying the original author their agreed percent.

import (
	"context"
	"fmt"
	"net/http"
	"testing"
	"time"
)

func makeFanficOriginal(t *testing.T, authorToken string, chapters int) string {
	t.Helper()
	slug := fmt.Sprintf("fanfic-orig-%d", time.Now().UnixNano())
	res := do(t, "POST", "/api/v1/author/novels", authorToken, map[string]any{
		"title": "Original " + slug, "slug": slug, "genre": "fantasy",
		"language": "id", "synopsis": "dunia asli",
	})
	if res.status != http.StatusCreated {
		t.Fatalf("create original: %d %s", res.status, res.raw)
	}
	t.Cleanup(func() {
		_, _ = testPool.Exec(context.Background(),
			`DELETE FROM novels WHERE slug = $1 OR fanfic_of_novel_id =
			   (SELECT id FROM novels WHERE slug = $1)`, slug)
	})
	for i := 1; i <= chapters; i++ {
		res = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters", authorToken,
			map[string]any{
				"number": i, "title": fmt.Sprintf("Bagian %d", i),
				"body": "isi bab asli", "is_locked": false, "is_published": true,
			})
		if res.status != http.StatusCreated {
			t.Fatalf("create chapter %d: %d %s", i, res.status, res.raw)
		}
	}
	return slug
}

func TestFanficLicensingNegotiationAndSplit(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	origToken, _, origUser := register(t, "author", "id")
	fanToken, _, fanUser := register(t, "author", "id")
	readerToken, _, readerUser := register(t, "reader", "id")
	origID, _ := origUser["id"].(string)
	fanID, _ := fanUser["id"].(string)
	readerID, _ := readerUser["id"].(string)

	slug := makeFanficOriginal(t, origToken, 19)
	licPath := "/api/v1/author/novels/" + slug + "/fanfic-license"

	// 19 published chapters: not eligible yet.
	res := do(t, "PUT", licPath, origToken, map[string]any{
		"enabled": true, "author_share_percent": 20, "terms": "bebas, jangan ubah ending",
	})
	if res.status != http.StatusForbidden || res.body["error"] != "fanfic_not_eligible" {
		t.Fatalf("enable at 19 chapters: %d %s", res.status, res.raw)
	}
	// Only the owner manages the license.
	if res := do(t, "PUT", licPath, fanToken, map[string]any{
		"enabled": true, "author_share_percent": 20, "terms": "",
	}); res.status != http.StatusForbidden {
		t.Fatalf("non-owner license put: %d %s", res.status, res.raw)
	}

	// Chapter 20 crosses Maulana's threshold.
	res = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters", origToken,
		map[string]any{
			"number": 20, "title": "Bagian 20", "body": "isi bab dua puluh",
			"is_locked": false, "is_published": true,
		})
	if res.status != http.StatusCreated {
		t.Fatalf("chapter 20: %d %s", res.status, res.raw)
	}
	res = do(t, "PUT", licPath, origToken, map[string]any{
		"enabled": true, "author_share_percent": 20, "terms": "bebas, jangan ubah ending",
	})
	if res.status != 200 {
		t.Fatalf("enable at 20 chapters: %d %s", res.status, res.raw)
	}
	lic, _ := res.body["license"].(map[string]any)
	if lic["enabled"] != true || lic["eligible"] != true ||
		lic["published_chapters"] != float64(20) {
		t.Fatalf("license state: %v", lic)
	}

	// Public detail advertises that licensing is open, but the
	// deal metadata (share/terms) is redacted for anonymous
	// callers; a logged-in prospective fanfic writer sees it.
	novel := novelOf(t, do(t, "GET", "/api/v1/novels/"+slug, "", nil))
	if novel["fanfic_license_enabled"] != true ||
		novel["fanfic_author_share_percent"] != nil ||
		novel["fanfic_license_terms"] != "" {
		t.Fatalf("anon license fields not redacted: %v", novel)
	}
	novel = novelOf(t, do(t, "GET", "/api/v1/novels/"+slug, fanToken, nil))
	if novel["fanfic_license_enabled"] != true ||
		novel["fanfic_author_share_percent"] != float64(20) ||
		novel["fanfic_license_terms"] != "bebas, jangan ubah ending" {
		t.Fatalf("authed license fields: %v", novel)
	}
	// Licensed browse filter finds it.
	found := novelsOf(t, do(t, "GET", "/api/v1/novels?fanfic=licensed&q=Original", "", nil))
	seen := false
	for _, n := range found {
		if n["slug"] == slug {
			seen = true
		}
	}
	if !seen {
		t.Fatalf("fanfic=licensed missing %s: %v", slug, found)
	}

	// Fanfic creator objects to 20% and counter-offers 10%.
	fanSlug := fmt.Sprintf("fanfic-karya-%d", time.Now().UnixNano())
	res = do(t, "POST", "/api/v1/author/novels/"+slug+"/fanfic", fanToken,
		map[string]any{
			"title": "Fanfic " + fanSlug, "slug": fanSlug, "genre": "fantasy",
			"language": "id", "synopsis": "versi penggemar",
			"mode": "counter", "proposed_author_share_percent": 10,
			"message": "20% ketinggian buat pemula",
		})
	if res.status != http.StatusCreated || res.body["fanfic_status"] != "pending" {
		t.Fatalf("create fanfic counter: %d %s", res.status, res.raw)
	}
	offerID, _ := res.body["offer_id"].(string)
	if offerID == "" {
		t.Fatalf("offer id missing: %s", res.raw)
	}

	// Drafts allowed, publishing blocked until agreement.
	res = do(t, "POST", "/api/v1/author/novels/"+fanSlug+"/chapters", fanToken,
		map[string]any{
			"number": 1, "title": "Awal Fanfic", "body": "isi fanfic",
			"is_locked": true, "unlock_cost_coins": 100, "is_published": false,
		})
	if res.status != http.StatusCreated {
		t.Fatalf("fanfic draft: %d %s", res.status, res.raw)
	}
	res = do(t, "PATCH", "/api/v1/author/novels/"+fanSlug+"/chapters/1", fanToken,
		map[string]any{"is_published": true})
	if res.status != http.StatusForbidden || res.body["error"] != "fanfic_license_pending" {
		t.Fatalf("publish while pending: %d %s", res.status, res.raw)
	}

	// Original author counters at 15%; fanfic author accepts.
	res = do(t, "POST", "/api/v1/fanfic-offers/"+offerID+"/respond", origToken,
		map[string]any{"action": "counter", "percent": 15, "message": "15% adil"})
	if res.status != 200 {
		t.Fatalf("original counter: %d %s", res.status, res.raw)
	}
	offer, _ := res.body["offer"].(map[string]any)
	if offer["status"] != "countered" || offer["counter_author_share_percent"] != float64(15) {
		t.Fatalf("counter state: %v", offer)
	}
	// Wrong side cannot accept their own counter.
	if res := do(t, "POST", "/api/v1/fanfic-offers/"+offerID+"/respond", origToken,
		map[string]any{"action": "accept"}); res.status != http.StatusConflict {
		t.Fatalf("original accepts own counter: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/fanfic-offers/"+offerID+"/respond", fanToken,
		map[string]any{"action": "accept"})
	if res.status != 200 {
		t.Fatalf("fanfic accepts counter: %d %s", res.status, res.raw)
	}
	offer, _ = res.body["offer"].(map[string]any)
	if offer["status"] != "accepted" || offer["agreed_author_share_percent"] != float64(15) {
		t.Fatalf("accepted state: %v", offer)
	}

	// Inbox shows it for both sides with directions.
	incoming := itemsOf(t, do(t, "GET", "/api/v1/me/fanfic-offers", origToken, nil), "offers")
	outgoing := itemsOf(t, do(t, "GET", "/api/v1/me/fanfic-offers", fanToken, nil), "offers")
	if len(incoming) != 1 || incoming[0]["direction"] != "incoming" ||
		len(outgoing) != 1 || outgoing[0]["direction"] != "outgoing" {
		t.Fatalf("inbox: in=%v out=%v", incoming, outgoing)
	}

	// Now publishing works, at the author-set price of 100.
	res = do(t, "PATCH", "/api/v1/author/novels/"+fanSlug+"/chapters/1", fanToken,
		map[string]any{"is_published": true, "is_locked": true, "unlock_cost_coins": 100})
	if res.status != 200 {
		t.Fatalf("publish after agreement: %d %s", res.status, res.raw)
	}
	// Price validation: locked chapter cannot be priced 0 or >1000.
	if res := do(t, "PATCH", "/api/v1/author/novels/"+fanSlug+"/chapters/1", fanToken,
		map[string]any{"unlock_cost_coins": 0}); res.status != http.StatusBadRequest {
		t.Fatalf("price 0: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/author/novels/"+fanSlug+"/chapters", fanToken,
		map[string]any{
			"number": 2, "title": "Mahal", "body": "isi",
			"is_locked": true, "unlock_cost_coins": 1001, "is_published": true,
		}); res.status != http.StatusBadRequest {
		t.Fatalf("price 1001: %d %s", res.status, res.raw)
	}

	// Fanfic detail labels the original (deal metadata needs auth).
	novel = novelOf(t, do(t, "GET", "/api/v1/novels/"+fanSlug, fanToken, nil))
	fo, _ := novel["fanfic_of"].(map[string]any)
	if fo == nil || fo["slug"] != slug || novel["fanfic_status"] != "accepted" ||
		novel["fanfic_agreed_author_share_percent"] != float64(15) {
		t.Fatalf("fanfic detail linkage: %v", novel)
	}

	// Reader unlocks for 100: platform 30, original author 15,
	// fanfic writer remainder 55.
	fund(t, readerID, 500)
	verifyEmail(t, readerID)
	chapterID := chapterIDOf(t, fanSlug, 1)
	origBefore, fanBefore := balanceOf(t, origID), balanceOf(t, fanID)
	platBefore := balanceOf(t, platformID)
	res = do(t, "POST", "/api/v1/chapters/"+chapterID+"/unlock", readerToken, nil)
	if res.status != 200 {
		t.Fatalf("unlock fanfic chapter: %d %s", res.status, res.raw)
	}
	if got := balanceOf(t, origID) - origBefore; got != 15 {
		t.Fatalf("original author share = %d, want 15", got)
	}
	if got := balanceOf(t, fanID) - fanBefore; got != 55 {
		t.Fatalf("fanfic writer share = %d, want 55", got)
	}
	if got := balanceOf(t, platformID) - platBefore; got != 30 {
		t.Fatalf("platform fee = %d, want 30", got)
	}
	// Replay does not pay twice.
	res = do(t, "POST", "/api/v1/chapters/"+chapterID+"/unlock", readerToken, nil)
	if res.status != 200 || balanceOf(t, origID)-origBefore != 15 {
		t.Fatalf("unlock replay: %d %s", res.status, res.raw)
	}

	// Earnings breakdown classifies the original-author cut.
	res = do(t, "GET", "/api/v1/me/earnings/breakdown", origToken, nil)
	breakdown, _ := res.body["breakdown"].(map[string]any)
	byRole, _ := breakdown["by_role"].(map[string]any)
	if byRole["original_author"] != float64(15) {
		t.Fatalf("by_role original_author: %v", byRole)
	}
}

func TestFanficAcceptListedAndRejectReoffer(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	origToken, _, _ := register(t, "author", "id")
	fanToken, _, _ := register(t, "author", "id")
	slug := makeFanficOriginal(t, origToken, 20)
	// Adaptation cap: a listed author share above 20 is refused.
	res := do(t, "PUT", "/api/v1/author/novels/"+slug+"/fanfic-license", origToken,
		map[string]any{"enabled": true, "author_share_percent": 21, "terms": ""})
	if res.status != http.StatusBadRequest || res.body["error"] != "invalid_license_share" {
		t.Fatalf("license above cap: %d %s", res.status, res.raw)
	}
	res = do(t, "PUT", "/api/v1/author/novels/"+slug+"/fanfic-license", origToken,
		map[string]any{"enabled": true, "author_share_percent": 18, "terms": ""})
	if res.status != 200 {
		t.Fatalf("enable license: %d %s", res.status, res.raw)
	}

	// Accept listed split: active immediately at 18%.
	fanSlug := fmt.Sprintf("fanfic-terima-%d", time.Now().UnixNano())
	res = do(t, "POST", "/api/v1/author/novels/"+slug+"/fanfic", fanToken,
		map[string]any{
			"title": "Terima " + fanSlug, "slug": fanSlug, "genre": "fantasy",
			"language": "id", "synopsis": "langsung", "mode": "accept",
		})
	if res.status != http.StatusCreated || res.body["fanfic_status"] != "accepted" {
		t.Fatalf("accept listed: %d %s", res.status, res.raw)
	}
	if res := do(t, "PATCH", "/api/v1/author/novels/"+fanSlug, fanToken,
		map[string]any{"is_public": true}); res.status != 200 {
		t.Fatalf("toggle fanfic public: %d %s", res.status, res.raw)
	}
	novel := novelOf(t, do(t, "GET", "/api/v1/novels/"+fanSlug, "", nil))
	if novel["fanfic_agreed_author_share_percent"] != nil {
		t.Fatalf("anon agreed share not redacted: %v", novel)
	}
	novel = novelOf(t, do(t, "GET", "/api/v1/novels/"+fanSlug, fanToken, nil))
	if novel["fanfic_agreed_author_share_percent"] != float64(18) {
		t.Fatalf("agreed snapshot: %v", novel)
	}
	// Fanfic-of-fanfic is refused.
	if res := do(t, "POST", "/api/v1/author/novels/"+fanSlug+"/fanfic", origToken,
		map[string]any{
			"title": "Turunan", "genre": "fantasy", "language": "id",
			"synopsis": "x", "mode": "accept",
		}); res.status != http.StatusForbidden {
		t.Fatalf("fanfic of fanfic: %d %s", res.status, res.raw)
	}

	// Counter -> reject -> re-offer -> accept.
	fan2Slug := fmt.Sprintf("fanfic-nego-%d", time.Now().UnixNano())
	res = do(t, "POST", "/api/v1/author/novels/"+slug+"/fanfic", fanToken,
		map[string]any{
			"title": "Nego " + fan2Slug, "slug": fan2Slug, "genre": "fantasy",
			"language": "id", "synopsis": "nego", "mode": "counter",
			"proposed_author_share_percent": 5, "message": "5% aja",
		})
	if res.status != http.StatusCreated {
		t.Fatalf("counter create: %d %s", res.status, res.raw)
	}
	offerID, _ := res.body["offer_id"].(string)
	res = do(t, "POST", "/api/v1/fanfic-offers/"+offerID+"/respond", origToken,
		map[string]any{"action": "reject"})
	if res.status != 200 {
		t.Fatalf("reject: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/fanfic-offers/"+offerID+"/respond", fanToken,
		map[string]any{"action": "counter", "percent": 20, "message": "naik 20%"})
	if res.status != 200 {
		t.Fatalf("re-offer: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/fanfic-offers/"+offerID+"/respond", origToken,
		map[string]any{"action": "accept"})
	if res.status != 200 {
		t.Fatalf("accept re-offer: %d %s", res.status, res.raw)
	}
	offer, _ := res.body["offer"].(map[string]any)
	if offer["agreed_author_share_percent"] != float64(20) {
		t.Fatalf("re-offer agreed: %v", offer)
	}

	// Closing the license does not rewrite existing deals, but blocks
	// new fanfics.
	res = do(t, "PUT", "/api/v1/author/novels/"+slug+"/fanfic-license", origToken,
		map[string]any{"enabled": false, "author_share_percent": 10, "terms": ""})
	if res.status != 200 {
		t.Fatalf("disable license: %d %s", res.status, res.raw)
	}
	novel = novelOf(t, do(t, "GET", "/api/v1/novels/"+fanSlug, fanToken, nil))
	if novel["fanfic_agreed_author_share_percent"] != float64(18) {
		t.Fatalf("snapshot rewritten by license edit: %v", novel)
	}
	if res := do(t, "POST", "/api/v1/author/novels/"+slug+"/fanfic", fanToken,
		map[string]any{
			"title": "Telat", "genre": "fantasy", "language": "id",
			"synopsis": "x", "mode": "accept",
		}); res.status != http.StatusForbidden {
		t.Fatalf("fanfic after close: %d %s", res.status, res.raw)
	}
}
