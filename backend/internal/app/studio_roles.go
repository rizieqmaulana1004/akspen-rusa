package app

// Per-role Studio work tools (migration 000043): the private working
// surface for each marketplace role, complementing what already
// exists rather than duplicating it:
//
//   * Editor: a deadline-ordered review queue over active editor
//     contracts + the editor's own pending suggestions (the
//     /author/editor-dashboard aggregate stays the per-book view),
//     private review notes, and suggestion/contract/rating stats.
//   * Translator: word/contract stats, termbase consistency, and a
//     personal cross-novel glossary (termbase_entries stays the
//     shared per-novel glossary).
//   * Illustrator: titled portfolio pieces (illustrator_profiles
//     keeps the bare public URL list) and cover job/earnings stats.
//   * Voice over: a static warmup list plus a session log, a
//     personal cross-project pronunciation dictionary (per-project
//     pronunciation_notes text stays on the project), and stats.
//
// Every handler only touches the caller's own rows (userFromContext);
// there is no role gate, matching the rest of Studio — roles derive
// from activity, and a user with no contracts simply sees empty
// lists and zero stats. Routes are registered in server.go under
// requireAuth + the studio rate limit.

import (
	"context"
	"errors"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

// Caps on private collections, enforced in the INSERT so concurrent
// posts cannot race past them.
const (
	maxEditorNotes          = 1000
	maxTranslatorGlossary   = 2000
	maxIllustratorPortfolio = 48
	maxVoiceSessions        = 5000
	maxVoicePronunciation   = 2000
)

var (
	studioSlugRe  = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)
	studioEntryRe = regexp.MustCompile(
		`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)
)

// validStudioSlug mirrors the novels.slug CHECK constraint.
func validStudioSlug(slug string) bool {
	return len(slug) >= 1 && len(slug) <= 200 && studioSlugRe.MatchString(slug)
}

// validEntryID reports whether id is UUID-shaped. Delete handlers
// check it before querying so a malformed id is a 404, not a pgx
// type error surfacing as a 500.
func validEntryID(id string) bool {
	return studioEntryRe.MatchString(id)
}

// percentOf is part/total as a percentage rounded to one decimal;
// a zero total reads as 0 (callers also return the raw counts, so
// the client can show "no data yet" instead of a bare 0%).
func percentOf(part, total int64) float64 {
	if total <= 0 || part <= 0 {
		return 0
	}
	return math.Round(float64(part)/float64(total)*1000) / 10
}

// round2 rounds a rating average to two decimals for display.
func round2(v float64) float64 {
	return math.Round(v*100) / 100
}

func runeLen(s string) int { return utf8.RuneCountInString(s) }

// deleteOwnEntry deletes one row of a private collection table by id,
// scoped to the caller. table is always a literal from this file,
// never client input. A missing or foreign row is the same 404, so
// existence of other users' entries never leaks.
func (s *server) deleteOwnEntry(w http.ResponseWriter, r *http.Request, table string) {
	u, _ := userFromContext(r.Context())
	id := chi.URLParam(r, "id")
	if !validEntryID(id) {
		writeError(w, http.StatusNotFound, "entry_not_found")
		return
	}
	tag, err := s.pool.Exec(r.Context(),
		`DELETE FROM `+table+` WHERE id = $1 AND user_id = $2`, id, u.ID)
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

// --- Editor: review queue ---------------------------------------------------

type editorQueueChapter struct {
	ContractID           string     `json:"contract_id"`
	NovelSlug            string     `json:"novel_slug"`
	NovelTitle           string     `json:"novel_title"`
	ChapterID            string     `json:"chapter_id"`
	ChapterNumber        int        `json:"chapter_number"`
	ChapterTitle         string     `json:"chapter_title"`
	IsPublished          bool       `json:"is_published"`
	WordCount            int        `json:"word_count"`
	ChapterUpdatedAt     time.Time  `json:"chapter_updated_at"`
	DeadlineAt           *time.Time `json:"deadline_at"`
	MyPendingSuggestions int64      `json:"my_pending_suggestions"`
	PendingSuggestions   int64      `json:"pending_suggestions"`
	// Handover state for this chapter (000055): "", submitted,
	// accepted, or revision.
	ReviewStatus string `json:"review_status"`
}

type editorQueueSuggestion struct {
	ID            string     `json:"id"`
	Kind          string     `json:"kind"`
	NovelSlug     string     `json:"novel_slug"`
	NovelTitle    string     `json:"novel_title"`
	ChapterNumber int        `json:"chapter_number"`
	QuotedText    string     `json:"quoted_text"`
	CreatedAt     time.Time  `json:"created_at"`
	DeadlineAt    *time.Time `json:"deadline_at"`
}

// editorQueue: GET /me/editor/queue — every chapter of the caller's
// active editor contracts, soonest contract deadline first (no
// deadline sorts last), with the caller's pending-suggestion count
// per chapter; plus the caller's pending suggestions themselves in
// the same deadline order. Draft chapters are included (flagged via
// is_published): reviewing before publish is the editor's job.
func (s *server) editorQueue(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	ctx := r.Context()

	rows, err := s.pool.Query(ctx, `
		SELECT c.id::text, n.slug, n.title,
		       ch.id::text, ch.number, ch.title, ch.is_published,
		       ch.word_count, ch.updated_at, c.deadline_at,
		       (SELECT COUNT(*) FROM chapter_suggestions cs
		         WHERE cs.chapter_id = ch.id AND cs.author_id = $1
		           AND cs.status = 'pending'),
		       (SELECT COUNT(*) FROM chapter_suggestions cs
		         WHERE cs.chapter_id = ch.id AND cs.status = 'pending'),
		       COALESCE((SELECT er.status FROM editor_chapter_reviews er
		                  WHERE er.contract_id = c.id
		                    AND er.chapter_number = ch.number), '')
		  FROM contracts c
		  JOIN novels n ON n.id = c.novel_id
		  JOIN chapters ch ON ch.novel_id = n.id
		 WHERE c.worker_id = $1 AND c.type = 'editor' AND c.status = 'active'
		 ORDER BY c.deadline_at ASC NULLS LAST, n.title ASC,
		          ch.sort_order ASC, ch.number ASC
		 LIMIT 200`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	queue := []editorQueueChapter{}
	for rows.Next() {
		var q editorQueueChapter
		if err := rows.Scan(&q.ContractID, &q.NovelSlug, &q.NovelTitle,
			&q.ChapterID, &q.ChapterNumber, &q.ChapterTitle, &q.IsPublished,
			&q.WordCount, &q.ChapterUpdatedAt, &q.DeadlineAt,
			&q.MyPendingSuggestions, &q.PendingSuggestions,
			&q.ReviewStatus); err != nil {
			rows.Close()
			s.serverError(w, err)
			return
		}
		queue = append(queue, q)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}

	sugRows, err := s.pool.Query(ctx, `
		SELECT cs.id::text, cs.kind, n.slug, n.title, ch.number,
		       left(cs.quoted_text, 280), cs.created_at, d.deadline_at
		  FROM chapter_suggestions cs
		  JOIN novels n ON n.id = cs.novel_id
		  JOIN chapters ch ON ch.id = cs.chapter_id
		  LEFT JOIN LATERAL (
		    SELECT MIN(c.deadline_at) AS deadline_at
		      FROM contracts c
		     WHERE c.worker_id = $1 AND c.type = 'editor'
		       AND c.novel_id = cs.novel_id AND c.status = 'active'
		  ) d ON true
		 WHERE cs.author_id = $1 AND cs.status = 'pending'
		 ORDER BY d.deadline_at ASC NULLS LAST, cs.created_at ASC
		 LIMIT 100`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer sugRows.Close()
	pending := []editorQueueSuggestion{}
	for sugRows.Next() {
		var p editorQueueSuggestion
		if err := sugRows.Scan(&p.ID, &p.Kind, &p.NovelSlug, &p.NovelTitle,
			&p.ChapterNumber, &p.QuotedText, &p.CreatedAt, &p.DeadlineAt); err != nil {
			s.serverError(w, err)
			return
		}
		pending = append(pending, p)
	}
	if err := sugRows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"queue": queue, "pending_suggestions": pending,
	})
}

// --- Editor: private review notes -------------------------------------------

type editorNote struct {
	ID            string    `json:"id"`
	NovelSlug     *string   `json:"novel_slug"`
	ChapterNumber *int      `json:"chapter_number"`
	Body          string    `json:"body"`
	CreatedAt     time.Time `json:"created_at"`
}

type editorNoteBody struct {
	NovelSlug     *string `json:"novel_slug"`
	ChapterNumber *int    `json:"chapter_number"`
	Body          string  `json:"body"`
}

// normalizeEditorNote trims and validates a note body in place.
func normalizeEditorNote(b *editorNoteBody) bool {
	b.Body = strings.TrimSpace(b.Body)
	if runeLen(b.Body) < 1 || runeLen(b.Body) > 5000 {
		return false
	}
	if b.NovelSlug != nil {
		slug := strings.TrimSpace(*b.NovelSlug)
		if slug == "" {
			b.NovelSlug = nil
		} else if !validStudioSlug(slug) {
			return false
		} else {
			b.NovelSlug = &slug
		}
	}
	if b.ChapterNumber != nil {
		if *b.ChapterNumber < 1 || *b.ChapterNumber > 100000 {
			return false
		}
		if b.NovelSlug == nil {
			return false
		}
	}
	return true
}

// listEditorNotes: GET /me/editor/notes — newest first.
func (s *server) listEditorNotes(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	rows, err := s.pool.Query(r.Context(), `
		SELECT id::text, novel_slug, chapter_number, body, created_at
		  FROM editor_notes
		 WHERE user_id = $1
		 ORDER BY created_at DESC
		 LIMIT 200`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	notes := []editorNote{}
	for rows.Next() {
		var n editorNote
		if err := rows.Scan(&n.ID, &n.NovelSlug, &n.ChapterNumber,
			&n.Body, &n.CreatedAt); err != nil {
			s.serverError(w, err)
			return
		}
		notes = append(notes, n)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"notes": notes})
}

// createEditorNote: POST /me/editor/notes — a pinned slug must name
// a real novel (the note is private, but a typo'd pin would silently
// detach it from the book it is about).
func (s *server) createEditorNote(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body editorNoteBody
	if !decodeStrict(w, r, &body, 16384, false) {
		return
	}
	if !normalizeEditorNote(&body) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if body.NovelSlug != nil {
		var exists bool
		err := s.pool.QueryRow(r.Context(),
			`SELECT EXISTS (SELECT 1 FROM novels WHERE slug = $1)`,
			*body.NovelSlug).Scan(&exists)
		if err != nil {
			s.serverError(w, err)
			return
		}
		if !exists {
			writeError(w, http.StatusNotFound, "novel_not_found")
			return
		}
	}
	var n editorNote
	err := s.pool.QueryRow(r.Context(), `
		INSERT INTO editor_notes (user_id, novel_slug, chapter_number, body)
		SELECT $1, $2, $3, $4
		 WHERE (SELECT COUNT(*) FROM editor_notes WHERE user_id = $1) < $5
		RETURNING id::text, novel_slug, chapter_number, body, created_at`,
		u.ID, body.NovelSlug, body.ChapterNumber, body.Body, maxEditorNotes).
		Scan(&n.ID, &n.NovelSlug, &n.ChapterNumber, &n.Body, &n.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusConflict, "limit_reached")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"note": n})
}

// --- Editor: stats ------------------------------------------------------------

type editorStats struct {
	SuggestionsCreated  int64         `json:"suggestions_created"`
	SuggestionsAccepted int64         `json:"suggestions_accepted"`
	SuggestionsRejected int64         `json:"suggestions_rejected"`
	SuggestionsPending  int64         `json:"suggestions_pending"`
	SuggestionsOrphaned int64         `json:"suggestions_orphaned"`
	CommentsCreated     int64         `json:"comments_created"`
	AcceptanceRate      float64       `json:"acceptance_rate_percent"`
	ContractsActive     int64         `json:"contracts_active"`
	ContractsCompleted  int64         `json:"contracts_completed"`
	ChaptersSubmitted   int64         `json:"chapters_submitted"`
	ChaptersAccepted    int64         `json:"chapters_accepted"`
	EarningsCoins       int64         `json:"earnings_coins"`
	Rating              ratingSummary `json:"rating"`
}

// editorStatsHandler: GET /me/editor/stats — suggestion outcomes are
// the caller's own proposals (kind='suggestion'; anchored comments
// counted separately), contracts are editor-type only, and the
// rating averages contract_ratings received on editor contracts.
func (s *server) editorStatsHandler(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var st editorStats
	err := s.pool.QueryRow(r.Context(), `
		SELECT
		  (SELECT COUNT(*) FROM chapter_suggestions
		    WHERE author_id = $1 AND kind = 'suggestion'),
		  (SELECT COUNT(*) FROM chapter_suggestions
		    WHERE author_id = $1 AND kind = 'suggestion' AND status = 'accepted'),
		  (SELECT COUNT(*) FROM chapter_suggestions
		    WHERE author_id = $1 AND kind = 'suggestion' AND status = 'rejected'),
		  (SELECT COUNT(*) FROM chapter_suggestions
		    WHERE author_id = $1 AND kind = 'suggestion' AND status = 'pending'),
		  (SELECT COUNT(*) FROM chapter_suggestions
		    WHERE author_id = $1 AND kind = 'suggestion' AND status = 'orphaned'),
		  (SELECT COUNT(*) FROM chapter_suggestions
		    WHERE author_id = $1 AND kind = 'comment'),
		  (SELECT COUNT(*) FROM contracts
		    WHERE worker_id = $1 AND type = 'editor' AND status = 'active'),
		  (SELECT COUNT(*) FROM contracts
		    WHERE worker_id = $1 AND type = 'editor' AND status = 'completed'),
		  (SELECT COUNT(*)
		     FROM editor_chapter_reviews er
		     JOIN contracts c ON c.id = er.contract_id
		    WHERE c.worker_id = $1 AND c.type = 'editor'),
		  (SELECT COUNT(*)
		     FROM editor_chapter_reviews er
		     JOIN contracts c ON c.id = er.contract_id
		    WHERE c.worker_id = $1 AND c.type = 'editor'
		      AND er.status = 'accepted'),
		  (SELECT COALESCE(SUM(l.amount), 0) FROM coin_ledger l
		    WHERE l.user_id = $1 AND l.amount > 0
		      AND ((l.kind = 'retainer' AND l.ref_type = 'contract'
		            AND EXISTS (SELECT 1 FROM contracts c
		                         WHERE c.id::text = l.ref_id
		                           AND c.type = 'editor'
		                           AND c.worker_id = $1))
		        OR (l.kind = 'revenue_share' AND l.ref_type = 'chapter'
		            AND EXISTS (SELECT 1 FROM chapters ch
		                         JOIN contracts c ON c.novel_id = ch.novel_id
		                        WHERE ch.id::text = l.ref_id
		                          AND c.type = 'editor'
		                          AND c.worker_id = $1)))),
		  (SELECT COALESCE(AVG(cr.stars), 0)::float8
		     FROM contract_ratings cr
		     JOIN contracts c ON c.id = cr.contract_id
		    WHERE cr.ratee_id = $1 AND c.type = 'editor'),
		  (SELECT COUNT(*)
		     FROM contract_ratings cr
		     JOIN contracts c ON c.id = cr.contract_id
		    WHERE cr.ratee_id = $1 AND c.type = 'editor')`, u.ID).
		Scan(&st.SuggestionsCreated, &st.SuggestionsAccepted,
			&st.SuggestionsRejected, &st.SuggestionsPending,
			&st.SuggestionsOrphaned, &st.CommentsCreated,
			&st.ContractsActive, &st.ContractsCompleted,
			&st.ChaptersSubmitted, &st.ChaptersAccepted,
			&st.EarningsCoins,
			&st.Rating.Average, &st.Rating.Count)
	if err != nil {
		s.serverError(w, err)
		return
	}
	st.AcceptanceRate = percentOf(st.SuggestionsAccepted,
		st.SuggestionsAccepted+st.SuggestionsRejected)
	st.Rating.Average = round2(st.Rating.Average)
	writeJSON(w, http.StatusOK, map[string]any{"stats": st})
}

// --- Translator: stats --------------------------------------------------------

type translatorStats struct {
	WordsAccepted          int64         `json:"words_accepted"`
	WordsDelivered         int64         `json:"words_delivered"`
	DraftWords             int64         `json:"draft_words"`
	Drafts                 int64         `json:"drafts"`
	MilestonesAccepted     int64         `json:"milestones_accepted"`
	MilestonesDelivered    int64         `json:"milestones_delivered"`
	MilestonesRejected     int64         `json:"milestones_rejected"`
	ContractsActive        int64         `json:"contracts_active"`
	ContractsCompleted     int64         `json:"contracts_completed"`
	GlossaryEntries        int64         `json:"glossary_entries"`
	TermbaseEntries        int64         `json:"termbase_entries"`
	TermbaseTermsUsed      int64         `json:"termbase_terms_used"`
	TermbaseConsistencyPct float64       `json:"termbase_consistency_percent"`
	Rating                 ratingSummary `json:"rating"`
}

// translatorStatsHandler: GET /me/translator/stats.
//
// Words come from contract_milestones (accepted = paid/approved,
// delivered = accepted + still awaiting review; rejected milestones
// count separately and their words are excluded) plus the live
// translation_drafts word count, so work in progress is visible
// before delivery.
//
// Termbase consistency: of the termbase entries on novels the
// caller translates (original or translated row), the share whose
// target term actually appears in the caller's drafts for that
// contract. It is a usage signal, not a quality grade — a term
// whose source never occurs in the drafted chapters counts as
// unused, which is why the raw counts ride along.
func (s *server) translatorStatsHandler(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var st translatorStats
	err := s.pool.QueryRow(r.Context(), `
		SELECT
		  (SELECT COALESCE(SUM(m.word_count), 0)
		     FROM contract_milestones m
		     JOIN contracts c ON c.id = m.contract_id
		    WHERE c.worker_id = $1 AND c.type = 'translation'
		      AND m.status = 'accepted'),
		  (SELECT COALESCE(SUM(m.word_count), 0)
		     FROM contract_milestones m
		     JOIN contracts c ON c.id = m.contract_id
		    WHERE c.worker_id = $1 AND c.type = 'translation'
		      AND m.status IN ('delivered', 'accepted')),
		  (SELECT COALESCE(SUM(CASE WHEN btrim(d.body) = '' THEN 0
		                             ELSE cardinality(
		                               regexp_split_to_array(btrim(d.body), '\s+'))
		                        END), 0)
		     FROM translation_drafts d
		     JOIN contracts c ON c.id = d.contract_id
		    WHERE c.worker_id = $1 AND c.type = 'translation'),
		  (SELECT COUNT(*)
		     FROM translation_drafts d
		     JOIN contracts c ON c.id = d.contract_id
		    WHERE c.worker_id = $1 AND c.type = 'translation'),
		  (SELECT COUNT(*)
		     FROM contract_milestones m
		     JOIN contracts c ON c.id = m.contract_id
		    WHERE c.worker_id = $1 AND c.type = 'translation'
		      AND m.status = 'accepted'),
		  (SELECT COUNT(*)
		     FROM contract_milestones m
		     JOIN contracts c ON c.id = m.contract_id
		    WHERE c.worker_id = $1 AND c.type = 'translation'
		      AND m.status = 'delivered'),
		  (SELECT COUNT(*)
		     FROM contract_milestones m
		     JOIN contracts c ON c.id = m.contract_id
		    WHERE c.worker_id = $1 AND c.type = 'translation'
		      AND m.status = 'rejected'),
		  (SELECT COUNT(*) FROM contracts
		    WHERE worker_id = $1 AND type = 'translation' AND status = 'active'),
		  (SELECT COUNT(*) FROM contracts
		    WHERE worker_id = $1 AND type = 'translation' AND status = 'completed'),
		  (SELECT COUNT(*) FROM translator_glossary WHERE user_id = $1),
		  (SELECT COUNT(*) FROM termbase_entries t
		    WHERE EXISTS (
		      SELECT 1 FROM contracts c
		       WHERE c.worker_id = $1 AND c.type = 'translation'
		         AND (c.novel_id = t.novel_id
		              OR c.translated_novel_id = t.novel_id))),
		  (SELECT COUNT(*) FROM termbase_entries t
		    WHERE EXISTS (
		      SELECT 1
		        FROM contracts c
		        JOIN translation_drafts d ON d.contract_id = c.id
		       WHERE c.worker_id = $1 AND c.type = 'translation'
		         AND (c.novel_id = t.novel_id
		              OR c.translated_novel_id = t.novel_id)
		         AND position(lower(t.target_term) IN lower(d.body)) > 0)),
		  (SELECT COALESCE(AVG(cr.stars), 0)::float8
		     FROM contract_ratings cr
		     JOIN contracts c ON c.id = cr.contract_id
		    WHERE cr.ratee_id = $1 AND c.type = 'translation'),
		  (SELECT COUNT(*)
		     FROM contract_ratings cr
		     JOIN contracts c ON c.id = cr.contract_id
		    WHERE cr.ratee_id = $1 AND c.type = 'translation')`, u.ID).
		Scan(&st.WordsAccepted, &st.WordsDelivered, &st.DraftWords,
			&st.Drafts, &st.MilestonesAccepted, &st.MilestonesDelivered,
			&st.MilestonesRejected, &st.ContractsActive,
			&st.ContractsCompleted, &st.GlossaryEntries,
			&st.TermbaseEntries, &st.TermbaseTermsUsed,
			&st.Rating.Average, &st.Rating.Count)
	if err != nil {
		s.serverError(w, err)
		return
	}
	st.TermbaseConsistencyPct = percentOf(st.TermbaseTermsUsed, st.TermbaseEntries)
	st.Rating.Average = round2(st.Rating.Average)
	writeJSON(w, http.StatusOK, map[string]any{"stats": st})
}

// --- Translator: personal glossary --------------------------------------------

type glossaryEntry struct {
	ID        string    `json:"id"`
	Source    string    `json:"source"`
	Target    string    `json:"target"`
	Note      string    `json:"note"`
	UpdatedAt time.Time `json:"updated_at"`
}

type glossaryBody struct {
	Source string `json:"source"`
	Target string `json:"target"`
	Note   string `json:"note"`
}

func normalizeGlossary(b *glossaryBody) bool {
	b.Source = strings.TrimSpace(b.Source)
	b.Target = strings.TrimSpace(b.Target)
	b.Note = strings.TrimSpace(b.Note)
	return runeLen(b.Source) >= 1 && runeLen(b.Source) <= 200 &&
		runeLen(b.Target) >= 1 && runeLen(b.Target) <= 200 &&
		runeLen(b.Note) <= 500
}

// listTranslatorGlossary: GET /me/translator/glossary
func (s *server) listTranslatorGlossary(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	rows, err := s.pool.Query(r.Context(), `
		SELECT id::text, source_term, target_term, note, updated_at
		  FROM translator_glossary
		 WHERE user_id = $1
		 ORDER BY lower(source_term) ASC
		 LIMIT 2000`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	entries := []glossaryEntry{}
	for rows.Next() {
		var e glossaryEntry
		if err := rows.Scan(&e.ID, &e.Source, &e.Target, &e.Note,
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

// upsertTranslatorGlossary: POST /me/translator/glossary — posting an
// existing source term (case-insensitive) updates its target/note,
// like the per-novel termbase upsert.
func (s *server) upsertTranslatorGlossary(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body glossaryBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	if !normalizeGlossary(&body) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	var e glossaryEntry
	err := s.pool.QueryRow(r.Context(), `
		INSERT INTO translator_glossary (user_id, source_term, target_term, note)
		SELECT $1, $2, $3, $4
		 WHERE (SELECT COUNT(*) FROM translator_glossary WHERE user_id = $1) < $5
		    OR EXISTS (SELECT 1 FROM translator_glossary
		                WHERE user_id = $1 AND lower(source_term) = lower($2))
		ON CONFLICT (user_id, lower(source_term))
		DO UPDATE SET target_term = EXCLUDED.target_term,
		              note = EXCLUDED.note, updated_at = now()
		RETURNING id::text, source_term, target_term, note, updated_at`,
		u.ID, body.Source, body.Target, body.Note, maxTranslatorGlossary).
		Scan(&e.ID, &e.Source, &e.Target, &e.Note, &e.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusConflict, "limit_reached")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"entry": e})
}

// deleteTranslatorGlossary: DELETE /me/translator/glossary/{id}
func (s *server) deleteTranslatorGlossary(w http.ResponseWriter, r *http.Request) {
	s.deleteOwnEntry(w, r, "translator_glossary")
}

// --- Illustrator: portfolio ---------------------------------------------------

type portfolioEntry struct {
	ID          string `json:"id"`
	Title       string `json:"title"`
	ImageURL    string `json:"image_url"`
	Description string `json:"description"`
	// Visibility (000087): public tampil di profil publik,
	// commission untuk pekerjaan pesanan dan private hanya
	// pemilik — keduanya tidak pernah masuk profil publik.
	Visibility string    `json:"visibility"`
	CreatedAt  time.Time `json:"created_at"`
}

type portfolioBody struct {
	Title       string `json:"title"`
	ImageURL    string `json:"image_url"`
	Description string `json:"description"`
	Visibility  string `json:"visibility"`
}

func validPortfolioVisibility(v string) bool {
	return v == "public" || v == "commission" || v == "private"
}

// portfolioUploadRe: gambar galeri yang diunggah sendiri lewat
// POST /me/illustrator/portfolio/image (pola nama acak yang sama
// dengan cover/avatar). URL eksternal tetap harus https.
var portfolioUploadRe = regexp.MustCompile(
	`^/uploads/portfolio/[a-f0-9]{32}\.(jpg|png|webp)$`)

func validPortfolioImageURL(raw string) bool {
	return validHTTPSURL(raw) || portfolioUploadRe.MatchString(raw)
}

func normalizePortfolio(b *portfolioBody) bool {
	b.Title = strings.TrimSpace(b.Title)
	b.ImageURL = strings.TrimSpace(b.ImageURL)
	b.Description = strings.TrimSpace(b.Description)
	b.Visibility = strings.TrimSpace(b.Visibility)
	// Default Pribadi (000090): gambar baru tidak pernah bocor ke
	// profil publik hanya karena visibilitasnya tidak disebut.
	if b.Visibility == "" {
		b.Visibility = "private"
	}
	return runeLen(b.Title) >= 1 && runeLen(b.Title) <= 200 &&
		validPortfolioImageURL(b.ImageURL) &&
		runeLen(b.Description) <= 2000 &&
		validPortfolioVisibility(b.Visibility)
}

// listIllustratorPortfolio: GET /me/illustrator/portfolio
// (?limit=&offset=, total selalu disertakan supaya limit tidak
// pernah diam-diam memotong daftar).
func (s *server) listIllustratorPortfolio(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	limit, offset, ok := parseLimitOffset(w, r, 200, 200)
	if !ok {
		return
	}
	var total int64
	if err := s.pool.QueryRow(r.Context(), `
		SELECT COUNT(*) FROM illustrator_portfolio WHERE user_id = $1`,
		u.ID).Scan(&total); err != nil {
		s.serverError(w, err)
		return
	}
	rows, err := s.pool.Query(r.Context(), `
		SELECT id::text, title, image_url, description, visibility, created_at
		  FROM illustrator_portfolio
		 WHERE user_id = $1
		 ORDER BY created_at DESC
		 LIMIT $2 OFFSET $3`, u.ID, limit, offset)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	entries := []portfolioEntry{}
	for rows.Next() {
		var e portfolioEntry
		if err := rows.Scan(&e.ID, &e.Title, &e.ImageURL, &e.Description,
			&e.Visibility, &e.CreatedAt); err != nil {
			s.serverError(w, err)
			return
		}
		entries = append(entries, e)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"entries": entries, "total": total,
		"limit": limit, "offset": offset,
	})
}

func (s *server) validPortfolioUpload(ctx context.Context, imageURL string) bool {
	// Dua bentuk unggahan sendiri: path lokal yang berkasnya
	// ada, atau URL media R2 yang tercatat di registry kuota.
	if validMediaImageURL(imageURL, "portfolio") {
		return s.uploadRegistryHasPath(ctx, imageURL)
	}
	if !portfolioUploadRe.MatchString(imageURL) {
		return false
	}
	name := strings.TrimPrefix(imageURL, "/uploads/portfolio/")
	info, err := os.Lstat(filepath.Join(s.uploadsSubdir("portfolio"), name))
	return err == nil && info.Mode().IsRegular()
}

// uploadIllustratorPortfolioImage: POST
// /me/illustrator/portfolio/image — unggah gambar galeri sendiri
// (guard raster yang sama dengan cover/avatar: sniff + sanitize,
// 5MB, nama acak). Mengembalikan {image_url} untuk dilampirkan
// saat membuat item; file yang tidak jadi dilampirkan yatim di
// disk sama seperti upload cover.
func (s *server) uploadIllustratorPortfolioImage(w http.ResponseWriter, r *http.Request) {
	path, ok := s.saveImageUpload(w, r, "image", "portfolio")
	if !ok {
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"image_url": path})
}

// servePortfolioImage: GET /uploads/portfolio/{name} — gambar
// unggahan galeri mengikuti visibilitas itemnya: item publik
// terbuka; pesanan/pribadi hanya pemilik (atau staff). Item
// pesanan belum terikat kontrak tertentu, jadi belum ada jalan
// berbagi ke klien — label saja, jujur di UI. File yang belum
// dilampirkan item mana pun hanya bisa dibuka pengunggahnya
// lewat pratinjau lokal, bukan URL ini.
func (s *server) servePortfolioImage(w http.ResponseWriter, r *http.Request) {
	name := chi.URLParam(r, "name")
	if !coverNameRe.MatchString(name) {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	if s.pool != nil {
		var ownerID, visibility string
		err := s.pool.QueryRow(r.Context(), `
			SELECT user_id::text, visibility FROM illustrator_portfolio
			 WHERE image_url = $1
			 ORDER BY CASE visibility WHEN 'public' THEN 0 ELSE 1 END
			 LIMIT 1`, "/uploads/portfolio/"+name).Scan(&ownerID, &visibility)
		if err != nil {
			writeError(w, http.StatusNotFound, "not_found")
			return
		}
		if visibility != "public" {
			viewer, signedIn := userFromContext(r.Context())
			if !signedIn || (viewer.ID != ownerID && !isAdmin(viewer)) {
				writeError(w, http.StatusNotFound, "not_found")
				return
			}
			s.serveUploadedImageCache(w, r, "portfolio", "private, no-store")
			return
		}
	}
	s.serveUploadedImage(w, r, "portfolio")
}

// createIllustratorPortfolio: POST /me/illustrator/portfolio —
// image_url absolute https, atau unggahan galeri sendiri
// (/uploads/portfolio/…, file harus benar-benar ada).
func (s *server) createIllustratorPortfolio(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body portfolioBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	if !normalizePortfolio(&body) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	// Unggahan sendiri harus benar-benar ada di server ini —
	// nama acak karangan bukan unggahanmu.
	if (portfolioUploadRe.MatchString(body.ImageURL) ||
		validMediaImageURL(body.ImageURL, "portfolio")) &&
		!s.validPortfolioUpload(r.Context(), body.ImageURL) {
		writeError(w, http.StatusBadRequest, "invalid_image_url")
		return
	}
	var e portfolioEntry
	err := s.pool.QueryRow(r.Context(), `
		INSERT INTO illustrator_portfolio (user_id, title, image_url, description, visibility)
		SELECT $1, $2, $3, $4, $5
		 WHERE (SELECT COUNT(*) FROM illustrator_portfolio WHERE user_id = $1) < $6
		RETURNING id::text, title, image_url, description, visibility, created_at`,
		u.ID, body.Title, body.ImageURL, body.Description, body.Visibility, maxIllustratorPortfolio).
		Scan(&e.ID, &e.Title, &e.ImageURL, &e.Description, &e.Visibility, &e.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusConflict, "limit_reached")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	// Item galeri adalah konten peran nyata: capability ilustrator
	// lahir dari sini juga, bukan hanya dari profil/bid.
	if err := s.ensureCapability(r.Context(), u.ID, "illustrator"); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"entry": e})
}

// updateIllustratorPortfolioVisibility:
// PATCH /me/illustrator/portfolio/{id} — pemilik menentukan
// gambarnya publik, pesanan, atau pribadi. Baris orang lain
// menjawab 404 yang sama seperti baris yang tidak ada.
func (s *server) updateIllustratorPortfolioVisibility(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	id := chi.URLParam(r, "id")
	if !validEntryID(id) {
		writeError(w, http.StatusNotFound, "entry_not_found")
		return
	}
	var body struct {
		Visibility string `json:"visibility"`
	}
	if !decodeStrict(w, r, &body, 1024, false) {
		return
	}
	body.Visibility = strings.TrimSpace(body.Visibility)
	if !validPortfolioVisibility(body.Visibility) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	var e portfolioEntry
	err := s.pool.QueryRow(r.Context(), `
		UPDATE illustrator_portfolio SET visibility = $3
		 WHERE id = $1 AND user_id = $2
		RETURNING id::text, title, image_url, description, visibility, created_at`,
		id, u.ID, body.Visibility).
		Scan(&e.ID, &e.Title, &e.ImageURL, &e.Description, &e.Visibility, &e.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "entry_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"entry": e})
}

// deleteIllustratorPortfolio: DELETE /me/illustrator/portfolio/{id}
func (s *server) deleteIllustratorPortfolio(w http.ResponseWriter, r *http.Request) {
	s.deleteOwnEntry(w, r, "illustrator_portfolio")
}

// --- Illustrator: stats ---------------------------------------------------------

type illustratorStats struct {
	JobsAccepted   int64         `json:"jobs_accepted"`
	JobsActive     int64         `json:"jobs_active"`
	JobsCompleted  int64         `json:"jobs_completed"`
	JobsCancelled  int64         `json:"jobs_cancelled"`
	JobsDisputed   int64         `json:"jobs_disputed"`
	BidsPending    int64         `json:"bids_pending"`
	EarningsCoins  int64         `json:"earnings_coins"`
	PortfolioCount int64         `json:"portfolio_count"`
	Rating         ratingSummary `json:"rating"`
}

// illustratorStatsHandler: GET /me/illustrator/stats — a cover
// contract exists exactly when a bid was accepted, so jobs_accepted
// is the contract count; earnings are the positive escrow_release
// ledger credits tagged ref_type='cover_contract' (the same
// attribution the earnings breakdown uses for the illustrator role).
func (s *server) illustratorStatsHandler(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var st illustratorStats
	err := s.pool.QueryRow(r.Context(), `
		SELECT
		  (SELECT COUNT(*) FROM cover_contracts WHERE illustrator_id = $1),
		  (SELECT COUNT(*) FROM cover_contracts
		    WHERE illustrator_id = $1 AND status IN ('active', 'delivered')),
		  (SELECT COUNT(*) FROM cover_contracts
		    WHERE illustrator_id = $1 AND status = 'completed'),
		  (SELECT COUNT(*) FROM cover_contracts
		    WHERE illustrator_id = $1 AND status = 'cancelled'),
		  (SELECT COUNT(*) FROM cover_contracts
		    WHERE illustrator_id = $1 AND status = 'disputed'),
		  (SELECT COUNT(*) FROM cover_bids
		    WHERE bidder_id = $1 AND status = 'pending'),
		  (SELECT COALESCE(SUM(amount), 0) FROM coin_ledger
		    WHERE user_id = $1 AND amount > 0
		      AND kind = 'escrow_release' AND ref_type = 'cover_contract'),
		  (SELECT COUNT(*) FROM illustrator_portfolio WHERE user_id = $1),
		  (SELECT COALESCE(AVG(stars), 0)::float8 FROM studio_ratings
		    WHERE ratee_id = $1 AND ref_type = 'cover_contract'),
		  (SELECT COUNT(*) FROM studio_ratings
		    WHERE ratee_id = $1 AND ref_type = 'cover_contract')`, u.ID).
		Scan(&st.JobsAccepted, &st.JobsActive, &st.JobsCompleted,
			&st.JobsCancelled, &st.JobsDisputed, &st.BidsPending, &st.EarningsCoins,
			&st.PortfolioCount, &st.Rating.Average, &st.Rating.Count)
	if err != nil {
		s.serverError(w, err)
		return
	}
	st.Rating.Average = round2(st.Rating.Average)
	writeJSON(w, http.StatusOK, map[string]any{"stats": st})
}

// --- Voice over: warmups + session log ----------------------------------------

type voiceWarmup struct {
	ID             string `json:"id"`
	TitleID        string `json:"title_id"`
	TitleEN        string `json:"title_en"`
	InstructionsID string `json:"instructions_id"`
	InstructionsEN string `json:"instructions_en"`
	Minutes        int    `json:"minutes"`
}

// voiceWarmups is the built-in pre-recording routine. Static content
// (no table): it is the same for every actor, and logging a finished
// warmup is just a voice_sessions row with kind='warmup'.
var voiceWarmups = []voiceWarmup{
	{
		ID:             "breathing",
		TitleID:        "Napas diafragma",
		TitleEN:        "Diaphragm breathing",
		InstructionsID: "Tarik napas 4 hitungan lewat hidung, tahan 4, buang perlahan 8 hitungan lewat mulut. Ulangi sambil menjaga bahu tetap rileks.",
		InstructionsEN: "Inhale for 4 counts through the nose, hold for 4, exhale slowly for 8 through the mouth. Repeat, keeping your shoulders relaxed.",
		Minutes:        3,
	},
	{
		ID:             "lip-trill",
		TitleID:        "Getar bibir & dengung",
		TitleEN:        "Lip trills & humming",
		InstructionsID: "Getarkan bibir sambil menaikkan dan menurunkan nada, lalu berdengung di nada tengah. Berhenti bila tenggorokan terasa tegang.",
		InstructionsEN: "Buzz your lips (brrr) while sliding up and down in pitch, then hum gently at a comfortable mid pitch. Stop forcing it if your throat feels tense.",
		Minutes:        3,
	},
	{
		ID:             "articulation",
		TitleID:        "Artikulasi",
		TitleEN:        "Articulation drills",
		InstructionsID: "Ucapkan pa-ta-ka, ba-da-ga, dan ma-na-nga dengan tempo bertahap, tetap jelas. Lanjutkan dengan kalimat sulit dari naskah, mulai perlahan lalu tempo normal.",
		InstructionsEN: "Repeat pa-ta-ka, ba-da-ga, and ma-na-nga, faster each round but still crisp. Then read a tricky line from your script slowly, then at normal pace.",
		Minutes:        4,
	},
	{
		ID:             "pitch-range",
		TitleID:        "Jelajah nada",
		TitleEN:        "Pitch range",
		InstructionsID: "Suarakan bunyi “ng” dari nada terendah yang nyaman ke nada tertinggi, lalu turun kembali. Catat rentang nada nyaman untuk karakter hari ini.",
		InstructionsEN: "Slide an 'ng' sound from your lowest comfortable pitch to your highest and back, like a slow siren. Note today's comfortable range for your character.",
		Minutes:        3,
	},
	{
		ID:             "tongue-twister",
		TitleID:        "Pelintir lidah",
		TitleEN:        "Tongue twisters",
		InstructionsID: "Baca pelintir lidah pilihan tiga kali: perlahan dan jelas, tempo normal, lalu cepat. Utamakan kejelasan.",
		InstructionsEN: "Read a tongue twister of your choice three times: slow and clear, normal pace, then fast. Clarity matters more than speed.",
		Minutes:        2,
	},
	{
		ID:             "hydration-rest",
		TitleID:        "Air & istirahat suara",
		TitleEN:        "Hydration & voice rest",
		InstructionsID: "Minum air suhu ruang, istirahatkan suara sejenak, lalu periksa level mikrofon dengan satu kalimat contoh sebelum merekam Bab.",
		InstructionsEN: "Drink room-temperature water, rest your voice briefly, and check microphone levels with one sample line before recording the chapter.",
		Minutes:        2,
	},
}

type voiceSession struct {
	ID         string    `json:"id"`
	Kind       string    `json:"kind"`
	ProjectRef *string   `json:"project_ref"`
	Minutes    int       `json:"minutes"`
	Notes      string    `json:"notes"`
	CreatedAt  time.Time `json:"created_at"`
}

type voiceSessionBody struct {
	Kind       string  `json:"kind"`
	ProjectRef *string `json:"project_ref"`
	Minutes    int     `json:"minutes"`
	Notes      string  `json:"notes"`
}

func normalizeVoiceSession(b *voiceSessionBody) bool {
	b.Kind = strings.TrimSpace(b.Kind)
	if b.Kind == "" {
		b.Kind = "recording"
	}
	if b.Kind != "warmup" && b.Kind != "practice" && b.Kind != "recording" {
		return false
	}
	if b.ProjectRef != nil {
		ref := strings.TrimSpace(*b.ProjectRef)
		if ref == "" {
			b.ProjectRef = nil
		} else if runeLen(ref) > 200 {
			return false
		} else {
			b.ProjectRef = &ref
		}
	}
	b.Notes = strings.TrimSpace(b.Notes)
	return b.Minutes >= 1 && b.Minutes <= 1440 && runeLen(b.Notes) <= 2000
}

// listVoiceSessions: GET /me/voice/sessions — the warmup routine
// plus the caller's session log, newest first.
func (s *server) listVoiceSessions(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	rows, err := s.pool.Query(r.Context(), `
		SELECT id::text, kind, project_ref, minutes, notes, created_at
		  FROM voice_sessions
		 WHERE user_id = $1
		 ORDER BY created_at DESC
		 LIMIT 100`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	sessions := []voiceSession{}
	for rows.Next() {
		var sess voiceSession
		if err := rows.Scan(&sess.ID, &sess.Kind, &sess.ProjectRef,
			&sess.Minutes, &sess.Notes, &sess.CreatedAt); err != nil {
			s.serverError(w, err)
			return
		}
		sessions = append(sessions, sess)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"warmups": voiceWarmups, "sessions": sessions,
	})
}

// createVoiceSession: POST /me/voice/sessions
func (s *server) createVoiceSession(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body voiceSessionBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	if !normalizeVoiceSession(&body) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	var sess voiceSession
	err := s.pool.QueryRow(r.Context(), `
		INSERT INTO voice_sessions (user_id, kind, project_ref, minutes, notes)
		SELECT $1, $2, $3, $4, $5
		 WHERE (SELECT COUNT(*) FROM voice_sessions WHERE user_id = $1) < $6
		RETURNING id::text, kind, project_ref, minutes, notes, created_at`,
		u.ID, body.Kind, body.ProjectRef, body.Minutes, body.Notes,
		maxVoiceSessions).
		Scan(&sess.ID, &sess.Kind, &sess.ProjectRef, &sess.Minutes,
			&sess.Notes, &sess.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusConflict, "limit_reached")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"session": sess})
}

// --- Voice over: stats ----------------------------------------------------------

type voiceStats struct {
	Sessions           int64         `json:"sessions"`
	TotalMinutes       int64         `json:"total_minutes"`
	WarmupMinutes      int64         `json:"warmup_minutes"`
	RecordingMinutes   int64         `json:"recording_minutes"`
	ProjectsActive     int64         `json:"projects_active"`
	ProjectsCompleted  int64         `json:"projects_completed"`
	DeliveriesAccepted int64         `json:"deliveries_accepted"`
	DeliveriesPending  int64         `json:"deliveries_pending"`
	DeliveriesRevision int64         `json:"deliveries_revision"`
	PronunciationCount int64         `json:"pronunciation_count"`
	EarningsCoins      int64         `json:"earnings_coins"`
	Rating             ratingSummary `json:"rating"`
}

// voiceStatsHandler: GET /me/voice/stats — session minutes are the
// caller's own log; deliveries aggregate audiobook_deliveries over
// projects where the caller is the voice actor ('submitted' is the
// pending-review state).
func (s *server) voiceStatsHandler(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var st voiceStats
	err := s.pool.QueryRow(r.Context(), `
		SELECT
		  (SELECT COUNT(*) FROM voice_sessions WHERE user_id = $1),
		  (SELECT COALESCE(SUM(minutes), 0) FROM voice_sessions
		    WHERE user_id = $1),
		  (SELECT COALESCE(SUM(minutes), 0) FROM voice_sessions
		    WHERE user_id = $1 AND kind = 'warmup'),
		  (SELECT COALESCE(SUM(minutes), 0) FROM voice_sessions
		    WHERE user_id = $1 AND kind = 'recording'),
		  (SELECT COUNT(*) FROM audiobook_projects
		    WHERE voice_actor_id = $1 AND status = 'active'),
		  (SELECT COUNT(*) FROM audiobook_projects
		    WHERE voice_actor_id = $1 AND status = 'completed'),
		  (SELECT COUNT(*)
		     FROM audiobook_deliveries d
		     JOIN audiobook_projects p ON p.id = d.project_id
		    WHERE p.voice_actor_id = $1 AND d.status = 'accepted'),
		  (SELECT COUNT(*)
		     FROM audiobook_deliveries d
		     JOIN audiobook_projects p ON p.id = d.project_id
		    WHERE p.voice_actor_id = $1 AND d.status = 'submitted'),
		  (SELECT COUNT(*)
		     FROM audiobook_deliveries d
		     JOIN audiobook_projects p ON p.id = d.project_id
		    WHERE p.voice_actor_id = $1 AND d.status = 'revision'),
		  (SELECT COUNT(*) FROM voice_pronunciation_personal
		    WHERE user_id = $1),
		  (SELECT COALESCE(SUM(amount), 0) FROM coin_ledger
		    WHERE user_id = $1 AND amount > 0
		      AND kind IN ('escrow_release', 'revenue_share')
		      AND ref_type = 'audiobook_project'),
		  (SELECT COALESCE(AVG(stars), 0)::float8 FROM studio_ratings
		    WHERE ratee_id = $1 AND ref_type = 'audiobook_project'),
		  (SELECT COUNT(*) FROM studio_ratings
		    WHERE ratee_id = $1 AND ref_type = 'audiobook_project')`, u.ID).
		Scan(&st.Sessions, &st.TotalMinutes, &st.WarmupMinutes,
			&st.RecordingMinutes, &st.ProjectsActive, &st.ProjectsCompleted,
			&st.DeliveriesAccepted, &st.DeliveriesPending,
			&st.DeliveriesRevision, &st.PronunciationCount,
			&st.EarningsCoins,
			&st.Rating.Average, &st.Rating.Count)
	if err != nil {
		s.serverError(w, err)
		return
	}
	st.Rating.Average = round2(st.Rating.Average)
	writeJSON(w, http.StatusOK, map[string]any{"stats": st})
}

// --- Voice over: personal pronunciation dictionary ------------------------------

type pronunciationEntry struct {
	ID        string    `json:"id"`
	Word      string    `json:"word"`
	Reading   string    `json:"reading"`
	Note      string    `json:"note"`
	UpdatedAt time.Time `json:"updated_at"`
}

type pronunciationBody struct {
	Word    string `json:"word"`
	Reading string `json:"reading"`
	Note    string `json:"note"`
}

func normalizePronunciation(b *pronunciationBody) bool {
	b.Word = strings.TrimSpace(b.Word)
	b.Reading = strings.TrimSpace(b.Reading)
	b.Note = strings.TrimSpace(b.Note)
	return runeLen(b.Word) >= 1 && runeLen(b.Word) <= 200 &&
		runeLen(b.Reading) >= 1 && runeLen(b.Reading) <= 200 &&
		runeLen(b.Note) <= 500
}

// listVoicePronunciation: GET /me/voice/pronunciation
func (s *server) listVoicePronunciation(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	rows, err := s.pool.Query(r.Context(), `
		SELECT id::text, word, reading, note, updated_at
		  FROM voice_pronunciation_personal
		 WHERE user_id = $1
		 ORDER BY lower(word) ASC
		 LIMIT 2000`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	entries := []pronunciationEntry{}
	for rows.Next() {
		var e pronunciationEntry
		if err := rows.Scan(&e.ID, &e.Word, &e.Reading, &e.Note,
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

// upsertVoicePronunciation: POST /me/voice/pronunciation — posting an
// existing word (case-insensitive) updates its reading/note.
func (s *server) upsertVoicePronunciation(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body pronunciationBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	if !normalizePronunciation(&body) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	var e pronunciationEntry
	err := s.pool.QueryRow(r.Context(), `
		INSERT INTO voice_pronunciation_personal (user_id, word, reading, note)
		SELECT $1, $2, $3, $4
		 WHERE (SELECT COUNT(*) FROM voice_pronunciation_personal
		         WHERE user_id = $1) < $5
		    OR EXISTS (SELECT 1 FROM voice_pronunciation_personal
		                WHERE user_id = $1 AND lower(word) = lower($2))
		ON CONFLICT (user_id, lower(word))
		DO UPDATE SET reading = EXCLUDED.reading,
		              note = EXCLUDED.note, updated_at = now()
		RETURNING id::text, word, reading, note, updated_at`,
		u.ID, body.Word, body.Reading, body.Note, maxVoicePronunciation).
		Scan(&e.ID, &e.Word, &e.Reading, &e.Note, &e.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusConflict, "limit_reached")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"entry": e})
}

// deleteVoicePronunciation: DELETE /me/voice/pronunciation/{id}
func (s *server) deleteVoicePronunciation(w http.ResponseWriter, r *http.Request) {
	s.deleteOwnEntry(w, r, "voice_pronunciation_personal")
}
