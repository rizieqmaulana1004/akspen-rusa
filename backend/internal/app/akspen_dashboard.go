package app

// Dashboard Ringkasan panel admin AKSPEN RUSA (Rizieq,
// 2026-12-26: "halaman ringkasan admin harusnya selayaknya
// dashboard admin, ada statistik member online, member
// terdaftar, deteksi bot, deteksi copas, dll").
// Satu endpoint agregat data server asli, tanpa angka contoh:
// - member: terdaftar, baru 7 hari, banned, online 15 menit
//   terakhir + aktif 24 jam (user_signals.last_seen_at).
// - keamanan: flag bot/scraper terbuka, sinyal copas
//   (copy_attempt/context_menu/devtools 7 hari), flag
//   plagiarisme terbuka, throttle IP aktif.
// - belajar: materi, tes (percobaan + lulus), praktik
//   (menunggu dinilai + lulus), badge terbit + jalur.
// - AI: chat hari ini + 7 hari (role user), member pemakai.
// - lain: kode akses aktif, email belum dibaca, pengajuan
//   menunggu, komentar materi 7 hari.

import (
	"encoding/json"
	"net/http"
)

func (s *server) adminAkspenDashboard(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	// Nama/email/copas member: Admin biasa hanya dengan
	// izin dashboard_read eksplisit.
	if !requireStaffAction(w, u, actionDashboardRead) {
		return
	}
	var d struct {
		MemberTotal    int64 `json:"member_total"`
		MemberBaru7    int64 `json:"member_baru_7hari"`
		MemberBanned   int64 `json:"member_banned"`
		MemberOnline   int64 `json:"member_online"`
		MemberAktif24  int64 `json:"member_aktif_24jam"`
		BotFlag        int64 `json:"bot_flag_terbuka"`
		CopasSinyal7   int64 `json:"copas_sinyal_7hari"`
		CopasMember7   int64 `json:"copas_member_7hari"`
		PlagiatFlag    int64 `json:"plagiat_flag_terbuka"`
		ThrottleAktif  int64 `json:"throttle_aktif"`
		Materi         int64 `json:"materi"`
		TesPercobaan   int64 `json:"tes_percobaan"`
		TesLulus       int64 `json:"tes_lulus"`
		PraktikAntre   int64 `json:"praktik_menunggu"`
		PraktikLulus   int64 `json:"praktik_lulus"`
		BadgeTerbit    int64 `json:"badge_terbit"`
		JalurBadge     int64 `json:"jalur_badge"`
		AIHariIni      int64 `json:"ai_hari_ini"`
		AI7Hari        int64 `json:"ai_7hari"`
		AIMember7      int64 `json:"ai_member_7hari"`
		KodeAktif      int64 `json:"kode_akses_aktif"`
		EmailBelumBaca int64 `json:"email_belum_dibaca"`
		Pengajuan      int64 `json:"pengajuan_menunggu"`
		Komentar7      int64 `json:"komentar_7hari"`
	}
	err := s.pool.QueryRow(r.Context(), `
SELECT
 (SELECT count(*) FROM users WHERE deleted_at IS NULL),
 (SELECT count(*) FROM users WHERE deleted_at IS NULL AND created_at > now() - interval '7 days'),
 (SELECT count(*) FROM users WHERE deleted_at IS NULL AND suspended_at IS NOT NULL),
 (SELECT count(DISTINCT user_id) FROM user_signals WHERE last_seen_at > now() - interval '15 minutes'),
 (SELECT count(DISTINCT user_id) FROM user_signals WHERE last_seen_at > now() - interval '24 hours'),
 (SELECT count(*) FROM coin_abuse_flags WHERE status='open' AND reason='scraper_bot'),
 (SELECT coalesce(sum(total),0) FROM (
    SELECT count(*) AS total FROM akspen_copas_events WHERE created_at > now() - interval '7 days' GROUP BY user_id HAVING count(*) >= 3
    UNION ALL
    SELECT sum(seen_count) FROM user_signals WHERE signal_type IN ('copy_attempt','context_menu','devtools') AND last_seen_at > now() - interval '7 days'
      AND user_id NOT IN (SELECT user_id FROM akspen_copas_events WHERE created_at > now() - interval '7 days')
    GROUP BY user_id HAVING sum(seen_count) >= 3) t),
 (SELECT count(*) FROM (
    SELECT user_id FROM akspen_copas_events WHERE created_at > now() - interval '7 days' GROUP BY user_id HAVING count(*) >= 3
    UNION
    SELECT user_id FROM user_signals WHERE signal_type IN ('copy_attempt','context_menu','devtools') AND last_seen_at > now() - interval '7 days'
      AND user_id NOT IN (SELECT user_id FROM akspen_copas_events WHERE created_at > now() - interval '7 days')
    GROUP BY user_id HAVING sum(seen_count) >= 3) t),
 (SELECT count(*) FROM coin_abuse_flags WHERE status='open' AND reason='plagiarism'),
 (SELECT count(*) FROM abuse_throttles WHERE expires_at > now()),
 (SELECT count(*) FROM akspen_materials),
 (SELECT count(*) FROM akspen_quiz_attempts),
 (SELECT count(*) FROM akspen_quiz_attempts WHERE passed),
 (SELECT count(*) FROM akspen_practice_submissions WHERE status='pending'),
 (SELECT count(*) FROM akspen_practice_submissions WHERE status='passed'),
 (SELECT count(*) FROM akspen_user_badges),
 (SELECT count(*) FROM akspen_badge_paths),
 (SELECT count(*) FROM akspen_ai_messages WHERE role='user' AND created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta'),
 (SELECT count(*) FROM akspen_ai_messages WHERE role='user' AND created_at > now() - interval '7 days'),
 (SELECT count(DISTINCT user_id) FROM akspen_ai_messages WHERE role='user' AND created_at > now() - interval '7 days'),
 (SELECT count(*) FROM akspen_access_codes WHERE is_active AND (expires_at IS NULL OR expires_at > now())),
 (SELECT count(*) FROM akspen_emails WHERE direction='in' AND NOT is_read),
 (SELECT count(*) FROM akspen_bank_items WHERE kind='pengajuan' AND status='Menunggu'),
 (SELECT count(*) FROM akspen_material_comments WHERE created_at > now() - interval '7 days')`).Scan(
		&d.MemberTotal, &d.MemberBaru7, &d.MemberBanned, &d.MemberOnline, &d.MemberAktif24,
		&d.BotFlag, &d.CopasSinyal7, &d.CopasMember7, &d.PlagiatFlag, &d.ThrottleAktif,
		&d.Materi, &d.TesPercobaan, &d.TesLulus, &d.PraktikAntre, &d.PraktikLulus,
		&d.BadgeTerbit, &d.JalurBadge, &d.AIHariIni, &d.AI7Hari, &d.AIMember7,
		&d.KodeAktif, &d.EmailBelumBaca, &d.Pengajuan, &d.Komentar7)
	if err != nil {
		s.serverError(w, err)
		return
	}
	// Member online terbaru (nama saja, maks 8).
	type online struct {
		Nama     string `json:"nama"`
		Username string `json:"username"`
		Terakhir string `json:"terakhir"`
	}
	daftar := []online{}
	rows, err := s.pool.Query(r.Context(), `
SELECT u.display_name, coalesce(u.username,''), max(s.last_seen_at)::text
FROM user_signals s JOIN users u ON u.id = s.user_id
WHERE s.last_seen_at > now() - interval '24 hours' AND u.deleted_at IS NULL
GROUP BY u.id, u.display_name, u.username
ORDER BY max(s.last_seen_at) DESC LIMIT 8`)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var o online
			if rows.Scan(&o.Nama, &o.Username, &o.Terakhir) == nil {
				daftar = append(daftar, o)
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"stats": d, "online": daftar, "copas": s.copasTerdeteksi(r)})
}

