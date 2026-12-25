package app_test

// Editor per-sentence suggestion integration tests (migration
// 000018): contracted editor/translator propose + list, author-only
// decide/accept-all with anchor re-location, orphan marking, replies,
// version snapshots, and the editor dashboard. Shares the app_test
// server/schema.

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"
)

func makeSuggestionNovel(t *testing.T, authorToken, language, body1 string) (slug, chapterID string) {
	t.Helper()
	slug = fmt.Sprintf("suggest-novel-%d-%d", time.Now().UnixNano(), studioSeq.Add(1))
	res := do(t, "POST", "/api/v1/author/novels", authorToken, map[string]any{
		"title": "Novel Saran " + slug, "slug": slug, "genre": "fantasy",
		"language": language, "synopsis": "sinopsis saran",
	})
	if res.status != http.StatusCreated {
		t.Fatalf("create novel: %d %s", res.status, res.raw)
	}
	for _, ch := range []map[string]any{
		{"number": 1, "title": "Bab Satu", "body": body1, "is_published": true},
		{"number": 2, "title": "Bab Dua", "body": "Bab kedua mulai. Kalimat penutup bab.",
			"is_published": true},
	} {
		res = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters", authorToken, ch)
		if res.status != http.StatusCreated {
			t.Fatalf("create chapter: %d %s", res.status, res.raw)
		}
	}
	return slug, chapterIDOf(t, slug, 1)
}

func suggestPath(slug, chapterID string) string {
	return "/api/v1/author/novels/" + slug + "/chapters/" + chapterID + "/suggestions"
}

func propose(t *testing.T, token, slug, chapterID string, payload map[string]any) map[string]any {
	t.Helper()
	res := do(t, "POST", suggestPath(slug, chapterID), token, payload)
	if res.status != http.StatusCreated {
		t.Fatalf("propose: %d %s", res.status, res.raw)
	}
	sg, _ := res.body["suggestion"].(map[string]any)
	if sg == nil || sg["id"] == "" || sg["status"] != "pending" {
		t.Fatalf("propose shape: %s", res.raw)
	}
	return sg
}

