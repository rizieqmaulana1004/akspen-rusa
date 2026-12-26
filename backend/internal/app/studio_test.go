package app_test

// Creator Studio integration tests: become-author + capabilities list,
// author novel/chapter ownership (drafts private, editor limits),
// chapter lock/publish/price patching, delete-vs-unlocks conflict,
// earnings breakdown classification, voice profile activation, and the
// audiobook job → apply → accept → project flow. Shares the app_test
// server/schema; every test registers fresh users and unique slugs.

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

var studioSeq atomic.Int64

func itemsOf(t *testing.T, res response, key string) []map[string]any {
	t.Helper()
	if res.status != 200 {
		t.Fatalf("list %s: %d %s", key, res.status, res.raw)
	}
	raw, ok := res.body[key].([]any)
	if !ok {
		t.Fatalf("%s field: %s", key, res.raw)
	}
	out := make([]map[string]any, 0, len(raw))
	for _, item := range raw {
		out = append(out, item.(map[string]any))
	}
	return out
}

func findBySlug(items []map[string]any, slug string) map[string]any {
	for _, item := range items {
		if item["slug"] == slug {
			return item
		}
	}
	return nil
}

// makeStudioNovel creates a novel with chapter 1 published/free,
// chapter 2 draft, chapter 3 published/locked.
func makeStudioNovel(t *testing.T, authorToken string) string {
	t.Helper()
	slug := fmt.Sprintf("studio-novel-%d-%d", time.Now().UnixNano(), studioSeq.Add(1))
	res := do(t, "POST", "/api/v1/author/novels", authorToken, map[string]any{
		"title": "Studio Novel " + slug, "slug": slug, "genre": "fantasy",
		"language": "id", "synopsis": "sinopsis studio",
	})
	if res.status != http.StatusCreated {
		t.Fatalf("create studio novel: %d %s", res.status, res.raw)
	}
	chapters := []map[string]any{
		{"number": 1, "title": "Bab Satu", "body": "isi bab satu",
			"is_locked": false, "is_published": false},
		{"number": 2, "title": "Bab Dua Draft", "body": "isi draft rahasia",
			"is_locked": false, "is_published": false},
		{"number": 3, "title": "Bab Tiga", "body": "isi bab tiga terkunci",
			"is_locked": false, "is_published": false},
	}
	for _, ch := range chapters {
		res = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters", authorToken, ch)
		if res.status != http.StatusCreated {
			t.Fatalf("create studio chapter: %d %s", res.status, res.raw)
		}
	}
	return slug
}

func novelIDBySlug(t *testing.T, slug string) string {
	t.Helper()
	var id string
	if err := testPool.QueryRow(context.Background(),
		`SELECT id::text FROM novels WHERE slug = $1`, slug).Scan(&id); err != nil {
		t.Fatalf("novel id %s: %v", slug, err)
	}
	return id
}

func chapterIDOf(t *testing.T, slug string, number int) string {
	t.Helper()
	var id string
	if err := testPool.QueryRow(context.Background(),
		`SELECT c.id::text FROM chapters c JOIN novels n ON n.id = c.novel_id
		  WHERE n.slug = $1 AND c.number = $2`, slug, number).Scan(&id); err != nil {
		t.Fatalf("chapter id %s/%d: %v", slug, number, err)
	}
	return id
}

// seedLedger inserts a ledger row directly (breakdown/earnings math is
// read-side; coin movement itself is covered by coins/marketplace tests).
func seedLedger(t *testing.T, userID string, amount int64, kind, refType, refID string) {
	t.Helper()
	var rt, ri any
	if refType != "" {
		rt = refType
	}
	if refID != "" {
		ri = refID
	}
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO coin_ledger
		   (user_id, amount, kind, ref_type, ref_id, idempotency_key, balance_after)
		 VALUES ($1,$2,$3,$4,$5,$6,0)`,
		userID, amount, kind, rt, ri,
		fmt.Sprintf("studio-test:%d:%d", time.Now().UnixNano(), studioSeq.Add(1)),
	); err != nil {
		t.Fatalf("seed ledger %s %+d: %v", kind, amount, err)
	}
}

// insertContract seeds an active marketplace contract directly (the
// contract-creation flow itself is covered by marketplace_test.go).
func insertContract(t *testing.T, typ, writerID, workerID, novelID string, translatedNovelID *string) {
	t.Helper()
	var targetLang any
	if typ == "translation" {
		targetLang = "en"
	}
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO contracts
		   (type, scheme, writer_id, worker_id, novel_id, translated_novel_id,
		    source_language, target_language, revenue_share_percent, status)
		 VALUES ($1,'revenue_share',$2,$3,$4,$5,'id',$6,10,'active')`,
		typ, writerID, workerID, novelID, translatedNovelID, targetLang,
	); err != nil {
		t.Fatalf("insert %s contract: %v", typ, err)
	}
}

