package app_test

// Ikuti penulis + notifikasi bab baru (000131): follow/unfollow/
// status idempoten, self-follow ditolak, daftar diikuti, field
// following_by_me/follower_count di profil + detail, notifikasi
// akspen_chapter_new sekali per bab per pengikut (publish satu,
// publish massal, unpublish+publish ulang, jadwal diterbitkan
// sekarang), preferensi chapters dihormati.

import (
	"strings"
	"testing"
	"time"
)

func countChapterNew(t *testing.T, token string) int {
	t.Helper()
	res := do(t, "GET", "/api/v1/me/notifications?limit=100", token, nil)
	if res.status != 200 {
		t.Fatalf("notifications: %d %s", res.status, res.raw)
	}
	count := 0
	for _, item := range itemsOf(t, res, "notifications") {
		if item["kind"] == "akspen_chapter_new" {
			count++
		}
	}
	return count
}

func TestAkspenFollowAuthorAndChapterNotify(t *testing.T) {
	setup(t)
	authorToken, _, author := register(t, "author", "id")
	readerToken, _, _ := register(t, "reader", "id")
	otherToken, _, _ := register(t, "reader", "id")
	authorID, _ := author["id"].(string)
	slug := makeStudioNovel(t, authorToken)
	followPath := "/api/v1/akspen-novels/authors/" + authorID + "/follow"

	// Status tamu: boleh, following false, count 0.
	res := do(t, "GET", followPath, "", nil)
	if res.status != 200 || res.body["following_by_me"] != false ||
		res.body["follower_count"] != float64(0) ||
		res.body["author_id"] != authorID {
		t.Fatalf("guest follow status: %d %s", res.status, res.raw)
	}
	// Follow wajib login; penulis gaib 404; diri sendiri 400.
	if res := do(t, "POST", followPath, "", nil); res.status != 401 {
		t.Fatalf("guest follow: %d, want 401", res.status)
	}
	if res := do(t, "POST",
		"/api/v1/akspen-novels/authors/tidak-ada-xyz/follow",
		readerToken, nil); res.status != 404 ||
		!strings.Contains(res.raw, "author_not_found") {
		t.Fatalf("follow unknown: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", followPath, authorToken, nil); res.status != 400 ||
		!strings.Contains(res.raw, "cannot_follow_self") {
		t.Fatalf("self follow: %d %s", res.status, res.raw)
	}

	// Follow + follow ulang idempoten (count tetap 1).
	for i := 0; i < 2; i++ {
		res = do(t, "POST", followPath, readerToken, nil)
		if res.status != 200 || res.body["following_by_me"] != true ||
			res.body["follower_count"] != float64(1) {
			t.Fatalf("follow #%d: %d %s", i, res.status, res.raw)
		}
	}
	// Profil penulis + daftar diikuti mencerminkan follow.
	res = do(t, "GET", "/api/v1/akspen-novels/authors/"+authorID, readerToken, nil)
	profile, _ := res.body["author"].(map[string]any)
	stats, _ := res.body["stats"].(map[string]any)
	if res.status != 200 || profile["following_by_me"] != true ||
		profile["follower_count"] != float64(1) ||
		stats["follower_count"] != float64(1) {
		t.Fatalf("author profile follow fields: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/me/following", readerToken, nil)
	authors := itemsOf(t, res, "authors")
	if res.status != 200 || len(authors) != 1 ||
		authors[0]["id"] != authorID ||
		authors[0]["follower_count"] != float64(1) ||
		authors[0]["novels_count"] != float64(0) {
		t.Fatalf("my following: %d %s", res.status, res.raw)
	}

	// Publish bab 1: pengikut dapat 1 notifikasi, orang lain dan
	// penulis sendiri tidak.
	res = do(t, "POST", "/api/v1/akspen-novels/"+slug+"/chapters/1/publish",
		authorToken, nil)
	if res.status != 200 {
		t.Fatalf("publish chapter 1: %d %s", res.status, res.raw)
	}
	if got := countChapterNew(t, readerToken); got != 1 {
		t.Fatalf("follower notifications = %d, want 1", got)
	}
	if got := countChapterNew(t, otherToken); got != 0 {
		t.Fatalf("non-follower notifications = %d, want 0", got)
	}
	if got := countChapterNew(t, authorToken); got != 0 {
		t.Fatalf("author notifications = %d, want 0", got)
	}
	res = do(t, "GET", "/api/v1/me/notifications?limit=100", readerToken, nil)
	notif := itemsOf(t, res, "notifications")[0]
	payload, _ := notif["payload"].(map[string]any)
	if notif["category"] != "chapters" ||
		notif["href"] != "/novel/"+slug+"/chapter/1" ||
		payload["chapter_number"] != float64(1) ||
		payload["novel_slug"] != slug ||
		payload["author_id"] != authorID {
		t.Fatalf("notification shape: %s", res.raw)
	}
	// Detail novel: author.following_by_me + follower_count.
	res = do(t, "GET", "/api/v1/akspen-novels/"+slug, readerToken, nil)
	novel, _ := res.body["novel"].(map[string]any)
	cardAuthor, _ := novel["author"].(map[string]any)
	if res.status != 200 || cardAuthor["following_by_me"] != true ||
		cardAuthor["follower_count"] != float64(1) {
		t.Fatalf("detail follow fields: %d %s", res.status, res.raw)
	}

	// Publish ulang + unpublish/publish ulang bab sama: dedupe.
	_ = do(t, "POST", "/api/v1/akspen-novels/"+slug+"/chapters/1/publish",
		authorToken, nil)
	_ = do(t, "POST", "/api/v1/akspen-novels/"+slug+"/chapters/1/unpublish",
		authorToken, nil)
	_ = do(t, "POST", "/api/v1/akspen-novels/"+slug+"/chapters/1/publish",
		authorToken, nil)
	if got := countChapterNew(t, readerToken); got != 1 {
		t.Fatalf("after republish notifications = %d, want 1", got)
	}

	// Publish massal: bab 2+3 baru dinotifikasi, bab 1 dedupe.
	res = do(t, "POST", "/api/v1/akspen-novels/"+slug+"/publish",
		authorToken, nil)
	if res.status != 200 {
		t.Fatalf("bulk publish: %d %s", res.status, res.raw)
	}
	if got := countChapterNew(t, readerToken); got != 3 {
		t.Fatalf("after bulk notifications = %d, want 3", got)
	}
	// Novel unpublish + publish ulang massal: tidak spam.
	_ = do(t, "POST", "/api/v1/akspen-novels/"+slug+"/unpublish",
		authorToken, nil)
	_ = do(t, "POST", "/api/v1/akspen-novels/"+slug+"/publish",
		authorToken, nil)
	if got := countChapterNew(t, readerToken); got != 3 {
		t.Fatalf("after novel republish notifications = %d, want 3", got)
	}

	// Bab terjadwal belum dinotifikasi; diterbitkan sekarang ->
	// dinotifikasi; jadwal ulang + terbit sekarang lagi -> dedupe.
	res = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters",
		authorToken, map[string]any{
			"number": 4, "title": "Bab Empat", "body": "isi bab empat",
		})
	if res.status != 201 {
		t.Fatalf("create chapter 4: %d %s", res.status, res.raw)
	}
	future := time.Now().Add(2 * time.Hour).UTC().Format(time.RFC3339)
	res = do(t, "POST", "/api/v1/akspen-novels/"+slug+"/chapters/4/schedule",
		authorToken, map[string]any{"scheduled_at": future})
	if res.status != 200 {
		t.Fatalf("schedule chapter 4: %d %s", res.status, res.raw)
	}
	if got := countChapterNew(t, readerToken); got != 3 {
		t.Fatalf("scheduled notifications = %d, want 3", got)
	}
	_ = do(t, "POST", "/api/v1/akspen-novels/"+slug+"/chapters/4/publish",
		authorToken, nil)
	if got := countChapterNew(t, readerToken); got != 4 {
		t.Fatalf("early publish notifications = %d, want 4", got)
	}
	_ = do(t, "POST", "/api/v1/akspen-novels/"+slug+"/chapters/4/schedule",
		authorToken, map[string]any{"scheduled_at": future})
	_ = do(t, "POST", "/api/v1/akspen-novels/"+slug+"/chapters/4/publish",
		authorToken, nil)
	if got := countChapterNew(t, readerToken); got != 4 {
		t.Fatalf("reschedule republish notifications = %d, want 4", got)
	}

	// Preferensi kategori chapters mati: bab baru tidak masuk.
	res = do(t, "PUT", "/api/v1/me/notification-preferences/chapters",
		readerToken, map[string]any{"enabled": false})
	if res.status != 200 {
		t.Fatalf("disable chapters pref: %d %s", res.status, res.raw)
	}
	_ = do(t, "POST", "/api/v1/author/novels/"+slug+"/chapters",
		authorToken, map[string]any{
			"number": 5, "title": "Bab Lima", "body": "isi bab lima",
		})
	_ = do(t, "POST", "/api/v1/akspen-novels/"+slug+"/chapters/5/publish",
		authorToken, nil)
	if got := countChapterNew(t, readerToken); got != 4 {
		t.Fatalf("pref off notifications = %d, want 4", got)
	}

	// Unfollow idempoten + daftar diikuti kosong.
	for i := 0; i < 2; i++ {
		res = do(t, "DELETE", followPath, readerToken, nil)
		if res.status != 200 || res.body["following_by_me"] != false ||
			res.body["follower_count"] != float64(0) {
			t.Fatalf("unfollow #%d: %d %s", i, res.status, res.raw)
		}
	}
	res = do(t, "GET", "/api/v1/me/following", readerToken, nil)
	if res.status != 200 || len(itemsOf(t, res, "authors")) != 0 ||
		res.body["total"] != float64(0) {
		t.Fatalf("following after unfollow: %d %s", res.status, res.raw)
	}
	// Follow lewat username juga bisa.
	username, _ := author["username"].(string)
	if username != "" {
		res = do(t, "POST",
			"/api/v1/akspen-novels/authors/"+username+"/follow",
			otherToken, nil)
		if res.status != 200 || res.body["author_id"] != authorID ||
			res.body["following_by_me"] != true {
			t.Fatalf("follow by username: %d %s", res.status, res.raw)
		}
	}
}

func TestAkspenWorldbuildingAndCharacters(t *testing.T) {
	setup(t)
	authorToken, _, _ := register(t, "author", "id")
	strangerToken, _, _ := register(t, "reader", "id")
	slug := makeStudioNovel(t, authorToken)
	docsPath := "/api/v1/author/novels/" + slug + "/documents"
	charsPath := "/api/v1/author/novels/" + slug + "/characters"
	biblePath := "/api/v1/author/novels/" + slug + "/bible"

	// Tokoh lama lewat Tokoh & Kata langsung tampil di daftar tokoh.
	res := do(t, "POST", biblePath, authorToken, map[string]any{
		"kind": "character", "name": "Nirmala",
		"summary": "Juru arsip", "details": "Takut lonceng.",
	})
	if res.status != 201 {
		t.Fatalf("create bible character: %d %s", res.status, res.raw)
	}
	legacy, _ := res.body["entry"].(map[string]any)
	legacyID, _ := legacy["id"].(string)
	// Entri kata tidak ikut daftar tokoh.
	res = do(t, "POST", biblePath, authorToken, map[string]any{
		"kind": "term", "name": "Arus Balik", "summary": "Istilah pelabuhan",
	})
	term, _ := res.body["entry"].(map[string]any)
	termID, _ := term["id"].(string)

	// Tambah tokoh banyak lewat endpoint tokoh.
	for _, name := range []string{"Bara", "Citra"} {
		res = do(t, "POST", charsPath, authorToken, map[string]any{
			"name": name, "summary": "Tokoh " + name,
		})
		char, _ := res.body["character"].(map[string]any)
		if res.status != 201 || char["kind"] != "character" ||
			char["name"] != name ||
			char["mention"] != "[[bible:"+char["id"].(string)+"|"+name+"]]" {
			t.Fatalf("create character %s: %d %s", name, res.status, res.raw)
		}
	}
	res = do(t, "GET", charsPath, authorToken, nil)
	chars := itemsOf(t, res, "characters")
	if res.status != 200 || len(chars) != 3 ||
		chars[0]["name"] != "Bara" || chars[2]["name"] != "Nirmala" {
		t.Fatalf("list characters: %d %s", res.status, res.raw)
	}
	// Autocomplete @: q + limit, hanya tokoh.
	res = do(t, "GET", charsPath+"?q=nir&limit=20", authorToken, nil)
	chars = itemsOf(t, res, "characters")
	if res.status != 200 || len(chars) != 1 || chars[0]["id"] != legacyID {
		t.Fatalf("autocomplete q: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", biblePath+"?kind=character&q=ba", authorToken, nil)
	if res.status != 200 || len(itemsOf(t, res, "entries")) != 1 {
		t.Fatalf("bible kind+q filter: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", biblePath+"?kind=chapter", authorToken, nil); res.status != 400 {
		t.Fatalf("bible bad kind: %d, want 400", res.status)
	}
	// Edit + hapus tokoh; entri term tidak bisa disentuh lewat sini.
	res = do(t, "PATCH", charsPath+"/"+legacyID, authorToken,
		map[string]any{"summary": "Kepala arsip"})
	char, _ := res.body["character"].(map[string]any)
	if res.status != 200 || char["summary"] != "Kepala arsip" ||
		char["details"] != "Takut lonceng." {
		t.Fatalf("patch character: %d %s", res.status, res.raw)
	}
	if res := do(t, "PATCH", charsPath+"/"+termID, authorToken,
		map[string]any{"name": "X"}); res.status != 404 ||
		!strings.Contains(res.raw, "character_not_found") {
		t.Fatalf("patch term via characters: %d %s", res.status, res.raw)
	}
	if res := do(t, "DELETE", charsPath+"/"+termID, authorToken, nil); res.status != 404 {
		t.Fatalf("delete term via characters: %d, want 404", res.status)
	}
	if res := do(t, "POST", charsPath, authorToken,
		map[string]any{"name": "  "}); res.status != 400 {
		t.Fatalf("empty character name: %d, want 400", res.status)
	}
	// Orang lain terkunci, tamu 401.
	if res := do(t, "GET", charsPath, strangerToken, nil); res.status != 403 {
		t.Fatalf("stranger characters: %d, want 403", res.status)
	}
	if res := do(t, "GET", charsPath, "", nil); res.status != 401 {
		t.Fatalf("guest characters: %d, want 401", res.status)
	}
	baraID := ""
	res = do(t, "GET", charsPath+"?q=Bara", authorToken, nil)
	baraID, _ = itemsOf(t, res, "characters")[0]["id"].(string)
	if res := do(t, "DELETE", charsPath+"/"+baraID, authorToken, nil); res.status != 204 {
		t.Fatalf("delete character: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", charsPath, authorToken, nil)
	if len(itemsOf(t, res, "characters")) != 2 {
		t.Fatalf("characters after delete: %s", res.raw)
	}
	// Tokoh dari endpoint baru tampil juga di Tokoh & Kata.
	res = do(t, "GET", biblePath, authorToken, nil)
	if !strings.Contains(res.raw, "Citra") || !strings.Contains(res.raw, "Arus Balik") {
		t.Fatalf("bible after characters CRUD: %s", res.raw)
	}

	// Worldbuilding: halaman privat terstruktur.
	res = do(t, "POST", docsPath, authorToken, map[string]any{
		"kind": "worldbuilding",
		"body": `{"characters":[{"name":"Nirmala"}],"places":[{"name":"Pelabuhan Kaca"}]}`,
	})
	doc, _ := res.body["document"].(map[string]any)
	body, _ := doc["body"].(string)
	if res.status != 201 || doc["kind"] != "worldbuilding" ||
		doc["title"] != "Worldbuilding" ||
		!strings.Contains(body, `"format":"worldbuilding-v1"`) ||
		!strings.Contains(body, `"timeline":[]`) ||
		!strings.Contains(body, `"glossary":[]`) ||
		!strings.Contains(body, `"maps":[]`) ||
		!strings.Contains(body, "Pelabuhan Kaca") {
		t.Fatalf("create worldbuilding: %d %s", res.status, res.raw)
	}
	docID, _ := doc["id"].(string)
	// Bagian bukan array ditolak.
	if res := do(t, "POST", docsPath, authorToken, map[string]any{
		"kind": "worldbuilding", "body": `{"characters":"Nirmala"}`,
	}); res.status != 400 {
		t.Fatalf("worldbuilding bad section: %d, want 400", res.status)
	}
	// Filter kind + alias label.
	res = do(t, "GET", docsPath+"?kind=worldbuilding", authorToken, nil)
	if res.status != 200 || len(itemsOf(t, res, "documents")) != 1 {
		t.Fatalf("list worldbuilding: %d %s", res.status, res.raw)
	}
	if res := do(t, "GET", docsPath+"?kind=chapter", authorToken, nil); res.status != 400 {
		t.Fatalf("documents bad kind: %d, want 400", res.status)
	}
	// Edit isi + judul.
	res = do(t, "PATCH", docsPath+"/"+docID, authorToken, map[string]any{
		"title": "Dunia Pelabuhan",
		"body":  `{"format":"worldbuilding-v1","characters":[],"places":[],"timeline":[{"year":1200,"event":"Banjir besar"}],"glossary":[],"maps":[]}`,
	})
	doc, _ = res.body["document"].(map[string]any)
	if res.status != 200 || doc["title"] != "Dunia Pelabuhan" ||
		!strings.Contains(doc["body"].(string), "Banjir besar") {
		t.Fatalf("patch worldbuilding: %d %s", res.status, res.raw)
	}
	// Privat: orang lain 403, tamu 401, dan tidak bocor ke
	// katalog/detail/baca walau novel diterbitkan.
	if res := do(t, "GET", docsPath+"/"+docID, strangerToken, nil); res.status != 403 {
		t.Fatalf("stranger worldbuilding: %d, want 403", res.status)
	}
	if res := do(t, "GET", docsPath, "", nil); res.status != 401 {
		t.Fatalf("guest documents: %d, want 401", res.status)
	}
	_ = do(t, "POST", "/api/v1/akspen-novels/"+slug+"/publish", authorToken, nil)
	for _, path := range []string{
		"/api/v1/akspen-novels",
		"/api/v1/akspen-novels/" + slug,
		"/api/v1/akspen-novels/" + slug + "/chapters/1",
	} {
		res = do(t, "GET", path, strangerToken, nil)
		if strings.Contains(res.raw, "Banjir besar") ||
			strings.Contains(res.raw, "Dunia Pelabuhan") ||
			strings.Contains(res.raw, "worldbuilding") {
			t.Fatalf("worldbuilding leaked at %s: %s", path, res.raw)
		}
	}
	// Hapus halaman worldbuilding.
	if res := do(t, "DELETE", docsPath+"/"+docID, authorToken, nil); res.status != 204 {
		t.Fatalf("delete worldbuilding: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", docsPath+"?kind=worldbuilding", authorToken, nil)
	if len(itemsOf(t, res, "documents")) != 0 {
		t.Fatalf("worldbuilding after delete: %s", res.raw)
	}
}
