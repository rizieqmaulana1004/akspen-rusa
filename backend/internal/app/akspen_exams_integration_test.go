package app_test

// Integrasi ujian materi AKSPEN (000101): seed jalur
// Kepenulisan Dasar + quiz contoh + praktik akhir, alur member
// quiz -> praktik -> dinilai admin -> badge -> profil, dan CRUD
// admin quiz/praktik/jalur. Butuh TEST_DATABASE_URL (setup).

import (
	"context"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"
)

func badgePathsOf(t *testing.T, res response) []map[string]any {
	t.Helper()
	if res.status != 200 {
		t.Fatalf("list badge paths: %d %s", res.status, res.raw)
	}
	raw, ok := res.body["paths"].([]any)
	if !ok {
		t.Fatalf("paths field: %s", res.raw)
	}
	out := make([]map[string]any, 0, len(raw))
	for _, item := range raw {
		out = append(out, item.(map[string]any))
	}
	return out
}

// seedQuizCorrectTexts: teks jawaban benar soal seed 000101.
// Urutan pilihan diacak per sesi (000109), jadi test memilih
// jawaban dari TEKS opsi yang dilihat member + session_id,
// bukan indeks kunci tersimpan.
var seedQuizCorrectTexts = []string{
	"Menerapkan gagasan utamanya dalam latihan menulis sendiri",
	"Mencoba, membaca ulang, lalu memperbaiki bagian yang lemah",
	"Dari kemampuan menjelaskan dan menerapkannya dalam tulisan sendiri",
}

// submitQuizByText GET quiz lalu submit memilih opsi berteks
// correctTexts (atau opsi salah pertama bila correct=false).
func submitQuizByText(t *testing.T, token, slug string,
	correctTexts []string, correct bool) response {
	t.Helper()
	res := do(t, "GET", "/api/v1/akspen-materials/"+slug+"/quiz", token, nil)
	if res.status != 200 {
		t.Fatalf("get quiz %s: %d %s", slug, res.status, res.raw)
	}
	quiz, _ := res.body["quiz"].(map[string]any)
	questions, _ := quiz["questions"].([]any)
	answers := make([]int, len(questions))
	for i, raw := range questions {
		options, _ := raw.(map[string]any)["options"].([]any)
		answers[i] = -1
		for j, opt := range options {
			isCorrect := i < len(correctTexts) && opt == correctTexts[i]
			if isCorrect == correct {
				answers[i] = j
				break
			}
		}
		if answers[i] < 0 {
			t.Fatalf("opsi jawaban soal %d tidak ketemu: %s", i, res.raw)
		}
	}
	return do(t, "POST", "/api/v1/akspen-materials/"+slug+"/quiz/submit",
		token, map[string]any{
			"answers": answers, "session_id": res.body["session_id"],
		})
}

