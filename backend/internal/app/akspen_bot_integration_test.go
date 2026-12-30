package app_test

// Integrasi bot WA (000134): gerbang token, taut/lepas akun,
// /bot/me + progres, quiz + submit lewat nomor tertaut memakai
// inti quiz web yang sama, dan penolakan akun tertangguh.
// Butuh TEST_DATABASE_URL (setup); tanpa itu skip.

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"testing"
)

const botTestToken = "token-bot-tes"

// doBot seperti do() tapi autentikasi X-Bot-Token, bukan Bearer.
func doBot(t *testing.T, method, path, botToken string, payload any) response {
	t.Helper()
	var reader io.Reader
	if payload != nil {
		b, err := json.Marshal(payload)
		if err != nil {
			t.Fatalf("marshal payload: %v", err)
		}
		reader = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, testServer.URL+path, reader)
	if err != nil {
		t.Fatalf("new request: %v", err)
	}
	if payload != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if botToken != "" {
		req.Header.Set("X-Bot-Token", botToken)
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

func TestAkspenBotLinkQuizProgressFlow(t *testing.T) {
	setup(t)
	t.Setenv("AKSPEN_BOT_TOKEN", botTestToken)

	// Gerbang token: tanpa/salah = 401 sebelum handler apa pun.
	if res := doBot(t, "GET", "/api/v1/bot/me?phone=6281234567890", "", nil); res.status != 401 {
		t.Fatalf("tanpa token: %d %s", res.status, res.raw)
	}
	if res := doBot(t, "GET", "/api/v1/bot/me?phone=6281234567890", "salah", nil); res.status != 401 {
		t.Fatalf("token salah: %d %s", res.status, res.raw)
	}

	// Member baru; email/username diketahui dari body register.
	body := registerBodyFor("reader")
	res := do(t, "POST", "/api/v1/auth/register", "", body)
	if res.status != http.StatusCreated {
		t.Fatalf("register: %d %s", res.status, res.raw)
	}
	member, _ := res.body["user"].(map[string]any)
	email, _ := body["email"].(string)
	username, _ := body["username"].(string)
	userID, _ := member["id"].(string)
	if email == "" || username == "" || userID == "" {
		t.Fatalf("register shape: %s", res.raw)
	}

	// Slug materi ber-quiz dari jalur seed, sama seperti test ujian.
	paths := badgePathsOf(t, do(t, "GET", "/api/v1/akspen-badge-paths", "", nil))
	seed := findBySlug(paths, "kepenulisan-dasar")
	materials, _ := seed["materials"].([]any)
	if len(materials) == 0 {
		t.Fatalf("seed materials kosong: %v", seed)
	}
	slug, _ := materials[0].(map[string]any)["slug"].(string)
	if slug == "" {
		t.Fatalf("seed slug kosong: %v", materials[0])
	}

	// Belum tertaut: me linked=false, quiz 401 not_linked.
	res = doBot(t, "GET", "/api/v1/bot/me?phone=081234567890", botTestToken, nil)
	progress, _ := res.body["progress"].(map[string]any)
	if res.status != 200 || res.body["linked"] != false ||
		progress["completed"] != float64(0) || progress["total"] == float64(0) {
		t.Fatalf("me belum tertaut: %d %s", res.status, res.raw)
	}
	total := progress["total"]
	res = doBot(t, "GET", "/api/v1/bot/quiz/"+slug+"?phone=6281234567890",
		botTestToken, nil)
	if res.status != 401 || res.body["error"] != "not_linked" {
		t.Fatalf("quiz belum tertaut: %d %s", res.status, res.raw)
	}

	// Kata sandi salah = 401 invalid_credentials, tidak menaut.
	res = doBot(t, "POST", "/api/v1/bot/link", botTestToken, map[string]any{
		"phone": "081234567890", "email": email, "password": "salah-12345",
	})
	if res.status != 401 || res.body["error"] != "invalid_credentials" {
		t.Fatalf("link kata sandi salah: %d %s", res.status, res.raw)
	}

	// Taut dengan format lokal; baca kembali dengan format +62
	// dan JID — normalisasi membuat ketiganya tautan yang sama.
	res = doBot(t, "POST", "/api/v1/bot/link", botTestToken, map[string]any{
		"phone": "0812-3456-7890", "email": email,
		"password": "password-tes-123",
	})
	if res.status != 200 || res.body["ok"] != true ||
		res.body["username"] != username || res.body["display_name"] == "" {
		t.Fatalf("link: %d %s", res.status, res.raw)
	}
	displayName := res.body["display_name"]
	res = doBot(t, "GET", "/api/v1/bot/me?phone=%2B6281234567890",
		botTestToken, nil)
	progress, _ = res.body["progress"].(map[string]any)
	if res.status != 200 || res.body["linked"] != true ||
		res.body["username"] != username ||
		res.body["display_name"] != displayName ||
		progress["completed"] != float64(0) || progress["total"] != total {
		t.Fatalf("me tertaut: %d %s", res.status, res.raw)
	}

	// Quiz lewat JID: soal tanpa kunci + sesi + riwayat kosong.
	res = doBot(t, "GET",
		"/api/v1/bot/quiz/"+slug+"?phone=6281234567890@s.whatsapp.net",
		botTestToken, nil)
	quiz, _ := res.body["quiz"].(map[string]any)
	questions, _ := quiz["questions"].([]any)
	my, _ := res.body["my"].(map[string]any)
	sessionID, _ := res.body["session_id"].(string)
	if res.status != 200 || len(questions) != len(seedQuizCorrectTexts) ||
		sessionID == "" || my["attempts"] != float64(0) ||
		my["passed"] != false {
		t.Fatalf("bot quiz: %d %s", res.status, res.raw)
	}
	answers := make([]int, len(questions))
	for i, raw := range questions {
		q, _ := raw.(map[string]any)
		if _, bocor := q["correct_index"]; bocor {
			t.Fatalf("kunci jawaban bocor: %s", res.raw)
		}
		options, _ := q["options"].([]any)
		answers[i] = -1
		for j, opt := range options {
			if opt == seedQuizCorrectTexts[i] {
				answers[i] = j
			}
		}
		if answers[i] < 0 {
			t.Fatalf("opsi benar soal %d tidak ketemu: %s", i, res.raw)
		}
	}

	// Submit benar: lulus 100, sesi sekali pakai.
	submit := map[string]any{
		"phone": "6281234567890", "answers": answers,
		"session_id": sessionID,
	}
	res = doBot(t, "POST", "/api/v1/bot/quiz/"+slug+"/submit",
		botTestToken, submit)
	if res.status != 200 || res.body["score_percent"] != float64(100) ||
		res.body["passed"] != true || res.body["pass_score"] != float64(70) ||
		res.body["total"] != float64(len(questions)) {
		t.Fatalf("bot submit: %d %s", res.status, res.raw)
	}
	if _, ok := res.body["new_badges"].([]any); !ok {
		t.Fatalf("new_badges bukan array: %s", res.raw)
	}
	res = doBot(t, "POST", "/api/v1/bot/quiz/"+slug+"/submit",
		botTestToken, submit)
	if res.status != 400 || res.body["error"] != "invalid_session" {
		t.Fatalf("submit sesi dipakai ulang: %d %s", res.status, res.raw)
	}

	// Progres naik satu materi selesai.
	res = doBot(t, "GET", "/api/v1/bot/me?phone=6281234567890",
		botTestToken, nil)
	progress, _ = res.body["progress"].(map[string]any)
	if progress["completed"] != float64(1) || progress["total"] != total {
		t.Fatalf("progres sesudah lulus: %s", res.raw)
	}

	// Tertangguh: quiz ditolak 403 dan taut ulang pun ditolak,
	// walau tautan lama masih ada.
	if _, err := testPool.Exec(context.Background(),
		`UPDATE users SET suspended_at = now(), suspended_until = NULL
		  WHERE id = $1`, userID); err != nil {
		t.Fatalf("suspend member: %v", err)
	}
	res = doBot(t, "GET", "/api/v1/bot/quiz/"+slug+"?phone=6281234567890",
		botTestToken, nil)
	if res.status != 403 || res.body["error"] != "account_suspended" {
		t.Fatalf("quiz tertangguh: %d %s", res.status, res.raw)
	}
	res = doBot(t, "POST", "/api/v1/bot/link", botTestToken, map[string]any{
		"phone": "6281234567890", "email": email,
		"password": "password-tes-123",
	})
	if res.status != 403 || res.body["error"] != "account_suspended" {
		t.Fatalf("link tertangguh: %d %s", res.status, res.raw)
	}
	if _, err := testPool.Exec(context.Background(),
		`UPDATE users SET suspended_at = NULL WHERE id = $1`,
		userID); err != nil {
		t.Fatalf("unsuspend member: %v", err)
	}

	// Lepas tautan: idempoten, sesudahnya quiz kembali not_linked.
	res = doBot(t, "DELETE", "/api/v1/bot/link", botTestToken,
		map[string]any{"phone": "081234567890"})
	if res.status != 200 || res.body["ok"] != true ||
		res.body["unlinked"] != true {
		t.Fatalf("unlink: %d %s", res.status, res.raw)
	}
	res = doBot(t, "DELETE", "/api/v1/bot/link", botTestToken,
		map[string]any{"phone": "6281234567890"})
	if res.status != 200 || res.body["unlinked"] != false {
		t.Fatalf("unlink ulang: %d %s", res.status, res.raw)
	}
	res = doBot(t, "GET", "/api/v1/bot/quiz/"+slug+"?phone=6281234567890",
		botTestToken, nil)
	if res.status != 401 || res.body["error"] != "not_linked" {
		t.Fatalf("quiz sesudah unlink: %d %s", res.status, res.raw)
	}
}
