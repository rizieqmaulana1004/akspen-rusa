package app_test

// Live-chapter 700-word floor integration tests. The shared
// app_test server runs MinChapterWords=1 (short fixtures), so
// this file stands up a second server over the same schema with
// the real floor (700) and drives every body-rewriting path
// against it: direct edit, version restore, find & replace,
// editor suggestion accept + accept-all, bulk publish/schedule,
// scheduling a live chapter, and translator milestone accept.
// Drafts must stay free to be short throughout.

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"novelovia/backend/internal/app"
	"novelovia/backend/internal/config"
)

func wordFloorBase(t *testing.T) string {
	t.Helper()
	setup(t)
	parsed, err := url.Parse(os.Getenv("TEST_DATABASE_URL"))
	if err != nil {
		t.Fatalf("parse TEST_DATABASE_URL: %v", err)
	}
	q := parsed.Query()
	q.Set("search_path", "novelovia_app_test,public")
	parsed.RawQuery = q.Encode()
	sqlDB, err := sql.Open("pgx", parsed.String())
	if err != nil {
		t.Fatalf("open coin DB: %v", err)
	}
	uploadDir, err := os.MkdirTemp("", "novelovia-wordfloor-uploads")
	if err != nil {
		t.Fatalf("upload temp dir: %v", err)
	}
	srv := httptest.NewServer(app.New(testPool, sqlDB, config.Config{
		JWTSecret:         "test-only-jwt-secret-at-least-32-chars",
		CORSOrigins:       []string{"http://localhost:3000"},
		RateLimitDisabled: true,
		MinChapterWords:   700,
		UploadDir:         uploadDir,
		AppEnv:            "dev",
		PaymentProvider:   "sandbox",
	}))
	t.Cleanup(func() {
		srv.Close()
		_ = sqlDB.Close()
		_ = os.RemoveAll(uploadDir)
	})
	return srv.URL
}

