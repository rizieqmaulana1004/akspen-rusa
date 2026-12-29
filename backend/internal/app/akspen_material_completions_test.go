package app_test

// Integrasi selesai dibaca materi: completed_by_me + ringkasan
// GET /akspen-materials/completions diturunkan dari Tes
// Pemahaman yang pernah diluluskan (akspen_quiz_attempts),
// bukan tombol/tabel manual. Gagal tes tidak menghitung,
// lulus lalu gagal lagi tidak mencabut, materi tanpa tes dan
// tamu selalu false, materi terjadwal ulang keluar dari
// completed+total. Total dihitung dari baseline karena DB tes
// bersama memuat materi dari tes lain/seed.

import (
	"fmt"
	"strings"
	"testing"
	"time"
)

func TestAkspenMaterialCompletionFlow(t *testing.T) {
	setup(t)
	adminToken, _, admin := register(t, "reader", "id")
	makeAdmin(t, admin["id"].(string))
	readerToken, _, _ := register(t, "reader", "id")
	otherToken, _, _ := register(t, "reader", "id")
	suffix := fmt.Sprintf("%d", time.Now().UnixNano()%100000000)

	summary := func(token string) (int, int) {
		res := do(t, "GET", "/api/v1/akspen-materials/completions", token, nil)
		if res.status != 200 {
			t.Fatalf("completions summary: %d %s", res.status, res.raw)
		}
		completed, okC := res.body["completed"].(float64)
		total, okT := res.body["total"].(float64)
		if !okC || !okT {
			t.Fatalf("completions summary shape: %s", res.raw)
		}
		return int(completed), int(total)
	}
	// Member baru belum lulus tes apa pun; total awal jadi
	// baseline (materi seed/tes lain ikut terhitung).
	if completed, _ := summary(readerToken); completed != 0 {
		t.Fatalf("fresh reader completed = %d, want 0", completed)
	}
	_, baseTotal := summary(readerToken)

	create := func(title string) (string, string) {
		res := do(t, "POST", "/api/v1/admin/akspen-materials", adminToken,
			map[string]any{
				"title": title, "theme": "Tes Selesai Dibaca",
				"body": "Isi materi tes selesai dibaca.",
			})
		if res.status != 201 {
			t.Fatalf("create material %s: %d %s", title, res.status, res.raw)
		}
		material, _ := res.body["material"].(map[string]any)
		return material["id"].(string), material["slug"].(string)
	}
	// Satu soal, jawaban benar "Dua" (submit per teks opsi via
	// submitQuizByText, urutan opsi diacak per sesi).
	putQuiz := func(materialID string) {
		res := do(t, "PUT", "/api/v1/admin/akspen-materials/"+materialID+"/quiz",
			adminToken, map[string]any{
				"pass_score": 50,
				"questions": []map[string]any{{
					"question":      "Satu tambah satu?",
					"options":       []string{"Satu", "Dua"},
					"correct_index": 1,
				}},
			})
		if res.status != 200 {
			t.Fatalf("put quiz %s: %d %s", materialID, res.status, res.raw)
		}
	}
	idA, slugA := create("Materi Selesai A " + suffix)
	putQuiz(idA)
	idB, slugB := create("Materi Selesai B " + suffix)
	putQuiz(idB)
	_, slugC := create("Materi Selesai C " + suffix) // tanpa tes

	if completed, total := summary(readerToken); completed != 0 || total != baseTotal+3 {
		t.Fatalf("summary after create: completed=%d total=%d, want 0/%d",
			completed, total, baseTotal+3)
	}

	// Tamu tidak bisa lihat ringkasan; tidak ada endpoint
	// tombol manual complete.
	if res := do(t, "GET", "/api/v1/akspen-materials/completions", "", nil); res.status != 401 {
		t.Fatalf("guest completions summary: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/akspen-materials/"+slugA+"/complete", readerToken, nil); res.status != 404 {
		t.Fatalf("manual complete endpoint must not exist: %d %s", res.status, res.raw)
	}

	// Belum lulus / tanpa tes / tamu: completed_by_me false.
	for _, tc := range []struct{ slug, token string }{
		{slugA, readerToken}, {slugC, readerToken}, {slugA, ""},
	} {
		res := do(t, "GET", "/api/v1/akspen-materials/"+tc.slug, tc.token, nil)
		if res.status != 200 || !strings.Contains(res.raw, `"completed_by_me":false`) {
			t.Fatalf("detail %s completed_by_me: %d %s", tc.slug, res.status, res.raw)
		}
	}

	// Gagal Tes Pemahaman B: tidak terhitung selesai.
	res := submitQuizByText(t, readerToken, slugB, []string{"Dua"}, false)
	if res.status != 200 || res.body["passed"] != false {
		t.Fatalf("fail quiz B: %d %s", res.status, res.raw)
	}
	if completed, _ := summary(readerToken); completed != 0 {
		t.Fatalf("completed after failed quiz = %d, want 0", completed)
	}
	res = do(t, "GET", "/api/v1/akspen-materials/"+slugB, readerToken, nil)
	if !strings.Contains(res.raw, `"completed_by_me":false`) {
		t.Fatalf("detail B after fail: %s", res.raw)
	}

	// Lulus Tes Pemahaman A: terhitung satu, detail+daftar true
	// untuk reader, false untuk member lain.
	res = submitQuizByText(t, readerToken, slugA, []string{"Dua"}, true)
	if res.status != 200 || res.body["passed"] != true {
		t.Fatalf("pass quiz A: %d %s", res.status, res.raw)
	}
	if completed, total := summary(readerToken); completed != 1 || total != baseTotal+3 {
		t.Fatalf("summary after pass: completed=%d total=%d, want 1/%d",
			completed, total, baseTotal+3)
	}
	if completed, _ := summary(otherToken); completed != 0 {
		t.Fatalf("other completed = %d, want 0", completed)
	}
	res = do(t, "GET", "/api/v1/akspen-materials/"+slugA, readerToken, nil)
	if res.status != 200 || !strings.Contains(res.raw, `"completed_by_me":true`) {
		t.Fatalf("detail A completed_by_me: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/akspen-materials/"+slugA, otherToken, nil)
	if !strings.Contains(res.raw, `"completed_by_me":false`) {
		t.Fatalf("detail A other completed_by_me: %s", res.raw)
	}
	res = do(t, "GET", "/api/v1/akspen-materials?q=Selesai+A+"+suffix, readerToken, nil)
	if res.status != 200 || !strings.Contains(res.raw, slugA) ||
		!strings.Contains(res.raw, `"completed_by_me":true`) {
		t.Fatalf("list completed_by_me: %d %s", res.status, res.raw)
	}

	// Attempt berikutnya gagal: pernah lulus tidak dicabut,
	// tetap terhitung satu (bukan dua, bukan nol).
	res = submitQuizByText(t, readerToken, slugA, []string{"Dua"}, false)
	if res.status != 200 || res.body["passed"] != false {
		t.Fatalf("retake fail quiz A: %d %s", res.status, res.raw)
	}
	if completed, _ := summary(readerToken); completed != 1 {
		t.Fatalf("completed after pass-then-fail = %d, want 1", completed)
	}

	// Admin menjadwalkan ulang A ke masa depan: A keluar dari
	// completed+total (hasil lulusnya tetap tersimpan).
	future := time.Now().Add(48 * time.Hour).UTC().Format(time.RFC3339)
	res = do(t, "PATCH", "/api/v1/admin/akspen-materials/"+idA, adminToken,
		map[string]any{"scheduled_at": future})
	if res.status != 200 {
		t.Fatalf("reschedule A: %d %s", res.status, res.raw)
	}
	if completed, total := summary(readerToken); completed != 0 || total != baseTotal+2 {
		t.Fatalf("summary after reschedule: completed=%d total=%d, want 0/%d",
			completed, total, baseTotal+2)
	}

	// Lulus B lalu admin menghapus B: completed+total turun.
	res = submitQuizByText(t, readerToken, slugB, []string{"Dua"}, true)
	if res.status != 200 || res.body["passed"] != true {
		t.Fatalf("pass quiz B: %d %s", res.status, res.raw)
	}
	if completed, total := summary(readerToken); completed != 1 || total != baseTotal+2 {
		t.Fatalf("summary after pass B: completed=%d total=%d, want 1/%d",
			completed, total, baseTotal+2)
	}
	res = do(t, "DELETE", "/api/v1/admin/akspen-materials/"+idB, adminToken, nil)
	if res.status != 200 {
		t.Fatalf("delete material B: %d %s", res.status, res.raw)
	}
	if completed, total := summary(readerToken); completed != 0 || total != baseTotal+1 {
		t.Fatalf("summary after delete: completed=%d total=%d, want 0/%d",
			completed, total, baseTotal+1)
	}
}
