package app_test

// P0 Studio root-cause regressions (2026-12-13 audit): new-chapter
// autosave, Struktur Konflik creation, empty editor/translator
// data, export, find & replace incl. the open page, license error
// shape, and one canonical earnings definition everywhere.

import (
	"strings"
	"testing"
)

func TestP0NewChapterDraftAutosaveAndPublish(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, _ := register(t, "author", "id")
	slug := makeStudioNovel(t, authorToken)
	base := "/api/v1/author/novels/" + slug + "/chapters"

	// Brand-new chapter autosave: empty title/body, no number,
	// price 0 — must create a draft, server assigns the number.
	res := do(t, "POST", base, authorToken, map[string]any{
		"title": "", "body": "", "is_locked": false,
		"is_published": false, "unlock_cost_coins": 0,
	})
	chapter, _ := res.body["chapter"].(map[string]any)
	if res.status != 201 || chapter["number"] != float64(4) ||
		chapter["is_published"] != false {
		t.Fatalf("empty draft create: %d %s", res.status, res.raw)
	}
	path := base + "/4"

	// Autosave through empty states must not fail.
	res = do(t, "PATCH", path, authorToken, map[string]any{
		"title": "", "body": "", "is_published": false,
		"unlock_cost_coins": 0,
	})
	if res.status != 200 {
		t.Fatalf("empty autosave patch: %d %s", res.status, res.raw)
	}
	// Publishing empty fails with a specific, showable code.
	res = do(t, "PATCH", path, authorToken, map[string]any{
		"is_published": true,
	})
	if res.status != 400 || res.body["error"] != "title_required" ||
		res.body["message"] == nil || res.body["message"] == "" {
		t.Fatalf("publish empty: %d %s", res.status, res.raw)
	}
	res = do(t, "PATCH", path, authorToken, map[string]any{
		"title": "Bab Empat", "is_published": true,
	})
	if res.status != 400 || res.body["error"] != "body_required" {
		t.Fatalf("publish no body: %d %s", res.status, res.raw)
	}
	// Real content publishes fine.
	res = do(t, "PATCH", path, authorToken, map[string]any{
		"title": "Bab Empat", "body": "isi bab empat yang nyata",
		"is_published": true,
	})
	chapter, _ = res.body["chapter"].(map[string]any)
	if res.status != 200 || chapter["is_published"] != true {
		t.Fatalf("publish with content: %d %s", res.status, res.raw)
	}
	// Create-born-published still validates.
	res = do(t, "POST", base, authorToken, map[string]any{
		"number": 9, "title": "", "body": "isi", "is_published": true,
	})
	if res.status != 400 || res.body["error"] != "title_required" {
		t.Fatalf("born published empty title: %d %s", res.status, res.raw)
	}
}

func TestP0StructureDocumentStarterGraph(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, _ := register(t, "author", "id")
	slug := makeStudioNovel(t, authorToken)
	base := "/api/v1/author/novels/" + slug + "/documents"

	// Exact starter-graph payload the editor sends.
	starter := `{"format":"structure-v1","graph":{"nodes":[` +
		`{"id":"n1","type":"conflict","title":"Konflik utama","note":"","x":40,"y":160},` +
		`{"id":"n2","type":"clue","title":"Petunjuk","note":"","x":320,"y":160}],` +
		`"edges":[{"id":"e1","from":"n1","to":"n2","label":"leads"}]}}`
	res := do(t, "POST", base, authorToken, map[string]any{
		"kind": "structure", "title": "Struktur Konflik", "body": starter,
	})
	doc, _ := res.body["document"].(map[string]any)
	if res.status != 201 || doc["body"] != starter {
		t.Fatalf("starter graph create: %d %s", res.status, res.raw)
	}
	// Body as a raw JSON object (not stringified) also works.
	res = do(t, "POST", base, authorToken, map[string]any{
		"kind": "structure",
		"body": map[string]any{
			"format": "structure-v1",
			"graph":  map[string]any{"nodes": []any{}, "edges": []any{}},
		},
	})
	if res.status != 201 {
		t.Fatalf("object body create: %d %s", res.status, res.raw)
	}
}