func doFloor(t *testing.T, base, method, path, token string, payload any) response {
	t.Helper()
	var reader io.Reader
	if payload != nil {
		b, err := json.Marshal(payload)
		if err != nil {
			t.Fatalf("marshal payload: %v", err)
		}
		reader = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, base+path, reader)
	if err != nil {
		t.Fatalf("new request: %v", err)
	}
	if payload != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("%s %s: %v", method, path, err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	out := response{status: res.StatusCode, raw: string(raw), headers: res.Header}
	_ = json.Unmarshal(raw, &out.body)
	return out
}

func expectTooShort(t *testing.T, what string, res response, words int) {
	t.Helper()
	if res.status != http.StatusBadRequest ||
		res.body["error"] != "chapter_too_short" ||
		res.body["word_count"] != float64(words) ||
		res.body["min_words"] != float64(700) ||
		res.body["missing_words"] != float64(700-words) {
		t.Fatalf("%s: %d %s, want 400 chapter_too_short %d/700/-%d",
			what, res.status, res.raw, words, 700-words)
	}
	msg, _ := res.body["message"].(string)
	if !strings.Contains(msg, fmt.Sprintf("%d kata", words)) ||
		!strings.Contains(msg, fmt.Sprintf("kurang %d kata", 700-words)) {
		t.Fatalf("%s: message %q must carry the counts", what, msg)
	}
}

func chapterBodyOf(t *testing.T, chapterID string) string {
	t.Helper()
	var body string
	if err := testPool.QueryRow(context.Background(),
		`SELECT body FROM chapters WHERE id = $1`, chapterID).Scan(&body); err != nil {
		t.Fatalf("chapter body %s: %v", chapterID, err)
	}
	return body
}

func TestLiveChapterWordFloorAllPaths(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	base := wordFloorBase(t)
	authorToken, _, _ := register(t, "author", "id")
	slug := fmt.Sprintf("wordfloor-novel-%d", time.Now().UnixNano())
	res := doFloor(t, base, "POST", "/api/v1/author/novels", authorToken,
		map[string]any{
			"title": "Novel Lantai Kata", "slug": slug, "genre": "fantasy",
			"language": "id", "synopsis": "sinopsis lantai kata",
		})
	if res.status != http.StatusCreated {
		t.Fatalf("create novel: %d %s", res.status, res.raw)
	}
	// Chapter 1 live at 703 words (8-word unique opener + 695).
	opener := "Kalimat unik pembuka bab ini sangat khas sekali."
	liveBody := opener + "\n" + strings.Repeat("kata ", 695)
	for _, ch := range []map[string]any{
		{"number": 1, "title": "Bab Satu", "body": liveBody,
			"is_published": true},
		{"number": 2, "title": "Bab Dua", "body": "halo draf pendek",
			"is_published": false},
	} {
		res = doFloor(t, base, "POST",
			"/api/v1/author/novels/"+slug+"/chapters", authorToken, ch)
		if res.status != http.StatusCreated {
			t.Fatalf("create chapter %v: %d %s", ch["number"], res.status, res.raw)
		}
	}
	// Chapter 3: legacy live chapter already under the floor
	// (seeded directly, as pre-rule chapters exist in the wild).
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO chapters (novel_id, number, title, body,
		   is_published, published_at, word_count)
		 SELECT id, 3, 'Bab Legacy', $2, true, now(), 50
		   FROM novels WHERE slug = $1`,
		slug, strings.Repeat("lama ", 50)); err != nil {
		t.Fatalf("insert legacy chapter: %v", err)
	}
	ch1 := chapterIDOf(t, slug, 1)
	ch2 := chapterIDOf(t, slug, 2)
	ch3 := chapterIDOf(t, slug, 3)
	// Baseline is the stored (sanitized) body, not the raw input.
	liveBody = chapterBodyOf(t, ch1)
	patch := func(number int, payload map[string]any) response {
		return doFloor(t, base, "PATCH",
			fmt.Sprintf("/api/v1/author/novels/%s/chapters/%d", slug, number),
			authorToken, payload)
	}

	// Direct edit (000082): shrinking the live chapter now saves
	// into the pending draft — live body untouched, has_pending_edit
	// set — and the 700-word floor bites at Terbitkan Perubahan.
	res = patch(1, map[string]any{"body": strings.Repeat("baru ", 100)})
	chapter, _ := res.body["chapter"].(map[string]any)
	if res.status != 200 || chapter["has_pending_edit"] != true {
		t.Fatalf("patch live short -> pending: %d %s", res.status, res.raw)
	}
	if got := chapterBodyOf(t, ch1); got != liveBody {
		t.Fatalf("live body changed after pending edit")
	}
	expectTooShort(t, "publish pending short",
		doFloor(t, base, "POST",
			"/api/v1/author/novels/"+slug+"/chapters/1/pending-edit/publish",
			authorToken, map[string]any{}), 100)
	if got := chapterBodyOf(t, ch1); got != liveBody {
		t.Fatalf("live body changed after rejected pending publish")
	}
	// Discard the short pending draft so later paths see a clean
	// live chapter.
	if res := doFloor(t, base, "DELETE",
		"/api/v1/author/novels/"+slug+"/chapters/1/pending-edit",
		authorToken, nil); res.status != 200 {
		t.Fatalf("discard pending: %d %s", res.status, res.raw)
	}
	if res := patch(2, map[string]any{"body": "halo draf lain"}); res.status != 200 {
		t.Fatalf("patch draft short: %d %s", res.status, res.raw)
	}
	// Legacy live short: title/body edits go to the pending draft
	// (live untouched); pushing it into a future schedule is gated.
	if res := patch(3, map[string]any{"title": "Bab Legacy Baru"}); res.status != 200 {
		t.Fatalf("patch legacy title: %d %s", res.status, res.raw)
	}
	if res := patch(3, map[string]any{"body": strings.Repeat("baru ", 60)}); res.status != 200 {
		t.Fatalf("patch legacy body short -> pending: %d %s", res.status, res.raw)
	}
	expectTooShort(t, "publish legacy pending short",
		doFloor(t, base, "POST",
			"/api/v1/author/novels/"+slug+"/chapters/3/pending-edit/publish",
			authorToken, map[string]any{}), 60)
	if res := doFloor(t, base, "DELETE",
		"/api/v1/author/novels/"+slug+"/chapters/3/pending-edit",
		authorToken, nil); res.status != 200 {
		t.Fatalf("discard legacy pending: %d %s", res.status, res.raw)
	}
	future := time.Now().Add(48 * time.Hour).UTC().Format(time.RFC3339)
	expectTooShort(t, "schedule legacy live short",
		patch(3, map[string]any{"scheduled_at": future}), 50)

	// Version restore: short version onto live rejected, onto
	// draft allowed.
	insertVersion := func(chapterID, title, body string) string {
		var id string
		if err := testPool.QueryRow(context.Background(),
			`INSERT INTO chapter_versions (chapter_id, title, body, word_count, source)
			 VALUES ($1, $2, $3, 0, 'autosave') RETURNING id::text`,
			chapterID, title, body).Scan(&id); err != nil {
			t.Fatalf("insert version: %v", err)
		}
		return id
	}
	restore := func(chapterID, versionID string) response {
		return doFloor(t, base, "POST",
			"/api/v1/author/novels/"+slug+"/chapters/"+chapterID+
				"/versions/"+versionID+"/restore",
			authorToken, map[string]any{})
	}
	expectTooShort(t, "restore short onto live",
		restore(ch1, insertVersion(ch1, "Bab Satu",
			strings.Repeat("versi ", 40))), 40)
	if got := chapterBodyOf(t, ch1); got != liveBody {
		t.Fatalf("live body changed after rejected restore")
	}
	if res := restore(ch2, insertVersion(ch2, "Bab Dua",
		"halo versi draf")); res.status != 200 {
		t.Fatalf("restore short onto draft: %d %s", res.status, res.raw)
	}

	// Find & replace: a sweep shrinking the live chapter rolls
	// back whole; a draft-only sweep stays short-able.
	expectTooShort(t, "find-replace shrink live",
		doFloor(t, base, "POST", "/api/v1/author/novels/"+slug+"/find-replace",
			authorToken, map[string]any{"find": "kata", "replace": ""}), 8)
	if got := chapterBodyOf(t, ch1); got != liveBody {
		t.Fatalf("live body changed after rejected find-replace")
	}
	if res := doFloor(t, base, "POST",
		"/api/v1/author/novels/"+slug+"/find-replace", authorToken,
		map[string]any{"find": "halo", "replace": "hai"}); res.status != 200 {
		t.Fatalf("find-replace draft short: %d %s", res.status, res.raw)
	}
	if got := chapterBodyOf(t, ch2); got != "hai versi draf" {
		t.Fatalf("draft body after find-replace = %q", got)
	}

	// Editor suggestion: accepting one that drops the live
	// chapter to 696 words is rejected and stays pending;
	// accept-all skips it with the counts in the result.
	res = doFloor(t, base, "POST",
		"/api/v1/author/novels/"+slug+"/chapters/"+ch1+"/suggestions",
		authorToken, map[string]any{
			"kind": "suggestion", "paragraph_index": 0,
			"quoted_text": opener, "replacement_text": "Singkat.",
		})
	if res.status != http.StatusCreated {
		t.Fatalf("propose suggestion: %d %s", res.status, res.raw)
	}
	sgID := res.body["suggestion"].(map[string]any)["id"].(string)
	expectTooShort(t, "accept suggestion shrink live",
		doFloor(t, base, "POST", "/api/v1/author/suggestions/"+sgID+"/decide",
			authorToken, map[string]any{"action": "accept"}), 696)
	var sgStatus string
	if err := testPool.QueryRow(context.Background(),
		`SELECT status FROM chapter_suggestions WHERE id = $1`,
		sgID).Scan(&sgStatus); err != nil || sgStatus != "pending" {
		t.Fatalf("suggestion status = %q err=%v, want pending", sgStatus, err)
	}
	res = doFloor(t, base, "POST",
		"/api/v1/author/novels/"+slug+"/suggestions/accept-all",
		authorToken, map[string]any{})
	if res.status != 200 || res.body["applied"] != float64(0) {
		t.Fatalf("accept-all: %d %s", res.status, res.raw)
	}
	results, _ := res.body["results"].([]any)
	if len(results) != 1 {
		t.Fatalf("accept-all results = %v", res.body["results"])
	}
	skipped := results[0].(map[string]any)
	if skipped["status"] != "skipped" ||
		skipped["reason"] != "chapter_too_short" ||
		skipped["word_count"] != float64(696) ||
		skipped["min_words"] != float64(700) ||
		skipped["missing_words"] != float64(4) {
		t.Fatalf("accept-all skipped = %v, want chapter_too_short 696/700/-4",
			skipped)
	}
	if got := chapterBodyOf(t, ch1); got != liveBody {
		t.Fatalf("live body changed after rejected suggestion")
	}

	// Bulk: scheduling the legacy live chapter is gated, bulk
	// publish of an already-live chapter is a no-op that stays
	// open, and once drafted it cannot bulk-publish/schedule
	// short again.
	bulk := func(ids []string, action string, scheduledAt any) response {
		payload := map[string]any{"ids": ids, "action": action}
		if scheduledAt != nil {
			payload["scheduled_at"] = scheduledAt
		}
		return doFloor(t, base, "POST",
			"/api/v1/author/novels/"+slug+"/chapters/bulk",
			authorToken, payload)
	}
	expectTooShort(t, "bulk schedule legacy live",
		bulk([]string{ch3}, "schedule", future), 50)
	if res := bulk([]string{ch3}, "publish", nil); res.status != 200 {
		t.Fatalf("bulk publish already-live legacy: %d %s", res.status, res.raw)
	}
	if res := bulk([]string{ch3}, "draft", nil); res.status != 200 {
		t.Fatalf("bulk draft legacy: %d %s", res.status, res.raw)
	}
	expectTooShort(t, "bulk publish drafted short",
		bulk([]string{ch3}, "publish", nil), 50)
	expectTooShort(t, "bulk schedule draft short",
		bulk([]string{ch2}, "schedule", future), 3)

	// Schedule the long live chapter, then editing it short
	// while scheduled is gated too; bringing it back live works.
	if res := patch(1, map[string]any{"scheduled_at": future}); res.status != 200 {
		t.Fatalf("schedule live long: %d %s", res.status, res.raw)
	}
	expectTooShort(t, "patch scheduled short",
		patch(1, map[string]any{"body": strings.Repeat("baru ", 100)}), 100)
	past := time.Now().Add(-time.Hour).UTC().Format(time.RFC3339)
	if res := patch(1, map[string]any{"scheduled_at": past}); res.status != 200 {
		t.Fatalf("scheduled back to live: %d %s", res.status, res.raw)
	}

	// Unpublishing in the same edit as the shrink lands in
	// draft (allowed); republishing short is gated again.
	if res := patch(1, map[string]any{
		"is_published": false, "body": strings.Repeat("baru ", 100),
	}); res.status != 200 {
		t.Fatalf("unpublish and shrink to draft: %d %s", res.status, res.raw)
	}
	expectTooShort(t, "republish short",
		patch(1, map[string]any{"is_published": true}), 100)
}

// Translator milestone: a short delivery stays a quarantined
// draft, and accepting it (which publishes) is rejected with
// counts — escrow/milestone state untouched.
func TestTranslatorMilestoneWordFloor(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	base := wordFloorBase(t)
	authorToken, _, author := register(t, "author", "id")
	translatorToken, _, _ := register(t, "reader", "en")
	slug := makeNovel(t, authorToken, []int{1000}, []bool{false})
	fund(t, author["id"].(string), 1000)
	job := postJob(t, authorToken, map[string]any{
		"novel_slug": slug, "type": "translation", "scheme": "direct",
		"target_language": "en", "price_per_1000_words": 50,
		"chapters_count": 1,
	})
	setCapability(t, translatorToken, "translator")
	contract := bidAndAccept(t, authorToken, translatorToken,
		job["id"].(string), map[string]any{"message": "siap"})
	contractID := contract["id"].(string)
	res := do(t, "POST", "/api/v1/marketplace/contracts/"+contractID+
		"/deliver", translatorToken, map[string]any{
		"chapter_number": 1, "title": "Chapter One",
		"body": strings.Repeat("word ", 100),
	})
	if res.status != http.StatusCreated {
		t.Fatalf("deliver short translation: %d %s", res.status, res.raw)
	}
	milestoneID := res.body["milestone"].(map[string]any)["id"].(string)
	expectTooShort(t, "accept short milestone",
		doFloor(t, base, "POST",
			fmt.Sprintf("/api/v1/marketplace/contracts/%s/milestones/%s/accept",
				contractID, milestoneID),
			authorToken, map[string]any{}), 100)
	var status string
	var published bool
	if err := testPool.QueryRow(context.Background(),
		`SELECT m.status, c.is_published FROM contract_milestones m
		   JOIN chapters c ON c.id = m.translated_chapter_id
		  WHERE m.id = $1`, milestoneID).Scan(&status, &published); err != nil {
		t.Fatalf("milestone state: %v", err)
	}
	if status != "delivered" || published {
		t.Fatalf("milestone = %s published=%v, want delivered/unpublished",
			status, published)
	}
}
