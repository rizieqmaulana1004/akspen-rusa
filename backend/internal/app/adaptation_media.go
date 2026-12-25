package app

// Serve media adaptasi: GET /uploads/comics/{name} dan
// GET /uploads/audio/{name} (audit integrasi 2026-12-24).
//
// Keputusan keamanan: TIDAK publik seperti cover/portfolio-publik.
// Halaman komik dan audio bab adalah isi bab berbayar; URL-nya hanya
// diekspos ke viewer entitled (listAdaptationChapters), jadi file-nya
// digate entitlement yang sama di sini — nama file yang bocor atau
// ditebak (nama seed deterministik md5, lihat cmd/seedall) tidak
// membuka isi berbayar, dan file audio delivery VO yang tinggal di
// direktori yang sama (uploads/audio) tidak ikut terekspos karena
// tidak dirujuk bab adaptasi mana pun. Cookie SSO httpOnly ikut
// terkirim pada <img>/<audio> same-site (pola servePortfolioImage /
// servePostImage), jadi gate ini tidak memutus pemutar/pembaca.
//
// Entitled = kreator adaptasi / penulis sumber (termasuk bab draf),
// atau user login pada bab terbit adaptasi terbit dari novel sumber
// publik (gate dewasa sama seperti daftar bab) yang gratis, sudah
// di-unlock, atau — khusus audio — berlangganan VO kreatornya.
// Tamu tidak pernah dapat isi, sama seperti membaca bab. Semua
// penolakan 404 supaya keberadaan file tidak bocor.

import (
	"net/http"
	"os"
	"path/filepath"
	"regexp"

	"github.com/go-chi/chi/v5"
)

// adaptationAudioNameRe: hanya bentuk nama unggahan kita untuk
// audio bab adaptasi (wav/mp3). Ekstensi delivery lain (m4a/ogg/…)
// tidak dilayani rute ini.
var adaptationAudioNameRe = regexp.MustCompile(`^[a-f0-9]{32}\.(wav|mp3)$`)

// adaptationMediaEntitled melaporkan apakah viewer berhak atas file
// media yang dirujuk bab adaptasi lewat matchSQL (kondisi atas alias
// ac/a/n dengan $1 = path publik file, $2 = viewer id, $3 = gate
// dewasa viewer). Satu file bisa dirujuk beberapa bab; cukup satu
// rujukan yang memberi hak.
func (s *server) adaptationMediaEntitled(r *http.Request, matchSQL, publicPath string, audio bool) bool {
	viewer, signedIn := userFromContext(r.Context())
	if !signedIn || isAdmin(viewer) || s.pool == nil {
		// Staff console-only: permukaan pembaca tertutup server-side.
		return false
	}
	subscription := ""
	if audio {
		subscription = `
              OR EXISTS (SELECT 1 FROM vo_subscriptions vs
                          WHERE vs.user_id = $2 AND vs.vo_id = a.creator_id
                            AND vs.starts_at <= now()
                            AND vs.expires_at > now())`
	}
	var entitled bool
	err := s.pool.QueryRow(r.Context(), `
		SELECT EXISTS (
		  SELECT 1
		    FROM adaptation_chapters ac
		    JOIN adaptations a ON a.id = ac.adaptation_id
		    JOIN novels n ON n.id = a.source_novel_id
		   WHERE `+matchSQL+`
		     AND (
		       $2 = a.creator_id OR $2 = n.author_id
		       OR (ac.is_published AND a.status = 'published'
		           AND n.is_public AND n.deleted_at IS NULL
		           AND n.takedown_at IS NULL
		           AND (NOT `+adultNovelPredicate+` OR $3)
		           AND (COALESCE(NULLIF(ac.price_coins, 0),
		                         a.price_per_chapter) = 0
		                OR EXISTS (SELECT 1 FROM adaptation_unlocks au
		                            WHERE au.user_id = $2
		                              AND au.adaptation_chapter_id = ac.id)`+
		subscription+`))
		     ))`,
		publicPath, viewer.ID, viewerShowsAdult(r)).Scan(&entitled)
	if err != nil {
		s.logTransient(err)
		return false // fail closed: error DB tidak membuka isi berbayar
	}
	return entitled
}

// serveComicPage: GET /uploads/comics/{name} — halaman komik hanya
// untuk viewer entitled bab yang merujuknya (lihat header file).
func (s *server) serveComicPage(w http.ResponseWriter, r *http.Request) {
	name := chi.URLParam(r, "name")
	if !coverNameRe.MatchString(name) {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	if !s.adaptationMediaEntitled(r,
		`ac.pages @> jsonb_build_array($1::text)`,
		"/uploads/comics/"+name, false) {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	// Isi berbayar tidak masuk cache bersama; sniff ulang +
	// anti-symlink di serveUploadedImageCache.
	s.serveUploadedImageCache(w, r, "comics", "private, no-store")
}

// serveAdaptationAudio: GET /uploads/audio/{name} — audio bab
// adaptasi hanya untuk viewer entitled (unlock/gratis/langganan VO/
// kreator/penulis sumber), streaming Range seperti audiobook novel.
func (s *server) serveAdaptationAudio(w http.ResponseWriter, r *http.Request) {
	name := chi.URLParam(r, "name")
	if !adaptationAudioNameRe.MatchString(name) {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	if !s.adaptationMediaEntitled(r,
		`ac.audio_url = $1`,
		"/uploads/audio/"+name, true) {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	path := filepath.Join(s.uploadsSubdir("audio"), name)
	// Symlink di direktori upload tidak boleh jadi primitif baca file.
	if info, err := os.Lstat(path); err != nil || !info.Mode().IsRegular() {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	file, err := os.Open(path)
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	// Sniff magic vs ekstensi: byte di disk yang tidak cocok
	// (tampering/tulis parsial) tidak dilayani.
	head := make([]byte, 12)
	n, _ := file.ReadAt(head, 0)
	head = head[:n]
	switch filepath.Ext(name) {
	case ".wav":
		if !(hasPrefixBytes(head, []byte("RIFF")) && len(head) >= 12 &&
			string(head[8:12]) == "WAVE") {
			writeError(w, http.StatusNotFound, "not_found")
			return
		}
	case ".mp3":
		if !isMp3(head) {
			writeError(w, http.StatusNotFound, "not_found")
			return
		}
	}
	extendAudioDeadlines(w)
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Type", audioContentType(name))
	w.Header().Set("Content-Disposition", "inline; filename=\""+name+"\"")
	// ServeContent menangani Range / If-Modified-Since untuk pemutar.
	http.ServeContent(w, r, name, info.ModTime(), file)
}
