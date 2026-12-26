package app_test

// Plagiarism: publish-time auto-detection + case queue, false-
// positive exclusions, author claims, confirmed verdict with
// takedown + earnings redirect (partial clawback -> debt -> sweep),
// rejection, permissions, manual scan dedup, monitoring stats.

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"
)

// plagBody builds a long chapter body whose shingles are unique to
// nonce (so parallel tests never cross-match), identical for the
// same nonce (the copy).
func plagBody(nonce string, sentences int) string {
	var sb strings.Builder
	for i := 0; i < sentences; i++ {
		// Nonce in EVERY word: any 8-word shingle is unique to this
		// body, so other tests' chapters can never cross-match.
		fmt.Fprintf(&sb, "di%s bab%d%s angin%d%s membawa%s surat%d%s "+
			"melewati%s menara%d%s kertas%d%s menuju%s pelabuhan%d%s "+
			"sunyi%d%s sebelum%s fajar%d%s tiba%d%s. ",
			nonce, i, nonce, i*3+1, nonce, nonce, i*5+2, nonce,
			nonce, i*7+3, nonce, i*11+4, nonce, nonce, i*13+5, nonce,
			i*17+6, nonce, nonce, i*19+7, nonce, i*23+8, nonce)
	}
	return sb.String()
}

func plagNovelChapter(t *testing.T, token, slug, body string) string {
	t.Helper()
	res := do(t, "POST", "/api/v1/author/novels", token, map[string]any{
		"title": "Novel " + slug, "slug": slug, "genre": "fantasy",
		"language": "id", "synopsis": "uji plagiarisme",
	})
	if res.status != 201 && res.status != 200 {
		t.Fatalf("create novel %s: %d %s", slug, res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters", token,
		map[string]any{
			"number": 1, "title": "Bab Satu", "body": body,
			"is_published": true,
		})
	if res.status != 201 && res.status != 200 {
		t.Fatalf("publish chapter %s: %d %s", slug, res.status, res.raw)
	}
	return chapterIDOf(t, slug, 1)
}

func plagCaseCount(t *testing.T, accusedSlug string) int {
	t.Helper()
	var n int
	if err := testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM plagiarism_cases pc
		   JOIN novels n ON n.id = pc.accused_novel_id
		  WHERE n.slug = $1`, accusedSlug).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func plagSeedLedger(t *testing.T, userID string, amount, paid, free int64,
	kind, refType, refID, metadata string) {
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
		   (user_id, amount, kind, ref_type, ref_id, idempotency_key,
		    balance_after, metadata, paid_amount, free_amount,
		    paid_balance_after, free_balance_after)
		 VALUES ($1,$2,$3,$4,$5,$6,0,$7::jsonb,$8,$9,
		         GREATEST($8::bigint,0), GREATEST($9::bigint,0))`,
		userID, amount, kind, rt, ri,
		fmt.Sprintf("plag-test:%d:%s", time.Now().UnixNano(), kind),
		metadata, paid, free); err != nil {
		t.Fatalf("seed ledger %s %+d: %v", kind, amount, err)
	}
}

func plagBalance(t *testing.T, userID string) (total, paid int64) {
	t.Helper()
	if err := testPool.QueryRow(context.Background(),
		`SELECT COALESCE(SUM(amount),0), COALESCE(SUM(paid_amount),0)
		   FROM coin_ledger WHERE user_id = $1`, userID).
		Scan(&total, &paid); err != nil {
		t.Fatal(err)
	}
	return total, paid
}

