package app_test

// Integrasi bookmark materi (000129): simpan/lepas idempoten,
// daftar saya terbaru dulu, tamu 401, materi terjadwal belum due
// 404 dan tidak tampil di daftar, bookmarked_by_me di
// detail+daftar publik, lepas tetap boleh sesudah materi
// dijadwalkan ulang, hapus materi ikut menghapus bookmark.

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"
)

func TestAkspenMaterialBookmarkFlow(t *testing.T) {
	setup(t)
	adminToken, _, admin := register(t, "reader", "id")
	makeAdmin(t, admin["id"].(string))
	readerToken, _, _ := register(t, "reader", "id")
	otherToken, _, _ := register(t, "reader", "id")
	suffix := fmt.Sprintf("%d", time.Now().UnixNano()%100000000)

	create := func(title string, extra map[string]any) (string, string) {
		body := map[string]any{
			"title": title, "theme": "Tes Bookmark",
			"body": "Isi materi tes bookmark.",
		}
		for k, v := range extra {
			body[k] = v
		}
		res := do(t, "POST", "/api/v1/admin/akspen-materials", adminToken, body)
		if res.status != 201 {
			t.Fatalf("create material %s: %d %s", title, res.status, res.raw)
		}
		material, _ := res.body["material"].(map[string]any)
		return material["id"].(string), material["slug"].(string)
	}
	_, slugA := create("Materi Bookmark A "+suffix, nil)
	idB, slugB := create("Materi Bookmark B "+suffix, nil)
	future := time.Now().Add(48 * time.Hour).UTC().Format(time.RFC3339)
	_, slugFuture := create("Materi Bookmark Nanti "+suffix,
		map[string]any{"scheduled_at": future})

	// Tamu tidak bisa simpan/lihat daftar.
	if res := do(t, "POST", "/api/v1/akspen-materials/"+slugA+"/bookmark", "", nil); res.status != 401 {
		t.Fatalf("guest bookmark: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/akspen-materials/bookmarks", "", nil); res.status != 401 {
		t.Fatalf("guest bookmarks list: %d %s", res.status, res.raw)
	}
	// Materi belum due + slug ngawur: sama-sama 404 jujur.
	for _, slug := range []string{slugFuture, "tidak-ada-" + suffix} {
		res := do(t, "POST", "/api/v1/akspen-materials/"+slug+"/bookmark", readerToken, nil)
		if res.status != 404 || !strings.Contains(res.raw, "material_not_found") {
			t.Fatalf("bookmark %s: %d %s", slug, res.status, res.raw)
		}
	}

	// Simpan A lalu B; simpan ulang A idempoten (tetap satu baris,
	// urutan tidak berubah karena ON CONFLICT DO NOTHING).
	for _, slug := range []string{slugA, slugB, slugA} {
		res := do(t, "POST", "/api/v1/akspen-materials/"+slug+"/bookmark", readerToken, nil)
		if res.status != 200 || !strings.Contains(res.raw, `"bookmarked":true`) {
			t.Fatalf("bookmark %s: %d %s", slug, res.status, res.raw)
		}
	}
	res := do(t, "GET", "/api/v1/akspen-materials/bookmarks", readerToken, nil)
	if res.status != 200 || !strings.Contains(res.raw, `"total":2`) ||
		!strings.Contains(res.raw, `"bookmarked_at"`) {
		t.Fatalf("bookmarks list: %d %s", res.status, res.raw)
	}
	if strings.Index(res.raw, slugB) > strings.Index(res.raw, slugA) {
		t.Fatalf("bookmarks order (B newest first): %s", res.raw)
	}
	// Member lain tidak melihat bookmark reader.
	res = do(t, "GET", "/api/v1/akspen-materials/bookmarks", otherToken, nil)
	if res.status != 200 || !strings.Contains(res.raw, `"total":0`) {
		t.Fatalf("other bookmarks: %d %s", res.status, res.raw)
	}

	// bookmarked_by_me: detail + daftar publik untuk yang login,
	// false untuk tamu/member lain.
	res = do(t, "GET", "/api/v1/akspen-materials/"+slugA, readerToken, nil)
	if res.status != 200 || !strings.Contains(res.raw, `"bookmarked_by_me":true`) {
		t.Fatalf("detail bookmarked_by_me: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/akspen-materials/"+slugA, "", nil)
	if res.status != 200 || !strings.Contains(res.raw, `"bookmarked_by_me":false`) {
		t.Fatalf("detail guest bookmarked_by_me: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/akspen-materials?q=Bookmark+B+"+suffix, readerToken, nil)
	if res.status != 200 || !strings.Contains(res.raw, slugB) ||
		!strings.Contains(res.raw, `"bookmarked_by_me":true`) {
		t.Fatalf("list bookmarked_by_me: %d %s", res.status, res.raw)
	}

	// Admin menjadwalkan ulang B ke masa depan: hilang dari
	// daftar saya, tapi lepas bookmark tetap boleh + idempoten.
	res = do(t, "PATCH", "/api/v1/admin/akspen-materials/"+idB, adminToken,
		map[string]any{"scheduled_at": future})
	if res.status != 200 {
		t.Fatalf("reschedule B: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/akspen-materials/bookmarks", readerToken, nil)
	if strings.Contains(res.raw, slugB) || !strings.Contains(res.raw, `"total":1`) {
		t.Fatalf("bookmarks after reschedule: %s", res.raw)
	}
	for range 2 {
		res = do(t, "DELETE", "/api/v1/akspen-materials/"+slugB+"/bookmark", readerToken, nil)
		if res.status != 200 || !strings.Contains(res.raw, `"bookmarked":false`) {
			t.Fatalf("unbookmark rescheduled: %d %s", res.status, res.raw)
		}
	}

	// Lepas A; daftar kosong. Hapus materi terbookmark ikut
	// menghapus baris bookmark (cascade), daftar tetap bersih.
	res = do(t, "POST", "/api/v1/akspen-materials/"+slugA+"/bookmark", otherToken, nil)
	if res.status != 200 {
		t.Fatalf("other bookmark A: %d %s", res.status, res.raw)
	}
	var idA string
	if err := testPool.QueryRow(context.Background(),
		`SELECT id::text FROM akspen_materials WHERE slug = $1`, slugA).Scan(&idA); err != nil {
		t.Fatalf("lookup A: %v", err)
	}
	res = do(t, "DELETE", "/api/v1/admin/akspen-materials/"+idA, adminToken, nil)
	if res.status != 200 {
		t.Fatalf("delete material A: %d %s", res.status, res.raw)
	}
	var left int
	if err := testPool.QueryRow(context.Background(),
		`SELECT COUNT(*) FROM akspen_material_bookmarks WHERE material_id = $1`,
		idA).Scan(&left); err != nil || left != 0 {
		t.Fatalf("bookmark cascade: left=%d err=%v", left, err)
	}
	res = do(t, "GET", "/api/v1/akspen-materials/bookmarks", readerToken, nil)
	if res.status != 200 || !strings.Contains(res.raw, `"total":0`) {
		t.Fatalf("bookmarks after delete: %d %s", res.status, res.raw)
	}
}
