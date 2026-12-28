package app

// Draf perubahan bab terbit (000082, Rizieq 2026-12-20): editing a
// LIVE chapter's title/body/author note never changes what readers
// see directly. editChapter stores the change in
// chapter_pending_edits; the author explicitly publishes it
// (Terbitkan Perubahan, validated like a publish: title/body
// present, >=700 words) or discards it (Buang Perubahan).
// Contracted editors are guests: they never see or write this
// draft; their suggestions are decided by the author, and an
// accepted suggestion on a live chapter lands here too.

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

type pendingChapterEdit struct {
	Title      string
	Body       string
	AuthorNote string
	UpdatedAt  time.Time
}

// loadPendingEdit returns the pending draft for a chapter, or nil
// when there is none. q may be the pool or a transaction (callers
// inside a mutation tx lock the chapter row first, then pass tx so
// the pending row read serialises with publish/discard).
func loadPendingEdit(ctx context.Context, q dbExec, chapterID string, forUpdate bool) (*pendingChapterEdit, error) {
	sql := `SELECT title, body, author_note, updated_at
	          FROM chapter_pending_edits WHERE chapter_id = $1`
	if forUpdate {
		sql += ` FOR UPDATE`
	}
	var p pendingChapterEdit
	err := q.QueryRow(ctx, sql, chapterID).
		Scan(&p.Title, &p.Body, &p.AuthorNote, &p.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &p, nil
}

// pendingEditTarget resolves slug+number and enforces author/staff
// only (guest editors never publish or discard it).
func (s *server) pendingEditTarget(w http.ResponseWriter, r *http.Request) (novelID string, number int, ok bool) {
	u, _ := userFromContext(r.Context())
	number, err := strconv.Atoi(chi.URLParam(r, "number"))
	if err != nil || number < 1 {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return "", 0, false
	}
	novelID, ownerOrAdmin, ok := s.studioNovel(w, r, u, chi.URLParam(r, "slug"))
	if !ok {
		return "", 0, false
	}
	if !ownerOrAdmin {
		writeError(w, http.StatusForbidden, "forbidden")
		return "", 0, false
	}
	return novelID, number, true
}

// publishPendingEdit: POST .../chapters/{number}/pending-edit/publish
// Atomically replaces the live title/body/author note with the
// pending draft after publish validation, snapshots both the old
// live version and the new one, and clears the pending draft.
func (s *server) publishPendingEdit(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	novelID, number, ok := s.pendingEditTarget(w, r)
	if !ok {
		return
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())

	var chapterID, curTitle, curBody string
	var published, quarantined, moderationHidden bool
	var scheduledAt, publishedAt *time.Time
	err = tx.QueryRow(r.Context(),
		`SELECT id::text, title, body, is_published, scheduled_at,
		        published_at, is_quarantined,
		        moderation_hidden_at IS NOT NULL
		   FROM chapters WHERE novel_id = $1 AND number = $2
		   FOR UPDATE`, novelID, number).
		Scan(&chapterID, &curTitle, &curBody, &published, &scheduledAt,
			&publishedAt, &quarantined, &moderationHidden)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	pending, err := loadPendingEdit(r.Context(), tx, chapterID, true)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if pending == nil {
		writeError(w, http.StatusNotFound, "no_pending_edit")
		return
	}
	now := time.Now()
	sched := chapterSchedule{published: published, scheduledAt: scheduledAt, publishedAt: publishedAt}
	if !sched.liveVisible(now) {
		// The chapter left live state (draft/scheduled) after the
		// pending draft was written; there is no live version to
		// replace. The draft stays for the author to discard.
		writeError(w, http.StatusConflict, "chapter_not_live")
		return
	}
	if quarantined {
		writeError(w, http.StatusConflict, "chapter_quarantined")
		return
	}
	if moderationHidden && !isAdmin(u) {
		writeError(w, http.StatusForbidden, "chapter_taken_down")
		return
	}
	if strings.TrimSpace(pending.Title) == "" {
		writeError(w, http.StatusBadRequest, "title_required")
		return
	}
	if strings.TrimSpace(pending.Body) == "" {
		writeError(w, http.StatusBadRequest, "body_required")
		return
	}
	if !chapterImagesWithinLimit(pending.Body) {
		writeError(w, http.StatusBadRequest, "too_many_chapter_images")
		return
	}
	if words, min := countChapterWords(pending.Body), s.minChapterPublishWords(); words < min {
		writeErrorFields(w, http.StatusBadRequest, "chapter_too_short",
			map[string]any{
				"message": fmt.Sprintf(
					"Bab ini %d kata dari minimal %d kata, kurang %d kata. "+
						"Perubahan belum diterbitkan; pembaca masih membaca versi terbit.",
					words, min, min-words),
				"word_count":    words,
				"min_words":     min,
				"missing_words": min - words,
			})
		return
	}
	// Snapshot the old live version first (restorable), then the
	// new one — both source 'pending_publish' (000082).
	if err := snapshotChapterVersion(r.Context(), tx, chapterID,
		curTitle, curBody, "pending_publish", u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	chapter, err := scanChapterMeta(tx.QueryRow(r.Context(),
		`UPDATE chapters SET title = $2, body = $3, author_note = $4,
		        word_count = $5, updated_at = now()
		  WHERE id = $1
		  RETURNING `+chapterMetaCols,
		chapterID, pending.Title, pending.Body, pending.AuthorNote,
		countChapterWords(pending.Body)))
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := snapshotChapterVersion(r.Context(), tx, chapterID,
		pending.Title, pending.Body, "pending_publish", u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(r.Context(),
		`DELETE FROM chapter_pending_edits WHERE chapter_id = $1`,
		chapterID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"chapter": chapter})
}

// discardPendingEdit: DELETE .../chapters/{number}/pending-edit
// Drops the pending draft; the live version is untouched.
// Idempotent: discarding with no pending draft still returns the
// live chapter meta.
func (s *server) discardPendingEdit(w http.ResponseWriter, r *http.Request) {
	novelID, number, ok := s.pendingEditTarget(w, r)
	if !ok {
		return
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	chapter, err := scanChapterMeta(tx.QueryRow(r.Context(),
		`SELECT `+chapterMetaCols+` FROM chapters
		  WHERE novel_id = $1 AND number = $2 FOR UPDATE`,
		novelID, number))
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if _, err := tx.Exec(r.Context(),
		`DELETE FROM chapter_pending_edits WHERE chapter_id = $1`,
		chapter.ID); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"chapter": chapter})
}

// upsertPendingEditBody stores an accepted suggestion on a live
// chapter into the pending draft (creating it from the live
// title/note when needed) inside the caller's transaction, so
// readers keep the live version until Terbitkan Perubahan.
func upsertPendingEditBody(ctx context.Context, tx pgx.Tx, chapterID, title, body, authorNote, userID string) error {
	_, err := tx.Exec(ctx,
		`INSERT INTO chapter_pending_edits
		   (chapter_id, title, body, author_note, updated_by)
		 VALUES ($1, $2, $3, $4, $5)
		 ON CONFLICT (chapter_id) DO UPDATE SET
		   title = EXCLUDED.title, body = EXCLUDED.body,
		   author_note = EXCLUDED.author_note,
		   updated_by = EXCLUDED.updated_by, updated_at = now()`,
		chapterID, title, body, authorNote, userID)
	return err
}