func TestAkspenExamSeedQuizPracticeBadgeFlow(t *testing.T) {
	setup(t)

	// Tamu: jalur seed terlihat, progres kosong.
	paths := badgePathsOf(t, do(t, "GET", "/api/v1/akspen-badge-paths", "", nil))
	seed := findBySlug(paths, "kepenulisan-dasar")
	if seed == nil || seed["name"] != "Kepenulisan Dasar" ||
		seed["classification"] != "kepenulisan" ||
		seed["tier"] != float64(1) || seed["earned"] != false ||
		seed["progress_percent"] != float64(0) {
		t.Fatalf("seed path: %v", seed)
	}
	materials, _ := seed["materials"].([]any)
	if len(materials) != 4 {
		t.Fatalf("seed materials = %d, want 4 (%v)", len(materials), seed)
	}
	slugs := []string{}
	for _, raw := range materials {
		mat := raw.(map[string]any)
		slugs = append(slugs, mat["slug"].(string))
		if mat["has_quiz"] != true || mat["quiz_passed"] != false {
			t.Fatalf("seed material quiz state: %v", mat)
		}
	}
	practice, _ := seed["practice"].(map[string]any)
	if practice == nil || practice["material_slug"] != "deskripsi" ||
		practice["status"] != "not_started" {
		t.Fatalf("seed practice: %v", seed["practice"])
	}
	finalSlug := slugs[len(slugs)-1]
	if finalSlug != "deskripsi" {
		t.Fatalf("final material = %s, want deskripsi", finalSlug)
	}

	memberToken, _, member := register(t, "reader", "id")

	// Quiz member: 3 soal seed, kunci tidak bocor.
	res := do(t, "GET", "/api/v1/akspen-materials/"+slugs[0]+"/quiz",
		memberToken, nil)
	if res.status != 200 {
		t.Fatalf("get quiz: %d %s", res.status, res.raw)
	}
	quiz, _ := res.body["quiz"].(map[string]any)
	questions, _ := quiz["questions"].([]any)
	if quiz["pass_score"] != float64(70) || len(questions) != 3 {
		t.Fatalf("seed quiz: %v", quiz)
	}
	for _, raw := range questions {
		if _, leaked := raw.(map[string]any)["correct_index"]; leaked {
			t.Fatalf("correct_index leaked to member: %s", res.raw)
		}
	}
	// Tamu tidak bisa ikut quiz.
	if res := do(t, "GET", "/api/v1/akspen-materials/"+slugs[0]+"/quiz",
		"", nil); res.status != 401 {
		t.Fatalf("guest quiz: %d, want 401", res.status)
	}
	// Jawaban salah semua, lalu benar semua (per teks opsi).
	res = submitQuizByText(t, memberToken, slugs[0],
		seedQuizCorrectTexts, false)
	if res.status != 200 || res.body["passed"] != false ||
		res.body["score_percent"] != float64(0) {
		t.Fatalf("wrong answers: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/akspen-materials/"+slugs[0]+"/quiz/submit",
		memberToken, map[string]any{"answers": []int{0, 1}})
	if res.status != 400 || res.body["error"] != "invalid_answers" {
		t.Fatalf("short answers: %d %s", res.status, res.raw)
	}

	// Praktik final terkunci sebelum quiz final lulus.
	res = do(t, "GET", "/api/v1/akspen-materials/"+finalSlug+"/practice",
		memberToken, nil)
	if res.status != 200 || res.body["quiz_passed"] != false ||
		res.body["has_quiz"] != true {
		t.Fatalf("practice gate state: %d %s", res.status, res.raw)
	}
	body120 := strings.TrimSpace(strings.Repeat("kata ", 120))
	res = do(t, "POST",
		"/api/v1/akspen-materials/"+finalSlug+"/practice/submit",
		memberToken, map[string]any{"body": body120})
	if res.status != 403 || res.body["error"] != "quiz_not_passed" {
		t.Fatalf("practice before quiz pass: %d %s", res.status, res.raw)
	}

	// Luluskan semua quiz jalur.
	for _, slug := range slugs {
		res = submitQuizByText(t, memberToken, slug,
			seedQuizCorrectTexts, true)
		if res.status != 200 || res.body["passed"] != true ||
			res.body["score_percent"] != float64(100) {
			t.Fatalf("pass quiz %s: %d %s", slug, res.status, res.raw)
		}
		if badges, _ := res.body["new_badges"].([]any); len(badges) != 0 {
			t.Fatalf("badge before practice: %s", res.raw)
		}
	}

	// Batas kata + satu pending.
	res = do(t, "POST",
		"/api/v1/akspen-materials/"+finalSlug+"/practice/submit",
		memberToken, map[string]any{"body": "terlalu pendek"})
	if res.status != 400 || res.body["error"] != "word_count_too_low" {
		t.Fatalf("short practice: %d %s", res.status, res.raw)
	}
	res = do(t, "POST",
		"/api/v1/akspen-materials/"+finalSlug+"/practice/submit",
		memberToken, map[string]any{"body": body120})
	if res.status != 201 {
		t.Fatalf("submit practice: %d %s", res.status, res.raw)
	}
	submission, _ := res.body["submission"].(map[string]any)
	submissionID, _ := submission["id"].(string)
	if submissionID == "" || submission["status"] != "pending" ||
		submission["word_count"] != float64(120) {
		t.Fatalf("submission shape: %v", submission)
	}
	res = do(t, "POST",
		"/api/v1/akspen-materials/"+finalSlug+"/practice/submit",
		memberToken, map[string]any{"body": body120})
	if res.status != 409 || res.body["error"] != "practice_pending_exists" {
		t.Fatalf("second pending: %d %s", res.status, res.raw)
	}
	paths = badgePathsOf(t, do(t, "GET", "/api/v1/akspen-badge-paths",
		memberToken, nil))
	seed = findBySlug(paths, "kepenulisan-dasar")
	if seed["earned"] != false || seed["progress_percent"] != float64(80) {
		t.Fatalf("progress before review: %v", seed)
	}

	// Admin menilai; member biasa ditolak.
	if res := do(t, "GET", "/api/v1/admin/akspen-practice-submissions",
		memberToken, nil); res.status != 403 {
		t.Fatalf("member admin queue: %d, want 403 (%s)", res.status, res.raw)
	}
	adminToken, _, admin := register(t, "reader", "id")
	makeAdmin(t, admin["id"].(string))
	res = do(t, "GET",
		"/api/v1/admin/akspen-practice-submissions?status=pending",
		adminToken, nil)
	if res.status != 200 {
		t.Fatalf("admin queue: %d %s", res.status, res.raw)
	}
	found := false
	for _, raw := range res.body["submissions"].([]any) {
		item := raw.(map[string]any)
		if item["id"] == submissionID {
			found = true
			if rubric, _ := item["rubric"].([]any); len(rubric) != 3 {
				t.Fatalf("queue rubric: %v", item)
			}
		}
	}
	if !found {
		t.Fatalf("submission not in queue: %s", res.raw)
	}
	res = do(t, "POST",
		"/api/v1/admin/akspen-practice-submissions/"+submissionID+"/review",
		adminToken, map[string]any{
			"scores": []int{41, 0, 0}, "note": "", "passed": true})
	if res.status != 400 || res.body["error"] != "invalid_scores" {
		t.Fatalf("score over max: %d %s", res.status, res.raw)
	}
	res = do(t, "POST",
		"/api/v1/admin/akspen-practice-submissions/"+submissionID+"/review",
		adminToken, map[string]any{
			"scores": []int{35, 25, 30}, "note": "Bagus.",
			"passed": true})
	if res.status != 200 {
		t.Fatalf("review: %d %s", res.status, res.raw)
	}
	reviewed, _ := res.body["submission"].(map[string]any)
	if reviewed["status"] != "passed" ||
		reviewed["total_score"] != float64(90) ||
		reviewed["max_score"] != float64(100) {
		t.Fatalf("reviewed shape: %v", reviewed)
	}
	newBadges, _ := res.body["new_badges"].([]any)
	if len(newBadges) != 1 ||
		newBadges[0].(map[string]any)["slug"] != "kepenulisan-dasar" {
		t.Fatalf("new badges: %s", res.raw)
	}
	res = do(t, "POST",
		"/api/v1/admin/akspen-practice-submissions/"+submissionID+"/review",
		adminToken, map[string]any{
			"scores": []int{1, 1, 1}, "note": "", "passed": false})
	if res.status != 409 ||
		res.body["error"] != "submission_already_reviewed" {
		t.Fatalf("double review: %d %s", res.status, res.raw)
	}

	// Badge tampil di jalur + profil publik.
	paths = badgePathsOf(t, do(t, "GET", "/api/v1/akspen-badge-paths",
		memberToken, nil))
	seed = findBySlug(paths, "kepenulisan-dasar")
	if seed["earned"] != true || seed["earned_at"] == nil ||
		seed["progress_percent"] != float64(100) {
		t.Fatalf("earned path: %v", seed)
	}
	res = do(t, "GET",
		"/api/v1/users/"+member["username"].(string)+"/profile", "", nil)
	if res.status != 200 {
		t.Fatalf("profile: %d %s", res.status, res.raw)
	}
	profile, _ := res.body["profile"].(map[string]any)
	badges, _ := profile["badges"].([]any)
	if len(badges) != 1 {
		t.Fatalf("profile badges: %v", profile["badges"])
	}
	badge := badges[0].(map[string]any)
	if badge["slug"] != "kepenulisan-dasar" ||
		badge["classification"] != "kepenulisan" ||
		badge["tier"] != float64(1) || badge["earned_at"] == nil {
		t.Fatalf("profile badge shape: %v", badge)
	}
}

func TestAkspenExamAdminCRUD(t *testing.T) {
	setup(t)
	adminToken, _, admin := register(t, "reader", "id")
	makeAdmin(t, admin["id"].(string))
	suffix := fmt.Sprintf("%d", time.Now().UnixNano()%100000000)

	res := do(t, "POST", "/api/v1/admin/akspen-materials", adminToken,
		map[string]any{
			"title": "Materi Ujian Tes " + suffix, "theme": "Tes",
			"body": "Isi materi ujian tes.", "status": "published",
		})
	if res.status != 201 {
		t.Fatalf("create material: %d %s", res.status, res.raw)
	}
	material, _ := res.body["material"].(map[string]any)
	materialID := material["id"].(string)
	materialSlug := material["slug"].(string)

	// Quiz belum diatur: admin dapat objek kosong, member null.
	res = do(t, "GET", "/api/v1/admin/akspen-materials/"+materialID+"/quiz",
		adminToken, nil)
	quiz, _ := res.body["quiz"].(map[string]any)
	if res.status != 200 || quiz["pass_score"] != float64(70) ||
		len(quiz["questions"].([]any)) != 0 {
		t.Fatalf("admin empty quiz: %d %s", res.status, res.raw)
	}
	memberToken, _, _ := register(t, "reader", "id")
	res = do(t, "GET", "/api/v1/akspen-materials/"+materialSlug+"/quiz",
		memberToken, nil)
	if res.status != 200 || res.body["quiz"] != nil {
		t.Fatalf("member no quiz: %d %s", res.status, res.raw)
	}
	res = do(t, "PUT", "/api/v1/admin/akspen-materials/"+materialID+"/quiz",
		adminToken, map[string]any{
			"pass_score": 0, "questions": []any{}})
	if res.status != 400 || res.body["error"] != "invalid_pass_score" {
		t.Fatalf("bad pass score: %d %s", res.status, res.raw)
	}
	res = do(t, "PUT", "/api/v1/admin/akspen-materials/"+materialID+"/quiz",
		adminToken, map[string]any{
			"pass_score": 50,
			"questions": []map[string]any{{
				"question":      "Satu tambah satu?",
				"options":       []string{"Satu", "Dua"},
				"correct_index": 1,
			}},
		})
	if res.status != 200 {
		t.Fatalf("put quiz: %d %s", res.status, res.raw)
	}
	quiz, _ = res.body["quiz"].(map[string]any)
	questions, _ := quiz["questions"].([]any)
	if len(questions) != 1 ||
		questions[0].(map[string]any)["correct_index"] != float64(1) {
		t.Fatalf("admin quiz with key: %v", quiz)
	}

	// Praktik admin + member.
	res = do(t, "PUT",
		"/api/v1/admin/akspen-materials/"+materialID+"/practice",
		adminToken, map[string]any{
			"enabled": true, "prompt": "Tulis praktik.",
			"rubric": []map[string]any{
				{"label": "Isi", "max": 10}},
			"min_words": 2, "max_words": 5,
		})
	if res.status != 200 {
		t.Fatalf("put practice: %d %s", res.status, res.raw)
	}
	res = do(t, "POST",
		"/api/v1/akspen-materials/"+materialSlug+"/practice/submit",
		memberToken, map[string]any{"body": "tiga kata saja"})
	if res.status != 403 || res.body["error"] != "quiz_not_passed" {
		t.Fatalf("practice gated by quiz: %d %s", res.status, res.raw)
	}
	res = submitQuizByText(t, memberToken, materialSlug,
		[]string{"Dua"}, true)
	if res.status != 200 || res.body["passed"] != true {
		t.Fatalf("pass custom quiz: %d %s", res.status, res.raw)
	}
	res = do(t, "POST",
		"/api/v1/akspen-materials/"+materialSlug+"/practice/submit",
		memberToken, map[string]any{"body": "tiga kata saja"})
	if res.status != 201 {
		t.Fatalf("submit custom practice: %d %s", res.status, res.raw)
	}

	// Jalur badge CRUD.
	res = do(t, "POST", "/api/v1/admin/akspen-badge-paths", adminToken,
		map[string]any{
			"name":           "Jalur Tes " + suffix,
			"classification": "tes", "tier": 1,
			"material_ids":      []string{materialID},
			"final_material_id": materialID,
		})
	if res.status != 201 {
		t.Fatalf("create path: %d %s", res.status, res.raw)
	}
	path, _ := res.body["path"].(map[string]any)
	pathID := path["id"].(string)
	if path["slug"] != "jalur-tes-"+suffix ||
		len(path["material_ids"].([]any)) != 1 {
		t.Fatalf("created path: %v", path)
	}
	res = do(t, "POST", "/api/v1/admin/akspen-badge-paths", adminToken,
		map[string]any{
			"name":           "Jalur Tes " + suffix,
			"classification": "tes", "tier": 1,
		})
	if res.status != 409 || res.body["error"] != "badge_path_slug_taken" {
		t.Fatalf("duplicate slug: %d %s", res.status, res.raw)
	}
	res = do(t, "PATCH", "/api/v1/admin/akspen-badge-paths/"+pathID,
		adminToken, map[string]any{"tier": 2, "is_active": false})
	if res.status != 200 {
		t.Fatalf("patch path: %d %s", res.status, res.raw)
	}
	path, _ = res.body["path"].(map[string]any)
	if path["tier"] != float64(2) || path["is_active"] != false ||
		len(path["material_ids"].([]any)) != 1 {
		t.Fatalf("patched path keeps materials: %v", path)
	}
	// Nonaktif: hilang dari daftar member, tetap di admin.
	if findBySlug(badgePathsOf(t, do(t, "GET",
		"/api/v1/akspen-badge-paths", "", nil)),
		"jalur-tes-"+suffix) != nil {
		t.Fatal("inactive path visible to guests")
	}
	if findBySlug(badgePathsOf(t, do(t, "GET",
		"/api/v1/admin/akspen-badge-paths", adminToken, nil)),
		"jalur-tes-"+suffix) == nil {
		t.Fatal("inactive path missing from admin list")
	}
	res = do(t, "DELETE", "/api/v1/admin/akspen-badge-paths/"+pathID,
		adminToken, nil)
	if res.status != 200 || res.body["deleted"] != true {
		t.Fatalf("delete path: %d %s", res.status, res.raw)
	}
	// Bersihkan materi tes supaya hitungan materi seed di test
	// lain tidak berubah (quiz/praktik/kiriman ikut cascade).
	res = do(t, "DELETE", "/api/v1/admin/akspen-materials/"+materialID,
		adminToken, nil)
	if res.status != 200 {
		t.Fatalf("delete test material: %d %s", res.status, res.raw)
	}
}

// Migrasi 000101 diulang tidak menimpa edit admin: quiz yang
// soalnya dikosongkan tetap kosong, pass_score/nama jalur/
// prompt praktik hasil edit tetap, materi syarat yang dihapus
// dari jalur tidak muncul lagi. State dikembalikan seperti
// semula di akhir supaya test lain tidak terpengaruh.
func TestAkspenExamMigrationRerunKeepsAdminEdits(t *testing.T) {
	setup(t)
	ctx := context.Background()
	upSQL, err := os.ReadFile(
		"../../migrations/000101_akspen_exams.up.sql")
	if err != nil {
		t.Fatalf("read migration: %v", err)
	}
	var povID, deskripsiID, pathID string
	if err := testPool.QueryRow(ctx,
		`SELECT (SELECT id::text FROM akspen_materials
		          WHERE slug = 'pov-ruangan'),
		        (SELECT id::text FROM akspen_materials
		          WHERE slug = 'deskripsi'),
		        (SELECT id::text FROM akspen_badge_paths
		          WHERE slug = 'kepenulisan-dasar')`).
		Scan(&povID, &deskripsiID, &pathID); err != nil {
		t.Fatalf("seed ids: %v", err)
	}
	// Simulasi edit admin.
	for _, stmt := range []string{
		`UPDATE akspen_material_quizzes SET pass_score = 55
		  WHERE material_id = '` + povID + `'`,
		`DELETE FROM akspen_quiz_questions
		  WHERE material_id = '` + povID + `'`,
		`UPDATE akspen_badge_paths SET name = 'Nama Edit Admin'
		  WHERE id = '` + pathID + `'`,
		`DELETE FROM akspen_badge_path_materials
		  WHERE path_id = '` + pathID + `'
		    AND material_id = '` + povID + `'`,
		`UPDATE akspen_material_practice
		    SET prompt = 'Prompt edit admin.'
		  WHERE material_id = '` + deskripsiID + `'`,
	} {
		if _, err := testPool.Exec(ctx, stmt); err != nil {
			t.Fatalf("admin edit %q: %v", stmt, err)
		}
	}
	if _, err := testPool.Exec(ctx, string(upSQL)); err != nil {
		t.Fatalf("rerun migration: %v", err)
	}
	var passScore, questionCount, pathMaterials int
	var pathName, prompt string
	if err := testPool.QueryRow(ctx,
		`SELECT (SELECT pass_score FROM akspen_material_quizzes
		          WHERE material_id = $1),
		        (SELECT COUNT(*) FROM akspen_quiz_questions
		          WHERE material_id = $1),
		        (SELECT COUNT(*) FROM akspen_badge_path_materials
		          WHERE path_id = $3),
		        (SELECT name FROM akspen_badge_paths WHERE id = $3),
		        (SELECT prompt FROM akspen_material_practice
		          WHERE material_id = $2)`,
		povID, deskripsiID, pathID).
		Scan(&passScore, &questionCount, &pathMaterials,
			&pathName, &prompt); err != nil {
		t.Fatalf("read after rerun: %v", err)
	}
	if passScore != 55 || questionCount != 0 || pathMaterials != 3 ||
		pathName != "Nama Edit Admin" || prompt != "Prompt edit admin." {
		t.Fatalf("admin edits overwritten: pass=%d questions=%d "+
			"pathMaterials=%d name=%q prompt=%q",
			passScore, questionCount, pathMaterials, pathName, prompt)
	}
	// Pulihkan state seed: hapus baris quiz pov supaya migrasi
	// menanam ulang quiz + 3 soal contohnya, sisanya manual.
	for _, stmt := range []string{
		`DELETE FROM akspen_material_quizzes
		  WHERE material_id = '` + povID + `'`,
		`UPDATE akspen_badge_paths SET name = 'Kepenulisan Dasar'
		  WHERE id = '` + pathID + `'`,
		`INSERT INTO akspen_badge_path_materials
		   (path_id, material_id, sort_order)
		 VALUES ('` + pathID + `', '` + povID + `', 10)
		 ON CONFLICT DO NOTHING`,
		`UPDATE akspen_material_practice SET prompt =
		   'Praktik akhir Kepenulisan Dasar: tulis satu adegan '
		   || 'pendek yang menerapkan gagasan utama materi ini. '
		   || 'Tunjukkan pemahamanmu lewat tulisan, bukan ringkasan '
		   || 'materi.'
		  WHERE material_id = '` + deskripsiID + `'`,
	} {
		if _, err := testPool.Exec(ctx, stmt); err != nil {
			t.Fatalf("restore %q: %v", stmt, err)
		}
	}
	if _, err := testPool.Exec(ctx, string(upSQL)); err != nil {
		t.Fatalf("restore migration rerun: %v", err)
	}
	if err := testPool.QueryRow(ctx,
		`SELECT COUNT(*) FROM akspen_quiz_questions
		  WHERE material_id = $1`, povID).Scan(&questionCount); err != nil {
		t.Fatalf("restored questions: %v", err)
	}
	if questionCount != 3 {
		t.Fatalf("restored pov questions = %d, want 3", questionCount)
	}
}
