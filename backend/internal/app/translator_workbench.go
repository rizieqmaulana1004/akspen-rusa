package app

// Translator workbench APIs (migration 000029): read the source
// chapter beside the target draft, autosave the draft server-side.
// Access is contract-party only; the source body is served only for
// chapters inside an active translation contract, and drafts never
// become publishable chapters except through deliver -> accept.

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

func contractChapterNumber(w http.ResponseWriter, r *http.Request) (int, bool) {
	number, err := strconv.Atoi(chi.URLParam(r, "number"))
	if err != nil || number < 1 || number > 100000 {
		writeError(w, http.StatusBadRequest, "invalid_chapter_number")
		return 0, false
	}
	return number, true
}

// translationSourceChapter: GET
// /marketplace/contracts/{id}/chapters/{number}/source
func (s *server) translationSourceChapter(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	c, ok := s.loadContract(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if c.Type != "translation" ||
		(u.ID != c.Writer.ID && u.ID != c.Worker.ID && !isAdmin(u)) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	// Source text is party-only AND live-contract-only: a completed
	// or cancelled contract no longer opens the manuscript, and only
	// chapters inside the contracted scope (snapshot keys for
	// direct/bidding, else 1..chapters_count) that are actually
	// published are served — never drafts or future-scheduled text.
	if c.Status != "active" && c.Status != "payment_failed" &&
		c.Status != "disputed" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	number, ok := contractChapterNumber(w, r)
	if !ok {
		return
	}
	if !s.translationChapterInScope(r, c, number) {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	var title, body string
	var wordCount int
	err := s.pool.QueryRow(r.Context(), `
		SELECT title, body, word_count FROM chapters
		 WHERE novel_id = $1 AND number = $2 AND is_published
		   AND (scheduled_at IS NULL OR scheduled_at <= now())`,
		c.Novel.ID, number).Scan(&title, &body, &wordCount)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"source": map[string]any{
		"chapter_number": number, "title": title, "body": body,
		"word_count": wordCount, "language": c.SourceLanguage,
	}})
}

// getTranslationDraft: GET /marketplace/contracts/{id}/drafts/{number}
// Worker-only; falls back to the delivered (quarantined) chapter
// body so a rejected chapter reopens with its text intact.
func (s *server) getTranslationDraft(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	c, ok := s.loadContract(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if c.Worker.ID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	number, ok := contractChapterNumber(w, r)
	if !ok {
		return
	}
	var title, body string
	err := s.pool.QueryRow(r.Context(), `
		SELECT title, body FROM translation_drafts
		 WHERE contract_id = $1 AND chapter_number = $2`,
		c.ID, number).Scan(&title, &body)
	if errors.Is(err, pgx.ErrNoRows) {
		// Reopen a delivered/rejected chapter from its quarantined row.
		err = s.pool.QueryRow(r.Context(), `
			SELECT ch.title, ch.body
			  FROM contract_milestones m
			  JOIN chapters ch ON ch.id = m.translated_chapter_id
			 WHERE m.contract_id = $1 AND m.chapter_number = $2`,
			c.ID, number).Scan(&title, &body)
		if errors.Is(err, pgx.ErrNoRows) {
			title, body = "", ""
			err = nil
		}
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"draft": map[string]any{
		"chapter_number": number, "title": title, "body": body,
	}})
}

type translationDraftBody struct {
	Title string `json:"title"`
	Body  string `json:"body"`
}

