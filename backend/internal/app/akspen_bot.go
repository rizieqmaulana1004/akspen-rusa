package app

// Bot WA AKSPEN RUSA (Rinara-MD): tautan akun + quiz + progres
// lewat nomor WhatsApp, memakai logika web yang sama (quiz:
// akspenQuizForUser/submitAkspenQuizForUser di akspen_exams.go;
// progres: akspenMaterialProgress di
// akspen_material_completions.go; verifikasi kata sandi:
// verifyUserPassword di auth.go, sama persis dengan login).
//
// Autentikasi semua endpoint /bot/*: token bersama dari panel
// admin Super User (akspen_bot_token.go; env AKSPEN_BOT_TOKEN
// hanya fallback sebelum panel pernah disimpan) + env yang
// sama di bot, header
// X-Bot-Token (requireAkspenBotToken). Token belum diatur =
// 503 bot_not_configured (fail-closed), token salah = 401
// unauthorized. Bot adalah satu-satunya pemanggil; nomor WA
// di payload/query adalah identitas member yang sudah
// diverifikasi bot dari pengirim pesan, bukan dari isi pesan.
//
// Kontrak API (semua di bawah /api/v1):
//   POST   /bot/link              {phone,email,password}
//                                 -> {ok,username,display_name}
//   DELETE /bot/link              {phone} -> {ok,unlinked}
//   GET    /bot/me?phone=         -> {linked,username,
//                                 display_name,progress:{completed,total}}
//   GET    /bot/quiz/{slug}?phone=
//                                 -> sama web {quiz,session_id,my};
//                                 401 not_linked bila belum taut
//   POST   /bot/quiz/{slug}/submit {phone,answers,session_id}
//                                 -> sama web {score_percent,total,
//                                 passed,pass_score,new_badges}
//   POST   /bot/analyze           {kind,text} -> {reply,kind}
//                                 kind: analisis/dialog/narasi +
//                                 slug tools AI (tanya-ai,
//                                 translate, prompt-latihan,
//                                 judul-blurb, outline-beat,
//                                 koreksi-kalimat,
//                                 sinopsis-pitch-query,
//                                 riset-sitasi-pustaka,
//                                 kuis-pemahaman-teks,
//                                 close-reading-klasik,
//                                 gaya-penulis-klasik) +
//                                 generator premium khusus bot
//                                 (gen-judul, gen-bab, gen-lanjut,
//                                 gen-tokoh, gen-hook,
//                                 gen-ending, gen-world; gerbang
//                                 premium di bot); batas teks
//                                 per kind, lihat
//                                 akspen_bot_analyze.go
//   POST   /bot/cover             {prompt} atau
//                                 {title,genre,synopsis,style}
//                                 -> {image_url,prompt} |
//                                 {b64_json,prompt}; semua
//                                 provider gagal 502
//                                 ai_image_unavailable + prompt
//                                 (akspen_bot_cover.go)
//
// Nomor dinormalisasi server (normalizeAkspenBotPhone) sebelum
// disimpan/dicari, jadi "+62 812-...", "0812...", dan JID
// "62812...@s.whatsapp.net" menunjuk tautan yang sama.

import (
	"context"
	"errors"
	"log"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

// requireAkspenBotToken adalah gerbang semua rute /bot/*,
// dipasang paling luar sebelum rate limit: permintaan tanpa
// token sah tidak menghabiskan jatah rate limit bot (termasuk
// ember kegagalan login tautan per email).
func (s *server) requireAkspenBotToken(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		configured, ok := s.akspenBotTokenOK(r.Context(), r.Header.Get("X-Bot-Token"))
		if !configured {
			writeError(w, http.StatusServiceUnavailable, "bot_not_configured")
			return
		}
		if !ok {
			log.Printf("akspen-rusa: bot ditolak: token tidak cocok (header terisi=%v)",
				strings.TrimSpace(r.Header.Get("X-Bot-Token")) != "")
			writeError(w, http.StatusUnauthorized, "unauthorized")
			return
		}
		next.ServeHTTP(w, r)
	})
}

