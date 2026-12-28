package app

// Termbase (migration 000035): per-novel source->target glossary.
// Read/write for the novel author and workers holding an active
// contract on the novel (translator/editor); staff read.

import (
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

type termbaseEntry struct {
	ID         string    `json:"id"`
	SourceTerm string    `json:"source_term"`
	TargetTerm string    `json:"target_term"`
	Note       string    `json:"note"`
	UpdatedAt  time.Time `json:"updated_at"`
}

func (s *server) termbaseNovel(w http.ResponseWriter, r *http.Request) (string, user, bool) {
	u, _ := userFromContext(r.Context())
	slug := chi.URLParam(r, "slug")
	var novelID, authorID string
	err := s.pool.QueryRow(r.Context(),
		`SELECT id::text, author_id::text FROM novels
		  WHERE slug = $1 AND deleted_at IS NULL`, slug).
		Scan(&novelID, &authorID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return "", u, false
	}
	if err != nil {
		s.serverError(w, err)
		return "", u, false
	}
	if authorID == u.ID || isAdmin(u) {
		return novelID, u, true
	}
	var contracted bool
	err = s.pool.QueryRow(r.Context(), `
		SELECT EXISTS (
		  SELECT 1 FROM contracts
		   WHERE novel_id = $1 AND worker_id = $2
		     AND status IN ('active', 'payment_failed')
		  UNION ALL
		  SELECT 1 FROM contracts
		   WHERE translated_novel_id = $1 AND worker_id = $2
		     AND status IN ('active', 'payment_failed')
		)`, novelID, u.ID).Scan(&contracted)
	if err != nil {
		s.serverError(w, err)
		return "", u, false
	}
	if !contracted {
		writeError(w, http.StatusForbidden, "forbidden")
		return "", u, false
	}
	return novelID, u, true
}

// listTermbase: GET /author/novels/{slug}/termbase
func (s *server) listTermbase(w http.ResponseWriter, r *http.Request) {
	novelID, _, ok := s.termbaseNovel(w, r)
	if !ok {
		return
	}
	rows, err := s.pool.Query(r.Context(), `
		SELECT id::text, source_term, target_term, note, updated_at
		  FROM termbase_entries
		 WHERE novel_id = $1
		 ORDER BY lower(source_term) ASC
		 LIMIT 1000`, novelID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	entries := []termbaseEntry{}
	for rows.Next() {
		var e termbaseEntry
		if err := rows.Scan(&e.ID, &e.SourceTerm, &e.TargetTerm, &e.Note,
			&e.UpdatedAt); err != nil {
			s.serverError(w, err)
			return
		}
		entries = append(entries, e)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"entries": entries})
}

type termbaseBody struct {
	SourceTerm string `json:"source_term"`
	TargetTerm string `json:"target_term"`
	Note       string `json:"note"`
}

// upsertTermbase: PUT /author/novels/{slug}/termbase
func (s *server) upsertTermbase(w http.ResponseWriter, r *http.Request) {
	novelID, u, ok := s.termbaseNovel(w, r)
	if !ok {
		return
	}
	var body termbaseBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	body.SourceTerm = strings.TrimSpace(body.SourceTerm)
	body.TargetTerm = strings.TrimSpace(body.TargetTerm)
	body.Note = strings.TrimSpace(body.Note)
	if body.SourceTerm == "" || body.TargetTerm == "" ||
		utf8.RuneCountInString(body.SourceTerm) > 200 ||
		utf8.RuneCountInString(body.TargetTerm) > 200 ||
		utf8.RuneCountInString(body.Note) > 500 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	var e termbaseEntry
	err := s.pool.QueryRow(r.Context(), `
		INSERT INTO termbase_entries
		  (novel_id, source_term, target_term, note, created_by)
		VALUES ($1, $2, $3, $4, $5)
		ON CONFLICT (novel_id, lower(source_term))
		DO UPDATE SET target_term = EXCLUDED.target_term,
		              note = EXCLUDED.note, updated_at = now()
		RETURNING id::text, source_term, target_term, note, updated_at`,
		novelID, body.SourceTerm, body.TargetTerm, body.Note, u.ID).
		Scan(&e.ID, &e.SourceTerm, &e.TargetTerm, &e.Note, &e.UpdatedAt)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"entry": e})
}

// deleteTermbase: DELETE /author/novels/{slug}/termbase/{entryId}
func (s *server) deleteTermbase(w http.ResponseWriter, r *http.Request) {
	novelID, _, ok := s.termbaseNovel(w, r)
	if !ok {
		return
	}
	tag, err := s.pool.Exec(r.Context(), `
		DELETE FROM termbase_entries WHERE id = $1 AND novel_id = $2`,
		chi.URLParam(r, "entryId"), novelID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "entry_not_found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}