// putTranslationDraft: PUT /marketplace/contracts/{id}/drafts/{number}
func (s *server) putTranslationDraft(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	c, ok := s.loadContract(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if c.Worker.ID != u.ID || c.Type != "translation" {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if c.Status != "active" && c.Status != "payment_failed" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	number, ok := contractChapterNumber(w, r)
	if !ok {
		return
	}
	var body translationDraftBody
	if !decodeStrict(w, r, &body, 512*1024, false) {
		return
	}
	if utf8.RuneCountInString(body.Title) > 200 ||
		utf8.RuneCountInString(body.Body) > 200000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if _, err := s.pool.Exec(r.Context(), `
		INSERT INTO translation_drafts (contract_id, chapter_number, title, body, updated_at)
		VALUES ($1, $2, $3, $4, now())
		ON CONFLICT (contract_id, chapter_number)
		DO UPDATE SET title = EXCLUDED.title, body = EXCLUDED.body,
		              updated_at = now()`,
		c.ID, number, strings.TrimSpace(body.Title), body.Body); err != nil {
		s.serverError(w, err)
		return
	}
	s.snapshotTranslationDraft(r, c.ID, number,
		strings.TrimSpace(body.Title), body.Body)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// translationChapterInScope mirrors deliverChapter's scope rule.
func (s *server) translationChapterInScope(r *http.Request, c contract, number int) bool {
	if c.Scheme == "direct" || c.Scheme == "bidding" {
		var termsRaw []byte
		if err := s.pool.QueryRow(r.Context(),
			`SELECT terms FROM contracts WHERE id = $1`, c.ID).Scan(&termsRaw); err == nil {
			var terms struct {
				ChapterAmounts map[string]int64 `json:"chapter_amounts"`
			}
			_ = json.Unmarshal(termsRaw, &terms)
			if len(terms.ChapterAmounts) > 0 {
				_, ok := terms.ChapterAmounts[strconv.Itoa(number)]
				return ok
			}
		}
	}
	// Revenue-share (and legacy no-snapshot) scope: the first
	// chapters_count published chapters, whatever their numbers
	// are — mirroring deliverChapter's distinct-chapter cap and
	// contractedChapterNumbers. Assuming 1..chapters_count made
	// the source of a novel numbered 5,6,7 unreadable in the
	// workbench even though delivery was allowed.
	var inScope bool
	_ = s.pool.QueryRow(r.Context(),
		`SELECT EXISTS (
		   SELECT 1 FROM (
		     SELECT number FROM chapters
		      WHERE novel_id = $1 AND is_published
		        AND (scheduled_at IS NULL OR scheduled_at <= now())
		      ORDER BY number ASC LIMIT $2
		   ) scoped WHERE number = $3)`,
		c.Novel.ID, c.ChaptersCount, number).Scan(&inScope)
	return inScope
}

const draftVersionCap = 50
const draftVersionInterval = 10 * time.Minute

// snapshotTranslationDraft stores a throttled version of the target
// draft (first save, or newest snapshot older than the interval),
// pruned to the newest draftVersionCap rows. Best-effort: a snapshot
// failure never fails the autosave itself.
func (s *server) snapshotTranslationDraft(r *http.Request, contractID string, number int, title, body string) {
	ctx := r.Context()
	var newest *time.Time
	if err := s.pool.QueryRow(ctx,
		`SELECT MAX(created_at) FROM translation_draft_versions
		  WHERE contract_id = $1 AND chapter_number = $2`,
		contractID, number).Scan(&newest); err != nil {
		return
	}
	if newest != nil && time.Since(*newest) < draftVersionInterval {
		return
	}
	if _, err := s.pool.Exec(ctx,
		`INSERT INTO translation_draft_versions
		   (contract_id, chapter_number, title, body, word_count)
		 VALUES ($1, $2, $3, $4, $5)`,
		contractID, number, title, body, countChapterWords(body)); err != nil {
		return
	}
	_, _ = s.pool.Exec(ctx,
		`DELETE FROM translation_draft_versions
		  WHERE contract_id = $1 AND chapter_number = $2 AND seq NOT IN
		    (SELECT seq FROM translation_draft_versions
		      WHERE contract_id = $1 AND chapter_number = $2
		      ORDER BY seq DESC LIMIT $3)`,
		contractID, number, draftVersionCap)
}

type draftVersionMeta struct {
	ID        string    `json:"id"`
	Title     string    `json:"title"`
	WordCount int       `json:"word_count"`
	CreatedAt time.Time `json:"created_at"`
}

// draftVersionContract resolves the contract for draft-version reads:
// the worker only (drafts are the translator's working text).
func (s *server) draftVersionContract(w http.ResponseWriter, r *http.Request) (contract, int, bool) {
	u, _ := userFromContext(r.Context())
	c, ok := s.loadContract(w, r, chi.URLParam(r, "id"))
	if !ok {
		return c, 0, false
	}
	if c.Worker.ID != u.ID || c.Type != "translation" {
		writeError(w, http.StatusForbidden, "forbidden")
		return c, 0, false
	}
	number, ok := contractChapterNumber(w, r)
	return c, number, ok
}

func (s *server) listTranslationDraftVersions(w http.ResponseWriter, r *http.Request) {
	c, number, ok := s.draftVersionContract(w, r)
	if !ok {
		return
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT id::text, title, word_count, created_at
		   FROM translation_draft_versions
		  WHERE contract_id = $1 AND chapter_number = $2
		  ORDER BY seq DESC LIMIT $3`, c.ID, number, draftVersionCap)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	versions := []draftVersionMeta{}
	for rows.Next() {
		var v draftVersionMeta
		if err := rows.Scan(&v.ID, &v.Title, &v.WordCount, &v.CreatedAt); err != nil {
			s.serverError(w, err)
			return
		}
		versions = append(versions, v)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"versions": versions})
}

func (s *server) getTranslationDraftVersion(w http.ResponseWriter, r *http.Request) {
	c, number, ok := s.draftVersionContract(w, r)
	if !ok {
		return
	}
	vid := chi.URLParam(r, "vid")
	if !uuidRe.MatchString(vid) {
		writeError(w, http.StatusNotFound, "version_not_found")
		return
	}
	var title, body string
	err := s.pool.QueryRow(r.Context(),
		`SELECT title, body FROM translation_draft_versions
		  WHERE id = $1 AND contract_id = $2 AND chapter_number = $3`,
		vid, c.ID, number).Scan(&title, &body)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "version_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"version": map[string]any{
		"id": vid, "title": title, "body": body,
	}})
}
