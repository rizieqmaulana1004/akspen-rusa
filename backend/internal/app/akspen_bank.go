package app

import (
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
)

type akspenBankItem struct {
	ID        string    `json:"id"`
	Kind      string    `json:"kind"`
	Title     string    `json:"title"`
	Category  string    `json:"category"`
	Detail    string    `json:"detail"`
	Status    string    `json:"status"`
	ImageURL  string    `json:"image_url"`
	LinkURL   string    `json:"link_url"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

var akspenBankKinds = map[string]bool{"event": true, "pengajuan": true, "pengumuman": true, "arsip": true}

// bankActionForKind: pengumuman bidang sendiri; pengajuan/
// arsip/event tetap bank_manage.
func bankActionForKind(kind string) adminAction {
	if kind == "pengumuman" {
		return actionAnnouncementsManage
	}
	return actionBankManage
}

func (s *server) adminListAkspenBank(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	kind := r.URL.Query().Get("kind")
	if !akspenBankKinds[kind] {
		writeError(w, http.StatusBadRequest, "invalid_kind")
		return
	}
	if !requireStaffAction(w, u, bankActionForKind(kind)) {
		return
	}
	rows, err := s.pool.Query(r.Context(), `SELECT id::text,kind,title,category,detail,status,image_url,link_url,created_at,updated_at FROM akspen_bank_items WHERE kind=$1 ORDER BY created_at DESC LIMIT 500`, kind)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	items := []akspenBankItem{}
	for rows.Next() {
		var it akspenBankItem
		if err := rows.Scan(&it.ID, &it.Kind, &it.Title, &it.Category, &it.Detail, &it.Status, &it.ImageURL, &it.LinkURL, &it.CreatedAt, &it.UpdatedAt); err != nil {
			s.serverError(w, err)
			return
		}
		items = append(items, it)
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

type akspenBankBody struct {
	Kind     string `json:"kind"`
	Title    string `json:"title"`
	Category string `json:"category"`
	Detail   string `json:"detail"`
	Status   string `json:"status"`
	ImageURL string `json:"image_url"`
	LinkURL  string `json:"link_url"`
}

// Gambar pengumuman: hasil unggahan sendiri atau URL http(s).
// Link tujuan: http(s) luar atau path internal web ini.
func validAkspenBankMedia(b *akspenBankBody) bool {
	b.ImageURL = strings.TrimSpace(b.ImageURL)
	b.LinkURL = strings.TrimSpace(b.LinkURL)
	if len(b.ImageURL) > 1000 || len(b.LinkURL) > 1000 {
		return false
	}
	if b.ImageURL != "" && !validOwnImageURL(b.ImageURL, "") &&
		!strings.HasPrefix(b.ImageURL, "/uploads/") {
		u, err := url.Parse(b.ImageURL)
		if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
			return false
		}
	}
	if b.LinkURL != "" {
		if strings.HasPrefix(b.LinkURL, "/") && !strings.HasPrefix(b.LinkURL, "//") {
			return true
		}
		u, err := url.Parse(b.LinkURL)
		if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
			return false
		}
	}
	return true
}

func (s *server) adminCreateAkspenBank(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var b akspenBankBody
	if !decodeStrict(w, r, &b, 16384, false) {
		return
	}
	b.Title = strings.TrimSpace(b.Title)
	if !akspenBankKinds[b.Kind] || b.Title == "" || !validAkspenBankMedia(&b) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if !requireStaffAction(w, u, bankActionForKind(b.Kind)) {
		return
	}
	if b.Status == "" {
		// Pengumuman admin langsung terbit supaya popup
		// pas buka web muncul; status Draf buat menyembunyikan.
		if b.Kind == "pengumuman" {
			b.Status = "Terbit"
		} else {
			b.Status = "Draf"
		}
	}
	var it akspenBankItem
	err := s.pool.QueryRow(r.Context(), `INSERT INTO akspen_bank_items(kind,title,category,detail,status,image_url,link_url) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id::text,kind,title,category,detail,status,image_url,link_url,created_at,updated_at`, b.Kind, b.Title, b.Category, b.Detail, b.Status, b.ImageURL, b.LinkURL).Scan(&it.ID, &it.Kind, &it.Title, &it.Category, &it.Detail, &it.Status, &it.ImageURL, &it.LinkURL, &it.CreatedAt, &it.UpdatedAt)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"item": it})
}

func (s *server) adminPatchAkspenBank(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var b akspenBankBody
	if !decodeStrict(w, r, &b, 16384, false) {
		return
	}
	if strings.TrimSpace(b.Title) == "" || !validAkspenBankMedia(&b) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	// Izin mengikuti kind baris tersimpan, bukan kind kiriman:
	// admin pengumuman tidak bisa mengedit pengajuan dengan
	// mengaku kind=pengumuman, dan kind tidak bisa dipindah.
	var kindTersimpan string
	err := s.pool.QueryRow(r.Context(),
		`SELECT kind FROM akspen_bank_items WHERE id=$1`,
		chi.URLParam(r, "id")).Scan(&kindTersimpan)
	if err != nil {
		writeError(w, http.StatusNotFound, "bank_item_not_found")
		return
	}
	if b.Kind != "" && b.Kind != kindTersimpan {
		writeError(w, http.StatusBadRequest, "invalid_kind")
		return
	}
	if !requireStaffAction(w, u, bankActionForKind(kindTersimpan)) {
		return
	}
	var it akspenBankItem
	err = s.pool.QueryRow(r.Context(), `UPDATE akspen_bank_items SET title=$2,category=$3,detail=$4,status=$5,image_url=$6,link_url=$7,updated_at=now() WHERE id=$1 RETURNING id::text,kind,title,category,detail,status,image_url,link_url,created_at,updated_at`, chi.URLParam(r, "id"), strings.TrimSpace(b.Title), b.Category, b.Detail, b.Status, b.ImageURL, b.LinkURL).Scan(&it.ID, &it.Kind, &it.Title, &it.Category, &it.Detail, &it.Status, &it.ImageURL, &it.LinkURL, &it.CreatedAt, &it.UpdatedAt)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"item": it})
}

func (s *server) adminDeleteAkspenBank(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var kindTersimpan string
	err := s.pool.QueryRow(r.Context(),
		`SELECT kind FROM akspen_bank_items WHERE id=$1`,
		chi.URLParam(r, "id")).Scan(&kindTersimpan)
	if err != nil {
		writeError(w, http.StatusNotFound, "bank_item_not_found")
		return
	}
	if !requireStaffAction(w, u, bankActionForKind(kindTersimpan)) {
		return
	}
	if _, err := s.pool.Exec(r.Context(), `DELETE FROM akspen_bank_items WHERE id=$1`, chi.URLParam(r, "id")); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// Pengumuman publik buat popup pas buka web (Rizieq,
// 2026-12-26): hanya yang Terbit/Aktif, terbaru dulu.
// Pengajuan/Arsip tetap data internal admin, tidak keluar.
//
// Link eksternal (mis. undangan grup WhatsApp) TIDAK dikirim
// mentah di JSON publik: popup memang mengajak tamu gabung,
// jadi link tidak boleh dikunci di balik login, tapi JSON
// publik yang bisa di-scrape massal membuat link grup panen
// bot spam. Komprominya: link_url publik menunjuk endpoint
// klik /akspen-announcements/{id}/go (rate-limited, no-store)
// yang me-redirect ke tujuan asli saat benar-benar diklik.
// Popup lama tetap jalan tanpa perubahan frontend karena
// link_url tetap URL yang bisa diklik; yang hilang hanya
// paparan link mentah ke scraper/indexer. Link internal
// (path /...) tetap apa adanya.
func (s *server) listPublicAkspenAnnouncements(w http.ResponseWriter, r *http.Request) {
	rows, err := s.pool.Query(r.Context(), `SELECT id::text,kind,title,category,detail,status,image_url,link_url,created_at,updated_at FROM akspen_bank_items WHERE kind='pengumuman' AND status IN ('Terbit','Aktif') ORDER BY created_at DESC LIMIT 5`)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	items := []akspenBankItem{}
	for rows.Next() {
		var it akspenBankItem
		if err := rows.Scan(&it.ID, &it.Kind, &it.Title, &it.Category, &it.Detail, &it.Status, &it.ImageURL, &it.LinkURL, &it.CreatedAt, &it.UpdatedAt); err != nil {
			s.serverError(w, err)
			return
		}
		it.LinkURL = publicAnnouncementLink(it.ID, it.LinkURL)
		items = append(items, it)
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

// publicAnnouncementLink menyamarkan link eksternal jadi
// endpoint klik; link internal/kosong diteruskan apa adanya.
func publicAnnouncementLink(id, link string) string {
	link = strings.TrimSpace(link)
	if link == "" || strings.HasPrefix(link, "/") {
		return link
	}
	return "/api/v1/akspen-announcements/" + id + "/go"
}

// GET /akspen-announcements/{id}/go — klik popup pengumuman.
// Publik (tamu harus bisa gabung grup), tapi rate-limited per
// IP di route dan tidak bisa di-cache/diindeks tujuannya.
func (s *server) akspenAnnouncementGo(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	var link string
	err := s.pool.QueryRow(r.Context(),
		`SELECT link_url FROM akspen_bank_items
		  WHERE id = $1 AND kind = 'pengumuman'
		    AND status IN ('Terbit','Aktif')`, id).Scan(&link)
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	link = strings.TrimSpace(link)
	if link == "" {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	if !strings.HasPrefix(link, "/") {
		u, perr := url.Parse(link)
		if perr != nil || (u.Scheme != "http" && u.Scheme != "https") ||
			u.Host == "" {
			writeError(w, http.StatusNotFound, "not_found")
			return
		}
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("X-Robots-Tag", "noindex, nofollow")
	http.Redirect(w, r, link, http.StatusFound)
}