// normalizeAkspenBotPhone mengubah nomor WA apa adanya menjadi
// digit internasional kanonik (kunci akspen_bot_links.phone):
// JID dibuang domain + suffix perangkatnya, pemisah spasi/-/. /()
// dibuang, awalan + atau 00 dibuang, awalan 0 (format lokal
// Indonesia) diganti 62. Hasil wajib 9-15 digit (batas E.164)
// dan tidak diawali 0.
func normalizeAkspenBotPhone(raw string) (string, bool) {
	phone := strings.TrimSpace(raw)
	if i := strings.IndexByte(phone, '@'); i >= 0 {
		phone = phone[:i]
	}
	if i := strings.IndexByte(phone, ':'); i >= 0 {
		phone = phone[:i]
	}
	var b strings.Builder
	for i, c := range phone {
		switch {
		case c >= '0' && c <= '9':
			b.WriteRune(c)
		case c == '+' && i == 0:
			// Awalan internasional; digit berikutnya yang menentukan.
		case c == ' ' || c == '-' || c == '.' || c == '(' || c == ')':
			// Pemisah tampilan, abaikan.
		default:
			return "", false
		}
	}
	phone = b.String()
	switch {
	case strings.HasPrefix(phone, "00"):
		phone = phone[2:]
	case strings.HasPrefix(phone, "0"):
		phone = "62" + phone[1:]
	}
	if len(phone) < 9 || len(phone) > 15 || phone[0] == '0' {
		return "", false
	}
	return phone, true
}

// akspenBotLinkedUser adalah akun di balik satu nomor WA.
type akspenBotLinkedUser struct {
	ID          string
	Username    *string
	DisplayName string
	// Suspended = penangguhan sedang aktif (sama definisinya
	// dengan login: suspended_at terisi dan suspended_until
	// belum lewat). Quiz menolak akun tertangguh; /bot/me tetap
	// melaporkan tautan + progres supaya bot bisa menjelaskan.
	Suspended bool
}

// resolveAkspenBotLink mencari akun tertaut untuk nomor yang
// sudah dinormalisasi. Belum taut (termasuk akun terhapus
// lunak) = pgx.ErrNoRows.
func (s *server) resolveAkspenBotLink(ctx context.Context,
	phone string) (akspenBotLinkedUser, error) {
	var linked akspenBotLinkedUser
	err := s.pool.QueryRow(ctx,
		`SELECT u.id::text, u.username::text, u.display_name,
		        (u.suspended_at IS NOT NULL
		         AND (u.suspended_until IS NULL
		              OR u.suspended_until > now()))
		   FROM akspen_bot_links l
		   JOIN users u ON u.id = l.user_id
		  WHERE l.phone = $1 AND u.deleted_at IS NULL`,
		phone).Scan(&linked.ID, &linked.Username,
		&linked.DisplayName, &linked.Suspended)
	return linked, err
}

// botLinkedOrError menyelesaikan ?phone=/body phone menjadi akun
// tertaut untuk endpoint quiz: nomor tidak valid 400
// invalid_phone, belum taut 401 not_linked, tertangguh 403
// account_suspended. ok=false berarti respons sudah ditulis.
func (s *server) botLinkedOrError(w http.ResponseWriter, r *http.Request,
	rawPhone string) (akspenBotLinkedUser, bool) {
	phone, valid := normalizeAkspenBotPhone(rawPhone)
	if !valid {
		writeError(w, http.StatusBadRequest, "invalid_phone")
		return akspenBotLinkedUser{}, false
	}
	linked, err := s.resolveAkspenBotLink(r.Context(), phone)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusUnauthorized, "not_linked")
		return akspenBotLinkedUser{}, false
	}
	if err != nil {
		s.serverError(w, err)
		return akspenBotLinkedUser{}, false
	}
	if linked.Suspended {
		writeError(w, http.StatusForbidden, "account_suspended")
		return akspenBotLinkedUser{}, false
	}
	return linked, true
}

