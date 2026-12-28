package app

// Bookmark materi AKSPEN RUSA (000129, Rizieq 2026-12-28:
// "bukan cuma novel aja yang bisa di simpen, tapi materi
// juga"). Pola sama dengan bookmark novel
// (akspen_novel_interactions.go): wajib login, POST menambah /
// DELETE melepas, keduanya idempoten. Menyimpan hanya materi
// yang sedang tampil publik (terbit dan jadwalnya sudah due);
// materi belum due / tidak ada sama-sama 404 material_not_found
// supaya jadwal admin tidak bocor. Melepas selalu boleh selama
// materinya ada, walau admin menjadwalkannya ulang ke masa
// depan sesudah dibookmark. Daftar bookmark saya hanya memuat
// materi yang sedang tampil publik (bookmark-nya tetap
// tersimpan dan muncul lagi saat materinya tampil lagi).

import (
	"errors"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

// akspenMaterialVisible adalah syarat materi tampil publik
// (alias m = akspen_materials): langsung terbit atau jadwal
// publish-nya sudah due.
const akspenMaterialVisible = `(m.scheduled_at IS NULL OR m.scheduled_at <= now())`

func (s *server) bookmarkAkspenMaterial(w http.ResponseWriter, r *http.Request) {
	s.setAkspenMaterialBookmark(w, r, true)
}

func (s *server) unbookmarkAkspenMaterial(w http.ResponseWriter, r *http.Request) {
	s.setAkspenMaterialBookmark(w, r, false)
}

func (s *server) setAkspenMaterialBookmark(w http.ResponseWriter, r *http.Request, save bool) {
	viewer, _ := userFromContext(r.Context())
	slug := chi.URLParam(r, "slug")
	query := `SELECT m.id::text FROM akspen_materials m WHERE m.slug = $1`
	if save {
		query += ` AND ` + akspenMaterialVisible
	}
	var materialID string
	err := s.pool.QueryRow(r.Context(), query, slug).Scan(&materialID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "material_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if save {
		_, err = s.pool.Exec(r.Context(), `
			INSERT INTO akspen_material_bookmarks (user_id, material_id)
			VALUES ($1, $2)
			ON CONFLICT (user_id, material_id) DO NOTHING`,
			viewer.ID, materialID)
	} else {
		_, err = s.pool.Exec(r.Context(), `
			DELETE FROM akspen_material_bookmarks
			 WHERE user_id = $1 AND material_id = $2`,
			viewer.ID, materialID)
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"bookmarked": save})
}

type akspenMaterialBookmark struct {
	ID           string    `json:"id"`
	Slug         string    `json:"slug"`
	Title        string    `json:"title"`
	Theme        string    `json:"theme"`
	TypeName     *string   `json:"type_name"`
	TypeSlug     *string   `json:"type_slug"`
	ImageURL     string    `json:"image_url"`
	Level        string    `json:"level"`
	BookmarkedAt time.Time `json:"bookmarked_at"`
}

// GET /akspen-materials/bookmarks — materi tersimpan member yang
// login, terbaru disimpan dulu. limit/offset gaya rumah
// (akspenPagination, maks 60).
func (s *server) listMyAkspenMaterialBookmarks(w http.ResponseWriter, r *http.Request) {
	viewer, _ := userFromContext(r.Context())
	limit, offset := akspenPagination(r)
	var total int64
	if err := s.pool.QueryRow(r.Context(), `
		SELECT COUNT(*)
		  FROM akspen_material_bookmarks b
		  JOIN akspen_materials m ON m.id = b.material_id
		 WHERE b.user_id = $1 AND `+akspenMaterialVisible,
		viewer.ID).Scan(&total); err != nil {
		s.serverError(w, err)
		return
	}
	rows, err := s.pool.Query(r.Context(), `
		SELECT m.id::text, m.slug, m.title, m.theme, t.name, t.slug,
		       m.image_url, m.level, b.created_at
		  FROM akspen_material_bookmarks b
		  JOIN akspen_materials m ON m.id = b.material_id
		  LEFT JOIN akspen_material_types t ON t.id = m.type_id
		 WHERE b.user_id = $1 AND `+akspenMaterialVisible+`
		 ORDER BY b.created_at DESC, m.id
		 LIMIT $2 OFFSET $3`, viewer.ID, limit, offset)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	materials := []akspenMaterialBookmark{}
	for rows.Next() {
		var b akspenMaterialBookmark
		if err := rows.Scan(&b.ID, &b.Slug, &b.Title, &b.Theme,
			&b.TypeName, &b.TypeSlug, &b.ImageURL, &b.Level,
			&b.BookmarkedAt); err != nil {
			s.serverError(w, err)
			return
		}
		materials = append(materials, b)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"materials": materials, "total": total,
		"limit": limit, "offset": offset,
	})
}

// markAkspenMaterialBookmarks mengisi bookmarked_by_me pada
// daftar/detail materi publik untuk penonton login (optionalAuth);
// tamu tetap false semua. Satu query per respons, bukan per baris.
func (s *server) markAkspenMaterialBookmarks(r *http.Request, materials []akspenMaterial) error {
	viewer, signedIn := userFromContext(r.Context())
	if !signedIn || len(materials) == 0 {
		return nil
	}
	ids := make([]string, 0, len(materials))
	for _, m := range materials {
		ids = append(ids, m.ID)
	}
	rows, err := s.pool.Query(r.Context(), `
		SELECT material_id::text FROM akspen_material_bookmarks
		 WHERE user_id = $1 AND material_id = ANY($2::uuid[])`,
		viewer.ID, ids)
	if err != nil {
		return err
	}
	defer rows.Close()
	saved := map[string]bool{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return err
		}
		saved[id] = true
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for i := range materials {
		materials[i].BookmarkedByMe = saved[materials[i].ID]
	}
	return nil
}