func TestEditorSuggestionsFlow(t *testing.T) {
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	authorID, _ := author["id"].(string)
	body1 := "Nirmala membuka pintu gudang. Angin laut masuk perlahan.\n" +
		"Ia menghitung peti satu per satu. Lonceng berbunyi jauh."
	slug, ch1 := makeSuggestionNovel(t, authorToken, "id", body1)
	novelID := novelIDBySlug(t, slug)

	editorToken, _, editor := register(t, "reader", "id")
	editorID, _ := editor["id"].(string)
	insertContract(t, "editor", authorID, editorID, novelID, nil)

	// Translated novel + translator contract (source = slug).
	translatedSlug, translatedCh1 := makeSuggestionNovel(t, authorToken, "en",
		"Nirmala opened the warehouse door. Sea wind slipped in.")
	translatedID := novelIDBySlug(t, translatedSlug)
	translatorToken, _, translator := register(t, "reader", "en")
	translatorID, _ := translator["id"].(string)
	insertContract(t, "translation", authorID, translatorID, novelID, &translatedID)

	strangerToken, _, _ := register(t, "reader", "id")
	payload := map[string]any{
		"kind": "suggestion", "paragraph_index": 0,
		"start_offset": 30, "end_offset": 56,
		"quoted_text":      "Angin laut masuk perlahan.",
		"replacement_text": "Angin laut menyelinap masuk perlahan.",
		"comment":          "lebih hidup",
	}
	// Authz: anonymous 401, stranger 403 on create + list, translator
	// has no rights on the SOURCE novel.
	if res := do(t, "POST", suggestPath(slug, ch1), "", payload); res.status != 401 {
		t.Fatalf("anonymous propose: %d, want 401", res.status)
	}
	if res := do(t, "POST", suggestPath(slug, ch1), strangerToken, payload); res.status != 403 {
		t.Fatalf("stranger propose: %d %s, want 403", res.status, res.raw)
	}
	if res := do(t, "GET", suggestPath(slug, ch1), strangerToken, nil); res.status != 403 {
		t.Fatalf("stranger list: %d, want 403", res.status)
	}
	if res := do(t, "POST", suggestPath(slug, ch1), translatorToken, payload); res.status != 403 {
		t.Fatalf("translator on source novel: %d %s, want 403", res.status, res.raw)
	}
	if res := do(t, "GET", suggestPath("tidak-ada-novel", ch1), authorToken, nil); res.status != 404 {
		t.Fatalf("unknown novel list: %d, want 404", res.status)
	}
	if res := do(t, "GET", suggestPath(slug, "123e4567-e89b-12d3-a456-426614174000"),
		authorToken, nil); res.status != 404 {
		t.Fatalf("unknown chapter list: %d, want 404", res.status)
	}

	// Editor proposes with an exact anchor.
	first := propose(t, editorToken, slug, ch1, payload)
	if first["author_id"] != editorID || first["paragraph_index"] != float64(0) ||
		first["start_offset"] != float64(30) || first["end_offset"] != float64(56) ||
		first["original_text"] != "Angin laut masuk perlahan." ||
		first["kind"] != "suggestion" {
		t.Fatalf("first suggestion: %v", first)
	}
	// Stale anchor, findable by search: stored anchor is normalized.
	second := propose(t, editorToken, slug, ch1, map[string]any{
		"paragraph_index": 9, "start_offset": 0, "end_offset": 5,
		"quoted_text":      "Lonceng berbunyi jauh.",
		"replacement_text": "Lonceng pelabuhan berbunyi jauh.",
	})
	if second["paragraph_index"] != float64(1) {
		t.Fatalf("search-normalized anchor: %v", second)
	}
	// Anchor that exists nowhere: 400 anchor_not_found. No-op and
	// comment-with-replacement are invalid bodies.
	if res := do(t, "POST", suggestPath(slug, ch1), editorToken, map[string]any{
		"quoted_text": "Kalimat yang tidak pernah ada.", "replacement_text": "Pengganti.",
	}); res.status != 400 || res.body["error"] != "anchor_not_found" {
		t.Fatalf("missing anchor: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", suggestPath(slug, ch1), editorToken, map[string]any{
		"quoted_text":      "Angin laut masuk perlahan.",
		"replacement_text": "Angin laut masuk perlahan.",
	}); res.status != 400 {
		t.Fatalf("no-op suggestion: %d, want 400", res.status)
	}
	if res := do(t, "POST", suggestPath(slug, ch1), editorToken, map[string]any{
		"kind": "comment", "quoted_text": "Lonceng berbunyi jauh.",
		"replacement_text": "Sisipan.", "comment": "catatan",
	}); res.status != 400 {
		t.Fatalf("comment with replacement: %d, want 400", res.status)
	}
	// Anchored comment from the editor; the author may propose too.
	commentSg := propose(t, editorToken, slug, ch1, map[string]any{
		"kind": "comment", "paragraph_index": 1,
		"quoted_text": "Ia menghitung peti satu per satu.",
		"comment":     "ritme bagus di sini",
	})
	ch2 := chapterIDOf(t, slug, 2)
	authorSg := propose(t, authorToken, slug, ch2, map[string]any{
		"quoted_text":      "Kalimat penutup bab.",
		"replacement_text": "Kalimat penutup bab yang kuat.",
	})
	// Translator proposes on the translated novel.
	translatorSg := propose(t, translatorToken, translatedSlug, translatedCh1, map[string]any{
		"quoted_text":      "Sea wind slipped in.",
		"replacement_text": "A sea wind slipped quietly in.",
	})

	// List + filters + counts for editor and author.
	list := itemsOf(t, do(t, "GET", suggestPath(slug, ch1), editorToken, nil), "suggestions")
	if len(list) != 3 {
		t.Fatalf("editor list = %d, want 3", len(list))
	}
	res := do(t, "GET", suggestPath(slug, ch1)+"?status=pending&kind=comment", authorToken, nil)
	if got := itemsOf(t, res, "suggestions"); len(got) != 1 || got[0]["id"] != commentSg["id"] {
		t.Fatalf("filtered list: %s", res.raw)
	}
	if counts, _ := res.body["counts"].(map[string]any); counts["pending"] != float64(3) {
		t.Fatalf("counts: %v", counts)
	}
	if res := do(t, "GET", suggestPath(slug, ch1)+"?status=aneh", authorToken, nil); res.status != 400 {
		t.Fatalf("bad status filter: %d, want 400", res.status)
	}

	// Replies: novel author + active contract workers (audit
	// 2026-12-20 opened two-way discussion); strangers stay out.
	replyPath := "/api/v1/author/suggestions/" + first["id"].(string) + "/reply"
	if res := do(t, "POST", replyPath, strangerToken,
		map[string]any{"body": "ikut nimbrung"}); res.status != 403 {
		t.Fatalf("stranger reply: %d, want 403", res.status)
	}
	if res := do(t, "POST", replyPath, translatorToken,
		map[string]any{"body": "ikut diskusi kontrak"}); res.status != 201 {
		t.Fatalf("contract worker reply: %d %s, want 201", res.status, res.raw)
	}
	if res := do(t, "POST", replyPath, editorToken,
		map[string]any{"body": "biar lebih terasa anginnya"}); res.status != 201 {
		t.Fatalf("proposer reply: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", replyPath, authorToken,
		map[string]any{"comment": "setuju, kuambil"}); res.status != 201 {
		t.Fatalf("author reply (comment alias): %d %s", res.status, res.raw)
	}
	list = itemsOf(t, do(t, "GET", suggestPath(slug, ch1), authorToken, nil), "suggestions")
	for _, sg := range list {
		if sg["id"] == first["id"] {
			replies, _ := sg["replies"].([]any)
			if len(replies) != 3 {
				t.Fatalf("embedded replies = %v", sg["replies"])
			}
		}
	}

	// Decide is novel-author only, even for the proposer.
	decidePath := "/api/v1/author/suggestions/" + first["id"].(string) + "/decide"
	if res := do(t, "POST", decidePath, editorToken,
		map[string]any{"action": "accept"}); res.status != 403 {
		t.Fatalf("proposer decide: %d, want 403", res.status)
	}
	if res := do(t, "POST", decidePath, authorToken,
		map[string]any{"action": "mungkin"}); res.status != 400 {
		t.Fatalf("bad action: %d, want 400", res.status)
	}
	res = do(t, "POST", decidePath, authorToken, map[string]any{"action": "accept"})
	decided, _ := res.body["suggestion"].(map[string]any)
	chapter, _ := res.body["chapter"].(map[string]any)
	if res.status != 200 || decided["status"] != "accepted" ||
		decided["decided_by"] != authorID || decided["decided_at"] == nil ||
		!strings.Contains(chapter["body"].(string), "Angin laut menyelinap masuk perlahan.") ||
		strings.Contains(chapter["body"].(string), "Angin laut masuk perlahan.") {
		t.Fatalf("accept: %d %s", res.status, res.raw)
	}
	// Live chapter: the accepted suggestion sits in the pending
	// draft; the live body readers see is untouched.
	if chapter["has_pending_edit"] != true {
		t.Fatalf("accept has_pending_edit: %s", res.raw)
	}
	var liveBody, pendingBody string
	if err := testPool.QueryRow(context.Background(),
		`SELECT c.body, p.body FROM chapters c
		   JOIN chapter_pending_edits p ON p.chapter_id = c.id
		  WHERE c.id = $1`, ch1).Scan(&liveBody, &pendingBody); err != nil {
		t.Fatalf("pending query: %v", err)
	}
	if liveBody != body1 || !strings.Contains(pendingBody, "menyelinap") {
		t.Fatalf("live/pending = %q / %q", liveBody, pendingBody)
	}
	if res := do(t, "POST", decidePath, authorToken,
		map[string]any{"action": "accept"}); res.status != 409 {
		t.Fatalf("re-decide: %d, want 409", res.status)
	}
	// Reject the second; accept the translator's on the translated book.
	res = do(t, "POST", "/api/v1/author/suggestions/"+second["id"].(string)+"/decide",
		authorToken, map[string]any{"action": "reject"})
	if res.status != 200 || res.body["suggestion"].(map[string]any)["status"] != "rejected" {
		t.Fatalf("reject: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/author/suggestions/"+translatorSg["id"].(string)+"/decide",
		authorToken, map[string]any{"action": "accept"})
	if res.status != 200 ||
		!strings.Contains(res.body["chapter"].(map[string]any)["body"].(string),
			"A sea wind slipped quietly in.") {
		t.Fatalf("translator accept: %d %s", res.status, res.raw)
	}

	// Orphan: propose, author rewrites the sentence away, accept 409s
	// and the suggestion is marked orphaned.
	orphanSg := propose(t, editorToken, slug, ch1, map[string]any{
		"quoted_text":      "Nirmala membuka pintu gudang.",
		"replacement_text": "Nirmala membuka gerbang gudang.",
	})
	if res := patchChapter(t, authorToken, slug, 1, map[string]any{
		"body": "Angin laut menyelinap masuk perlahan.\n" +
			"Ia menghitung peti satu per satu. Lonceng berbunyi jauh.",
	}); res.status != 200 {
		t.Fatalf("author rewrite: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/author/suggestions/"+orphanSg["id"].(string)+"/decide",
		authorToken, map[string]any{"action": "accept"})
	if res.status != 409 || res.body["error"] != "suggestion_orphaned" ||
		res.body["suggestion"].(map[string]any)["status"] != "orphaned" {
		t.Fatalf("orphan decide: %d %s", res.status, res.raw)
	}

	// Security regression: the guest editor only sees the live body,
	// so a sentence that exists only in the author's unpublished
	// pending draft must not be anchorable — otherwise the
	// anchor_not_found oracle would leak the pending draft's content.
	if res := do(t, "POST", suggestPath(slug, ch1), editorToken, map[string]any{
		"quoted_text":      "Angin laut menyelinap masuk perlahan.",
		"replacement_text": "Angin laut menyelinap masuk dengan perlahan.",
	}); res.status != 400 || res.body["error"] != "anchor_not_found" {
		t.Fatalf("pending-only anchor: %d %s, want 400 anchor_not_found", res.status, res.raw)
	}
	// The author discards the pending draft, so the effective body
	// is the live body1 again before the accept-all setup.
	if res := do(t, "DELETE",
		"/api/v1/author/novels/"+slug+"/chapters/1/pending-edit",
		authorToken, nil); res.status != 200 {
		t.Fatalf("discard pending edit: %d %s", res.status, res.raw)
	}

	// Accept-all: three applicable + one duplicate that orphans after
	// its twin applies + the author's chapter-2 suggestion; the
	// pending comment is skipped, not decided.
	propose(t, editorToken, slug, ch1, map[string]any{
		"quoted_text":      "Angin laut masuk perlahan.",
		"replacement_text": "Angin laut menyelinap masuk dengan perlahan.",
	})
	propose(t, editorToken, slug, ch1, map[string]any{
		"quoted_text":      "Ia menghitung peti satu per satu.",
		"replacement_text": "Ia menghitung peti-peti itu satu per satu.",
	})
	propose(t, editorToken, slug, ch1, map[string]any{
		"quoted_text":      "Ia menghitung peti satu per satu.",
		"replacement_text": "Ia menghitung semua peti satu per satu.",
	})
	propose(t, editorToken, slug, ch1, map[string]any{
		"quoted_text":      "Lonceng berbunyi jauh.",
		"replacement_text": "Lonceng berbunyi sangat jauh.",
	})
	acceptAllPath := "/api/v1/author/novels/" + slug + "/suggestions/accept-all"
	if res := do(t, "POST", acceptAllPath, editorToken, map[string]any{}); res.status != 403 {
		t.Fatalf("editor accept-all: %d, want 403", res.status)
	}
	res = do(t, "POST", acceptAllPath, authorToken, map[string]any{})
	if res.status != 200 || res.body["applied"] != float64(4) ||
		res.body["orphaned"] != float64(1) ||
		res.body["skipped_comments"] != float64(1) {
		t.Fatalf("accept-all: %d %s", res.status, res.raw)
	}
	_ = authorSg
	res = do(t, "GET", "/api/v1/author/novels/"+slug+"/chapters/1", authorToken, nil)
	finalBody := res.body["chapter"].(map[string]any)["body"].(string)
	for _, want := range []string{
		"Angin laut menyelinap masuk dengan perlahan.",
		"Ia menghitung peti-peti itu satu per satu.",
		"Lonceng berbunyi sangat jauh.",
	} {
		if !strings.Contains(finalBody, want) {
			t.Fatalf("final body missing %q:\n%s", want, finalBody)
		}
	}
	// Live chapter: no suggestion snapshots yet — snapshots land
	// when the author publishes the pending change.
	var suggestionSnapshots int
	if err := testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM chapter_versions
		  WHERE chapter_id = $1 AND source = 'suggestion'`, ch1).
		Scan(&suggestionSnapshots); err != nil {
		t.Fatalf("count snapshots: %v", err)
	}
	if suggestionSnapshots != 0 {
		t.Fatalf("suggestion snapshots = %d, want 0 before publish", suggestionSnapshots)
	}
	// The comment is still pending after accept-all.
	res = do(t, "GET", suggestPath(slug, ch1)+"?status=pending", authorToken, nil)
	if got := itemsOf(t, res, "suggestions"); len(got) != 1 || got[0]["kind"] != "comment" {
		t.Fatalf("pending after accept-all: %s", res.raw)
	}
	// Accepting a comment acknowledges it without touching the body.
	res = do(t, "POST", "/api/v1/author/suggestions/"+commentSg["id"].(string)+"/decide",
		authorToken, map[string]any{"action": "accept"})
	if res.status != 200 ||
		res.body["suggestion"].(map[string]any)["status"] != "accepted" ||
		res.body["chapter"] != nil {
		t.Fatalf("comment accept: %d %s", res.status, res.raw)
	}

	// Dashboard: seed ledger earnings for the editor (retainer via
	// contract ref, revenue share via chapter ref; check-in excluded).
	var contractID string
	if err := testPool.QueryRow(context.Background(),
		`SELECT id::text FROM contracts WHERE worker_id = $1 AND type = 'editor'`,
		editorID).Scan(&contractID); err != nil {
		t.Fatalf("editor contract id: %v", err)
	}
	for _, row := range []struct {
		amount  int64
		kind    string
		refType string
		refID   string
	}{
		{90, "retainer", "contract", contractID},
		{40, "revenue_share", "chapter", ch1},
		{10, "checkin", "", ""},
	} {
		if _, err := testPool.Exec(context.Background(),
			`INSERT INTO coin_ledger
			   (user_id, amount, kind, idempotency_key, balance_after, ref_type, ref_id)
			 VALUES ($1, $2, $3, $4, $2, NULLIF($5, ''), NULLIF($6, ''))`,
			editorID, row.amount, row.kind,
			fmt.Sprintf("suggest-test-%s-%d", row.kind, time.Now().UnixNano()),
			row.refType, row.refID); err != nil {
			t.Fatalf("seed ledger %s: %v", row.kind, err)
		}
	}
	// Job offers for Statistik Tawaran & Penerimaan Job: one editor
	// job on this novel with accepted + rejected + pending bids.
	// The job is filled, so the pending bid no longer counts as
	// pending (only open jobs do).
	var jobID string
	if err := testPool.QueryRow(context.Background(),
		`INSERT INTO marketplace_jobs
		   (writer_id, novel_id, type, scheme, source_language,
		    revenue_share_percent, chapters_count, status)
		 VALUES ($1, $2, 'editor', 'revenue_share', 'id', 10, 2, 'filled')
		 RETURNING id::text`, authorID, novelID).Scan(&jobID); err != nil {
		t.Fatalf("seed editor job: %v", err)
	}
	for _, status := range []string{"accepted", "rejected", "pending"} {
		if _, err := testPool.Exec(context.Background(),
			`INSERT INTO job_bids (job_id, bidder_id, revenue_share_percent, status)
			 VALUES ($1, $2, 10, $3)`, jobID, editorID, status); err != nil {
			t.Fatalf("seed bid %s: %v", status, err)
		}
	}
	res = do(t, "GET", "/api/v1/author/editor-dashboard", editorToken, nil)
	dashboard, _ := res.body["dashboard"].(map[string]any)
	books, _ := dashboard["books"].([]any)
	if res.status != 200 || len(books) != 1 {
		t.Fatalf("editor dashboard: %d %s", res.status, res.raw)
	}
	book := books[0].(map[string]any)
	stats, _ := book["stats"].(map[string]any)
	terms, _ := book["terms"].(map[string]any)
	chapters, _ := book["chapters"].([]any)
	if book["role"] != "editor" || book["contract_id"] != contractID ||
		book["novel"].(map[string]any)["slug"] != slug ||
		book["earnings_coins"] != float64(130) ||
		stats["proposed"] != float64(7) || stats["accepted"] != float64(4) ||
		stats["rejected"] != float64(1) || stats["orphaned"] != float64(2) ||
		stats["pending"] != float64(0) ||
		terms["scheme"] != "revenue_share" ||
		terms["revenue_share_percent"] != float64(10) ||
		len(chapters) != 2 {
		t.Fatalf("editor book: %s", res.raw)
	}
	// Contract queue scope: the 1-chapter editor contract queues only
	// chapter 1, not every chapter of the novel.
	if queue, _ := book["contract_chapters"].([]any); len(queue) != 1 ||
		queue[0].(map[string]any)["number"] != float64(1) {
		t.Fatalf("editor contract_chapters scope: %s", res.raw)
	}
	earnings, _ := dashboard["earnings"].(map[string]any)
	byKind, _ := earnings["by_kind"].(map[string]any)
	if earnings["total_earned"] != float64(130) ||
		byKind["retainer"] != float64(90) || byKind["revenue_share"] != float64(40) {
		t.Fatalf("editor earnings: %v", earnings)
	}
	// Statistik tawaran job rides the same dashboard: totals,
	// 30-day series, and per-work rows, editor role only here.
	jobs, _ := dashboard["jobs"].(map[string]any)
	jobTotals, _ := jobs["totals"].([]any)
	if len(jobTotals) != 1 {
		t.Fatalf("editor job totals: %v", jobs)
	}
	jt, _ := jobTotals[0].(map[string]any)
	if jt["role"] != "editor" || jt["offers"] != float64(3) ||
		jt["accepted"] != float64(1) || jt["rejected"] != float64(1) ||
		jt["pending"] != float64(0) || jt["contracts_active"] != float64(1) ||
		jt["contracts_completed"] != float64(0) {
		t.Fatalf("editor job totals row: %v", jt)
	}
	if series, _ := jobs["series"].([]any); len(series) == 0 {
		t.Fatalf("editor job series empty: %v", jobs)
	}
	byWork, _ := jobs["by_work"].([]any)
	if len(byWork) != 1 ||
		byWork[0].(map[string]any)["offers"] != float64(3) ||
		byWork[0].(map[string]any)["novel"].(map[string]any)["slug"] != slug {
		t.Fatalf("editor job by_work: %v", byWork)
	}
	// Translator variant: role + translated book + source novel.
	res = do(t, "GET", "/api/v1/author/editor-dashboard", translatorToken, nil)
	dashboard, _ = res.body["dashboard"].(map[string]any)
	books, _ = dashboard["books"].([]any)
	if len(books) != 1 {
		t.Fatalf("translator dashboard: %s", res.raw)
	}
	book = books[0].(map[string]any)
	stats, _ = book["stats"].(map[string]any)
	if book["role"] != "translator" ||
		book["novel"].(map[string]any)["slug"] != translatedSlug ||
		book["source_novel"].(map[string]any)["slug"] != slug ||
		stats["proposed"] != float64(1) || stats["accepted"] != float64(1) {
		t.Fatalf("translator book: %s", res.raw)
	}
	// Queue terms (000041): milestones/revisions ride the dashboard;
	// no job deadline was set, so deadline_at is null, not invented.
	if book["deadline_at"] != nil || book["revisions_included"] != float64(2) ||
		book["revisions_used"] != float64(0) {
		t.Fatalf("translator queue terms: %s", res.raw)
	}
	// Translator queue comes from the SOURCE novel's contracted
	// chapters (the translated novel may still be empty).
	if queue, _ := book["contract_chapters"].([]any); len(queue) != 1 ||
		queue[0].(map[string]any)["number"] != float64(1) ||
		queue[0].(map[string]any)["title"] != "Bab Satu" {
		t.Fatalf("translator contract_chapters scope: %s", res.raw)
	}
	if ms, _ := book["milestones"].([]any); ms == nil {
		t.Fatalf("translator milestones missing: %s", res.raw)
	}
	// Version history READ is party-only: contracted editor may list,
	// a stranger may not, and restore stays author-only.
	res = do(t, "GET", "/api/v1/author/novels/"+slug+"/chapters/"+ch1+"/versions",
		editorToken, nil)
	if res.status != 200 {
		t.Fatalf("editor versions read: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/author/novels/"+slug+"/chapters/"+ch1+"/versions",
		strangerToken, nil)
	if res.status != 403 {
		t.Fatalf("stranger versions read: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters/"+ch1+
		"/versions/123e4567-e89b-12d3-a456-426614174000/restore",
		editorToken, map[string]any{})
	if res.status != 403 {
		t.Fatalf("editor version restore: %d %s", res.status, res.raw)
	}
	// No editor/translator role: gated, not a 200-empty dashboard.
	res = do(t, "GET", "/api/v1/author/editor-dashboard", strangerToken, nil)
	if res.status != 403 || res.body["error"] != "role_not_active" {
		t.Fatalf("stranger dashboard: %d %s", res.status, res.raw)
	}
}

// Error types (Rizieq, 2026-12-21, migration 000084): the editor
// picks Typo / Kurang Tepat / Hapus before the form; the type is
// stored server-side so the author sees label + marker color on
// accept/reject. Hapus forces an empty replacement (delete span).
func TestSuggestionErrorTypes(t *testing.T) {
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	authorID, _ := author["id"].(string)
	body1 := "Nirmala membuka pintu gudang. Angin laut masuk perlahan. " +
		"Ia menghitung peti satu per satu. Lonceng berbunyi jauh."
	slug, ch1 := makeSuggestionNovel(t, authorToken, "id", body1)
	novelID := novelIDBySlug(t, slug)
	editorToken, _, editor := register(t, "reader", "id")
	editorID, _ := editor["id"].(string)
	insertContract(t, "editor", authorID, editorID, novelID, nil)

	typo := propose(t, editorToken, slug, ch1, map[string]any{
		"kind": "suggestion", "error_type": "typo", "paragraph_index": 0,
		"quoted_text":      "Angin laut masuk perlahan.",
		"replacement_text": "Angin laut masuk perlahan!",
	})
	if typo["error_type"] != "typo" {
		t.Fatalf("typo error_type: %v", typo)
	}
	inaccurate := propose(t, editorToken, slug, ch1, map[string]any{
		"kind": "comment", "error_type": "inaccurate", "paragraph_index": 0,
		"quoted_text": "Ia menghitung peti satu per satu.",
		"comment":     "ritmenya kurang pas di sini",
	})
	if inaccurate["error_type"] != "inaccurate" || inaccurate["kind"] != "comment" {
		t.Fatalf("inaccurate comment: %v", inaccurate)
	}
	// Hapus: replacement is forced empty server-side.
	del := propose(t, editorToken, slug, ch1, map[string]any{
		"kind": "suggestion", "error_type": "delete", "paragraph_index": 0,
		"quoted_text":      "Lonceng berbunyi jauh.",
		"replacement_text": "Sisipan yang harus dibuang.",
		"comment":          "kalimat ini mubazir",
	})
	if del["error_type"] != "delete" || del["replacement_text"] != "" {
		t.Fatalf("delete proposal: %v", del)
	}
	// Legacy empty replacement is labeled delete too.
	legacy := propose(t, editorToken, slug, ch1, map[string]any{
		"kind": "suggestion", "paragraph_index": 0,
		"quoted_text":      "Nirmala membuka pintu gudang.",
		"replacement_text": "",
	})
	if legacy["error_type"] != "delete" {
		t.Fatalf("legacy delete label: %v", legacy)
	}
	// Invalid type and comment+delete are rejected.
	if res := do(t, "POST", suggestPath(slug, ch1), editorToken, map[string]any{
		"kind": "suggestion", "error_type": "aneh",
		"quoted_text":      "Angin laut masuk perlahan.",
		"replacement_text": "Pengganti.",
	}); res.status != 400 {
		t.Fatalf("invalid error_type: %d %s, want 400", res.status, res.raw)
	}
	if res := do(t, "POST", suggestPath(slug, ch1), editorToken, map[string]any{
		"kind": "comment", "error_type": "delete",
		"quoted_text": "Angin laut masuk perlahan.", "comment": "hapus ya",
	}); res.status != 400 {
		t.Fatalf("comment+delete: %d %s, want 400", res.status, res.raw)
	}
	// Filter by error_type; author sees the stored type.
	res := do(t, "GET", suggestPath(slug, ch1)+"?error_type=delete", authorToken, nil)
	if got := itemsOf(t, res, "suggestions"); len(got) != 2 {
		t.Fatalf("delete filter: %s", res.raw)
	}
	if res := do(t, "GET", suggestPath(slug, ch1)+"?error_type=aneh", authorToken, nil); res.status != 400 {
		t.Fatalf("bad error_type filter: %d, want 400", res.status)
	}
	// Accepting Hapus removes the span (live chapter: pending draft
	// carries the deletion, readers keep the published version).
	res = do(t, "POST", "/api/v1/author/suggestions/"+del["id"].(string)+"/decide",
		authorToken, map[string]any{"action": "accept"})
	decided, _ := res.body["suggestion"].(map[string]any)
	chapter, _ := res.body["chapter"].(map[string]any)
	if res.status != 200 || decided["status"] != "accepted" ||
		decided["error_type"] != "delete" {
		t.Fatalf("accept delete: %d %s", res.status, res.raw)
	}
	if chapterBody, _ := chapter["body"].(string); strings.Contains(chapterBody, "Lonceng berbunyi jauh.") {
		t.Fatalf("delete accept kept span: %q", chapterBody)
	}
}

// Cancel own pending comment/suggestion (Rizieq, 2026-12-21): from
// the guest-room Riwayat drawer the editor withdraws their own
// still-pending row. Proposer-only server-side — the novel author
// cannot delete an editor's comment — and decided rows stay history.
func TestCancelOwnSuggestion(t *testing.T) {
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	authorID, _ := author["id"].(string)
	body1 := "Nirmala membuka pintu gudang. Angin laut masuk perlahan.\n" +
		"Ia menghitung peti satu per satu. Lonceng berbunyi jauh."
	slug, ch1 := makeSuggestionNovel(t, authorToken, "id", body1)
	novelID := novelIDBySlug(t, slug)
	editorToken, _, editor := register(t, "reader", "id")
	editorID, _ := editor["id"].(string)
	insertContract(t, "editor", authorID, editorID, novelID, nil)
	strangerToken, _, _ := register(t, "reader", "id")

	commentSg := propose(t, editorToken, slug, ch1, map[string]any{
		"kind": "comment", "paragraph_index": 0,
		"quoted_text": "Angin laut masuk perlahan.",
		"comment":     "uay",
	})
	suggestionSg := propose(t, editorToken, slug, ch1, map[string]any{
		"kind": "suggestion", "error_type": "typo", "paragraph_index": 1,
		"quoted_text":      "Lonceng berbunyi jauh.",
		"replacement_text": "Lonceng berbunyi sangat jauh.",
	})
	decidedSg := propose(t, editorToken, slug, ch1, map[string]any{
		"kind": "comment", "paragraph_index": 0,
		"quoted_text": "Nirmala membuka pintu gudang.",
		"comment":     "pembuka oke",
	})
	cancelPath := func(sg map[string]any) string {
		return "/api/v1/author/suggestions/" + sg["id"].(string)
	}
	// A reply rides along: cancelling cascades it away.
	if res := do(t, "POST", cancelPath(suggestionSg)+"/reply", authorToken,
		map[string]any{"body": "nanti kupikir"}); res.status != 201 {
		t.Fatalf("author reply before cancel: %d %s", res.status, res.raw)
	}

	// Only the proposer may cancel: author and stranger get 403,
	// anonymous 401, and the row survives every attempt.
	if res := do(t, "DELETE", cancelPath(commentSg), authorToken, nil); res.status != 403 {
		t.Fatalf("author cancel editor comment: %d %s, want 403", res.status, res.raw)
	}
	if res := do(t, "DELETE", cancelPath(commentSg), strangerToken, nil); res.status != 403 {
		t.Fatalf("stranger cancel: %d, want 403", res.status)
	}
	if res := do(t, "DELETE", cancelPath(commentSg), "", nil); res.status != 401 {
		t.Fatalf("anonymous cancel: %d, want 401", res.status)
	}
	if res := do(t, "DELETE",
		"/api/v1/author/suggestions/123e4567-e89b-12d3-a456-426614174000",
		editorToken, nil); res.status != 404 {
		t.Fatalf("unknown cancel: %d, want 404", res.status)
	}
	if res := do(t, "DELETE", "/api/v1/author/suggestions/bukan-uuid",
		editorToken, nil); res.status != 404 {
		t.Fatalf("malformed cancel: %d, want 404", res.status)
	}

	// Decided rows are history: reject first, then cancel 409s.
	if res := do(t, "POST", cancelPath(decidedSg)+"/decide", authorToken,
		map[string]any{"action": "reject"}); res.status != 200 {
		t.Fatalf("reject before cancel: %d %s", res.status, res.raw)
	}
	if res := do(t, "DELETE", cancelPath(decidedSg), editorToken, nil); res.status != 409 ||
		res.body["error"] != "suggestion_not_pending" {
		t.Fatalf("cancel decided: %d %s, want 409 suggestion_not_pending", res.status, res.raw)
	}

	// Owner cancels own pending comment + suggestion: 204, gone
	// from the list, pending count drops, replies cascade.
	if res := do(t, "DELETE", cancelPath(commentSg), editorToken, nil); res.status != 204 {
		t.Fatalf("cancel own comment: %d %s, want 204", res.status, res.raw)
	}
	if res := do(t, "DELETE", cancelPath(commentSg), editorToken, nil); res.status != 404 {
		t.Fatalf("re-cancel: %d, want 404", res.status)
	}
	if res := do(t, "DELETE", cancelPath(suggestionSg), editorToken, nil); res.status != 204 {
		t.Fatalf("cancel own suggestion: %d %s, want 204", res.status, res.raw)
	}
	res := do(t, "GET", suggestPath(slug, ch1), authorToken, nil)
	list := itemsOf(t, res, "suggestions")
	if len(list) != 1 || list[0]["id"] != decidedSg["id"] {
		t.Fatalf("list after cancel: %s", res.raw)
	}
	if counts, _ := res.body["counts"].(map[string]any); counts["pending"] != float64(0) ||
		counts["rejected"] != float64(1) {
		t.Fatalf("counts after cancel: %v", counts)
	}
	var repliesLeft int
	if err := testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM suggestion_replies WHERE suggestion_id = $1`,
		suggestionSg["id"]).Scan(&repliesLeft); err != nil {
		t.Fatalf("count replies: %v", err)
	}
	if repliesLeft != 0 {
		t.Fatalf("replies after cancel = %d, want 0 (cascade)", repliesLeft)
	}
}