// POST /bot/link {phone,email,password} — tautkan nomor WA ke
// akun setelah email+kata sandi terverifikasi sama seperti
// login (bcrypt + dummy hash + akun tertangguh ditolak, lihat
// verifyUserPassword). Nomor yang sudah tertaut akun lain
// berpindah ke akun yang baru terverifikasi ini (upsert per
// phone); kata sandi tidak pernah disimpan/dicatat.
func (s *server) akspenBotLink(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Phone    string `json:"phone"`
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	phone, valid := normalizeAkspenBotPhone(body.Phone)
	if !valid {
		writeError(w, http.StatusBadRequest, "invalid_phone")
		return
	}
	u, _, _, status, code, err := s.verifyUserPassword(
		r.Context(), body.Email, body.Password)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if code != "" {
		writeError(w, status, code)
		return
	}
	if _, err := s.pool.Exec(r.Context(),
		`INSERT INTO akspen_bot_links (phone, user_id)
		 VALUES ($1, $2)
		 ON CONFLICT (phone) DO UPDATE
		   SET user_id = EXCLUDED.user_id, linked_at = now()`,
		phone, u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok": true, "username": u.Username,
		"display_name": u.DisplayName,
	})
}

// DELETE /bot/link {phone} — lepas tautan nomor ini.
// Idempoten: nomor yang memang belum tertaut tetap ok dengan
// unlinked=false.
func (s *server) akspenBotUnlink(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Phone string `json:"phone"`
	}
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	phone, valid := normalizeAkspenBotPhone(body.Phone)
	if !valid {
		writeError(w, http.StatusBadRequest, "invalid_phone")
		return
	}
	tag, err := s.pool.Exec(r.Context(),
		`DELETE FROM akspen_bot_links WHERE phone = $1`, phone)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok": true, "unlinked": tag.RowsAffected() > 0,
	})
}

// GET /bot/me?phone= — status tautan + progres materi akun
// tertaut (definisi progres sama dengan web, lihat
// akspenMaterialProgress). Belum tertaut bukan error: linked
// false, username null, completed 0, total tetap jumlah materi
// tampil publik.
func (s *server) akspenBotMe(w http.ResponseWriter, r *http.Request) {
	phone, valid := normalizeAkspenBotPhone(r.URL.Query().Get("phone"))
	if !valid {
		writeError(w, http.StatusBadRequest, "invalid_phone")
		return
	}
	linked, err := s.resolveAkspenBotLink(r.Context(), phone)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		s.serverError(w, err)
		return
	}
	userID := ""
	var username *string
	displayName := ""
	if err == nil {
		userID = linked.ID
		username = linked.Username
		displayName = linked.DisplayName
	}
	completed, total, err := akspenMaterialProgress(
		r.Context(), s.pool, userID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"linked": userID != "", "username": username,
		"display_name": displayName,
		"progress": map[string]any{
			"completed": completed, "total": total,
		},
	})
}

// GET /bot/quiz/{slug}?phone= — soal + sesi + riwayat akun
// tertaut, persis respons web (akspenQuizForUser).
func (s *server) akspenBotQuiz(w http.ResponseWriter, r *http.Request) {
	linked, ok := s.botLinkedOrError(w, r, r.URL.Query().Get("phone"))
	if !ok {
		return
	}
	payload, status, code, err := s.akspenQuizForUser(
		r.Context(), linked.ID, chi.URLParam(r, "slug"))
	s.writeAkspenQuizResult(w, payload, status, code, err)
}

// POST /bot/quiz/{slug}/submit {phone,answers,session_id} —
// nilai jawaban akun tertaut, persis respons web
// (submitAkspenQuizForUser, termasuk batas attempt harian dan
// award badge).
func (s *server) akspenBotQuizSubmit(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Phone     string `json:"phone"`
		Answers   []int  `json:"answers"`
		SessionID string `json:"session_id"`
	}
	if !decodeStrict(w, r, &body, 16384, false) {
		return
	}
	linked, ok := s.botLinkedOrError(w, r, body.Phone)
	if !ok {
		return
	}
	if body.Answers == nil {
		writeError(w, http.StatusBadRequest, "invalid_answers")
		return
	}
	payload, status, code, err := s.submitAkspenQuizForUser(
		r.Context(), linked.ID, chi.URLParam(r, "slug"),
		body.Answers, body.SessionID)
	s.writeAkspenQuizResult(w, payload, status, code, err)
}