func TestBecomeAuthorAndCapabilities(t *testing.T) {
	setup(t)
	token, _, user := register(t, "reader", "id")
	if user["role"] != "reader" {
		t.Fatalf("initial role = %v", user["role"])
	}
	// No activation: a reader's studio list is simply empty.
	if res := do(t, "GET", "/api/v1/author/novels", token, nil); res.status != 200 {
		t.Fatalf("reader author novels: %d, want 200 empty (%s)", res.status, res.raw)
	}
	// Capabilities start empty, then reflect POST /me/capabilities.
	if caps := itemsOf(t, do(t, "GET", "/api/v1/me/capabilities", token, nil),
		"capabilities"); len(caps) != 0 {
		t.Fatalf("initial capabilities = %v, want empty", caps)
	}
	setCapability(t, token, "translator")
	caps := itemsOf(t, do(t, "GET", "/api/v1/me/capabilities", token, nil), "capabilities")
	if len(caps) != 1 || caps[0]["capability"] != "translator" ||
		caps[0]["bio"] != "bio tes" || caps[0]["created_at"] == nil {
		t.Fatalf("capabilities = %v", caps)
	}
	// Become author: upgrade, then idempotent.
	res := do(t, "POST", "/api/v1/me/become-author", token, map[string]any{})
	upgraded, _ := res.body["user"].(map[string]any)
	if res.status != 200 || upgraded["role"] != "author" || upgraded["id"] != user["id"] {
		t.Fatalf("become-author: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/me/become-author", token, nil)
	again, _ := res.body["user"].(map[string]any)
	if res.status != 200 || again["role"] != "author" {
		t.Fatalf("become-author idempotent: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/me", token, nil); res.body["user"].(map[string]any)["role"] != "author" {
		t.Fatalf("me after upgrade: %s", res.raw)
	}
	if novels := itemsOf(t, do(t, "GET", "/api/v1/author/novels", token, nil),
		"novels"); len(novels) != 0 {
		t.Fatalf("new author novels = %v, want empty", novels)
	}
	// Staff become authors like members, without losing the
	// staff role: become-author never demotes an admin.
	adminToken, _ := makeStaff(t, "admin")
	res = do(t, "POST", "/api/v1/me/become-author", adminToken, map[string]any{})
	if res.status != 200 {
		t.Fatalf("admin become-author: %d %s, want 200",
			res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/me", adminToken, nil); res.body["user"].(map[string]any)["role"] != "admin" {
		t.Fatalf("admin role after become-author: %s", res.raw)
	}
}

func TestAuthorNovelsAndChapterAccess(t *testing.T) {
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	otherToken, _, _ := register(t, "author", "id")
	readerToken, _, _ := register(t, "reader", "id")
	slug := makeStudioNovel(t, authorToken)

	// Revenue-share earnings for this novel's chapter credit the author.
	seedLedger(t, author["id"].(string), 42, "revenue_share", "chapter",
		chapterIDOf(t, slug, 3))

	mine := itemsOf(t, do(t, "GET", "/api/v1/author/novels", authorToken, nil), "novels")
	entry := findBySlug(mine, slug)
	if entry == nil {
		t.Fatalf("author novels missing %s: %v", slug, mine)
	}
	if entry["draft_chapters"] != float64(1) ||
		entry["published_chapters"] != float64(2) ||
		entry["earnings_coins"] != float64(42) ||
		entry["total_chapters"] != float64(2) || entry["title"] == nil ||
		entry["tags"] == nil || entry["author"] == nil {
		t.Fatalf("author novel entry = %v", entry)
	}
	// Another author does not see it in their studio list.
	theirs := itemsOf(t, do(t, "GET", "/api/v1/author/novels", otherToken, nil), "novels")
	if findBySlug(theirs, slug) != nil {
		t.Fatalf("other author sees %s in studio list", slug)
	}

	// Owner sees all chapters incl. the draft, with body on single get.
	chapters := itemsOf(t,
		do(t, "GET", "/api/v1/author/novels/"+slug+"/chapters", authorToken, nil),
		"chapters")
	if len(chapters) != 3 || chapters[1]["is_published"] != false {
		t.Fatalf("studio chapters = %v, want 3 incl draft", chapters)
	}
	res := do(t, "GET", "/api/v1/author/novels/"+slug+"/chapters/2", authorToken, nil)
	chapter, _ := res.body["chapter"].(map[string]any)
	if res.status != 200 || chapter["body"] != "isi draft rahasia" ||
		chapter["is_published"] != false {
		t.Fatalf("studio draft chapter: %d %s", res.status, res.raw)
	}
	// Public chapter list still hides the draft.
	public := itemsOf(t, do(t, "GET", "/api/v1/novels/"+slug+"/chapters", "", nil), "chapters")
	if len(public) != 2 {
		t.Fatalf("public chapters = %d, want 2 published only", len(public))
	}

	// Other author + plain reader: 403 on list, get, delete.
	for _, tok := range []string{otherToken, readerToken} {
		if res := do(t, "GET", "/api/v1/author/novels/"+slug+"/chapters", tok, nil); res.status != 403 {
			t.Fatalf("outsider chapter list: %d, want 403", res.status)
		}
		if res := do(t, "GET", "/api/v1/author/novels/"+slug+"/chapters/2", tok, nil); res.status != 403 {
			t.Fatalf("outsider draft get: %d, want 403", res.status)
		}
		if res := do(t, "DELETE", "/api/v1/author/novels/"+slug+"/chapters/2", tok, nil); res.status != 403 {
			t.Fatalf("outsider chapter delete: %d, want 403", res.status)
		}
	}
	// Missing novel / chapter are clean 404s.
	res = do(t, "GET", "/api/v1/author/novels/tidak-ada-novel-ini/chapters", authorToken, nil)
	if res.status != 404 || res.body["error"] != "novel_not_found" {
		t.Fatalf("missing novel chapters: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/author/novels/"+slug+"/chapters/99", authorToken, nil)
	if res.status != 404 || res.body["error"] != "chapter_not_found" {
		t.Fatalf("missing chapter: %d %s", res.status, res.raw)
	}
}

func TestChapterPatchLockPublishPriceAndEditorLimits(t *testing.T) {
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	editorToken, _, editor := register(t, "reader", "id")
	outsiderToken, _, _ := register(t, "reader", "id")
	slug := makeStudioNovel(t, authorToken)
	path := "/api/v1/author/novels/" + slug + "/chapters/2"

	// Owner publishes + locks + prices the draft in one PATCH.
	res := do(t, "PATCH", path, authorToken, map[string]any{
		"is_published": true, "is_locked": true, "unlock_cost_coins": 25,
	})
	chapter, _ := res.body["chapter"].(map[string]any)
	if res.status != 200 || chapter["is_published"] != true ||
		chapter["is_locked"] != true || chapter["unlock_cost_coins"] != float64(25) ||
		chapter["published_at"] == nil {
		t.Fatalf("owner publish patch: %d %s", res.status, res.raw)
	}
	// Unpublish clears published_at.
	res = do(t, "PATCH", path, authorToken, map[string]any{"is_published": false})
	chapter, _ = res.body["chapter"].(map[string]any)
	if res.status != 200 || chapter["is_published"] != false ||
		chapter["published_at"] != nil {
		t.Fatalf("owner unpublish patch: %d %s", res.status, res.raw)
	}
	// Price bounds: author-set unlock price is 1..1000 (2026-12-13).
	for _, price := range []int{-1, 0, 1001} {
		if res := do(t, "PATCH", path, authorToken,
			map[string]any{"unlock_cost_coins": price}); res.status != 400 {
			t.Fatalf("price %d: %d, want 400", price, res.status)
		}
	}
	if res := do(t, "PATCH", path, authorToken,
		map[string]any{"unlock_cost_coins": 1}); res.status != 200 {
		t.Fatalf("price 1: %d %s", res.status, res.raw)
	}

	// Active editor contract: guest room is read + suggest only
	// (direct text PATCH = 403 editor_suggestion_only), draft
	// reads OK...
	setCapability(t, editorToken, "editor")
	insertContract(t, "editor", author["id"].(string), editor["id"].(string),
		novelIDBySlug(t, slug), nil)
	res = do(t, "PATCH", path, editorToken, map[string]any{
		"title": "Bab Dua Diedit", "body": "isi hasil edit editor",
	})
	if res.status != 403 || res.body["error"] != "editor_suggestion_only" {
		t.Fatalf("editor text patch: %d %s, want 403 editor_suggestion_only", res.status, res.raw)
	}
	if chapters := itemsOf(t,
		do(t, "GET", "/api/v1/author/novels/"+slug+"/chapters", editorToken, nil),
		"chapters"); len(chapters) != 3 {
		t.Fatalf("editor chapter list = %d, want 3", len(chapters))
	}
	// ...but lock/publish/price and delete are owner-only.
	for _, payload := range []map[string]any{
		{"is_locked": false},
		{"is_published": true},
		{"unlock_cost_coins": 5},
		{"body": "sekalian", "is_locked": true},
	} {
		if res := do(t, "PATCH", path, editorToken, payload); res.status != 403 {
			t.Fatalf("editor commercial patch %v: %d, want 403 (%s)",
				payload, res.status, res.raw)
		}
	}
	if res := do(t, "DELETE", path, editorToken, nil); res.status != 403 {
		t.Fatalf("editor delete: %d, want 403", res.status)
	}
	// Outsider cannot edit text either.
	if res := do(t, "PATCH", path, outsiderToken,
		map[string]any{"body": "bajakan"}); res.status != 403 {
		t.Fatalf("outsider patch: %d, want 403", res.status)
	}
}

func TestDeleteChapterAndUnlocksConflict(t *testing.T) {
	setup(t)
	authorToken, _, _ := register(t, "author", "id")
	readerToken, _, reader := register(t, "reader", "id")
	_ = readerToken
	slug := makeStudioNovel(t, authorToken)

	// Draft chapter deletes cleanly, then is gone.
	res := do(t, "DELETE", "/api/v1/author/novels/"+slug+"/chapters/2", authorToken, nil)
	if res.status != 204 {
		t.Fatalf("delete draft: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/author/novels/"+slug+"/chapters/2",
		authorToken, nil); res.status != 404 {
		t.Fatalf("deleted chapter get: %d, want 404", res.status)
	}
	if res := do(t, "DELETE", "/api/v1/author/novels/"+slug+"/chapters/2",
		authorToken, nil); res.status != 404 {
		t.Fatalf("re-delete: %d, want 404", res.status)
	}

	// A chapter a reader paid to unlock cannot be deleted.
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO chapter_unlocks (user_id, chapter_id) VALUES ($1, $2)`,
		reader["id"], chapterIDOf(t, slug, 3)); err != nil {
		t.Fatalf("seed unlock: %v", err)
	}
	res = do(t, "DELETE", "/api/v1/author/novels/"+slug+"/chapters/3", authorToken, nil)
	if res.status != 409 || res.body["error"] != "chapter_has_unlocks" {
		t.Fatalf("delete unlocked chapter: %d %s, want 409 chapter_has_unlocks",
			res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/author/novels/"+slug+"/chapters/3",
		authorToken, nil); res.status != 200 {
		t.Fatalf("chapter with unlocks must survive: %d", res.status)
	}
}

func TestEarningsBreakdown(t *testing.T) {
	setup(t)
	// Fresh user: all zeros, empty maps/lists.
	freshToken, _, _ := register(t, "reader", "id")
	res := do(t, "GET", "/api/v1/me/earnings/breakdown", freshToken, nil)
	bd, _ := res.body["breakdown"].(map[string]any)
	if res.status != 200 || bd["balance"] != float64(0) ||
		bd["total_earned"] != float64(0) || bd["total_spent"] != float64(0) ||
		len(bd["entries"].([]any)) != 0 || len(bd["by_kind"].(map[string]any)) != 0 {
		t.Fatalf("fresh breakdown: %d %s", res.status, res.raw)
	}

	meToken, _, me := register(t, "author", "id")
	otherToken, _, other := register(t, "author", "id")
	mySlug := makeStudioNovel(t, meToken)
	translatedSlug := makeStudioNovel(t, otherToken)
	editedSlug := makeStudioNovel(t, otherToken)
	translatedID := novelIDBySlug(t, translatedSlug)
	// I translated the second novel and edit the third.
	insertContract(t, "translation", other["id"].(string), me["id"].(string),
		translatedID, &translatedID)
	insertContract(t, "editor", other["id"].(string), me["id"].(string),
		novelIDBySlug(t, editedSlug), nil)

	meID := me["id"].(string)
	seedLedger(t, meID, 65, "revenue_share", "chapter", chapterIDOf(t, mySlug, 3))
	seedLedger(t, meID, 20, "revenue_share", "chapter", chapterIDOf(t, translatedSlug, 3))
	seedLedger(t, meID, 5, "revenue_share", "chapter", chapterIDOf(t, editedSlug, 3))
	seedLedger(t, meID, 72, "escrow_release", "contract", "")
	seedLedger(t, meID, 9, "retainer", "contract", "")
	seedLedger(t, meID, -14, "retainer", "contract", "")
	seedLedger(t, meID, -80, "escrow_hold", "contract", "")
	seedLedger(t, meID, 80, "escrow_refund", "contract", "")
	seedLedger(t, meID, 10, "checkin", "", "")
	seedLedger(t, meID, 50, "purchase", "", "")
	seedLedger(t, meID, -10, "unlock_spend", "chapter", chapterIDOf(t, translatedSlug, 3))
	// Balance cache = net of the rows above: 207.
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO coin_balances (user_id, balance) VALUES ($1, 207)
		 ON CONFLICT (user_id) DO UPDATE SET balance = 207`, meID); err != nil {
		t.Fatalf("seed balance: %v", err)
	}

	res = do(t, "GET", "/api/v1/me/earnings/breakdown", meToken, nil)
	bd, _ = res.body["breakdown"].(map[string]any)
	if res.status != 200 {
		t.Fatalf("breakdown: %d %s", res.status, res.raw)
	}
	if bd["balance"] != float64(207) {
		t.Fatalf("balance = %v, want 207", bd["balance"])
	}
	// Earned (canonical): 72 release + 90 revenue + 9 retainer = 171.
	// The 80 escrow_refund is the author's own money coming back,
	// not earnings — same definition as /me/earnings + dashboard.
	if bd["total_earned"] != float64(171) {
		t.Fatalf("total_earned = %v, want 171", bd["total_earned"])
	}
	// Spent: 80 escrow hold + 14 retainer debit + 10 unlock = 104
	// (unlocks included since 2026-12-14 so the total reconciles
	// with the unlock activity listed beside it).
	if bd["total_spent"] != float64(104) {
		t.Fatalf("total_spent = %v, want 104", bd["total_spent"])
	}
	byRole, _ := bd["by_role"].(map[string]any)
	wantRoles := map[string]float64{
		"writer": 65, "translator": 92, "editor": 14,
		"voice_over": 0, "illustrator": 0, "other": 0, // refund/checkin/purchase are not earnings; by_role sums to total_earned
	}
	for role, want := range wantRoles {
		if byRole[role] != want {
			t.Fatalf("by_role[%s] = %v, want %v (all: %v)", role, byRole[role], want, byRole)
		}
	}
	byKind, _ := bd["by_kind"].(map[string]any)
	wantKinds := map[string]float64{
		"revenue_share": 90, "escrow_release": 72, "retainer": -5,
		"escrow_hold": -80, "escrow_refund": 80, "checkin": 10,
		"purchase": 50, "unlock_spend": -10,
	}
	for kind, want := range wantKinds {
		if byKind[kind] != want {
			t.Fatalf("by_kind[%s] = %v, want %v (all: %v)", kind, byKind[kind], want, byKind)
		}
	}
	entries, _ := bd["entries"].([]any)
	if len(entries) != 11 {
		t.Fatalf("entries = %d, want 11", len(entries))
	}
	first, _ := entries[0].(map[string]any)
	if first["id"] == nil || first["kind"] == nil || first["created_at"] == nil {
		t.Fatalf("entry shape = %v", first)
	}
}

func TestEarningsSeries(t *testing.T) {
	setup(t)
	token, _, me := register(t, "author", "id")
	otherToken, _, other := register(t, "author", "id")
	meID := me["id"].(string)

	// Canonical earnings today, one per category source: revenue
	// share (no chapter ref -> other), editor retainer, reader
	// gift, illustrator cover escrow, voice audiobook escrow.
	// Free coins, purchases and debits never enter the series, and
	// another user's earnings stay invisible.
	seedLedger(t, meID, 40, "revenue_share", "chapter", "")
	seedLedger(t, meID, 9, "retainer", "contract", "")
	seedLedger(t, meID, 7, "gift_receive", "gift", "")
	seedLedger(t, meID, 11, "escrow_release", "cover_contract", "")
	seedLedger(t, meID, 13, "escrow_release", "audiobook_project", "")
	seedLedger(t, meID, 10, "checkin", "", "")
	seedLedger(t, meID, 50, "purchase", "", "")
	seedLedger(t, meID, -14, "retainer", "contract", "")
	seedLedger(t, other["id"].(string), 999, "revenue_share", "chapter", "")

	const wantTotal = 80
	wantCats := map[string]float64{
		"other": 40, "editor": 9, "gift": 7,
		"illustrator": 11, "voice_over": 13,
		"writer": 0, "translator": 0, "original_author": 0,
	}
	checkCats := func(where string, raw any) {
		t.Helper()
		cats, _ := raw.(map[string]any)
		for cat, want := range wantCats {
			if cats[cat] != want {
				t.Fatalf("%s category %s = %v, want %v (all: %v)",
					where, cat, cats[cat], want, cats)
			}
		}
	}

	for _, days := range []int{7, 14, 30, 90} {
		res := do(t, "GET",
			fmt.Sprintf("/api/v1/me/earnings/series?days=%d", days),
			token, nil)
		series, _ := res.body["series"].(map[string]any)
		points, _ := series["points"].([]any)
		if res.status != 200 || series["days"] != float64(days) ||
			series["granularity"] != "day" ||
			len(points) != days || series["total"] != float64(wantTotal) ||
			series["today"] != float64(wantTotal) {
			t.Fatalf("series %dd: %d %s", days, res.status, res.raw)
		}
		checkCats("category_totals", series["category_totals"])
		checkCats("today_by_category", series["today_by_category"])
		last, _ := points[len(points)-1].(map[string]any)
		if last["coins"] != float64(wantTotal) || last["date"] == nil {
			t.Fatalf("series %dd last point = %v", days, last)
		}
		checkCats("last point", last["by_category"])
		for _, raw := range points[:len(points)-1] {
			if p, _ := raw.(map[string]any); p["coins"] != float64(0) {
				t.Fatalf("series %dd earlier point = %v, want 0", days, p)
			}
		}
	}

	// 365 buckets weekly, all buckets monthly from first earning;
	// totals and categories stay exact.
	for _, tc := range []struct{ rangeKey, granularity string }{
		{"365", "week"}, {"all", "month"},
	} {
		res := do(t, "GET",
			"/api/v1/me/earnings/series?days="+tc.rangeKey, token, nil)
		series, _ := res.body["series"].(map[string]any)
		points, _ := series["points"].([]any)
		if res.status != 200 || series["range"] != tc.rangeKey ||
			series["granularity"] != tc.granularity ||
			len(points) == 0 || len(points) > 60 ||
			series["total"] != float64(wantTotal) ||
			series["today"] != float64(wantTotal) {
			t.Fatalf("series %s: %d %s", tc.rangeKey, res.status, res.raw)
		}
		checkCats("category_totals "+tc.rangeKey, series["category_totals"])
	}

	// Default range is 30; anything outside the set is rejected.
	res := do(t, "GET", "/api/v1/me/earnings/series", token, nil)
	if res.status != 200 {
		t.Fatalf("series default: %d %s", res.status, res.raw)
	}
	for _, bad := range []string{"8", "0", "abc", "ALL"} {
		res = do(t, "GET", "/api/v1/me/earnings/series?days="+bad, token, nil)
		if res.status != 400 || res.body["error"] != "invalid_days" {
			t.Fatalf("series days=%s: %d %s, want 400 invalid_days",
				bad, res.status, res.raw)
		}
	}

	// The other account sees only its own 999.
	res = do(t, "GET", "/api/v1/me/earnings/series?days=14", otherToken, nil)
	series, _ := res.body["series"].(map[string]any)
	if res.status != 200 || series["total"] != float64(999) {
		t.Fatalf("other series: %d %s", res.status, res.raw)
	}
}

func TestVoiceProfileActivatesCapability(t *testing.T) {
	setup(t)
	token, _, _ := register(t, "reader", "id")

	res := do(t, "GET", "/api/v1/me/voice-profile", token, nil)
	if res.status != 200 || res.body["profile"] != nil {
		t.Fatalf("empty voice profile: %d %s", res.status, res.raw)
	}
	res = do(t, "PUT", "/api/v1/me/voice-profile", token, map[string]any{
		"languages":   []string{"ID", "en", "id"},
		"sample_note": "demo 30 detik tersedia",
		"bio":         "narator novel fantasi",
	})
	profile, _ := res.body["profile"].(map[string]any)
	langs, _ := profile["languages"].([]any)
	if res.status != 200 || len(langs) != 2 || langs[0] != "id" || langs[1] != "en" ||
		profile["bio"] != "narator novel fantasi" || profile["updated_at"] == nil {
		t.Fatalf("put voice profile: %d %s", res.status, res.raw)
	}
	// Saving the profile activated the voice_over capability.
	caps := itemsOf(t, do(t, "GET", "/api/v1/me/capabilities", token, nil), "capabilities")
	found := false
	for _, c := range caps {
		if c["capability"] == "voice_over" {
			found = true
		}
	}
	if !found {
		t.Fatalf("voice_over capability missing after profile PUT: %v", caps)
	}
	res = do(t, "GET", "/api/v1/me/voice-profile", token, nil)
	if res.body["profile"] == nil {
		t.Fatalf("voice profile not persisted: %s", res.raw)
	}
	// Validation: 2-3 letter codes only, at most 10.
	if res := do(t, "PUT", "/api/v1/me/voice-profile", token, map[string]any{
		"languages": []string{"indonesia"},
	}); res.status != 400 {
		t.Fatalf("long language code: %d, want 400", res.status)
	}
	many := make([]string, 0, 11)
	for _, code := range []string{"id", "en", "ja", "ko", "zh", "ar", "es", "fr", "de", "pt", "ru"} {
		many = append(many, code)
	}
	if res := do(t, "PUT", "/api/v1/me/voice-profile", token, map[string]any{
		"languages": many,
	}); res.status != 400 {
		t.Fatalf("11 languages: %d, want 400", res.status)
	}
}

func makeVoiceActor(t *testing.T) (token string, user map[string]any) {
	t.Helper()
	token, _, user = register(t, "reader", "id")
	res := do(t, "PUT", "/api/v1/me/voice-profile", token, map[string]any{
		"languages": []string{"id"}, "bio": "voice actor tes",
	})
	if res.status != 200 {
		t.Fatalf("voice profile setup: %d %s", res.status, res.raw)
	}
	return token, user
}

func TestAudiobookFlow(t *testing.T) {
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	otherAuthorToken, _, _ := register(t, "author", "id")
	plainReaderToken, _, _ := register(t, "reader", "id")
	voiceToken, voice := makeVoiceActor(t)
	voice2Token, _ := makeVoiceActor(t)
	slug := makeStudioNovel(t, authorToken)
	// Accepting a direct application holds the 500-coin price in escrow.
	fund(t, author["id"].(string), 1000)

	// Job creation guards: role, ownership, scheme terms.
	if res := do(t, "POST", "/api/v1/audiobook/jobs", plainReaderToken,
		map[string]any{"novel_slug": slug, "scheme": "direct", "price_coins": 500,
			"chapters_count": 3, "language": "id"}); res.status != 403 {
		t.Fatalf("reader posts audiobook job: %d, want 403", res.status)
	}
	if res := do(t, "POST", "/api/v1/audiobook/jobs", otherAuthorToken,
		map[string]any{"novel_slug": slug, "scheme": "direct", "price_coins": 500,
			"chapters_count": 3, "language": "id"}); res.status != 403 {
		t.Fatalf("other author posts job for my novel: %d, want 403", res.status)
	}
	for _, payload := range []map[string]any{
		{"novel_slug": slug, "scheme": "direct", "chapters_count": 3, "language": "id"},
		{"novel_slug": slug, "scheme": "direct", "price_coins": 500,
			"revenue_share_percent": 20, "chapters_count": 3, "language": "id"},
		{"novel_slug": slug, "scheme": "revenue_share", "price_coins": 500,
			"chapters_count": 3, "language": "id"},
		{"novel_slug": slug, "scheme": "bidding", "price_coins": 500,
			"chapters_count": 3, "language": "id"},
	} {
		if res := do(t, "POST", "/api/v1/audiobook/jobs", authorToken, payload); res.status != 400 {
			t.Fatalf("invalid job terms %v: %d, want 400 (%s)", payload, res.status, res.raw)
		}
	}

	res := do(t, "POST", "/api/v1/audiobook/jobs", authorToken, map[string]any{
		"novel_slug": slug, "scheme": "direct", "price_coins": 500,
		"chapters_count": 3, "language": "id", "description": "narasi hangat",
	})
	job, _ := res.body["job"].(map[string]any)
	if res.status != 201 || job["status"] != "open" ||
		job["price_coins"] != float64(500) || job["revenue_share_percent"] != nil ||
		job["application_count"] != float64(0) ||
		job["writer"].(map[string]any)["id"] != author["id"] ||
		job["novel"].(map[string]any)["slug"] != slug {
		t.Fatalf("create audiobook job: %d %s", res.status, res.raw)
	}
	jobID := job["id"].(string)

	// Open listing + mine listing.
	open := itemsOf(t, do(t, "GET", "/api/v1/audiobook/jobs", voiceToken, nil), "jobs")
	foundOpen := false
	for _, j := range open {
		if j["id"] == jobID {
			foundOpen = true
		}
	}
	if !foundOpen {
		t.Fatalf("open jobs missing %s", jobID)
	}
	mine := itemsOf(t, do(t, "GET", "/api/v1/audiobook/jobs?mine=1", authorToken, nil), "jobs")
	if len(mine) != 1 || mine[0]["id"] != jobID {
		t.Fatalf("mine jobs = %v", mine)
	}
	notMine := itemsOf(t, do(t, "GET", "/api/v1/audiobook/jobs?mine=1", voiceToken, nil), "jobs")
	for _, j := range notMine {
		if j["id"] == jobID {
			t.Fatalf("voice actor mine list contains writer job")
		}
	}

	// No activation: first application auto-grants voice_over.
	res = do(t, "POST", "/api/v1/audiobook/jobs/"+jobID+"/apply", plainReaderToken,
		map[string]any{"message": "saya bisa"})
	if res.status != 201 {
		t.Fatalf("plain user first apply (auto role): %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/audiobook/jobs/"+jobID+"/apply", authorToken,
		map[string]any{"message": "job sendiri"}); res.status != 403 {
		t.Fatalf("apply own job: %d, want 403", res.status)
	}
	res = do(t, "POST", "/api/v1/audiobook/jobs/"+jobID+"/apply", voiceToken,
		map[string]any{"message": "suara saya cocok"})
	application, _ := res.body["application"].(map[string]any)
	if res.status != 201 || application["status"] != "pending" ||
		application["applicant"].(map[string]any)["id"] != voice["id"] {
		t.Fatalf("apply: %d %s", res.status, res.raw)
	}
	appID := application["id"].(string)
	res = do(t, "POST", "/api/v1/audiobook/jobs/"+jobID+"/apply", voiceToken,
		map[string]any{"message": "lagi"})
	if res.status != 409 || res.body["error"] != "already_applied" {
		t.Fatalf("duplicate apply: %d %s, want 409 already_applied", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/audiobook/jobs/"+jobID+"/apply", voice2Token,
		map[string]any{"message": "saya juga"}); res.status != 201 {
		t.Fatalf("second voice apply: %d %s", res.status, res.raw)
	}

	// Application privacy: outsider none, applicant own, writer all.
	outsiderToken, _, _ := register(t, "reader", "id")
	res = do(t, "GET", "/api/v1/audiobook/jobs/"+jobID, outsiderToken, nil)
	if apps := itemsOf(t, res, "applications"); len(apps) != 0 {
		t.Fatalf("outsider sees applications: %v", apps)
	}
	res = do(t, "GET", "/api/v1/audiobook/jobs/"+jobID, voiceToken, nil)
	if apps := itemsOf(t, res, "applications"); len(apps) != 1 || apps[0]["id"] != appID {
		t.Fatalf("applicant applications = %v", apps)
	}
	res = do(t, "GET", "/api/v1/audiobook/jobs/"+jobID, authorToken, nil)
	if apps := itemsOf(t, res, "applications"); len(apps) != 3 {
		t.Fatalf("writer applications = %v, want 3", apps)
	}
	if res.body["job"].(map[string]any)["application_count"] != float64(3) {
		t.Fatalf("application_count = %v, want 3",
			res.body["job"].(map[string]any)["application_count"])
	}

	// Accept: writer only; creates project, fills job, rejects the rest.
	acceptPath := "/api/v1/audiobook/jobs/" + jobID + "/applications/" + appID + "/accept"
	if res := do(t, "POST", acceptPath, voiceToken, map[string]any{}); res.status != 403 {
		t.Fatalf("voice actor accepts own application: %d, want 403", res.status)
	}
	res = do(t, "POST", acceptPath, authorToken, map[string]any{})
	project, _ := res.body["project"].(map[string]any)
	if res.status != 201 || project["status"] != "active" ||
		project["delivered_chapters"] != float64(0) ||
		project["chapters_count"] != float64(3) ||
		project["price_coins"] != float64(500) ||
		project["job_id"] != jobID ||
		project["writer"].(map[string]any)["id"] != author["id"] ||
		project["voice_actor"].(map[string]any)["id"] != voice["id"] ||
		project["novel"].(map[string]any)["slug"] != slug {
		t.Fatalf("accept application: %d %s", res.status, res.raw)
	}
	projectID := project["id"].(string)
	res = do(t, "GET", "/api/v1/audiobook/jobs/"+jobID, authorToken, nil)
	if res.body["job"].(map[string]any)["status"] != "filled" {
		t.Fatalf("job after accept: %s", res.raw)
	}
	statuses := map[string]bool{}
	for _, a := range itemsOf(t, res, "applications") {
		statuses[a["status"].(string)] = true
	}
	if !statuses["accepted"] || !statuses["rejected"] {
		t.Fatalf("application statuses after accept = %v", statuses)
	}
	lateVoiceToken, _ := makeVoiceActor(t)
	if res := do(t, "POST", "/api/v1/audiobook/jobs/"+jobID+"/apply", lateVoiceToken,
		map[string]any{"message": "telat"}); res.status != 409 {
		t.Fatalf("apply to filled job: %d, want 409", res.status)
	}

	// Project listed for both parties, not for the rejected applicant.
	for _, tok := range []string{authorToken, voiceToken} {
		projects := itemsOf(t, do(t, "GET", "/api/v1/me/audiobook-projects", tok, nil), "projects")
		found := false
		for _, p := range projects {
			if p["id"] == projectID {
				found = true
			}
		}
		if !found {
			t.Fatalf("project %s not listed for party", projectID)
		}
	}
	projects := itemsOf(t, do(t, "GET", "/api/v1/me/audiobook-projects", voice2Token, nil), "projects")
	for _, p := range projects {
		if p["id"] == projectID {
			t.Fatalf("rejected applicant sees project")
		}
	}

	// Progress: voice actor only, bounded by chapters_count.
	progressPath := "/api/v1/audiobook/projects/" + projectID + "/progress"
	if res := do(t, "POST", progressPath, authorToken,
		map[string]any{"delivered_chapters": 2}); res.status != 403 {
		t.Fatalf("writer sets progress: %d, want 403", res.status)
	}
	res = do(t, "POST", progressPath, voiceToken, map[string]any{"delivered_chapters": 2})
	if res.status != 200 ||
		res.body["project"].(map[string]any)["delivered_chapters"] != float64(2) {
		t.Fatalf("voice progress: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", progressPath, voiceToken,
		map[string]any{"delivered_chapters": 4}); res.status != 400 {
		t.Fatalf("progress beyond chapters: %d, want 400", res.status)
	}

	// Complete: writer only, once.
	completePath := "/api/v1/audiobook/projects/" + projectID + "/complete"
	if res := do(t, "POST", completePath, voiceToken, map[string]any{}); res.status != 403 {
		t.Fatalf("voice completes project: %d, want 403", res.status)
	}
	res = do(t, "POST", completePath, authorToken, map[string]any{})
	if res.status != 200 || res.body["project"].(map[string]any)["status"] != "completed" {
		t.Fatalf("writer completes: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", completePath, authorToken, map[string]any{}); res.status != 409 {
		t.Fatalf("re-complete: %d, want 409", res.status)
	}
	res = do(t, "POST", progressPath, voiceToken,
		map[string]any{"delivered_chapters": 3})
	if res.status != 409 || !strings.Contains(res.raw, "invalid_state") {
		t.Fatalf("progress after complete: %d %s, want 409 invalid_state",
			res.status, res.raw)
	}
}