func TestPlagiarismAutoDetectOnPublish(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	adminAccess, _ := makeStaff(t, "admin")
	suffix := fmt.Sprintf("%d", time.Now().UnixNano()%100000000)
	body := plagBody("nonce"+suffix, 140)

	authorA, _, _ := register(t, "author", "id")
	slugA := "plag-asli-" + suffix
	plagNovelChapter(t, authorA, slugA, body)
	if n := plagCaseCount(t, slugA); n != 0 {
		t.Fatalf("original author got %d cases, want 0", n)
	}

	authorB, _, userB := register(t, "author", "id")
	slugB := "plag-copy-" + suffix
	chapterB := plagNovelChapter(t, authorB, slugB, body)

	// Publish was NOT blocked: chapter live, case opened for review.
	var published bool
	if err := testPool.QueryRow(context.Background(),
		`SELECT is_published FROM chapters WHERE id = $1`, chapterB).
		Scan(&published); err != nil || !published {
		t.Fatalf("copied chapter published=%v err=%v, want live", published, err)
	}
	if n := plagCaseCount(t, slugB); n != 1 {
		t.Fatalf("accused cases = %d, want 1", n)
	}
	var flags int
	if err := testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM coin_abuse_flags
		  WHERE user_id = $1 AND reason = 'plagiarism'`,
		userB["id"].(string)).Scan(&flags); err != nil || flags == 0 {
		t.Fatalf("plagiarism abuse flags = %d err=%v", flags, err)
	}

	// Admin queue + detail with evidence.
	res := do(t, "GET", "/api/v1/admin/plagiarism/cases?status=open",
		adminAccess, nil)
	if res.status != 200 || !strings.Contains(res.raw, slugB) ||
		!strings.Contains(res.raw, `"source":"auto_publish"`) {
		t.Fatalf("case list: %d %s", res.status, res.raw)
	}
	var caseID string
	for _, raw := range res.body["cases"].([]any) {
		c := raw.(map[string]any)
		if c["accused_novel_slug"] == slugB {
			caseID = c["id"].(string)
			if c["similarity"].(float64) < 0.9 {
				t.Fatalf("similarity = %v, want >0.9", c["similarity"])
			}
			if c["source_novel_slug"] != slugA {
				t.Fatalf("source slug = %v, want %s", c["source_novel_slug"], slugA)
			}
		}
	}
	if caseID == "" {
		t.Fatal("case not in list")
	}
	res = do(t, "GET", "/api/v1/admin/plagiarism/cases/"+caseID, adminAccess, nil)
	if res.status != 200 || !strings.Contains(res.raw, "overlap_excerpts") ||
		!strings.Contains(res.raw, "nonce"+suffix) {
		t.Fatalf("case detail evidence: %d %s", res.status, res.raw)
	}
	// Excerpts are capped (<= 40 words + ellipsis marker).
	detail := res.body["case"].(map[string]any)
	evidence := detail["evidence"].(map[string]any)
	excerpts := evidence["overlap_excerpts"].([]any)
	if len(excerpts) == 0 || len(excerpts) > 3 {
		t.Fatalf("excerpts = %d, want 1..3", len(excerpts))
	}
	for _, e := range excerpts {
		if words := len(strings.Fields(e.(string))); words > 41 {
			t.Fatalf("excerpt %d words, want <=41", words)
		}
	}

	// Non-staff cannot read the queue or stats.
	if res := do(t, "GET", "/api/v1/admin/plagiarism/cases", authorB, nil); res.status != 403 {
		t.Fatalf("author case list: %d, want 403", res.status)
	}
	if res := do(t, "GET", "/api/v1/admin/plagiarism/stats", authorB, nil); res.status != 403 {
		t.Fatalf("author stats: %d, want 403", res.status)
	}

	// Manual scan: same pair dedupes (no double case).
	res = do(t, "POST", "/api/v1/admin/plagiarism/scan", adminAccess,
		map[string]any{})
	if res.status != 200 {
		t.Fatalf("manual scan: %d %s", res.status, res.raw)
	}
	if n := plagCaseCount(t, slugB); n != 1 {
		t.Fatalf("after scan accused cases = %d, want 1 (dedup)", n)
	}

	// Monitoring stats: counts, trend, top flagged, last scan,
	// monitor configuration.
	res = do(t, "GET", "/api/v1/admin/plagiarism/stats?days=7", adminAccess, nil)
	if res.status != 200 {
		t.Fatalf("stats: %d %s", res.status, res.raw)
	}
	if trend := res.body["daily_trend"].([]any); len(trend) != 7 {
		t.Fatalf("daily_trend len = %d, want 7", len(trend))
	}
	if res.body["last_scan"] == nil || res.body["last_detection_at"] == nil {
		t.Fatalf("stats missing last_scan/last_detection_at: %s", res.raw)
	}
	monitor := res.body["monitor"].(map[string]any)
	if monitor["enabled"] != true ||
		monitor["interval_seconds"].(float64) != 21600 {
		t.Fatalf("monitor config = %v, want enabled 6h default", monitor)
	}
	if !strings.Contains(res.raw, slugB) {
		t.Fatalf("stats top_flagged missing %s: %s", slugB, res.raw)
	}
	if res := do(t, "GET", "/api/v1/admin/plagiarism/stats?days=0",
		adminAccess, nil); res.status != 400 {
		t.Fatalf("stats days=0: %d, want 400", res.status)
	}
}

func TestPlagiarismFalsePositiveExclusions(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	adminAccess, _ := makeStaff(t, "admin")
	suffix := fmt.Sprintf("%d", time.Now().UnixNano()%100000000)

	// Same author, two novels, identical text: no case.
	authorC, _, _ := register(t, "author", "id")
	bodyC := plagBody("sama"+suffix, 140)
	plagNovelChapter(t, authorC, "plag-self-a-"+suffix, bodyC)
	plagNovelChapter(t, authorC, "plag-self-b-"+suffix, bodyC)

	// Licensed fanfic vs its original: no case.
	authorD, _, _ := register(t, "author", "id")
	bodyD := plagBody("fanfic"+suffix, 140)
	slugD := "plag-fanfic-orig-" + suffix
	plagNovelChapter(t, authorD, slugD, bodyD)
	// Fanfic gate: original needs 20 published chapters.
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO chapters (novel_id, number, title, body,
		   is_published, published_at)
		 SELECT id, g, 'Bab ' || g, 'isi bab pendukung nomor ' || g,
		        true, now()
		   FROM novels, generate_series(2, 20) g WHERE slug = $1`,
		slugD); err != nil {
		t.Fatal(err)
	}
	authorE, _, _ := register(t, "author", "id")
	slugE := "plag-fanfic-" + suffix
	res := do(t, "POST", "/api/v1/author/novels", authorE, map[string]any{
		"title": "Fanfic " + suffix, "slug": slugE, "genre": "fantasy",
		"language": "id", "synopsis": "fanfic berlisensi",
	})
	if res.status != 201 && res.status != 200 {
		t.Fatalf("create fanfic novel: %d %s", res.status, res.raw)
	}
	if _, err := testPool.Exec(context.Background(),
		`UPDATE novels SET fanfic_of_novel_id =
		   (SELECT id FROM novels WHERE slug = $2),
		   fanfic_status = 'accepted'
		  WHERE slug = $1`, slugE, slugD); err != nil {
		t.Fatal(err)
	}
	res = do(t, "POST", "/api/v1/author/novels/"+slugE+"/chapters", authorE,
		map[string]any{"number": 1, "title": "Bab Satu", "body": bodyD,
			"is_published": true})
	if res.status != 201 && res.status != 200 {
		t.Fatalf("publish fanfic chapter: %d %s", res.status, res.raw)
	}

	// Seed/demo novel as source: no case.
	authorF, _, _ := register(t, "author", "id")
	bodyF := plagBody("seed"+suffix, 140)
	slugF := "plag-seed-" + suffix
	plagNovelChapter(t, authorF, slugF, bodyF)
	if _, err := testPool.Exec(context.Background(),
		`UPDATE novels SET is_dev_seed = true WHERE slug = $1`, slugF); err != nil {
		t.Fatal(err)
	}
	authorG, _, _ := register(t, "author", "id")
	slugG := "plag-seed-copy-" + suffix
	plagNovelChapter(t, authorG, slugG, bodyF)

	// Translation vs its source novel: no case.
	authorH, _, _ := register(t, "author", "id")
	bodyH := plagBody("terjemah"+suffix, 140)
	slugH := "plag-trans-orig-" + suffix
	plagNovelChapter(t, authorH, slugH, bodyH)
	authorI, _, _ := register(t, "author", "id")
	slugI := "plag-trans-" + suffix
	res = do(t, "POST", "/api/v1/author/novels", authorI, map[string]any{
		"title": "Terjemahan " + suffix, "slug": slugI, "genre": "fantasy",
		"language": "en", "synopsis": "translation",
	})
	if res.status != 201 && res.status != 200 {
		t.Fatalf("create translation novel: %d %s", res.status, res.raw)
	}
	if _, err := testPool.Exec(context.Background(),
		`UPDATE novels SET original_novel_id =
		   (SELECT id FROM novels WHERE slug = $2)
		  WHERE slug = $1`, slugI, slugH); err != nil {
		t.Fatal(err)
	}
	res = do(t, "POST", "/api/v1/author/novels/"+slugI+"/chapters", authorI,
		map[string]any{"number": 1, "title": "Chapter One", "body": bodyH,
			"is_published": true})
	if res.status != 201 && res.status != 200 {
		t.Fatalf("publish translation chapter: %d %s", res.status, res.raw)
	}

	// Full scan must not create cases for any excluded pair either.
	res = do(t, "POST", "/api/v1/admin/plagiarism/scan", adminAccess,
		map[string]any{})
	if res.status != 200 {
		t.Fatalf("scan: %d %s", res.status, res.raw)
	}
	for _, slug := range []string{
		"plag-self-a-" + suffix, "plag-self-b-" + suffix,
		slugD, slugE, slugF, slugG, slugH, slugI,
	} {
		if n := plagCaseCount(t, slug); n != 0 {
			t.Fatalf("excluded pair: %s has %d cases, want 0", slug, n)
		}
	}
}

