package app_test

// Area B audit-fix tests (2026-12-14): partner not self-assignable,
// profile endpoints, refresh grace, comment pagination + author
// moderation, purchased-chapter guards, schedule normalization,
// cover preview redaction, unapproved fanfic earning nothing, terms
// snapshot, translation quarantine + slug collision, retainer
// ledger balance, translated fanfic keeping the original share,
// and the 30% platform fee snapshot.

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"
)

// verifyEmail lifts the fresh-account unlock gate (000021) for a
// test reader.
func verifyEmail(t *testing.T, userID string) {
	t.Helper()
	if _, err := testPool.Exec(context.Background(),
		`UPDATE users SET email_verified_at = now() WHERE id = $1`,
		userID); err != nil {
		t.Fatalf("verify email: %v", err)
	}
}

func TestPartnerNotSelfAssignable(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	token, _, _ := register(t, "reader", "id")
	res := do(t, "POST", "/api/v1/me/capabilities", token, map[string]any{
		"capability": "partner", "bio": "publisher",
	})
	if res.status != http.StatusForbidden {
		t.Fatalf("partner self-assign: %d %s, want 403", res.status, res.raw)
	}
}

func TestProfileEndpoints(t *testing.T) {
	setup(t)
	token, refresh, user := register(t, "reader", "id")
	email, _ := user["email"].(string)

	res := do(t, "PATCH", "/api/v1/me/profile", token, map[string]any{
		"display_name": "Nama Baru", "preferred_language": "en",
	})
	u, _ := res.body["user"].(map[string]any)
	if res.status != 200 || u["display_name"] != "Nama Baru" ||
		u["preferred_language"] != "en" {
		t.Fatalf("patch profile: %d %s", res.status, res.raw)
	}
	if res := do(t, "PATCH", "/api/v1/me/profile", token,
		map[string]any{"display_name": "  "}); res.status != 400 {
		t.Fatalf("empty display name: %d, want 400", res.status)
	}

	// Wrong current password cannot change the password.
	res = do(t, "POST", "/api/v1/me/change-password", token, map[string]any{
		"current_password": "salah-password", "new_password": "password-baru-123",
	})
	if res.status != http.StatusUnauthorized {
		t.Fatalf("change pw wrong current: %d, want 401", res.status)
	}
	// A second session (other device) for the same account.
	res = do(t, "POST", "/api/v1/auth/login", "", map[string]any{
		"email": email, "password": "password-tes-123",
	})
	if res.status != 200 {
		t.Fatalf("second login: %d %s", res.status, res.raw)
	}
	otherRefresh, _ := res.body["refresh_token"].(string)
	res = do(t, "POST", "/api/v1/me/change-password", token, map[string]any{
		"current_password": "password-tes-123", "new_password": "password-baru-123",
	})
	if res.status != 200 {
		t.Fatalf("change pw: %d %s", res.status, res.raw)
	}
	// This session stays signed in; the other session is revoked.
	// Old password dead, new one works.
	if res := do(t, "GET", "/api/v1/me", token, nil); res.status != 200 {
		t.Fatalf("me after pw change: %d, want 200 (session kept)", res.status)
	}
	if res := do(t, "POST", "/api/v1/auth/refresh", "",
		map[string]any{"refresh_token": otherRefresh}); res.status != 401 {
		t.Fatalf("other refresh after pw change: %d, want 401", res.status)
	}
	if res := do(t, "POST", "/api/v1/auth/refresh", "",
		map[string]any{"refresh_token": refresh}); res.status != 200 {
		t.Fatalf("own refresh after pw change: %d, want 200", res.status)
	}
	if res := do(t, "POST", "/api/v1/auth/login", "", map[string]any{
		"email": email, "password": "password-tes-123",
	}); res.status != 401 {
		t.Fatalf("login old pw: %d, want 401", res.status)
	}
	res = do(t, "POST", "/api/v1/auth/login", "", map[string]any{
		"email": email, "password": "password-baru-123",
	})
	if res.status != 200 {
		t.Fatalf("login new pw: %d %s", res.status, res.raw)
	}
	token, _ = res.body["access_token"].(string)

	// Email change needs the password and a free address.
	otherToken, _, other := register(t, "reader", "id")
	_ = otherToken
	res = do(t, "PATCH", "/api/v1/me/email", token, map[string]any{
		"email": other["email"], "password": "password-baru-123",
	})
	if res.status != http.StatusConflict || res.body["error"] != "email_taken" {
		t.Fatalf("email taken: %d %s, want 409 email_taken", res.status, res.raw)
	}
	newEmail := uniqueEmail("baru")
	res = do(t, "PATCH", "/api/v1/me/email", token, map[string]any{
		"email": newEmail, "current_password": "password-baru-123",
	})
	u, _ = res.body["user"].(map[string]any)
	// Alamat baru belum berlaku sebelum terverifikasi (000119):
	// email utama tetap lama, pending_email yang baru.
	if res.status != 200 || u["email"] != email ||
		u["pending_email"] != newEmail ||
		res.body["email_verification_required"] != true {
		t.Fatalf("change email pending: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/auth/login", "", map[string]any{
		"email": newEmail, "password": "password-baru-123",
	}); res.status != 401 {
		t.Fatalf("login pending email before verify: %d, want 401", res.status)
	}
	// Verifikasi lewat token ke alamat baru (dev token dari resend).
	t.Setenv("APP_ENV", "dev")
	res = do(t, "POST", "/api/v1/auth/resend-verification", token,
		map[string]any{})
	verifyToken, _ := res.body["verification_token"].(string)
	if res.status != 200 || verifyToken == "" ||
		res.body["pending_email"] != newEmail {
		t.Fatalf("resend pending verification: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/auth/verify-email", "",
		map[string]any{"token": verifyToken})
	if res.status != 200 || res.body["email"] != newEmail {
		t.Fatalf("verify pending email: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/auth/login", "", map[string]any{
		"email": newEmail, "password": "password-baru-123",
	}); res.status != 200 {
		t.Fatalf("login new email after verify: %d %s", res.status, res.raw)
	}
}

func TestRefreshGracePeriod(t *testing.T) {
	setup(t)
	_, refresh, _ := register(t, "reader", "id")

	res := do(t, "POST", "/api/v1/auth/refresh", "",
		map[string]any{"refresh_token": refresh})
	if res.status != 200 {
		t.Fatalf("first refresh: %d %s", res.status, res.raw)
	}
	refresh2, _ := res.body["refresh_token"].(string)

	// Parallel-refresh loser replays the just-rotated token inside
	// the grace window: gets a sibling token, family survives.
	res = do(t, "POST", "/api/v1/auth/refresh", "",
		map[string]any{"refresh_token": refresh})
	if res.status != 200 {
		t.Fatalf("grace refresh: %d %s, want 200", res.status, res.raw)
	}
	refresh3, _ := res.body["refresh_token"].(string)
	if refresh3 == "" || refresh3 == refresh2 {
		t.Fatalf("grace token shape: %s", res.raw)
	}
	// Second replay of the same old token: plain 401, still no
	// family kill.
	if res := do(t, "POST", "/api/v1/auth/refresh", "",
		map[string]any{"refresh_token": refresh}); res.status != 401 {
		t.Fatalf("second grace replay: %d, want 401", res.status)
	}
	for _, tok := range []string{refresh2, refresh3} {
		if res := do(t, "POST", "/api/v1/auth/refresh", "",
			map[string]any{"refresh_token": tok}); res.status != 200 {
			t.Fatalf("family token after grace: %d %s, want 200",
				res.status, res.raw)
		}
	}
}

func TestCommentPaginationAndAuthorModeration(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, _ := register(t, "author", "id")
	readerToken, _, _ := register(t, "reader", "id")
	strangerToken, _, _ := register(t, "reader", "id")
	slug := makeNovel(t, authorToken, []int{100}, []bool{false})
	chapterID := chapterIDOf(t, slug, 1)
	path := "/api/v1/chapters/" + chapterID + "/comments"

	var ids []string
	for i := 0; i < 3; i++ {
		res := do(t, "POST", path, readerToken,
			map[string]any{"body": fmt.Sprintf("komentar %d", i)})
		if res.status != 201 {
			t.Fatalf("post comment: %d %s", res.status, res.raw)
		}
		ids = append(ids, res.body["comment"].(map[string]any)["id"].(string))
	}
	res := do(t, "GET", path+"?limit=2", readerToken, nil)
	page := commentsOf(t, res)
	cursor, _ := res.body["next_cursor"].(string)
	if res.status != 200 || len(page) != 2 || res.body["total"] != float64(3) ||
		cursor == "" {
		t.Fatalf("page 1: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", path+"?limit=2&cursor="+cursor, readerToken, nil)
	page = commentsOf(t, res)
	if len(page) != 1 || page[0]["id"] != ids[2] ||
		res.body["next_cursor"] != nil {
		t.Fatalf("page 2: %s", res.raw)
	}
	res = do(t, "GET", path+"?limit=2&offset=2", readerToken, nil)
	if page = commentsOf(t, res); len(page) != 1 || page[0]["id"] != ids[2] {
		t.Fatalf("offset page: %s", res.raw)
	}
	if res := do(t, "GET", path+"?limit=0", readerToken, nil); res.status != 400 {
		t.Fatalf("limit 0: %d, want 400", res.status)
	}

	// A stranger cannot delete; the novel author can moderate.
	if res := do(t, "DELETE", path+"/"+ids[0], strangerToken, nil); res.status != 403 {
		t.Fatalf("stranger delete: %d, want 403", res.status)
	}
	if res := do(t, "DELETE", path+"/"+ids[0], authorToken, nil); res.status != 200 {
		t.Fatalf("author moderation delete: %d %s", res.status, res.raw)
	}
}

func TestPurchasedChapterGuardsAndScheduleNormalization(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, _ := register(t, "author", "id")
	readerToken, _, reader := register(t, "reader", "id")
	slug := makeNovel(t, authorToken, []int{100}, []bool{true})
	chapterID := chapterIDOf(t, slug, 1)
	fund(t, reader["id"].(string), 500)
	verifyEmail(t, reader["id"].(string))
	if res := do(t, "POST", "/api/v1/chapters/"+chapterID+"/unlock",
		readerToken, map[string]any{}); res.status != 200 {
		t.Fatalf("unlock: %d %s", res.status, res.raw)
	}
	patch := "/api/v1/author/novels/" + slug + "/chapters/1"
	future := time.Now().Add(48 * time.Hour).UTC().Format(time.RFC3339)
	for name, payload := range map[string]map[string]any{
		"unpublish":     {"is_published": false},
		"schedule away": {"scheduled_at": future},
		"unlock free":   {"is_locked": false},
		"price change":  {"unlock_cost_coins": 50},
	} {
		res := do(t, "PATCH", patch, authorToken, payload)
		if res.status != http.StatusConflict ||
			res.body["error"] != "chapter_has_unlocks" {
			t.Fatalf("purchased %s: %d %s, want 409 chapter_has_unlocks",
				name, res.status, res.raw)
		}
	}
	// Emptying via edit lands in the pending draft (000082);
	// readers keep the live purchased version, and publishing
	// the empty draft is refused (body/title required + floor).
	for name, payload := range map[string]map[string]any{
		"empty body":  {"body": ""},
		"empty title": {"title": ""},
	} {
		res := do(t, "PATCH", patch, authorToken, payload)
		if res.status != 200 ||
			res.body["chapter"].(map[string]any)["has_pending_edit"] != true {
			t.Fatalf("purchased %s pending: %d %s", name, res.status, res.raw)
		}
	}
	res := do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters/bulk",
		authorToken, map[string]any{
			"ids": []string{chapterID}, "action": "draft",
		})
	if res.status != http.StatusConflict ||
		res.body["error"] != "chapter_has_unlocks" {
		t.Fatalf("bulk draft purchased: %d %s", res.status, res.raw)
	}
	// Find-replace emptying the purchased chapter is blocked too.
	res = do(t, "POST", "/api/v1/author/novels/"+slug+"/find-replace",
		authorToken, map[string]any{
			"find": strings.TrimSpace(strings.Repeat("kata ", 100)), "replace": "",
		})
	if res.status != http.StatusConflict ||
		res.body["error"] != "chapter_has_unlocks" {
		t.Fatalf("find-replace empty purchased: %d %s", res.status, res.raw)
	}

	// Schedule normalization on a fresh draft chapter.
	res = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters", authorToken,
		map[string]any{
			"number": 2, "title": "Bab Dua", "body": "isi dua",
			"is_published": false,
		})
	if res.status != 201 {
		t.Fatalf("draft ch2: %d %s", res.status, res.raw)
	}
	patch2 := "/api/v1/author/novels/" + slug + "/chapters/2"
	res = do(t, "PATCH", patch2, authorToken,
		map[string]any{"scheduled_at": future})
	ch, _ := res.body["chapter"].(map[string]any)
	if res.status != 200 || ch["is_published"] != true ||
		ch["scheduled_at"] == nil ||
		ch["published_at"] != ch["scheduled_at"] {
		t.Fatalf("schedule implies published, published_at=go-live: %d %s",
			res.status, res.raw)
	}
	res = do(t, "PATCH", patch2, authorToken,
		map[string]any{"is_published": false})
	ch, _ = res.body["chapter"].(map[string]any)
	if res.status != 200 || ch["is_published"] != false ||
		ch["scheduled_at"] != nil || ch["published_at"] != nil {
		t.Fatalf("unpublish clears schedule: %d %s", res.status, res.raw)
	}
	res = do(t, "PATCH", patch2, authorToken,
		map[string]any{"scheduled_at": "9999-01-01T00:00:00Z"})
	if res.status != 400 || res.body["error"] != "invalid_schedule" {
		t.Fatalf("far schedule: %d %s, want 400 invalid_schedule",
			res.status, res.raw)
	}
}

func TestCoverPreviewRedaction(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	illustratorToken, _ := makeIllustrator(t)
	slug := makeStudioNovel(t, authorToken)
	fund(t, author["id"].(string), 500)
	job := postCoverJob(t, authorToken, slug, 100)
	res := do(t, "POST", "/api/v1/cover-jobs/"+job["id"].(string)+"/bids",
		illustratorToken, map[string]any{"price_coins": 100})
	bidID := res.body["bid"].(map[string]any)["id"].(string)
	res = do(t, "POST", "/api/v1/cover-jobs/"+job["id"].(string)+
		"/bids/"+bidID+"/accept", authorToken, map[string]any{})
	contract := res.body["contract"].(map[string]any)
	contractID := contract["id"].(string)
	if contract["platform_fee_percent"] != float64(30) {
		t.Fatalf("cover fee snapshot = %v, want 30", contract["platform_fee_percent"])
	}
	res = do(t, "POST", "/api/v1/cover-contracts/"+contractID+"/deliver",
		illustratorToken, map[string]any{
			"cover_url": "https://example.com/final-cover.jpg",
		})
	if res.status != 200 {
		t.Fatalf("deliver: %d %s", res.status, res.raw)
	}
	// Writer list: final URL hidden, preview offered.
	contracts := itemsOf(t, do(t, "GET", "/api/v1/me/cover-contracts",
		authorToken, nil), "contracts")
	var mine map[string]any
	for _, c := range contracts {
		if c["id"] == contractID {
			mine = c
		}
	}
	if mine == nil || mine["delivered_cover_url"] != nil ||
		mine["delivered_cover_preview_url"] !=
			"/api/v1/cover-contracts/"+contractID+"/preview" ||
		mine["cover_preview_watermarked"] != true {
		t.Fatalf("writer cover view not redacted: %v", mine)
	}
	if strings.Contains(fmt.Sprint(mine), "final-cover.jpg") {
		t.Fatalf("final cover URL leaked to writer: %v", mine)
	}
	// External delivery cannot be preview-processed.
	res = do(t, "GET", "/api/v1/cover-contracts/"+contractID+"/preview",
		authorToken, nil)
	if res.status != http.StatusForbidden ||
		res.body["error"] != "cover_preview_unavailable" {
		t.Fatalf("external preview: %d %s", res.status, res.raw)
	}
	// After acceptance the writer sees the final URL.
	res = do(t, "POST", "/api/v1/cover-contracts/"+contractID+"/accept",
		authorToken, map[string]any{})
	done := res.body["contract"].(map[string]any)
	if res.status != 200 ||
		done["delivered_cover_url"] != "https://example.com/final-cover.jpg" {
		t.Fatalf("accept reveals final: %d %s", res.status, res.raw)
	}
}

func TestUnapprovedFanficEarnsNothingAndTermsSnapshot(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	origToken, _, orig := register(t, "author", "id")
	fanToken, _, fan := register(t, "author", "id")
	slug := makeFanficOriginal(t, origToken, 20)
	licPath := "/api/v1/author/novels/" + slug + "/fanfic-license"
	res := do(t, "PUT", licPath, origToken, map[string]any{
		"enabled": true, "author_share_percent": 15, "terms": "syarat A",
	})
	if res.status != 200 {
		t.Fatalf("enable license: %d %s", res.status, res.raw)
	}
	fanSlug := fmt.Sprintf("fanfic-pending-%d", time.Now().UnixNano())
	res = do(t, "POST", "/api/v1/author/novels/"+slug+"/fanfic", fanToken,
		map[string]any{
			"title": "Fanfic Pending", "slug": fanSlug, "genre": "fantasy",
			"language": "id", "synopsis": "x", "mode": "counter",
			"proposed_author_share_percent": 10,
		})
	if res.status != 201 {
		t.Fatalf("create pending fanfic: %d %s", res.status, res.raw)
	}
	offerID := res.body["offer_id"].(string)
	// Draft chapter, force-published + locked directly in DB (the
	// state the publish gate should have prevented).
	res = do(t, "POST", "/api/v1/author/novels/"+fanSlug+"/chapters", fanToken,
		map[string]any{
			"number": 1, "title": "Awal", "body": "isi fanfic",
			"is_locked": true, "unlock_cost_coins": 100, "is_published": false,
		})
	if res.status != 201 {
		t.Fatalf("fanfic draft: %d %s", res.status, res.raw)
	}
	chapterID := chapterIDOf(t, fanSlug, 1)
	if _, err := testPool.Exec(context.Background(),
		`UPDATE chapters SET is_published = true, published_at = now()
		  WHERE id = $1`, chapterID); err != nil {
		t.Fatal(err)
	}
	// The original author (preview-exempt in coins) still cannot
	// unlock/pay the unapproved fanfic.
	fund(t, orig["id"].(string), 500)
	fanBefore := balanceOf(t, fan["id"].(string))
	res = do(t, "POST", "/api/v1/chapters/"+chapterID+"/unlock",
		origToken, map[string]any{})
	if res.status != http.StatusForbidden ||
		res.body["error"] != "fanfic_license_pending" {
		t.Fatalf("original unlock unapproved fanfic: %d %s", res.status, res.raw)
	}
	if got := balanceOf(t, fan["id"].(string)); got != fanBefore {
		t.Fatalf("unapproved fanfic earned %d", got-fanBefore)
	}

	// Terms snapshot: terms change to B, then accept freezes B;
	// a later change to C does not rewrite the agreed terms.
	if res := do(t, "PUT", licPath, origToken, map[string]any{
		"enabled": true, "author_share_percent": 15, "terms": "syarat B",
	}); res.status != 200 {
		t.Fatalf("terms B: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/fanfic-offers/"+offerID+"/respond",
		origToken, map[string]any{"action": "accept"})
	offer, _ := res.body["offer"].(map[string]any)
	if res.status != 200 || offer["agreed_terms"] != "syarat B" {
		t.Fatalf("accept snapshot: %d %s", res.status, res.raw)
	}
	if res := do(t, "PUT", licPath, origToken, map[string]any{
		"enabled": true, "author_share_percent": 15, "terms": "syarat C",
	}); res.status != 200 {
		t.Fatalf("terms C: %d %s", res.status, res.raw)
	}
	offers := itemsOf(t, do(t, "GET", "/api/v1/me/fanfic-offers",
		fanToken, nil), "offers")
	for _, o := range offers {
		if o["id"] == offerID && o["agreed_terms"] != "syarat B" {
			t.Fatalf("agreed terms rewritten: %v", o["agreed_terms"])
		}
	}
}

func TestTranslationQuarantineAndSlugCollision(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	translatorToken, _, _ := register(t, "reader", "en")
	slug := makeNovel(t, authorToken, []int{1000}, []bool{false})
	fund(t, author["id"].(string), 1000)
	// Occupy the natural translated slug so accept-bid must retry.
	res := do(t, "POST", "/api/v1/author/novels", authorToken, map[string]any{
		"title": "Penghuni Slug", "slug": slug + "-en", "genre": "fantasy",
		"language": "en", "synopsis": "x",
	})
	if res.status != 201 {
		t.Fatalf("occupy slug: %d %s", res.status, res.raw)
	}
	job := postJob(t, authorToken, map[string]any{
		"novel_slug": slug, "type": "translation", "scheme": "direct",
		"target_language": "en", "price_per_1000_words": 50,
		"chapters_count": 1,
	})
	setCapability(t, translatorToken, "translator")
	contract := bidAndAccept(t, authorToken, translatorToken,
		job["id"].(string), map[string]any{"message": "siap"})
	if contract["platform_fee_percent"] != float64(30) {
		t.Fatalf("contract fee snapshot = %v, want 30",
			contract["platform_fee_percent"])
	}
	translated, _ := contract["translated_novel"].(map[string]any)
	if translated["slug"] != slug+"-en-2" {
		t.Fatalf("slug collision retry: %v, want %s-en-2",
			translated["slug"], slug)
	}
	contractID := contract["id"].(string)
	deliver := func() map[string]any {
		res := do(t, "POST", "/api/v1/marketplace/contracts/"+contractID+
			"/deliver", translatorToken, map[string]any{
			"chapter_number": 1, "title": "Chapter One",
			"body": strings.Repeat("word ", 900),
		})
		if res.status != 201 {
			t.Fatalf("deliver: %d %s", res.status, res.raw)
		}
		return res.body["milestone"].(map[string]any)
	}
	milestone := deliver()
	// Writer cannot publish the delivered draft manually.
	res = do(t, "PATCH", "/api/v1/author/novels/"+
		translated["slug"].(string)+"/chapters/1", authorToken,
		map[string]any{"is_published": true})
	if res.status != http.StatusConflict ||
		res.body["error"] != "chapter_quarantined" {
		t.Fatalf("manual publish quarantined: %d %s", res.status, res.raw)
	}
	// Reject keeps it quarantined (bulk too).
	res = do(t, "POST", fmt.Sprintf(
		"/api/v1/marketplace/contracts/%s/milestones/%s/reject",
		contractID, milestone["id"]), authorToken, map[string]any{
		"reason": "istilah belum konsisten", "category": "terminology",
	})
	if res.status != 200 {
		t.Fatalf("reject: %d %s", res.status, res.raw)
	}
	translatedChapterID := chapterIDOf(t, translated["slug"].(string), 1)
	res = do(t, "POST", "/api/v1/author/novels/"+
		translated["slug"].(string)+"/chapters/bulk", authorToken,
		map[string]any{
			"ids": []string{translatedChapterID}, "action": "publish",
		})
	if res.status != http.StatusConflict ||
		res.body["error"] != "chapter_quarantined" {
		t.Fatalf("bulk publish quarantined: %d %s", res.status, res.raw)
	}
	// Redeliver + accept publishes and clears quarantine/schedule.
	milestone = deliver()
	res = do(t, "POST", fmt.Sprintf(
		"/api/v1/marketplace/contracts/%s/milestones/%s/accept",
		contractID, milestone["id"]), authorToken, map[string]any{})
	if res.status != 200 {
		t.Fatalf("accept milestone: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/novels/"+translated["slug"].(string)+
		"/chapters", "", nil)
	chapters := itemsOf(t, res, "chapters")
	if len(chapters) != 1 || chapters[0]["scheduled_at"] != nil {
		t.Fatalf("accepted translation live: %s", res.raw)
	}
	// Redelivery cannot overwrite the now-live chapter.
	res = do(t, "POST", "/api/v1/marketplace/contracts/"+contractID+
		"/deliver", translatorToken, map[string]any{
		"chapter_number": 1, "title": "Timpa", "body": "teks timpa",
	})
	if res.status != http.StatusConflict {
		t.Fatalf("redeliver over live: %d %s, want 409", res.status, res.raw)
	}
}

func TestRetainerLedgerBalanceCheck(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	editorToken, _, _ := register(t, "reader", "id")
	slug := makeNovel(t, authorToken, []int{100}, []bool{false})
	job := postJob(t, authorToken, map[string]any{
		"novel_slug": slug, "type": "editor", "scheme": "revenue_share",
		"revenue_share_percent": 5, "retainer_coins_per_month": 50,
		"chapters_count": 1,
	})
	setCapability(t, editorToken, "editor")
	contract := bidAndAccept(t, authorToken, editorToken,
		job["id"].(string), map[string]any{
			"revenue_share_percent": 5, "retainer_coins_per_month": 50,
		})
	// Inflate ONLY the balance cache; the ledger stays empty.
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO coin_balances (user_id, balance) VALUES ($1, 1000)
		 ON CONFLICT (user_id) DO UPDATE SET balance = 1000`,
		author["id"].(string)); err != nil {
		t.Fatal(err)
	}
	res := do(t, "POST", "/api/v1/marketplace/contracts/"+
		contract["id"].(string)+"/retainer/charge",
		authorToken, map[string]any{})
	if res.status != http.StatusConflict ||
		res.body["error"] != "insufficient_balance" {
		t.Fatalf("retainer inflated cache: %d %s, want 409 insufficient",
			res.status, res.raw)
	}
	updated, _ := res.body["contract"].(map[string]any)
	if updated["status"] != "payment_failed" {
		t.Fatalf("contract after failed retainer: %v", updated["status"])
	}
}

func TestTranslatedFanficKeepsOriginalShare(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	origToken, _, orig := register(t, "author", "id")
	fanToken, _, fan := register(t, "author", "id")
	translatorToken, _, translator := register(t, "reader", "en")
	readerToken, _, reader := register(t, "reader", "en")
	slug := makeFanficOriginal(t, origToken, 20)
	if res := do(t, "PUT", "/api/v1/author/novels/"+slug+"/fanfic-license",
		origToken, map[string]any{
			"enabled": true, "author_share_percent": 15, "terms": "ok",
		}); res.status != 200 {
		t.Fatalf("license: %d %s", res.status, res.raw)
	}
	fanSlug := fmt.Sprintf("fanfic-translated-%d", time.Now().UnixNano())
	res := do(t, "POST", "/api/v1/author/novels/"+slug+"/fanfic", fanToken,
		map[string]any{
			"title": "Fanfic Terjemahan", "slug": fanSlug, "genre": "fantasy",
			"language": "id", "synopsis": "x", "mode": "accept",
		})
	if res.status != 201 {
		t.Fatalf("accepted fanfic: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/author/novels/"+fanSlug+"/chapters", fanToken,
		map[string]any{
			"number": 1, "title": "Awal", "body": strings.Repeat("kata ", 100),
			"is_locked": true, "unlock_cost_coins": 100, "is_published": true,
		})
	if res.status != 201 {
		t.Fatalf("fanfic chapter: %d %s", res.status, res.raw)
	}
	// Translate the fanfic (revenue share 20% to translator — the
	// translation floor since 2026-12-24: author remainder <= 50
	// after the 30% platform fee).
	job := postJob(t, fanToken, map[string]any{
		"novel_slug": fanSlug, "type": "translation",
		"scheme": "revenue_share", "target_language": "en",
		"revenue_share_percent": 20, "chapters_count": 1,
	})
	setCapability(t, translatorToken, "translator")
	contract := bidAndAccept(t, fanToken, translatorToken,
		job["id"].(string), map[string]any{"revenue_share_percent": 20})
	translated, _ := contract["translated_novel"].(map[string]any)
	contractID := contract["id"].(string)
	res = do(t, "POST", "/api/v1/marketplace/contracts/"+contractID+
		"/deliver", translatorToken, map[string]any{
		"chapter_number": 1, "title": "Beginning",
		"body": strings.Repeat("word ", 100),
	})
	milestone := res.body["milestone"].(map[string]any)
	res = do(t, "POST", fmt.Sprintf(
		"/api/v1/marketplace/contracts/%s/milestones/%s/accept",
		contractID, milestone["id"]), fanToken, map[string]any{})
	if res.status != 200 {
		t.Fatalf("accept translated fanfic chapter: %d %s", res.status, res.raw)
	}
	// Reader unlocks the translation for 100: platform 30, original
	// author 15 (fanfic share survives translation), translator 20,
	// fanfic writer remainder 35.
	fund(t, reader["id"].(string), 500)
	verifyEmail(t, reader["id"].(string))
	origBefore := balanceOf(t, orig["id"].(string))
	fanBefore := balanceOf(t, fan["id"].(string))
	chapterID := chapterIDOf(t, translated["slug"].(string), 1)
	res = do(t, "POST", "/api/v1/chapters/"+chapterID+"/unlock",
		readerToken, map[string]any{})
	if res.status != 200 {
		t.Fatalf("unlock translation: %d %s", res.status, res.raw)
	}
	if got := balanceOf(t, orig["id"].(string)) - origBefore; got != 15 {
		t.Fatalf("original share of translation = %d, want 15", got)
	}
	if got := balanceOf(t, translator["id"].(string)); got != 20 {
		t.Fatalf("translator share = %d, want 20", got)
	}
	if got := balanceOf(t, fan["id"].(string)) - fanBefore; got != 35 {
		t.Fatalf("fanfic writer remainder = %d, want 35", got)
	}
}