func TestP0EmptyEditorTranslatorData(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	token, _, _ := register(t, "reader", "id")

	// Role-scoped API is gated (audit 2026-12-24): a reader gets
	// 403 role_not_active, not a 200-empty dashboard pretending
	// the editor/translator role exists. Universal own-data
	// (contracts, own novels, profile) stays 200-empty below.
	res := do(t, "GET", "/api/v1/author/editor-dashboard", token, nil)
	if res.status != 403 || res.body["error"] != "role_not_active" {
		t.Fatalf("reader dashboard: %d %s", res.status, res.raw)
	}
	for _, path := range []string{
		"/api/v1/me/editor/queue", "/api/v1/me/translator/stats",
		"/api/v1/me/illustrator/stats", "/api/v1/me/voice/stats",
		"/api/v1/author/stats", "/api/v1/author/analytics?days=7",
	} {
		if res := do(t, "GET", path, token, nil); res.status != 403 ||
			res.body["error"] != "role_not_active" {
			t.Fatalf("reader %s: %d %s", path, res.status, res.raw)
		}
	}
	res = do(t, "GET", "/api/v1/me/contracts", token, nil)
	if res.status != 200 || len(itemsOf(t, res, "contracts")) != 0 {
		t.Fatalf("empty contracts: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/me/cover-contracts", token, nil)
	if res.status != 200 || len(itemsOf(t, res, "contracts")) != 0 {
		t.Fatalf("empty cover contracts: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/author/novels", token, nil)
	if res.status != 200 || len(itemsOf(t, res, "novels")) != 0 {
		t.Fatalf("empty author novels: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/me/illustrator-profile", token, nil)
	if res.status != 200 || res.body["profile"] != nil {
		t.Fatalf("empty illustrator profile: %d %s", res.status, res.raw)
	}
}

func TestP0ExportAndFindReplaceCurrentDoc(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, _ := register(t, "author", "id")
	slug := makeStudioNovel(t, authorToken)

	for _, format := range []string{"txt", "md", "markdown", ".txt"} {
		res := do(t, "GET",
			"/api/v1/author/novels/"+slug+"/export?format="+format,
			authorToken, nil)
		if res.status != 200 || !strings.Contains(res.raw, "Bab Satu") ||
			res.headers.Get("Content-Disposition") == "" {
			t.Fatalf("export %s: %d %s", format, res.status, res.raw)
		}
	}
	res := do(t, "GET", "/api/v1/author/novels/"+slug+"/export?format=docx",
		authorToken, nil)
	if res.status != 400 || res.body["error"] != "invalid_format" {
		t.Fatalf("export docx: %d %s", res.status, res.raw)
	}

	// Find & replace includes the open, unsaved chapter text.
	res = do(t, "POST", "/api/v1/author/novels/"+slug+"/find-replace",
		authorToken, map[string]any{
			"find": "rahasia", "replace": "terbuka", "dry_run": true,
			"current_chapter_number": 2,
			"current_title":          "Bab Dua Draft",
			"current_body":           "isi draft rahasia sekali rahasia",
		})
	if res.status != 200 || res.body["current_matches"] != float64(2) ||
		!strings.Contains(res.body["current_body_replaced"].(string), "terbuka sekali terbuka") {
		t.Fatalf("find-replace current dry: %d %s", res.status, res.raw)
	}
	// Brand-new open chapter: counted, returned, not created.
	res = do(t, "POST", "/api/v1/author/novels/"+slug+"/find-replace",
		authorToken, map[string]any{
			"find": "baru", "replace": "anyar", "dry_run": false,
			"current_chapter_number": 7,
			"current_body":           "bab baru yang baru",
		})
	if res.status != 200 || res.body["current_is_new"] != true ||
		res.body["current_matches"] != float64(2) {
		t.Fatalf("find-replace current new: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/author/novels/"+slug+"/chapters/7",
		authorToken, nil)
	if res.status != 404 {
		t.Fatalf("sweep must not create chapter 7: %d %s", res.status, res.raw)
	}
}

func TestP0LicenseErrorShapeAndEarningsConsistency(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	slug := makeStudioNovel(t, authorToken)
	licPath := "/api/v1/author/novels/" + slug + "/fanfic-license"

	// Enabling before 20 published chapters: graceful, with numbers.
	// Share at the fanfic cap (20, Rizieq 2026-12-24) so the
	// eligibility error, not the share cap, is what fires.
	res := do(t, "PUT", licPath, authorToken, map[string]any{
		"enabled": true, "author_share_percent": 20, "terms": "",
	})
	if res.status != 403 || res.body["error"] != "fanfic_not_eligible" ||
		res.body["min_chapters"] != float64(20) ||
		res.body["published_chapters"] == nil ||
		res.body["message"] == nil {
		t.Fatalf("license not eligible: %d %s", res.status, res.raw)
	}
	// Saving split while disabled works; omitting the percent keeps it.
	res = do(t, "PUT", licPath, authorToken, map[string]any{
		"enabled": false, "author_share_percent": 15, "terms": "syarat",
	})
	lic, _ := res.body["license"].(map[string]any)
	if res.status != 200 || lic["author_share_percent"] != float64(15) {
		t.Fatalf("license save: %d %s", res.status, res.raw)
	}
	res = do(t, "PUT", licPath, authorToken, map[string]any{
		"enabled": false, "terms": "syarat baru",
	})
	lic, _ = res.body["license"].(map[string]any)
	if res.status != 200 || lic["author_share_percent"] != float64(15) {
		t.Fatalf("license keep split: %d %s", res.status, res.raw)
	}
	res = do(t, "PUT", licPath, authorToken, map[string]any{
		"enabled": false, "author_share_percent": 95,
	})
	if res.status != 400 || res.body["error"] != "invalid_license_share" {
		t.Fatalf("license bad share: %d %s", res.status, res.raw)
	}

	// One earnings number across breakdown / my-earnings / stats.
	authorID, _ := author["id"].(string)
	seedLedger(t, authorID, 40, "revenue_share", "chapter", chapterIDOf(t, slug, 3))
	seedLedger(t, authorID, 25, "escrow_release", "contract", "")
	seedLedger(t, authorID, 99, "escrow_refund", "contract", "")
	seedLedger(t, authorID, 10, "checkin", "", "")

	bd := do(t, "GET", "/api/v1/me/earnings/breakdown", authorToken, nil)
	breakdown, _ := bd.body["breakdown"].(map[string]any)
	me := do(t, "GET", "/api/v1/me/earnings", authorToken, nil)
	earnings, _ := me.body["earnings"].(map[string]any)
	st := do(t, "GET", "/api/v1/author/stats", authorToken, nil)
	stats, _ := st.body["stats"].(map[string]any)
	if breakdown["total_earned"] != float64(65) ||
		earnings["total_earned"] != float64(65) ||
		stats["earnings_coins"] != float64(65) {
		t.Fatalf("earnings mismatch: breakdown=%v me=%v stats=%v",
			breakdown["total_earned"], earnings["total_earned"],
			stats["earnings_coins"])
	}
	if stats["total_novels"] != float64(1) ||
		stats["total_chapters"] != float64(3) ||
		stats["published_chapters"] != float64(2) ||
		stats["draft_chapters"] != float64(1) {
		t.Fatalf("stats counters: %s", st.raw)
	}

	// Health publik miskin detail: tanpa versi/jumlah migrasi.
	res = do(t, "GET", "/health", "", nil)
	if res.status != 200 || res.body["status"] != "ok" ||
		res.body["database"] != "ok" ||
		res.body["latest_migration"] != nil ||
		res.body["migrations_applied"] != nil {
		t.Fatalf("health: %d %s", res.status, res.raw)
	}
}
