package app

// Komentar materi AKSPEN RUSA (000105): di bawah Klasifikasi
// detail materi. Publik membaca, member login berkomentar dan
// membalas, pemilik menghapus komentarnya, admin moderasi hapus.

import (
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

type akspenMaterialComment struct {
	ID        string    `json:"id"`
	ParentID  *string   `json:"parent_id"`
	Body      string    `json:"body"`
	CreatedAt time.Time `json:"created_at"`
	Mine      bool      `json:"mine"`
	Author    struct {
		ID          string  `json:"id"`
		DisplayName string  `json:"display_name"`
		Username    *string `json:"username"`
		AvatarURL   *string `json:"avatar_url"`
		Role        string  `json:"role"`
	} `json:"author"`
	Replies []akspenMaterialComment `json:"replies"`
}

const akspenMaterialCommentCols = `c.id::text, c.parent_id::text, c.body,
	c.created_at, u.id::text, u.display_name, u.username::text,
	u.avatar_url, u.role`

func scanAkspenMaterialComment(row pgx.Row, viewerID string) (akspenMaterialComment, error) {
	var c akspenMaterialComment
	err := row.Scan(&c.ID, &c.ParentID, &c.Body, &c.CreatedAt,
		&c.Author.ID, &c.Author.DisplayName, &c.Author.Username,
		&c.Author.AvatarURL, &c.Author.Role)
	c.Mine = viewerID != "" && viewerID == c.Author.ID
	c.Replies = []akspenMaterialComment{}
	return c, err
}

// materialIDForComments: materi terbit saja yang bisa dikomentari
// dan komentarnya dibaca; draf/Segera 404.
func (s *server) materialIDForComments(w http.ResponseWriter, r *http.Request) string {
	var id string
	err := s.pool.QueryRow(r.Context(),
		`SELECT id::text FROM akspen_materials
		  WHERE slug = $1 AND status = 'published'
		  AND (scheduled_at IS NULL OR scheduled_at <= now())`,
		chi.URLParam(r, "slug")).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "material_not_found")
		return ""
	}
	if err != nil {
		s.serverError(w, err)
		return ""
	}
	return id
}

// GET /akspen-materials/{slug}/comments — pohon komentar:
// induk terlama dulu, balasan di bawah induknya.
func (s *server) listAkspenMaterialComments(w http.ResponseWriter, r *http.Request) {
	materialID := s.materialIDForComments(w, r)
	if materialID == "" {
		return
	}
	viewerID := ""
	if u, ok := userFromContext(r.Context()); ok {
		viewerID = u.ID
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+akspenMaterialCommentCols+`
		   FROM akspen_material_comments c
		   JOIN users u ON u.id = c.author_id
		  WHERE c.material_id = $1 AND u.deleted_at IS NULL
		  ORDER BY c.created_at ASC, c.id ASC LIMIT 500`, materialID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	flat := []akspenMaterialComment{}
	for rows.Next() {
		c, err := scanAkspenMaterialComment(rows, viewerID)
		if err != nil {
			s.serverError(w, err)
			return
		}
		flat = append(flat, c)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	byID := map[string]int{}
	roots := []akspenMaterialComment{}
	for _, c := range flat {
		if c.ParentID == nil {
			byID[c.ID] = len(roots)
			roots = append(roots, c)
		}
	}
	for _, c := range flat {
		if c.ParentID != nil {
			if i, ok := byID[*c.ParentID]; ok {
				roots[i].Replies = append(roots[i].Replies, c)
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"comments": roots, "total": len(flat)})
}

// POST /akspen-materials/{slug}/comments {body, parent_id?}
func (s *server) createAkspenMaterialComment(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	materialID := s.materialIDForComments(w, r)
	if materialID == "" {
		return
	}
	var body struct {
		Body     string  `json:"body"`
		ParentID *string `json:"parent_id"`
	}
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	text := strings.TrimSpace(body.Body)
	if n := utf8.RuneCountInString(text); n < 1 || n > 1000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	var parentID *string
	if body.ParentID != nil && strings.TrimSpace(*body.ParentID) != "" {
		pid := strings.TrimSpace(*body.ParentID)
		if !uuidRe.MatchString(pid) {
			writeError(w, http.StatusBadRequest, "invalid_parent")
			return
		}
		// Balasan hanya satu tingkat: induk harus komentar utama
		// di materi yang sama.
		var ok bool
		err := s.pool.QueryRow(r.Context(),
			`SELECT EXISTS (SELECT 1 FROM akspen_material_comments
			  WHERE id = $1 AND material_id = $2 AND parent_id IS NULL)`,
			pid, materialID).Scan(&ok)
		if err != nil {
			s.serverError(w, err)
			return
		}
		if !ok {
			writeError(w, http.StatusBadRequest, "invalid_parent")
			return
		}
		parentID = &pid
	}
	var id string
	err := s.pool.QueryRow(r.Context(),
		`INSERT INTO akspen_material_comments
		   (material_id, author_id, parent_id, body)
		 VALUES ($1, $2, $3, $4) RETURNING id::text`,
		materialID, u.ID, parentID, text).Scan(&id)
	if err != nil {
		s.serverError(w, err)
		return
	}
	// Notifikasi: balasan -> penulis komentar induk; komentar
	// utama -> pembuat materi. Best-effort, tidak menggagalkan
	// komentar yang sudah tersimpan.
	{
		var slug, title string
		var createdBy, parentAuthor *string
		_ = s.pool.QueryRow(r.Context(),
			`SELECT m.slug, m.title, m.created_by::text,
			        (SELECT c.author_id::text
			           FROM akspen_material_comments c
			          WHERE c.id = $2)
			   FROM akspen_materials m WHERE m.id = $1`,
			materialID, parentID).Scan(&slug, &title, &createdBy, &parentAuthor)
		recipient := ""
		kind := "material_comment"
		if parentAuthor != nil {
			recipient = *parentAuthor
			kind = "material_comment_reply"
		} else if createdBy != nil {
			recipient = *createdBy
		}
		if recipient != "" {
			s.notify(r.Context(), recipient, u.ID, kind, "materi",
				"/materi/"+slug, map[string]any{
					"actor_name": u.DisplayName, "material_title": title,
					"material_slug": slug,
				})
		}
	}
	comment, err := scanAkspenMaterialComment(s.pool.QueryRow(r.Context(),
		`SELECT `+akspenMaterialCommentCols+`
		   FROM akspen_material_comments c
		   JOIN users u ON u.id = c.author_id WHERE c.id = $1`, id), u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"comment": comment})
}

// DELETE /akspen-materials/{slug}/comments/{commentId} —
// pemilik komentar atau staff berizin content_moderation
// (Super User + Admin Utama selalu, Admin biasa eksplisit).
func (s *server) deleteAkspenMaterialComment(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	materialID := s.materialIDForComments(w, r)
	if materialID == "" {
		return
	}
	commentID := chi.URLParam(r, "commentId")
	if !uuidRe.MatchString(commentID) {
		writeError(w, http.StatusNotFound, "comment_not_found")
		return
	}
	var authorID string
	err := s.pool.QueryRow(r.Context(),
		`SELECT author_id::text FROM akspen_material_comments
		  WHERE id = $1 AND material_id = $2`,
		commentID, materialID).Scan(&authorID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "comment_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if u.ID != authorID && !userCan(u, actionContentModeration) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if _, err := s.pool.Exec(r.Context(),
		`DELETE FROM akspen_material_comments WHERE id = $1`,
		commentID); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}
