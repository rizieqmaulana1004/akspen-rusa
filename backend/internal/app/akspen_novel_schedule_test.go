package app_test

// Integrasi jadwal terbit per bab AKSPEN: bab terjadwal belum
// terbaca/terhitung di mana pun (katalog/detail/baca/like orang
// lain), penulis melihat scheduled_at di pratinjau, batal jadwal
// idempoten, publish-now menarik jadwal ke sekarang, dan status
// novel tetap published selama masih ada bab terjadwal layak.

import (
	"fmt"
	"strings"
	"testing"
	"time"
)

func TestAkspenNovelChapterScheduleFlow(t *testing.T) {
	setup(t)
	authorToken, _, _ := register(t, "author", "id")
	readerToken, _, _ := register(t, "reader", "id")
	nano := time.Now().UnixNano() % 100000000
	slug := fmt.Sprintf("jadwal-bab-%d", nano)
	title := fmt.Sprintf("Jadwal Bab %d", nano)
	akspenTestNovel(t, authorToken, slug, title)
	akspenTestChapter(t, authorToken, slug, 1, "Isi bab pertama jadwal.")
	akspenTestChapter(t, authorToken, slug, 2, "Isi bab kedua jadwal.")
	res := do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters",
		authorToken, map[string]any{"number": 3, "title": "", "body": ""})
	if res.status != 201 {
		t.Fatalf("create empty chapter: %d %s", res.status, res.raw)
	}
	future := time.Now().UTC().Add(2 * time.Hour).Truncate(time.Second)
	futureRaw := future.Format(time.RFC3339)
	schedule := func(token string, number int, at string) response {
		return do(t, "POST",
			fmt.Sprintf("/api/v1/akspen-novels/%s/chapters/%d/schedule",
				slug, number),
			token, map[string]any{"scheduled_at": at})
	}

	// Validasi: masa lalu / >366 hari / format rusak / kosong
	// 400 invalid_schedule; bab kosong chapter_not_publishable;
	// bukan pemilik 403.
	for name, at := range map[string]string{
		"past":      time.Now().UTC().Add(-time.Hour).Format(time.RFC3339),
		"too_far":   time.Now().UTC().Add(367 * 24 * time.Hour).Format(time.RFC3339),
		"malformed": "besok pagi",
		"empty":     "",
	} {
		if res := schedule(authorToken, 1, at); res.status != 400 ||
			!strings.Contains(res.raw, "invalid_schedule") {
			t.Fatalf("schedule %s: %d %s, want 400 invalid_schedule",
				name, res.status, res.raw)
		}
	}
	if res := schedule(authorToken, 3, futureRaw); res.status != 400 ||
		!strings.Contains(res.raw, "chapter_not_publishable") {
		t.Fatalf("schedule empty chapter: %d %s", res.status, res.raw)
	}
	if res := schedule(readerToken, 1, futureRaw); res.status != 403 {
		t.Fatalf("schedule by non-owner: %d %s", res.status, res.raw)
	}

	// Jadwalkan bab 1 saja: novel published, belum ada bab terbaca.
	res = schedule(authorToken, 1, futureRaw)
	if res.status != 200 ||
		!strings.Contains(res.raw, `"publication_status":"published"`) ||
		!strings.Contains(res.raw, `"published_chapter_numbers":[]`) ||
		!strings.Contains(res.raw, `"scheduled_chapters":[{"number":1,"scheduled_at":"`+futureRaw+`"}]`) {
		t.Fatalf("schedule chapter 1: %d %s", res.status, res.raw)
	}
	// Terjadwal-saja tidak bocor ke katalog/detail/baca/like
	// orang lain.
	res = do(t, "GET", fmt.Sprintf("/api/v1/akspen-novels?q=%d", nano), "", nil)
	if res.status != 200 || strings.Contains(res.raw, slug) {
		t.Fatalf("catalog scheduled-only: %d %s", res.status, res.raw)
	}
	for name, token := range map[string]string{
		"guest": "", "reader": readerToken,
	} {
		if res := do(t, "GET", "/api/v1/akspen-novels/"+slug,
			token, nil); res.status != 404 {
			t.Fatalf("detail scheduled-only (%s): %d %s",
				name, res.status, res.raw)
		}
	}
	if res := do(t, "GET", "/api/v1/akspen-novels/"+slug+"/chapters/1",
		readerToken, nil); res.status != 404 {
		t.Fatalf("read scheduled chapter: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", "/api/v1/akspen-novels/"+slug+"/like",
		readerToken, nil); res.status != 404 {
		t.Fatalf("like scheduled-only: %d %s", res.status, res.raw)
	}
	// Penulis melihat pratinjau: published=false + scheduled_at,
	// published_at null.
	res = do(t, "GET", "/api/v1/akspen-novels/"+slug, authorToken, nil)
	if res.status != 200 ||
		!strings.Contains(res.raw, `"scheduled_at":"`+futureRaw+`"`) ||
		!strings.Contains(res.raw, `"published":false`) ||
		strings.Contains(res.raw, `"published_at":"`+futureRaw+`"`) {
		t.Fatalf("author preview scheduled: %d %s", res.status, res.raw)
	}

	// Batal jadwal: bab gaib 404, batal beneran meng-unpublish
	// novel (tidak ada bab terbaca/terjadwal tersisa), batal
	// ulang + batal bab draf idempoten 200.
	if res := do(t, "DELETE",
		"/api/v1/akspen-novels/"+slug+"/chapters/99/schedule",
		authorToken, nil); res.status != 404 ||
		!strings.Contains(res.raw, "chapter_not_found") {
		t.Fatalf("cancel missing chapter: %d %s", res.status, res.raw)
	}
	res = do(t, "DELETE", "/api/v1/akspen-novels/"+slug+"/chapters/1/schedule",
		authorToken, nil)
	if res.status != 200 ||
		!strings.Contains(res.raw, `"publication_status":"unpublished"`) ||
		!strings.Contains(res.raw, `"scheduled_chapters":[]`) {
		t.Fatalf("cancel schedule: %d %s", res.status, res.raw)
	}
	for _, number := range []int{1, 2} {
		res = do(t, "DELETE",
			fmt.Sprintf("/api/v1/akspen-novels/%s/chapters/%d/schedule",
				slug, number),
			authorToken, nil)
		if res.status != 200 ||
			!strings.Contains(res.raw, `"publication_status":"unpublished"`) {
			t.Fatalf("cancel unscheduled chapter %d: %d %s",
				number, res.status, res.raw)
		}
	}

	// Jadwalkan lagi lalu terbitkan sekarang: jadwal hilang, bab
	// langsung terbaca. DELETE schedule sesudahnya tidak menarik
	// bab yang sudah terbaca.
	if res := schedule(authorToken, 1, futureRaw); res.status != 200 {
		t.Fatalf("reschedule chapter 1: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/akspen-novels/"+slug+"/chapters/1/publish",
		authorToken, nil)
	if res.status != 200 ||
		!strings.Contains(res.raw, `"published_chapter_numbers":[1]`) ||
		!strings.Contains(res.raw, `"scheduled_chapters":[]`) {
		t.Fatalf("publish-now scheduled chapter: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/akspen-novels/"+slug+"/chapters/1",
		readerToken, nil)
	if res.status != 200 || !strings.Contains(res.raw, "Isi bab pertama") {
		t.Fatalf("read after publish-now: %d %s", res.status, res.raw)
	}
	res = do(t, "DELETE", "/api/v1/akspen-novels/"+slug+"/chapters/1/schedule",
		authorToken, nil)
	if res.status != 200 ||
		!strings.Contains(res.raw, `"publication_status":"published"`) ||
		!strings.Contains(res.raw, `"published_chapter_numbers":[1]`) {
		t.Fatalf("cancel schedule of visible chapter: %d %s",
			res.status, res.raw)
	}

	// Jadwalkan bab 2: pembaca hanya melihat bab 1 (tanpa
	// scheduled_at bocor), katalog menghitung 1 bab. Jadwal yang
	// sama persis tidak menggeser updated_at; jadwal baru iya.
	future2 := future.Add(time.Hour)
	future2Raw := future2.Format(time.RFC3339)
	res = schedule(authorToken, 2, future2Raw)
	if res.status != 200 ||
		!strings.Contains(res.raw, `"published_chapter_numbers":[1]`) ||
		!strings.Contains(res.raw, `"scheduled_chapters":[{"number":2,"scheduled_at":"`+future2Raw+`"}]`) {
		t.Fatalf("schedule chapter 2: %d %s", res.status, res.raw)
	}
	sentinelUpdatedAt(t, slug)
	if res := schedule(authorToken, 2, future2Raw); res.status != 200 {
		t.Fatalf("same schedule again: %d %s", res.status, res.raw)
	}
	assertUpdatedBumped(t, slug, "identical reschedule", false)
	future2 = future2.Add(time.Hour)
	future2Raw = future2.Format(time.RFC3339)
	sentinelUpdatedAt(t, slug)
	if res := schedule(authorToken, 2, future2Raw); res.status != 200 {
		t.Fatalf("reschedule chapter 2: %d %s", res.status, res.raw)
	}
	assertUpdatedBumped(t, slug, "changed reschedule", true)
	res = do(t, "GET", "/api/v1/akspen-novels/"+slug, readerToken, nil)
	if res.status != 200 || !strings.Contains(res.raw, `"number":1`) ||
		strings.Contains(res.raw, `"number":2`) ||
		strings.Contains(res.raw, "scheduled_at") {
		t.Fatalf("reader detail with scheduled chapter 2: %d %s",
			res.status, res.raw)
	}
	res = do(t, "GET", fmt.Sprintf("/api/v1/akspen-novels?q=%d", nano), "", nil)
	if res.status != 200 || !strings.Contains(res.raw, slug) ||
		!strings.Contains(res.raw, `"chapter_count":1`) {
		t.Fatalf("catalog with scheduled chapter 2: %d %s",
			res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/akspen-novels/"+slug+"/chapters/2",
		readerToken, nil); res.status != 404 {
		t.Fatalf("read scheduled chapter 2: %d %s", res.status, res.raw)
	}

	// Tarik bab terbaca terakhir: novel tetap published karena
	// bab 2 terjadwal layak, tapi hilang dari detail/katalog
	// orang lain.
	res = do(t, "POST", "/api/v1/akspen-novels/"+slug+"/chapters/1/unpublish",
		authorToken, nil)
	if res.status != 200 ||
		!strings.Contains(res.raw, `"publication_status":"published"`) ||
		!strings.Contains(res.raw, `"published_chapter_numbers":[]`) ||
		!strings.Contains(res.raw, `"scheduled_chapters":[{"number":2,`) {
		t.Fatalf("unpublish last visible with schedule left: %d %s",
			res.status, res.raw)
	}
	if res := do(t, "GET", "/api/v1/akspen-novels/"+slug,
		readerToken, nil); res.status != 404 {
		t.Fatalf("detail scheduled-only again: %d %s", res.status, res.raw)
	}

	// Mengosongkan bab terjadwal membuatnya tidak layak: novel
	// ikut unpublished (invarian), jadwalnya tetap terlihat
	// penulis untuk dibatalkan/diisi lagi.
	res = do(t, "PATCH", "/api/v1/author/novels/"+slug+"/chapters/2",
		authorToken, map[string]any{"body": ""})
	if res.status != 200 {
		t.Fatalf("empty scheduled chapter: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/akspen-novels/mine", authorToken, nil)
	if !strings.Contains(res.raw, slug) ||
		!strings.Contains(res.raw, `"publication_status":"unpublished"`) {
		t.Fatalf("mine after emptying scheduled chapter: %d %s",
			res.status, res.raw)
	}
	// Isi lagi + jadwalkan lagi memulihkan status published
	// terjadwal-saja; batal jadwal meng-unpublish lagi.
	res = do(t, "PATCH", "/api/v1/author/novels/"+slug+"/chapters/2",
		authorToken, map[string]any{"body": "Isi bab kedua kembali."})
	if res.status != 200 {
		t.Fatalf("refill chapter 2: %d %s", res.status, res.raw)
	}
	res = schedule(authorToken, 2, future2Raw)
	if res.status != 200 ||
		!strings.Contains(res.raw, `"publication_status":"published"`) ||
		!strings.Contains(res.raw, `"scheduled_chapters":[{"number":2,"scheduled_at":"`+future2Raw+`"}]`) {
		t.Fatalf("schedule refilled chapter 2: %d %s", res.status, res.raw)
	}
	res = do(t, "DELETE", "/api/v1/akspen-novels/"+slug+"/chapters/2/schedule",
		authorToken, nil)
	if res.status != 200 ||
		!strings.Contains(res.raw, `"publication_status":"unpublished"`) ||
		!strings.Contains(res.raw, `"scheduled_chapters":[]`) {
		t.Fatalf("cancel refilled schedule: %d %s", res.status, res.raw)
	}
}
