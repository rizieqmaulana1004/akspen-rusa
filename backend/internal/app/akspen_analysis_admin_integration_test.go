package app_test

// Integrasi Analisis Admin (000120): mode ai = riwayat selesai
// tanpa antrean, mode admin/both = antrean menunggu (maks 3),
// privasi member lain, izin granular analysis_manage, draf
// admin tersembunyi sampai publish, ditolak + notifikasi,
// penilaian ulang parent_id, dan audit log. Butuh
// TEST_DATABASE_URL (setup).

import (
	"context"
	"strings"
	"testing"
)

func analysisText(seed string) string {
	return strings.Repeat(seed+" ", 20)
}

func analysisRequestOf(t *testing.T, res response) map[string]any {
	t.Helper()
	req, _ := res.body["request"].(map[string]any)
	if req == nil {
		t.Fatalf("request field: %d %s", res.status, res.raw)
	}
	return req
}

func analysisListHas(t *testing.T, res response, id string) bool {
	t.Helper()
	if res.status != 200 {
		t.Fatalf("list analysis: %d %s", res.status, res.raw)
	}
	raw, _ := res.body["requests"].([]any)
	for _, item := range raw {
		if item.(map[string]any)["id"] == id {
			return true
		}
	}
	return false
}

func TestAkspenAnalysisAdminFlow(t *testing.T) {
	setup(t)
	ctx := context.Background()
	memberToken, _, member := register(t, "reader", "id")
	memberID, _ := member["id"].(string)
	otherToken, _, _ := register(t, "reader", "id")
	superToken, superID := makeStaff(t, "super_admin")
	utamaToken, _ := makeStaff(t, "admin")
	// Admin biasa: set kustom kosong vs berizin analysis_manage.
	biasaToken, biasaID := makeStaff(t, "admin")
	berizinToken, berizinID := makeStaff(t, "admin")
	for userID, perms := range map[string][]string{
		biasaID:   {"custom_set"},
		berizinID: {"custom_set", "analysis_manage"},
	} {
		for _, perm := range perms {
			if _, err := testPool.Exec(ctx,
				`INSERT INTO admin_permissions
				   (user_id, permission, granted_by)
				 VALUES ($1,$2,$3)`, userID, perm, superID); err != nil {
				t.Fatalf("grant %s: %v", perm, err)
			}
		}
	}

	// Tamu tidak bisa mengajukan.
	if res := do(t, "POST", "/api/v1/akspen-analysis-requests", "",
		map[string]any{"kind": "bab", "mode": "ai",
			"text": analysisText("pembuka"), "ai_result": "Skor: 1/100"},
	); res.status != 401 {
		t.Fatalf("guest create: %d %s", res.status, res.raw)
	}
	// Validasi dasar.
	for name, body := range map[string]map[string]any{
		"kind": {"kind": "puisi", "mode": "admin",
			"text": analysisText("isi")},
		"admin+ai_result": {"kind": "bab", "mode": "admin",
			"text": analysisText("isi"), "ai_result": "Skor: 1/100"},
		"text pendek": {"kind": "bab", "mode": "admin",
			"text": "pendek"},
	} {
		if res := do(t, "POST", "/api/v1/akspen-analysis-requests",
			memberToken, body); res.status != 400 {
			t.Fatalf("invalid %s: %d %s", name, res.status, res.raw)
		}
	}

	// Mode ai saja: riwayat selesai, tidak masuk antrean admin.
	res := do(t, "POST", "/api/v1/akspen-analysis-requests", memberToken,
		map[string]any{"kind": "dialog", "mode": "ai",
			"title": "Dialog AI saja", "text": analysisText("dialog"),
			"ai_result": "Skor: 80/100"})
	if res.status != 201 {
		t.Fatalf("create ai: %d %s", res.status, res.raw)
	}
	aiReq := analysisRequestOf(t, res)
	aiID, _ := aiReq["id"].(string)
	if aiReq["status"] != "selesai" || aiReq["mode"] != "ai" {
		t.Fatalf("ai request shape: %v", aiReq)
	}
	if analysisListHas(t, do(t, "GET",
		"/api/v1/admin/akspen-analysis-requests?status=menunggu",
		superToken, nil), aiID) {
		t.Fatal("mode ai must not enter admin queue")
	}
	// Admin tidak menilai riwayat AI saja.
	if res := do(t, "PATCH",
		"/api/v1/admin/akspen-analysis-requests/"+aiID, superToken,
		map[string]any{"publish": true, "strengths": "kuat"},
	); res.status != 409 {
		t.Fatalf("patch ai mode: %d %s", res.status, res.raw)
	}

	// Mode both: masuk antrean menunggu.
	res = do(t, "POST", "/api/v1/akspen-analysis-requests", memberToken,
		map[string]any{"kind": "bab", "mode": "both",
			"title": "Bab antre", "work_title": "Karya Tes",
			"chapter_title": "Bab 1", "text": analysisText("bab"),
			"note": "Fokus hook.", "ai_result": "Skor: 70/100"})
	if res.status != 201 {
		t.Fatalf("create both: %d %s", res.status, res.raw)
	}
	req := analysisRequestOf(t, res)
	reqID, _ := req["id"].(string)
	if req["status"] != "menunggu" {
		t.Fatalf("both status: %v", req)
	}
	// Privasi: member lain 404 dan tidak melihat di daftarnya.
	if res := do(t, "GET", "/api/v1/akspen-analysis-requests/"+reqID,
		otherToken, nil); res.status != 404 {
		t.Fatalf("other member get: %d %s", res.status, res.raw)
	}
	if analysisListHas(t, do(t, "GET",
		"/api/v1/akspen-analysis-requests", otherToken, nil), reqID) {
		t.Fatal("other member list leaked request")
	}
	// Admin biasa tanpa izin: antrean 403, rute member 404.
	if res := do(t, "GET", "/api/v1/admin/akspen-analysis-requests",
		biasaToken, nil); res.status != 403 {
		t.Fatalf("admin biasa list: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/akspen-analysis-requests/"+reqID,
		biasaToken, nil); res.status != 404 {
		t.Fatalf("admin biasa member-route get: %d %s",
			res.status, res.raw)
	}
	// Admin Utama + Admin biasa berizin boleh.
	if !analysisListHas(t, do(t, "GET",
		"/api/v1/admin/akspen-analysis-requests", utamaToken, nil),
		reqID) {
		t.Fatal("admin utama queue missing request")
	}
	if res := do(t, "GET",
		"/api/v1/admin/akspen-analysis-requests/"+reqID,
		berizinToken, nil); res.status != 200 ||
		analysisRequestOf(t, res)["text"] == "" {
		t.Fatalf("berizin detail: %d %s", res.status, res.raw)
	}

	// Anti-spam: total 3 menunggu, keempat ditolak; mode ai
	// tetap boleh (bukan antrean).
	for i := 0; i < 2; i++ {
		if res := do(t, "POST", "/api/v1/akspen-analysis-requests",
			memberToken, map[string]any{"kind": "narasi",
				"mode": "admin", "text": analysisText("narasi")},
		); res.status != 201 {
			t.Fatalf("queue filler %d: %d %s", i, res.status, res.raw)
		}
	}
	if res := do(t, "POST", "/api/v1/akspen-analysis-requests",
		memberToken, map[string]any{"kind": "narasi", "mode": "admin",
			"text": analysisText("narasi")},
	); res.status != 409 || res.body["error"] != "analysis_queue_full" {
		t.Fatalf("queue full: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/akspen-analysis-requests",
		memberToken, map[string]any{"kind": "narasi", "mode": "ai",
			"text": analysisText("narasi"), "ai_result": "Skor: 60/100"},
	); res.status != 201 {
		t.Fatalf("ai while queue full: %d %s", res.status, res.raw)
	}

	// Draf admin: tersimpan, member belum melihat hasilnya.
	res = do(t, "PATCH", "/api/v1/admin/akspen-analysis-requests/"+reqID,
		berizinToken, map[string]any{
			"status": "dinilai", "publish": false,
			"rubric": []map[string]any{
				{"aspect": "Struktur", "score": 8, "max": 10},
				{"aspect": "Ritme", "score": 7, "max": 10}},
			"strengths": "Hook kuat.", "problems": "Ritme lambat.",
			"suggestions": "Potong paragraf dua.",
			"section_comments": []map[string]any{
				{"quote": "bab bab", "comment": "Bukti hook."}},
		})
	if res.status != 200 ||
		analysisRequestOf(t, res)["status"] != "dinilai" {
		t.Fatalf("draft patch: %d %s", res.status, res.raw)
	}
	memberView := analysisRequestOf(t, do(t, "GET",
		"/api/v1/akspen-analysis-requests/"+reqID, memberToken, nil))
	if memberView["status"] != "dinilai" ||
		memberView["strengths"] != "" ||
		memberView["total_score"] != nil ||
		len(memberView["rubric"].([]any)) != 0 {
		t.Fatalf("draft leaked to member: %v", memberView)
	}
	// Selesai tanpa publish ditolak selama belum terbit.
	if res := do(t, "PATCH",
		"/api/v1/admin/akspen-analysis-requests/"+reqID, berizinToken,
		map[string]any{"status": "selesai", "publish": false},
	); res.status != 400 {
		t.Fatalf("selesai without publish: %d %s", res.status, res.raw)
	}
	// Publish: selesai, hasil terlihat, notifikasi + audit.
	res = do(t, "PATCH", "/api/v1/admin/akspen-analysis-requests/"+reqID,
		berizinToken, map[string]any{"publish": true})
	if res.status != 200 ||
		analysisRequestOf(t, res)["status"] != "selesai" {
		t.Fatalf("publish: %d %s", res.status, res.raw)
	}
	memberView = analysisRequestOf(t, do(t, "GET",
		"/api/v1/akspen-analysis-requests/"+reqID, memberToken, nil))
	if memberView["strengths"] != "Hook kuat." ||
		memberView["total_score"] != float64(15) ||
		memberView["max_score"] != float64(20) ||
		memberView["admin_published"] != true {
		t.Fatalf("published view: %v", memberView)
	}
	var notif, audit int
	if err := testPool.QueryRow(ctx,
		`SELECT COUNT(*) FROM notifications
		  WHERE user_id = $1 AND kind = 'analysis_reviewed'`,
		memberID).Scan(&notif); err != nil || notif != 1 {
		t.Fatalf("reviewed notification = %d, err %v", notif, err)
	}
	if err := testPool.QueryRow(ctx,
		`SELECT COUNT(*) FROM admin_audit_log
		  WHERE target_id = $1
		    AND action = 'akspen_analysis.publish'`,
		reqID).Scan(&audit); err != nil || audit != 1 {
		t.Fatalf("publish audit = %d, err %v", audit, err)
	}

	// Penilaian ulang: baris baru parent_id, teks revisi,
	// ai_result lama tidak ikut.
	res = do(t, "POST",
		"/api/v1/akspen-analysis-requests/"+reqID+"/reassess",
		memberToken, map[string]any{"mode": "admin",
			"text": analysisText("revisi")})
	if res.status != 201 {
		t.Fatalf("reassess: %d %s", res.status, res.raw)
	}
	child := analysisRequestOf(t, res)
	childID, _ := child["id"].(string)
	if child["parent_id"] != reqID || child["status"] != "menunggu" ||
		child["ai_result"] != "" || child["title"] != "Bab antre" {
		t.Fatalf("reassess shape: %v", child)
	}
	// Induk yang masih menunggu tidak bisa dinilai ulang.
	if res := do(t, "POST",
		"/api/v1/akspen-analysis-requests/"+childID+"/reassess",
		memberToken, map[string]any{}); res.status != 409 {
		t.Fatalf("reassess pending: %d %s", res.status, res.raw)
	}
	// Member lain tidak bisa menilai ulang punya orang.
	if res := do(t, "POST",
		"/api/v1/akspen-analysis-requests/"+reqID+"/reassess",
		otherToken, map[string]any{}); res.status != 404 {
		t.Fatalf("reassess other: %d %s", res.status, res.raw)
	}

	// Ditolak: alasan terlihat member + notifikasi.
	res = do(t, "PATCH",
		"/api/v1/admin/akspen-analysis-requests/"+childID, utamaToken,
		map[string]any{"status": "ditolak",
			"problems": "Teks belum berupa bab utuh."})
	if res.status != 200 ||
		analysisRequestOf(t, res)["status"] != "ditolak" {
		t.Fatalf("reject: %d %s", res.status, res.raw)
	}
	memberView = analysisRequestOf(t, do(t, "GET",
		"/api/v1/akspen-analysis-requests/"+childID, memberToken, nil))
	if memberView["status"] != "ditolak" ||
		memberView["problems"] != "Teks belum berupa bab utuh." {
		t.Fatalf("rejected view: %v", memberView)
	}
	if err := testPool.QueryRow(ctx,
		`SELECT COUNT(*) FROM notifications
		  WHERE user_id = $1 AND kind = 'analysis_rejected'`,
		memberID).Scan(&notif); err != nil || notif != 1 {
		t.Fatalf("rejected notification = %d, err %v", notif, err)
	}
	// Daftar milik sendiri memuat induk + anak, tanpa text.
	own := do(t, "GET", "/api/v1/akspen-analysis-requests?status=all",
		memberToken, nil)
	if !analysisListHas(t, own, reqID) ||
		!analysisListHas(t, own, childID) ||
		strings.Contains(own.raw, `"text":`) {
		t.Fatalf("own list: %s", own.raw)
	}
}