// copasTerdeteksi: member dengan >= 3 percobaan copas 7 hari
// terakhir (Rizieq, 2026-12-26), lengkap nama lengkap, email,
// tempat copas + cuplikan yang dicoba disalin. Sinyal lama
// (user_signals, tanpa lokasi) jadi cadangan buat member yang
// belum punya event tercatat.
func (s *server) copasTerdeteksi(r *http.Request) []map[string]any {
	type tempat struct {
		Path     string `json:"path"`
		Judul    string `json:"judul"`
		Cuplikan string `json:"cuplikan"`
		Jenis    string `json:"jenis"`
		Jumlah   int64  `json:"jumlah"`
		Terakhir string `json:"terakhir"`
	}
	type orang struct {
		NamaLengkap string   `json:"nama_lengkap"`
		Username    string   `json:"username"`
		Email       string   `json:"email"`
		Total       int64    `json:"total"`
		Terakhir    string   `json:"terakhir"`
		Tempat      []tempat `json:"tempat"`
	}
	hasil := []map[string]any{}
	rows, err := s.pool.Query(r.Context(), `
WITH per_user AS (
  SELECT user_id, count(*) AS total, max(created_at) AS terakhir
  FROM akspen_copas_events
  WHERE created_at > now() - interval '7 days'
  GROUP BY user_id HAVING count(*) >= 3
)
SELECT coalesce(nullif(u.full_name,''), u.display_name), coalesce(u.username,''),
       u.email::text, p.total, p.terakhir::text,
       coalesce((SELECT json_agg(x ORDER BY x.terakhir DESC) FROM (
         SELECT e.path, e.page_title AS judul, e.snippet AS cuplikan,
                e.kind AS jenis, count(*) AS jumlah, max(e.created_at)::text AS terakhir
         FROM akspen_copas_events e
         WHERE e.user_id = p.user_id AND e.created_at > now() - interval '7 days'
         GROUP BY e.path, e.page_title, e.snippet, e.kind
         ORDER BY max(e.created_at) DESC LIMIT 10) x), '[]'::json)::text
FROM per_user p JOIN users u ON u.id = p.user_id
WHERE u.deleted_at IS NULL
ORDER BY p.total DESC, p.terakhir DESC LIMIT 50`)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var o orang
			var tempatJSON string
			if rows.Scan(&o.NamaLengkap, &o.Username, &o.Email, &o.Total, &o.Terakhir, &tempatJSON) == nil {
				o.Tempat = []tempat{}
				_ = json.Unmarshal([]byte(tempatJSON), &o.Tempat)
				hasil = append(hasil, map[string]any{
					"nama_lengkap": o.NamaLengkap, "username": o.Username,
					"email": o.Email, "total": o.Total, "terakhir": o.Terakhir,
					"tempat": o.Tempat,
				})
			}
		}
	}
	// Cadangan sinyal lama: >= 3, belum ada event, lokasi tidak
	// tercatat (jujur, bukan dikarang).
	rows2, err := s.pool.Query(r.Context(), `
SELECT coalesce(nullif(u.full_name,''), u.display_name), coalesce(u.username,''),
       u.email::text, sum(s.seen_count), max(s.last_seen_at)::text
FROM user_signals s JOIN users u ON u.id = s.user_id
WHERE s.signal_type IN ('copy_attempt','context_menu','devtools')
  AND s.last_seen_at > now() - interval '7 days' AND u.deleted_at IS NULL
  AND s.user_id NOT IN (SELECT user_id FROM akspen_copas_events WHERE created_at > now() - interval '7 days')
GROUP BY u.id, u.full_name, u.display_name, u.username, u.email
HAVING sum(s.seen_count) >= 3
ORDER BY sum(s.seen_count) DESC LIMIT 50`)
	if err == nil {
		defer rows2.Close()
		for rows2.Next() {
			var o orang
			if rows2.Scan(&o.NamaLengkap, &o.Username, &o.Email, &o.Total, &o.Terakhir) == nil {
				hasil = append(hasil, map[string]any{
					"nama_lengkap": o.NamaLengkap, "username": o.Username,
					"email": o.Email, "total": o.Total, "terakhir": o.Terakhir,
					"tempat": []tempat{{Path: "", Judul: "Tidak tercatat (sinyal lama)", Cuplikan: "", Jenis: "copy_attempt", Jumlah: o.Total, Terakhir: o.Terakhir}},
				})
			}
		}
	}
	return hasil
}