func TestPlagiarismClaimConfirmRedirectDebtSweep(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	adminAccess, _ := makeStaff(t, "admin")
	suffix := fmt.Sprintf("%d", time.Now().UnixNano()%100000000)

	originalAccess, _, originalUser := register(t, "author", "id")
	originalID := originalUser["id"].(string)
	plagAccess, _, plagUser := register(t, "author", "id")
	plagID := plagUser["id"].(string)
	slug := "plag-claimed-" + suffix
	chapterID := plagNovelChapter(t, plagAccess, slug,
		plagBody("klaim"+suffix, 60))

	// Earnings: writer share 100 (redirectable), editor share 40
	// (third-party income, excluded), spent 110 -> balance 30.
	plagSeedLedger(t, plagID, 100, 100, 0, "revenue_share",
		"chapter", chapterID, `{"role":"writer","gross":143}`)
	plagSeedLedger(t, plagID, 40, 40, 0, "revenue_share",
		"chapter", chapterID, `{"role":"editor","gross":143}`)
	plagSeedLedger(t, plagID, -110, -110, 0, "unlock_spend",
		"chapter", chapterID, `{}`)
	if total, _ := plagBalance(t, plagID); total != 30 {
		t.Fatalf("plagiarist balance = %d, want 30", total)
	}

	// Claim validation: own novel, missing evidence, unknown novel.
	if res := do(t, "POST", "/api/v1/novels/"+slug+"/plagiarism-claims",
		plagAccess, map[string]any{
			"description":       "ini novel saya sendiri sebenarnya ya",
			"original_work_url": "https://example.com/karya",
		}); res.status != 400 {
		t.Fatalf("claim own novel: %d, want 400 (%s)", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/novels/"+slug+"/plagiarism-claims",
		originalAccess, map[string]any{
			"description": "novel ini menjiplak karya asli saya persis",
		}); res.status != 400 {
		t.Fatalf("claim without evidence: %d, want 400", res.status)
	}
	if res := do(t, "POST", "/api/v1/novels/tidak-ada-"+suffix+"/plagiarism-claims",
		originalAccess, map[string]any{
			"description":       "novel ini menjiplak karya asli saya persis",
			"original_work_url": "https://example.com/karya",
		}); res.status != 404 {
		t.Fatalf("claim unknown novel: %d, want 404", res.status)
	}

	res := do(t, "POST", "/api/v1/novels/"+slug+"/plagiarism-claims",
		originalAccess, map[string]any{
			"original_work_title": "Karya Asli " + suffix,
			"original_work_url":   "https://example.com/karya-" + suffix,
			"description":         "Bab-bab novel ini menyalin karya saya kata per kata.",
			"evidence_excerpt":    "kutipan asli dari karya saya",
		})
	if res.status != 201 {
		t.Fatalf("create claim: %d %s", res.status, res.raw)
	}
	caseID := res.body["case"].(map[string]any)["id"].(string)
	// Duplicate live claim dedupes.
	if res := do(t, "POST", "/api/v1/novels/"+slug+"/plagiarism-claims",
		originalAccess, map[string]any{
			"description":       "klaim kedua untuk novel yang sama persis",
			"original_work_url": "https://example.com/karya-" + suffix,
		}); res.status != 409 {
		t.Fatalf("duplicate claim: %d, want 409 (%s)", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/me/plagiarism-claims", originalAccess, nil)
	if res.status != 200 || !strings.Contains(res.raw, caseID) {
		t.Fatalf("my claims: %d %s", res.status, res.raw)
	}

	// Reviewing, then confirmed with explicit admin takedown.
	res = do(t, "POST", "/api/v1/admin/plagiarism/cases/"+caseID+"/decide",
		adminAccess, map[string]any{"decision": "reviewing",
			"reason": "memeriksa bukti klaim"})
	if res.status != 200 {
		t.Fatalf("decide reviewing: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/admin/plagiarism/cases/"+caseID+"/decide",
		adminAccess, map[string]any{"decision": "confirmed",
			"reason":         "bukti tautan dan kutipan cocok kata per kata",
			"takedown_novel": true})
	if res.status != 200 {
		t.Fatalf("decide confirmed: %d %s", res.status, res.raw)
	}
	redirect := res.body["redirect"].(map[string]any)
	if redirect["earnings_total_coins"].(float64) != 100 ||
		redirect["moved_coins"].(float64) != 30 ||
		redirect["redirect_debt_coins"].(float64) != 70 {
		t.Fatalf("redirect = %v, want total 100 moved 30 debt 70", redirect)
	}
	if total, _ := plagBalance(t, plagID); total != 0 {
		t.Fatalf("plagiarist balance after clawback = %d, want 0 (never negative)", total)
	}
	if total, paid := plagBalance(t, originalID); total != 30 || paid != 30 {
		t.Fatalf("original balance total=%d paid=%d, want 30/30 (paid bucket)", total, paid)
	}
	var isPublic bool
	var takedownAt *time.Time
	if err := testPool.QueryRow(context.Background(),
		`SELECT is_public, takedown_at FROM novels WHERE slug = $1`, slug).
		Scan(&isPublic, &takedownAt); err != nil || isPublic || takedownAt == nil {
		t.Fatalf("novel after confirm public=%v takedown=%v err=%v", isPublic, takedownAt, err)
	}
	// Terminal: cannot decide again.
	if res := do(t, "POST", "/api/v1/admin/plagiarism/cases/"+caseID+"/decide",
		adminAccess, map[string]any{"decision": "rejected",
			"reason": "berubah pikiran"}); res.status != 409 {
		t.Fatalf("re-decide confirmed: %d, want 409", res.status)
	}

	// Debt sweep from future balance: +50 free coins, sweep moves 50.
	plagSeedLedger(t, plagID, 50, 0, 50, "checkin", "", "", `{}`)
	res = do(t, "POST",
		"/api/v1/admin/plagiarism/cases/"+caseID+"/redirect-earnings",
		adminAccess, map[string]any{})
	if res.status != 200 {
		t.Fatalf("sweep: %d %s", res.status, res.raw)
	}
	redirect = res.body["redirect"].(map[string]any)
	if redirect["moved_coins"].(float64) != 50 ||
		redirect["redirect_debt_coins"].(float64) != 20 {
		t.Fatalf("sweep redirect = %v, want moved 50 debt 20", redirect)
	}
	// Composition tracing (000054): the swept 50 were free check-in
	// coins, so they land free for the original author too — free
	// coins never become paid/earned through a redirect.
	if total, paid := plagBalance(t, originalID); total != 80 || paid != 30 {
		t.Fatalf("original balance total=%d paid=%d, want 80/30", total, paid)
	}
	// Sweep with empty balance moves nothing, debt stands.
	res = do(t, "POST",
		"/api/v1/admin/plagiarism/cases/"+caseID+"/redirect-earnings",
		adminAccess, map[string]any{})
	if res.status != 200 ||
		res.body["redirect"].(map[string]any)["moved_coins"].(float64) != 0 {
		t.Fatalf("empty sweep: %d %s", res.status, res.raw)
	}
	// Audit trail for decision + sweep.
	var audits int
	if err := testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM admin_audit_log
		  WHERE target_type = 'plagiarism_case' AND target_id = $1
		    AND action IN ('plagiarism_case.confirmed',
		                   'plagiarism_case.redirect_earnings',
		                   'plagiarism_case.reviewing')`, caseID).
		Scan(&audits); err != nil || audits < 3 {
		t.Fatalf("audit rows = %d err=%v, want >=3", audits, err)
	}
}

func TestPlagiarismClaimRejected(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	adminAccess, _ := makeStaff(t, "admin")
	suffix := fmt.Sprintf("%d", time.Now().UnixNano()%100000000)
	authorAccess, _, _ := register(t, "author", "id")
	slug := "plag-rejected-" + suffix
	plagNovelChapter(t, authorAccess, slug, plagBody("tolak"+suffix, 60))
	claimantAccess, _, claimantUser := register(t, "reader", "id")

	res := do(t, "POST", "/api/v1/novels/"+slug+"/plagiarism-claims",
		claimantAccess, map[string]any{
			"description":       "saya merasa novel ini meniru karya saya",
			"original_work_url": "https://example.com/mirip-" + suffix,
		})
	if res.status != 201 {
		t.Fatalf("create claim: %d %s", res.status, res.raw)
	}
	caseID := res.body["case"].(map[string]any)["id"].(string)
	res = do(t, "POST", "/api/v1/admin/plagiarism/cases/"+caseID+"/decide",
		adminAccess, map[string]any{"decision": "rejected",
			"reason": "kemiripan hanya tema umum, teks berbeda"})
	if res.status != 200 {
		t.Fatalf("decide rejected: %d %s", res.status, res.raw)
	}
	// Rejected case: no takedown, no redirect, novel stays public,
	// no coins move.
	if res := do(t, "POST", "/api/v1/admin/plagiarism/cases/"+caseID+"/takedown",
		adminAccess, map[string]any{"reason": "tetap turunkan saja"}); res.status != 409 {
		t.Fatalf("takedown rejected case: %d, want 409", res.status)
	}
	if res := do(t, "POST",
		"/api/v1/admin/plagiarism/cases/"+caseID+"/redirect-earnings",
		adminAccess, map[string]any{}); res.status != 409 {
		t.Fatalf("redirect rejected case: %d, want 409", res.status)
	}
	var isPublic bool
	if err := testPool.QueryRow(context.Background(),
		`SELECT is_public FROM novels WHERE slug = $1`, slug).
		Scan(&isPublic); err != nil || !isPublic {
		t.Fatalf("novel public=%v err=%v, want still public", isPublic, err)
	}
	if total, _ := plagBalance(t, claimantUser["id"].(string)); total != 0 {
		t.Fatalf("claimant balance = %d, want 0", total)
	}
	// Confirm without reason is refused (fresh claim, same novel).
	res = do(t, "POST", "/api/v1/novels/"+slug+"/plagiarism-claims",
		claimantAccess, map[string]any{
			"description":       "klaim baru dengan bukti tambahan lengkap",
			"original_work_url": "https://example.com/mirip2-" + suffix,
		})
	if res.status != 201 {
		t.Fatalf("re-claim after rejection: %d %s", res.status, res.raw)
	}
	caseID2 := res.body["case"].(map[string]any)["id"].(string)
	if res := do(t, "POST", "/api/v1/admin/plagiarism/cases/"+caseID2+"/decide",
		adminAccess, map[string]any{"decision": "confirmed"}); res.status != 400 {
		t.Fatalf("confirm without reason: %d, want 400", res.status)
	}
	// Confirm WITHOUT explicit takedown: novel stays public —
	// takedown is never automatic.
	res = do(t, "POST", "/api/v1/admin/plagiarism/cases/"+caseID2+"/decide",
		adminAccess, map[string]any{"decision": "confirmed",
			"reason": "terbukti menjiplak, penulis asli setuju novel tetap tayang"})
	if res.status != 200 {
		t.Fatalf("confirm without takedown: %d %s", res.status, res.raw)
	}
	if err := testPool.QueryRow(context.Background(),
		`SELECT is_public FROM novels WHERE slug = $1`, slug).
		Scan(&isPublic); err != nil || !isPublic {
		t.Fatalf("novel public=%v err=%v, want public (no auto-takedown)", isPublic, err)
	}
}
