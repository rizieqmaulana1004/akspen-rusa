package app

// Editor per-sentence suggestions (Maulana, 2026-12-13; migration
// 000018): a contracted editor — or a translator, on the TRANSLATED
// novel — proposes a replacement for one anchored span of a chapter
// (or leaves an anchored comment) instead of editing the text
// directly. The novel author accepts/rejects; accepting on a draft
// rewrites the chapter body with a pre-image snapshot, while
// accepting on a LIVE chapter lands in the pending-edit draft
// (000082) so readers keep the live version until the author
// publishes the change.
//
// Authz (marketplace contract patterns, cf. bible.go / editChapter):
//   - Create/list: the novel author, or a worker holding an ACTIVE
//     editor contract on the novel (contracts.novel_id) or an ACTIVE
//     translation contract whose translated_novel_id is this novel.
//     A translator has no suggestion rights on the SOURCE novel, and
//     a payment_failed editor contract pauses access (status must be
//     exactly 'active', like editChapter). Staff get no special pass.
//   - Decide / accept-all: the novel author ONLY (not the proposer,
//     not staff).
//   - Cancel (delete): the proposer ONLY, and only while pending —
//     the novel author cannot delete an editor's comment/suggestion.
//   - Reply: the novel author or the proposer.
// Everyone else is 403; unknown novel/chapter/suggestion is 404.
//
// Anchor contract: paragraph_index counts the body's non-empty lines
// (0-based, blank lines skipped); start_offset/end_offset are RUNE
// offsets [start, end) inside that paragraph's trimmed text.
// quoted_text is the context the proposer saw; original_text is the
// exact span an accept replaces (defaults to quoted_text);
// replacement_text replaces it ('' deletes the span). Create
// validates the anchor against the live body — exact anchor first,
// then search in the named paragraph, then the whole body — and
// stores the NORMALIZED anchor where the span was actually found.
// Accept re-locates the same way (the body may have moved since the
// proposal); a span that no longer exists marks the suggestion
// 'orphaned' and the decide call returns 409. Fallback search picks
// the occurrence closest to the stored anchor, so repeated sentences
// resolve to the nearest one rather than always the first.

import (
	"context"
	"errors"
	"net/http"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"novelovia/backend/internal/coins"
)

type suggestionReply struct {
	ID           string    `json:"id"`
	SuggestionID string    `json:"suggestion_id"`
	UserID       string    `json:"user_id"`
	Author       partyRef  `json:"author"`
	Body         string    `json:"body"`
	CreatedAt    time.Time `json:"created_at"`
}

type chapterSuggestion struct {
	ID              string            `json:"id"`
	ChapterID       string            `json:"chapter_id"`
	NovelID         string            `json:"novel_id"`
	AuthorID        string            `json:"author_id"` // the proposer
	Author          partyRef          `json:"author"`
	Kind            string            `json:"kind"`       // suggestion | comment
	ErrorType       *string           `json:"error_type"` // typo | inaccurate | delete | null (legacy)
	ParagraphIndex  int               `json:"paragraph_index"`
	StartOffset     int               `json:"start_offset"`
	EndOffset       int               `json:"end_offset"`
	QuotedText      string            `json:"quoted_text"`
	OriginalText    string            `json:"original_text"`
	ReplacementText string            `json:"replacement_text"`
	Comment         string            `json:"comment"`
	Status          string            `json:"status"` // pending|accepted|rejected|orphaned
	DecidedBy       *string           `json:"decided_by"`
	DecidedAt       *time.Time        `json:"decided_at"`
	CreatedAt       time.Time         `json:"created_at"`
	Replies         []suggestionReply `json:"replies"`
}

// suggestionCols expects the suggestion row aliased cs and the
// proposer joined as pu.
const suggestionCols = `cs.id::text, cs.chapter_id::text, cs.novel_id::text,
	cs.author_id::text, pu.display_name, cs.kind, cs.error_type,
	cs.paragraph_index,
	cs.start_offset, cs.end_offset, cs.quoted_text, cs.original_text,
	cs.replacement_text, cs.comment, cs.status, cs.decided_by::text,
	cs.decided_at, cs.created_at`

func (sg *chapterSuggestion) scanTargets() []any {
	return []any{
		&sg.ID, &sg.ChapterID, &sg.NovelID, &sg.AuthorID,
		&sg.Author.DisplayName, &sg.Kind, &sg.ErrorType, &sg.ParagraphIndex,
		&sg.StartOffset, &sg.EndOffset, &sg.QuotedText, &sg.OriginalText,
		&sg.ReplacementText, &sg.Comment, &sg.Status, &sg.DecidedBy,
		&sg.DecidedAt, &sg.CreatedAt,
	}
}

func scanSuggestion(row pgx.Row) (chapterSuggestion, error) {
	var sg chapterSuggestion
	err := row.Scan(sg.scanTargets()...)
	sg.Author.ID = sg.AuthorID
	sg.Replies = []suggestionReply{}
	return sg, err
}

// attachSuggestionReplies loads replies for a page of suggestions in
// one query, oldest first.
func attachSuggestionReplies(r *http.Request, q dbExec, suggestions []chapterSuggestion) error {
	if len(suggestions) == 0 {
		return nil
	}
	ids := make([]string, len(suggestions))
	index := make(map[string]int, len(suggestions))
	for i, sg := range suggestions {
		ids[i] = sg.ID
		index[sg.ID] = i
	}
	rows, err := q.Query(r.Context(),
		`SELECT sr.id::text, sr.suggestion_id::text, sr.user_id::text,
		        u.display_name, sr.body, sr.created_at
		   FROM suggestion_replies sr
		   JOIN users u ON u.id = sr.user_id
		  WHERE sr.suggestion_id = ANY($1::uuid[])
		  ORDER BY sr.seq ASC`, ids)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var rep suggestionReply
		if err := rows.Scan(&rep.ID, &rep.SuggestionID, &rep.UserID,
			&rep.Author.DisplayName, &rep.Body, &rep.CreatedAt); err != nil {
			return err
		}
		rep.Author.ID = rep.UserID
		if i, ok := index[rep.SuggestionID]; ok {
			suggestions[i].Replies = append(suggestions[i].Replies, rep)
		}
	}
	return rows.Err()
}

// --- Anchor location ---------------------------------------------------------

type paragraphSpan struct {
	index     int
	text      string // trimmed line
	byteStart int    // byte offset of text inside the body
}

// paragraphSpans splits a chapter body into its non-empty lines.
// Blank lines are separators, not paragraphs, so indexes match what
// an editor UI shows as paragraphs.
func paragraphSpans(body string) []paragraphSpan {
	spans := []paragraphSpan{}
	offset := 0
	for _, line := range strings.Split(body, "\n") {
		trimmedLeft := strings.TrimLeft(line, " \t\r")
		lead := len(line) - len(trimmedLeft)
		text := strings.TrimRight(trimmedLeft, " \t\r")
		if text != "" {
			spans = append(spans, paragraphSpan{
				index: len(spans), text: text, byteStart: offset + lead,
			})
		}
		offset += len(line) + 1
	}
	return spans
}

func byteOffsetOfRune(s string, runeIdx int) int {
	n := 0
	for i := range s {
		if n == runeIdx {
			return i
		}
		n++
	}
	return len(s)
}

type suggestionLocation struct {
	byteStart, byteEnd int
	paragraphIndex     int
	startOffset        int // rune offsets inside the paragraph
	endOffset          int
	anchored           bool // false when the span crosses paragraphs
}

func spanLocation(span paragraphSpan, byteInSpan int, needle string) suggestionLocation {
	start := utf8.RuneCountInString(span.text[:byteInSpan])
	return suggestionLocation{
		byteStart:      span.byteStart + byteInSpan,
		byteEnd:        span.byteStart + byteInSpan + len(needle),
		paragraphIndex: span.index,
		startOffset:    start,
		endOffset:      start + utf8.RuneCountInString(needle),
		anchored:       true,
	}
}

// locateSuggestionText finds needle in body: exact anchor first, then
// the named paragraph, then the whole body. Fallback occurrences are
// scored by distance to the stored anchor so a repeated sentence
// resolves to the nearest occurrence.
func locateSuggestionText(body string, paragraphIndex, startOffset, endOffset int, needle string) (suggestionLocation, bool) {
	if needle == "" {
		return suggestionLocation{}, false
	}
	spans := paragraphSpans(body)
	// 1. Exact anchor.
	if paragraphIndex >= 0 && paragraphIndex < len(spans) {
		span := spans[paragraphIndex]
		runes := []rune(span.text)
		if startOffset >= 0 && endOffset >= startOffset && endOffset <= len(runes) &&
			string(runes[startOffset:endOffset]) == needle {
			return spanLocation(span, byteOffsetOfRune(span.text, startOffset), needle), true
		}
		// 2. Search the named paragraph, nearest occurrence wins.
		best, bestDist := -1, 0
		for from := 0; from+len(needle) <= len(span.text); {
			i := strings.Index(span.text[from:], needle)
			if i < 0 {
				break
			}
			at := from + i
			dist := utf8.RuneCountInString(span.text[:at]) - startOffset
			if dist < 0 {
				dist = -dist
			}
			if best < 0 || dist < bestDist {
				best, bestDist = at, dist
			}
			from = at + 1
		}
		if best >= 0 {
			return spanLocation(span, best, needle), true
		}
	}
	// 3. Whole body, scored by paragraph/offset distance to the anchor.
	var best *suggestionLocation
	bestScore := int64(0)
	for from := 0; from+len(needle) <= len(body); {
		i := strings.Index(body[from:], needle)
		if i < 0 {
			break
		}
		at := from + i
		loc := suggestionLocation{byteStart: at, byteEnd: at + len(needle)}
		score := int64(1) << 60 // crosses paragraphs: last resort, earliest wins
		for _, span := range spans {
			if at >= span.byteStart && at+len(needle) <= span.byteStart+len(span.text) {
				loc = spanLocation(span, at-span.byteStart, needle)
				paraDist := int64(loc.paragraphIndex - paragraphIndex)
				if paraDist < 0 {
					paraDist = -paraDist
				}
				offDist := int64(loc.startOffset - startOffset)
				if offDist < 0 {
					offDist = -offDist
				}
				score = paraDist*1000000 + offDist
				break
			}
		}
		if best == nil || score < bestScore {
			candidate := loc
			best, bestScore = &candidate, score
		}
		from = at + 1
	}
	if best != nil {
		return *best, true
	}
	// 4. Cross-paragraph span whose paragraph breaks differ from
	// the live body: the client joins paragraphs with a single
	// "\n" while the body may carry blank lines (or the reverse).
	// Match with paragraph breaks normalized, mapping back to the
	// real byte range so an accept replaces the actual span. The
	// span is still validated against the live body only — a
	// guest editor never sees or anchors into the author's
	// pending-edit draft.
	return locateNormalizedParagraphBreaks(body, needle)
}

// locateNormalizedParagraphBreaks finds needle in body treating
// any run of whitespace containing a newline as one paragraph
// break. Other whitespace must match exactly.
func locateNormalizedParagraphBreaks(body, needle string) (suggestionLocation, bool) {
	if !strings.Contains(needle, "\n") {
		return suggestionLocation{}, false
	}
	normalize := func(text string) (norm []rune, byteAt []int, byteEnd []int) {
		runes := []rune(text)
		// Byte offset of each rune, plus the end of the string.
		offsets := make([]int, 0, len(runes)+1)
		for i := range text {
			offsets = append(offsets, i)
		}
		offsets = append(offsets, len(text))
		for i := 0; i < len(runes); {
			if runes[i] == ' ' || runes[i] == '\t' || runes[i] == '\r' || runes[i] == '\n' {
				j := i
				hasNewline := false
				for j < len(runes) && (runes[j] == ' ' || runes[j] == '\t' ||
					runes[j] == '\r' || runes[j] == '\n') {
					if runes[j] == '\n' {
						hasNewline = true
					}
					j++
				}
				if hasNewline {
					norm = append(norm, '\n')
					byteAt = append(byteAt, offsets[i])
					byteEnd = append(byteEnd, offsets[j])
					i = j
					continue
				}
			}
			norm = append(norm, runes[i])
			byteAt = append(byteAt, offsets[i])
			byteEnd = append(byteEnd, offsets[i+1])
			i++
		}
		return norm, byteAt, byteEnd
	}
	haystack, byteAt, byteEnd := normalize(body)
	target, _, _ := normalize(needle)
	if len(target) == 0 || len(target) > len(haystack) {
		return suggestionLocation{}, false
	}
	for from := 0; from+len(target) <= len(haystack); from++ {
		match := true
		for i, r := range target {
			if haystack[from+i] != r {
				match = false
				break
			}
		}
		if match {
			return suggestionLocation{
				byteStart: byteAt[from],
				byteEnd:   byteEnd[from+len(target)-1],
			}, true
		}
	}
	return suggestionLocation{}, false
}

// sanitizeReplacementText strips raw HTML from a proposed replacement
// (same tag rules as sanitizeChapterBody) without trimming or
// collapsing whitespace: surrounding spaces are part of the edit.
func sanitizeReplacementText(s string) string {
	s = strings.ReplaceAll(s, "\x00", "")
	s = htmlCommentRe.ReplaceAllString(s, "")
	for {
		cleaned := s
		for _, re := range dangerousElementRes {
			cleaned = re.ReplaceAllString(cleaned, "")
		}
		cleaned = blockTagRe.ReplaceAllString(cleaned, "\n")
		cleaned = htmlTagRe.ReplaceAllString(cleaned, "")
		cleaned = htmlDeclRe.ReplaceAllString(cleaned, "")
		if cleaned == s {
			break
		}
		s = cleaned
	}
	return unsafeLinkRe.ReplaceAllString(s, "](#")
}

// --- Access ------------------------------------------------------------------

type suggestionAccess struct {
	novelID  string
	authorID string // the novel's author
	role     string // author | editor | translator
}

// suggestionNovel resolves the slug and the caller's suggestion
// access. Writes the error and returns ok=false when denied.
func (s *server) suggestionNovel(w http.ResponseWriter, r *http.Request, u user, slug string) (suggestionAccess, bool) {
	var acc suggestionAccess
	err := s.pool.QueryRow(r.Context(),
		`SELECT id::text, author_id::text FROM novels
		  WHERE slug = $1 AND deleted_at IS NULL`, slug).
		Scan(&acc.novelID, &acc.authorID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return acc, false
	}
	if err != nil {
		s.serverError(w, err)
		return acc, false
	}
	if acc.authorID == u.ID {
		acc.role = "author"
		return acc, true
	}
	var contractType string
	err = s.pool.QueryRow(r.Context(),
		`SELECT type FROM contracts
		  WHERE worker_id = $2 AND status = 'active'
		    AND ((type = 'editor' AND novel_id = $1)
		      OR (type = 'translation' AND translated_novel_id = $1))
		  ORDER BY created_at ASC LIMIT 1`,
		acc.novelID, u.ID).Scan(&contractType)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusForbidden, "forbidden")
		return acc, false
	}
	if err != nil {
		s.serverError(w, err)
		return acc, false
	}
	if contractType == "translation" {
		acc.role = "translator"
	} else {
		acc.role = "editor"
	}
	return acc, true
}

// suggestionChapter resolves the chapter UUID (carried in the
// {number} route segment, like the version routes) under the novel.
func (s *server) suggestionChapter(w http.ResponseWriter, r *http.Request, novelID string) (chapterID, title, body string, ok bool) {
	chapterID = chi.URLParam(r, "number")
	if !uuidRe.MatchString(chapterID) {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return "", "", "", false
	}
	err := s.pool.QueryRow(r.Context(),
		`SELECT title, body FROM chapters WHERE id = $1 AND novel_id = $2`,
		chapterID, novelID).Scan(&title, &body)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return "", "", "", false
	}
	if err != nil {
		s.serverError(w, err)
		return "", "", "", false
	}
	return chapterID, title, body, true
}

// --- Create / list -----------------------------------------------------------

type createSuggestionBody struct {
	Kind            string `json:"kind"`
	ErrorType       string `json:"error_type"`
	ParagraphIndex  *int   `json:"paragraph_index"`
	StartOffset     *int   `json:"start_offset"`
	EndOffset       *int   `json:"end_offset"`
	QuotedText      string `json:"quoted_text"`
	OriginalText    string `json:"original_text"`
	ReplacementText string `json:"replacement_text"`
	Comment         string `json:"comment"`
}

// createSuggestion: POST /author/novels/{slug}/chapters/{id}/suggestions
func (s *server) createSuggestion(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body createSuggestionBody
	if !decodeStrict(w, r, &body, 65536, false) {
		return
	}
	body.Kind = strings.ToLower(strings.TrimSpace(body.Kind))
	if body.Kind == "" {
		body.Kind = "suggestion"
	}
	body.ErrorType = strings.ToLower(strings.TrimSpace(body.ErrorType))
	body.Comment = strings.TrimSpace(body.Comment)
	needle := body.OriginalText
	if needle == "" {
		needle = body.QuotedText
	}
	replacement := sanitizeReplacementText(body.ReplacementText)
	paragraphIndex, startOffset := 0, 0
	if body.ParagraphIndex != nil {
		paragraphIndex = *body.ParagraphIndex
	}
	if body.StartOffset != nil {
		startOffset = *body.StartOffset
	}
	endOffset := startOffset + utf8.RuneCountInString(needle)
	if body.EndOffset != nil {
		endOffset = *body.EndOffset
	}
	invalid := (body.Kind != "suggestion" && body.Kind != "comment") ||
		(body.ErrorType != "" && body.ErrorType != "typo" &&
			body.ErrorType != "inaccurate" && body.ErrorType != "delete") ||
		(body.ErrorType == "delete" && body.Kind != "suggestion") ||
		strings.TrimSpace(body.QuotedText) == "" ||
		utf8.RuneCountInString(body.QuotedText) > 10000 ||
		utf8.RuneCountInString(body.OriginalText) > 10000 ||
		utf8.RuneCountInString(replacement) > 10000 ||
		utf8.RuneCountInString(body.Comment) > 2000 ||
		paragraphIndex < 0 || paragraphIndex > 100000 ||
		startOffset < 0 || startOffset > 1000000 ||
		endOffset < startOffset || endOffset > 1000000
	if body.ErrorType == "delete" {
		// Hapus means the span itself goes: the replacement is
		// forced empty server-side, whatever the client sent.
		replacement = ""
	} else if body.ErrorType == "" && body.Kind == "suggestion" && replacement == "" {
		// Legacy clients (workspace milestone submit) proposing an
		// empty replacement are deletion proposals; label them so
		// the author sees the red Hapus marker too.
		body.ErrorType = "delete"
	}
	if body.Kind == "comment" {
		// Anchored remark: a comment is required, a replacement is not
		// allowed to sneak in.
		invalid = invalid || body.Comment == "" ||
			strings.TrimSpace(body.ReplacementText) != ""
		replacement = ""
	} else if replacement == needle {
		invalid = true // no-op edit
	}
	if invalid {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	acc, ok := s.suggestionNovel(w, r, u, chi.URLParam(r, "slug"))
	if !ok {
		return
	}
	chapterID, _, chapterBody, ok := s.suggestionChapter(w, r, acc.novelID)
	if !ok {
		return
	}
	// Anchor validation: the replaced span (and the quoted context,
	// when it differs) must exist in the live body.
	loc, found := locateSuggestionText(chapterBody, paragraphIndex, startOffset, endOffset, needle)
	if !found {
		writeError(w, http.StatusBadRequest, "anchor_not_found")
		return
	}
	if body.QuotedText != needle {
		if _, ok := locateSuggestionText(chapterBody, paragraphIndex, startOffset, endOffset, body.QuotedText); !ok {
			writeError(w, http.StatusBadRequest, "anchor_not_found")
			return
		}
	}
	if loc.anchored {
		paragraphIndex, startOffset, endOffset = loc.paragraphIndex, loc.startOffset, loc.endOffset
	}
	var errorType *string
	if body.ErrorType != "" {
		errorType = &body.ErrorType
	}
	sg, err := scanSuggestion(s.pool.QueryRow(r.Context(),
		`WITH cs AS (
		   INSERT INTO chapter_suggestions
		     (chapter_id, novel_id, author_id, kind, error_type,
		      paragraph_index, start_offset, end_offset, quoted_text,
		      original_text, replacement_text, comment)
		   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
		   RETURNING *)
		 SELECT `+suggestionCols+`
		   FROM cs JOIN users pu ON pu.id = cs.author_id`,
		chapterID, acc.novelID, u.ID, body.Kind, errorType, paragraphIndex,
		startOffset, endOffset, body.QuotedText, needle, replacement,
		body.Comment))
	if err != nil {
		s.serverError(w, err)
		return
	}
	s.notifyNovelAuthor(r.Context(), chapterID, u.ID, u.DisplayName,
		"suggestion_new")
	writeJSON(w, http.StatusCreated, map[string]any{"suggestion": sg})
}

// listSuggestions: GET /author/novels/{slug}/chapters/{id}/suggestions
// Optional ?status= and ?kind= filters; replies are embedded and
// counts cover every status on the chapter (filter-independent).
func (s *server) listSuggestions(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	status := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("status")))
	kind := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("kind")))
	errorType := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("error_type")))
	if status != "" && status != "pending" && status != "accepted" &&
		status != "rejected" && status != "orphaned" {
		writeError(w, http.StatusBadRequest, "invalid_status")
		return
	}
	if kind != "" && kind != "suggestion" && kind != "comment" {
		writeError(w, http.StatusBadRequest, "invalid_kind")
		return
	}
	if errorType != "" && errorType != "typo" && errorType != "inaccurate" &&
		errorType != "delete" {
		writeError(w, http.StatusBadRequest, "invalid_error_type")
		return
	}
	acc, ok := s.suggestionNovel(w, r, u, chi.URLParam(r, "slug"))
	if !ok {
		return
	}
	chapterID, _, _, ok := s.suggestionChapter(w, r, acc.novelID)
	if !ok {
		return
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+suggestionCols+`
		   FROM chapter_suggestions cs
		   JOIN users pu ON pu.id = cs.author_id
		  WHERE cs.chapter_id = $1
		    AND ($2 = '' OR cs.status = $2)
		    AND ($3 = '' OR cs.kind = $3)
		    AND ($4 = '' OR cs.error_type = $4)
		  ORDER BY cs.seq ASC LIMIT 500`,
		chapterID, status, kind, errorType)
	if err != nil {
		s.serverError(w, err)
		return
	}
	suggestions := []chapterSuggestion{}
	for rows.Next() {
		sg, err := scanSuggestion(rows)
		if err != nil {
			rows.Close()
			s.serverError(w, err)
			return
		}
		suggestions = append(suggestions, sg)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	if err := attachSuggestionReplies(r, s.pool, suggestions); err != nil {
		s.serverError(w, err)
		return
	}
	counts := map[string]int64{"pending": 0, "accepted": 0, "rejected": 0, "orphaned": 0}
	countRows, err := s.pool.Query(r.Context(),
		`SELECT status, COUNT(*) FROM chapter_suggestions
		  WHERE chapter_id = $1 GROUP BY status`, chapterID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer countRows.Close()
	for countRows.Next() {
		var st string
		var n int64
		if err := countRows.Scan(&st, &n); err != nil {
			s.serverError(w, err)
			return
		}
		counts[st] = n
	}
	if err := countRows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"suggestions": suggestions, "counts": counts,
	})
}

// --- Decide / reply / accept-all ---------------------------------------------

// loadSuggestionTarget fetches one suggestion plus its novel's author
// id. With forUpdate the suggestion row is locked (decide path).
func loadSuggestionTarget(r *http.Request, q dbExec, id string, forUpdate bool) (chapterSuggestion, string, error) {
	query := `SELECT ` + suggestionCols + `, n.author_id::text
		   FROM chapter_suggestions cs
		   JOIN users pu ON pu.id = cs.author_id
		   JOIN novels n ON n.id = cs.novel_id
		  WHERE cs.id = $1`
	if forUpdate {
		query += ` FOR UPDATE OF cs`
	}
	var sg chapterSuggestion
	var novelAuthorID string
	targets := append(sg.scanTargets(), &novelAuthorID)
	err := q.QueryRow(r.Context(), query, id).Scan(targets...)
	sg.Author.ID = sg.AuthorID
	sg.Replies = []suggestionReply{}
	return sg, novelAuthorID, err
}

// updateSuggestionStatus stamps a decision (and, when loc is given,
// the anchor the span was actually applied at) inside the caller's
// transaction.
func updateSuggestionStatus(r *http.Request, tx pgx.Tx, id, status, decidedBy string, loc *suggestionLocation) (chapterSuggestion, error) {
	var para, start, end *int
	if loc != nil && loc.anchored {
		para, start, end = &loc.paragraphIndex, &loc.startOffset, &loc.endOffset
	}
	return scanSuggestion(tx.QueryRow(r.Context(),
		`WITH cs AS (
		   UPDATE chapter_suggestions
		      SET status = $2, decided_by = $3, decided_at = now(),
		          paragraph_index = COALESCE($4, paragraph_index),
		          start_offset = COALESCE($5, start_offset),
		          end_offset = COALESCE($6, end_offset)
		    WHERE id = $1
		   RETURNING *)
		 SELECT `+suggestionCols+`
		   FROM cs JOIN users pu ON pu.id = cs.author_id`,
		id, status, decidedBy, para, start, end))
}

type decideSuggestionBody struct {
	Action string `json:"action"` // accept | reject
}

// decideSuggestion: POST /author/suggestions/{id}/decide — novel
// author only. Accepting a comment acknowledges it (no body change);
// accepting a suggestion rewrites the chapter (pre-image snapshot,
// one transaction); a vanished span becomes 'orphaned' + 409.
func (s *server) decideSuggestion(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body decideSuggestionBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	action := strings.ToLower(strings.TrimSpace(body.Action))
	if action != "accept" && action != "reject" {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "suggestion_not_found")
		return
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	sg, novelAuthorID, err := loadSuggestionTarget(r, tx, id, true)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "suggestion_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if novelAuthorID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if sg.Status != "pending" {
		writeError(w, http.StatusConflict, "suggestion_not_pending")
		return
	}
	if action == "reject" || sg.Kind == "comment" {
		status := "accepted"
		if action == "reject" {
			status = "rejected"
		}
		updated, err := updateSuggestionStatus(r, tx, id, status, u.ID, nil)
		if err != nil {
			s.serverError(w, err)
			return
		}
		if err := tx.Commit(r.Context()); err != nil {
			s.serverError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"suggestion": updated})
		return
	}
	// Accept a text suggestion: lock the chapter, re-locate the span
	// in the effective body (pending draft on a live chapter, else
	// the chapter body itself).
	var chapterTitle, chapterBody, chapterAuthorNote string
	var chapterPublished bool
	var chapterScheduledAt, chapterPublishedAt *time.Time
	err = tx.QueryRow(r.Context(),
		`SELECT title, body, author_note, is_published, scheduled_at, published_at
		   FROM chapters WHERE id = $1 FOR UPDATE`,
		sg.ChapterID).Scan(&chapterTitle, &chapterBody, &chapterAuthorNote,
		&chapterPublished, &chapterScheduledAt, &chapterPublishedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	liveChapter := chapterSchedule{
		published: chapterPublished, scheduledAt: chapterScheduledAt,
		publishedAt: chapterPublishedAt,
	}.liveVisible(time.Now())
	var pending *pendingChapterEdit
	if liveChapter {
		pending, err = loadPendingEdit(r.Context(), tx, sg.ChapterID, true)
		if err != nil {
			s.serverError(w, err)
			return
		}
		if pending != nil {
			chapterTitle, chapterBody, chapterAuthorNote =
				pending.Title, pending.Body, pending.AuthorNote
		}
	}
	needle := sg.OriginalText
	if needle == "" {
		needle = sg.QuotedText
	}
	loc, found := locateSuggestionText(chapterBody,
		sg.ParagraphIndex, sg.StartOffset, sg.EndOffset, needle)
	if !found {
		updated, err := updateSuggestionStatus(r, tx, id, "orphaned", u.ID, nil)
		if err != nil {
			s.serverError(w, err)
			return
		}
		if err := tx.Commit(r.Context()); err != nil {
			s.serverError(w, err)
			return
		}
		writeJSON(w, http.StatusConflict, map[string]any{
			"error": "suggestion_orphaned", "message": errorMessagesID["suggestion_orphaned"], "suggestion": updated,
		})
		return
	}
	newBody := chapterBody[:loc.byteStart] + sg.ReplacementText + chapterBody[loc.byteEnd:]
	if !chapterImagesWithinLimit(newBody) {
		writeError(w, http.StatusBadRequest, "too_many_chapter_images")
		return
	}
	if chapterPublished && strings.TrimSpace(newBody) == "" {
		writeError(w, http.StatusBadRequest, "body_required")
		return
	}
	// Published chapters (live or scheduled) keep the 700-word
	// floor when a suggestion is accepted; the suggestion stays
	// pending so the author can decide after lengthening.
	if words, min, ok := s.publishedChapterEditWordsOK(chapterPublished, chapterBody, newBody); !ok {
		writeChapterTooShort(w, words, min)
		return
	}
	var chapter chapterMeta
	if liveChapter {
		// Live chapter: the accepted suggestion joins the pending
		// draft; readers keep the live version until the author
		// presses Terbitkan Perubahan.
		if err := upsertPendingEditBody(r.Context(), tx, sg.ChapterID,
			chapterTitle, newBody, chapterAuthorNote, u.ID); err != nil {
			s.serverError(w, err)
			return
		}
		chapter, err = scanChapterMeta(tx.QueryRow(r.Context(),
			`SELECT `+chapterMetaCols+` FROM chapters WHERE id = $1`,
			sg.ChapterID))
		if err != nil {
			s.serverError(w, err)
			return
		}
		chapter.Title = chapterTitle
		chapter.AuthorNote = chapterAuthorNote
		chapter.WordCount = countChapterWords(newBody)
		chapter.HasPendingEdit = true
		chapter.Access = "owner"
	} else {
		if err := snapshotChapterVersion(r.Context(), tx, sg.ChapterID,
			chapterTitle, chapterBody, "suggestion", u.ID); err != nil {
			s.serverError(w, err)
			return
		}
		chapter, err = scanChapterMeta(tx.QueryRow(r.Context(),
			`UPDATE chapters
			    SET body = $2, word_count = $3, updated_at = now()
			  WHERE id = $1 RETURNING `+chapterMetaCols,
			sg.ChapterID, newBody, countChapterWords(newBody)))
		if err != nil {
			s.serverError(w, err)
			return
		}
		if _, err := tx.Exec(r.Context(),
			`UPDATE novels SET updated_at = now() WHERE id = $1`, sg.NovelID); err != nil {
			s.serverError(w, err)
			return
		}
	}
	updated, err := updateSuggestionStatus(r, tx, id, "accepted", u.ID, &loc)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"suggestion": updated,
		"chapter":    studioChapter{chapterMeta: chapter, Body: newBody},
	})
}

type replySuggestionBody struct {
	Body    string `json:"body"`
	Comment string `json:"comment"` // accepted alias, exactly one of the two
}

// replySuggestion: POST /author/suggestions/{id}/reply — the novel
// author, the proposer, or an active editor/translator contracted on
// the novel may discuss a suggestion in any status (guest-mode
// editors must be able to answer the author's comments).
func (s *server) replySuggestion(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body replySuggestionBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	text := strings.TrimSpace(body.Body)
	alias := strings.TrimSpace(body.Comment)
	if text != "" && alias != "" {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if text == "" {
		text = alias
	}
	if n := utf8.RuneCountInString(text); n < 1 || n > 2000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "suggestion_not_found")
		return
	}
	sg, novelAuthorID, err := loadSuggestionTarget(r, s.pool, id, false)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "suggestion_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if u.ID != novelAuthorID && u.ID != sg.AuthorID {
		var contracted bool
		err := s.pool.QueryRow(r.Context(),
			`SELECT EXISTS (SELECT 1 FROM contracts
			                 WHERE novel_id=$1 AND worker_id=$2
			                   AND type IN ('editor', 'translation')
			                   AND status='active')`,
			sg.NovelID, u.ID).Scan(&contracted)
		if err != nil {
			s.serverError(w, err)
			return
		}
		if !contracted {
			writeError(w, http.StatusForbidden, "forbidden")
			return
		}
	}
	var rep suggestionReply
	err = s.pool.QueryRow(r.Context(),
		`WITH ins AS (
		   INSERT INTO suggestion_replies (suggestion_id, user_id, body)
		   VALUES ($1, $2, $3) RETURNING *)
		 SELECT ins.id::text, ins.suggestion_id::text, ins.user_id::text,
		        usr.display_name, ins.body, ins.created_at
		   FROM ins JOIN users usr ON usr.id = ins.user_id`,
		id, u.ID, text).Scan(&rep.ID, &rep.SuggestionID, &rep.UserID,
		&rep.Author.DisplayName, &rep.Body, &rep.CreatedAt)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23503" {
			// Suggestion deleted between the check and the insert.
			writeError(w, http.StatusNotFound, "suggestion_not_found")
			return
		}
		s.serverError(w, err)
		return
	}
	rep.Author.ID = rep.UserID
	writeJSON(w, http.StatusCreated, map[string]any{"reply": rep})
}

// cancelSuggestion: DELETE /author/suggestions/{id} — the proposer
// withdraws their own comment/suggestion while it is still pending
// (Rizieq, 2026-12-21, from the guest-room Riwayat drawer). Only the
// owner may cancel: the novel author gets 403 on an editor's row,
// exactly like a stranger. Once decided (accepted/rejected/orphaned)
// the row is history and stays: 409. Replies cascade with the row.
// The row lock serializes against a concurrent decide, so a cancel
// can never delete a suggestion the author just accepted.
func (s *server) cancelSuggestion(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "suggestion_not_found")
		return
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	sg, _, err := loadSuggestionTarget(r, tx, id, true)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "suggestion_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if sg.AuthorID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if sg.Status != "pending" {
		writeError(w, http.StatusConflict, "suggestion_not_pending")
		return
	}
	if _, err := tx.Exec(r.Context(),
		`DELETE FROM chapter_suggestions WHERE id = $1`, id); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// acceptAllSuggestions: POST /author/novels/{slug}/suggestions/accept-all
// — novel author only. Pending text suggestions apply in proposal
// order, each re-located against the body as left by the previous
// ones; spans that vanished (or were overwritten by an earlier
// accept) become 'orphaned'. Pending comments are left pending and
// reported as skipped_comments. One transaction: each changed
// chapter gets ONE pre-image snapshot for the whole batch.
func (s *server) acceptAllSuggestions(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body struct{}
	if !decodeStrict(w, r, &body, 1024, true) {
		return
	}
	novelID, _, _, ok := s.authorNovelOnly(w, r, u, chi.URLParam(r, "slug"))
	if !ok {
		return
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())

	rows, err := tx.Query(r.Context(),
		`SELECT `+suggestionCols+`
		   FROM chapter_suggestions cs
		   JOIN users pu ON pu.id = cs.author_id
		  WHERE cs.novel_id = $1 AND cs.status = 'pending'
		    AND cs.kind = 'suggestion'
		  ORDER BY cs.seq ASC
		  FOR UPDATE OF cs`, novelID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	pending := []chapterSuggestion{}
	for rows.Next() {
		sg, err := scanSuggestion(rows)
		if err != nil {
			rows.Close()
			s.serverError(w, err)
			return
		}
		pending = append(pending, sg)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	var skippedComments int64
	if err := tx.QueryRow(r.Context(),
		`SELECT COUNT(*) FROM chapter_suggestions
		  WHERE novel_id = $1 AND status = 'pending' AND kind = 'comment'`,
		novelID).Scan(&skippedComments); err != nil {
		s.serverError(w, err)
		return
	}

	// Lock every touched chapter in id order (stable lock ordering),
	// keeping the original body for the batch snapshot.
	type chapterState struct {
		title, original, current, authorNote string
		published, live                      bool
		changed                              bool
	}
	chapterIDs := []string{}
	seen := map[string]bool{}
	for _, sg := range pending {
		if !seen[sg.ChapterID] {
			seen[sg.ChapterID] = true
			chapterIDs = append(chapterIDs, sg.ChapterID)
		}
	}
	sort.Strings(chapterIDs)
	chapters := map[string]*chapterState{}
	for _, chapterID := range chapterIDs {
		var st chapterState
		var scheduledAt, publishedAt *time.Time
		err := tx.QueryRow(r.Context(),
			`SELECT title, body, author_note, is_published, scheduled_at, published_at
			   FROM chapters WHERE id = $1 FOR UPDATE`,
			chapterID).Scan(&st.title, &st.original, &st.authorNote,
			&st.published, &scheduledAt, &publishedAt)
		if err != nil {
			s.serverError(w, err)
			return
		}
		st.live = chapterSchedule{
			published: st.published, scheduledAt: scheduledAt,
			publishedAt: publishedAt,
		}.liveVisible(time.Now())
		st.current = st.original
		if st.live {
			pendingEdit, err := loadPendingEdit(r.Context(), tx, chapterID, true)
			if err != nil {
				s.serverError(w, err)
				return
			}
			if pendingEdit != nil {
				st.title, st.current, st.authorNote =
					pendingEdit.Title, pendingEdit.Body, pendingEdit.AuthorNote
				st.original = st.current
			}
		}
		chapters[chapterID] = &st
	}

	applied, orphaned := 0, 0
	results := []map[string]any{}
	for _, sg := range pending {
		st := chapters[sg.ChapterID]
		needle := sg.OriginalText
		if needle == "" {
			needle = sg.QuotedText
		}
		loc, found := locateSuggestionText(st.current,
			sg.ParagraphIndex, sg.StartOffset, sg.EndOffset, needle)
		if !found {
			if _, err := updateSuggestionStatus(r, tx, sg.ID, "orphaned", u.ID, nil); err != nil {
				s.serverError(w, err)
				return
			}
			orphaned++
			results = append(results, map[string]any{
				"id": sg.ID, "chapter_id": sg.ChapterID, "status": "orphaned",
			})
			continue
		}
		candidate := st.current[:loc.byteStart] + sg.ReplacementText + st.current[loc.byteEnd:]
		if !chapterImagesWithinLimit(candidate) {
			results = append(results, map[string]any{
				"id": sg.ID, "chapter_id": sg.ChapterID, "status": "skipped",
				"reason": "too_many_chapter_images",
			})
			continue
		}
		if words, min, ok := s.publishedChapterEditWordsOK(st.published, st.current, candidate); !ok {
			// Would shrink a published (live or scheduled)
			// chapter under the word floor: leave pending, like
			// the blank-body case, with the counts so the UI can
			// say how far short it would land.
			results = append(results, map[string]any{
				"id": sg.ID, "chapter_id": sg.ChapterID, "status": "skipped",
				"reason":        "chapter_too_short",
				"word_count":    words,
				"min_words":     min,
				"missing_words": min - words,
			})
			continue
		}
		if st.published && strings.TrimSpace(candidate) == "" {
			// Applying would blank a live chapter: leave this one
			// pending for the author to decide individually.
			results = append(results, map[string]any{
				"id": sg.ID, "chapter_id": sg.ChapterID, "status": "skipped",
			})
			continue
		}
		st.current = candidate
		st.changed = true
		if _, err := updateSuggestionStatus(r, tx, sg.ID, "accepted", u.ID, &loc); err != nil {
			s.serverError(w, err)
			return
		}
		applied++
		results = append(results, map[string]any{
			"id": sg.ID, "chapter_id": sg.ChapterID, "status": "accepted",
		})
	}
	anyDirect := false
	anyPendingEdit := false
	for _, chapterID := range chapterIDs {
		st := chapters[chapterID]
		if !st.changed {
			continue
		}
		if st.live {
			// Live chapter: accepted batch joins the pending
			// draft, readers keep the live version.
			anyPendingEdit = true
			if err := upsertPendingEditBody(r.Context(), tx, chapterID,
				st.title, st.current, st.authorNote, u.ID); err != nil {
				s.serverError(w, err)
				return
			}
			continue
		}
		anyDirect = true
		if err := snapshotChapterVersion(r.Context(), tx, chapterID,
			st.title, st.original, "suggestion", u.ID); err != nil {
			s.serverError(w, err)
			return
		}
		if _, err := tx.Exec(r.Context(),
			`UPDATE chapters SET body = $2, word_count = $3, updated_at = now()
			  WHERE id = $1`,
			chapterID, st.current, countChapterWords(st.current)); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if applied > 0 && anyDirect {
		if _, err := tx.Exec(r.Context(),
			`UPDATE novels SET updated_at = now() WHERE id = $1`, novelID); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"applied":          applied,
		"orphaned":         orphaned,
		"skipped_comments": skippedComments,
		"has_pending_edit": anyPendingEdit,
		"results":          results,
	})
}

// --- Editor dashboard --------------------------------------------------------

type dashboardStats struct {
	Proposed int64 `json:"proposed"` // every suggestion the caller proposed
	Accepted int64 `json:"accepted"`
	Rejected int64 `json:"rejected"`
	Pending  int64 `json:"pending"`
	Orphaned int64 `json:"orphaned"`
}

type dashboardChapter struct {
	ID                   string    `json:"id"`
	Number               int       `json:"number"`
	Title                string    `json:"title"`
	IsPublished          bool      `json:"is_published"`
	IsLocked             bool      `json:"is_locked"`
	WordCount            int       `json:"word_count"`
	PendingSuggestions   int64     `json:"pending_suggestions"`
	MyPendingSuggestions int64     `json:"my_pending_suggestions"`
	UpdatedAt            time.Time `json:"updated_at"`
}

type dashboardTerms struct {
	Scheme                string     `json:"scheme"`
	PricePer1000Words     *int       `json:"price_per_1000_words"`
	RevenueSharePercent   *int       `json:"revenue_share_percent"`
	RetainerCoinsPerMonth int        `json:"retainer_coins_per_month"`
	ChaptersCount         int        `json:"chapters_count"`
	SourceLanguage        string     `json:"source_language"`
	TargetLanguage        *string    `json:"target_language"`
	PlatformFeePercent    int        `json:"platform_fee_percent"`
	Escrow                escrowView `json:"escrow"`
	StartedAt             time.Time  `json:"started_at"`
	EndedAt               *time.Time `json:"ended_at"`
}

type dashboardBook struct {
	ContractID   string             `json:"contract_id"`
	Role         string             `json:"role"` // editor | translator
	ContractType string             `json:"contract_type"`
	Status       string             `json:"status"`
	Novel        novelRef           `json:"novel"`
	SourceNovel  *novelRef          `json:"source_novel,omitempty"`
	Writer       partyRef           `json:"writer"`
	Terms        dashboardTerms     `json:"terms"`
	Chapters     []dashboardChapter `json:"chapters"`
	// ContractChapters is the contracted work queue scope (audit HP
	// 2026-12-16): editor = first chapters_count chapters of the
	// novel; translator = first chapters_count PUBLISHED chapters of
	// the SOURCE novel (the translated novel has no chapters before
	// delivery, so queueing from Chapters showed an empty queue).
	ContractChapters []dashboardChapter `json:"contract_chapters"`
	// Queue terms (000041): contract deadline + revision allowance,
	// and the milestone rows (status + structured reject reason) so
	// the studio queue needs no per-contract fetch. RevisionsUsed
	// counts milestones currently in 'rejected' state.
	DeadlineAt         *time.Time            `json:"deadline_at"`
	RevisionsIncluded  int                   `json:"revisions_included"`
	RevisionsUsed      int                   `json:"revisions_used"`
	Milestones         []milestone           `json:"milestones"`
	EditorReviews      []editorChapterReview `json:"editor_reviews"`
	PendingSuggestions int64                 `json:"pending_suggestions"`
	Stats              dashboardStats        `json:"stats"`
	EarningsCoins      int64                 `json:"earnings_coins"`
}

// Job offer statistics for the Editor Statistik tab (Rizieq,
// 2026-12-21): no reader statistics for editors — only earnings
// and job offers/acceptance. Offers are the caller's own job_bids
// (applications to marketplace jobs); acceptance is the writer's
// decision on them. Split by role so Studio Editor counts editor
// jobs only and Studio Translator counts translation jobs only.
type dashboardJobTotals struct {
	Role               string `json:"role"` // editor | translator
	Offers             int64  `json:"offers"`
	Pending            int64  `json:"pending"`
	Accepted           int64  `json:"accepted"`
	Rejected           int64  `json:"rejected"`
	Withdrawn          int64  `json:"withdrawn"`
	ContractsActive    int64  `json:"contracts_active"`
	ContractsCompleted int64  `json:"contracts_completed"`
	ContractsCancelled int64  `json:"contracts_cancelled"`
}

type dashboardJobPoint struct {
	Date     string `json:"date"` // Asia/Jakarta day, YYYY-MM-DD
	Role     string `json:"role"`
	Sent     int64  `json:"sent"`
	Accepted int64  `json:"accepted"`
	Rejected int64  `json:"rejected"`
}

type dashboardJobWork struct {
	Novel              novelRef   `json:"novel"`
	Role               string     `json:"role"`
	Offers             int64      `json:"offers"`
	Pending            int64      `json:"pending"`
	Accepted           int64      `json:"accepted"`
	Rejected           int64      `json:"rejected"`
	Withdrawn          int64      `json:"withdrawn"`
	ContractsActive    int64      `json:"contracts_active"`
	ContractsCompleted int64      `json:"contracts_completed"`
	LastOfferAt        *time.Time `json:"last_offer_at"`
}

type dashboardJobs struct {
	Totals []dashboardJobTotals `json:"totals"`
	Series []dashboardJobPoint  `json:"series"`
	ByWork []dashboardJobWork   `json:"by_work"`
}

func jobRole(jobType string) string {
	if jobType == "translation" {
		return "translator"
	}
	return "editor"
}

// loadDashboardJobs aggregates the caller's job offers: totals per
// role, a sparse 30-day Asia/Jakarta series (sent by created_at,
// decisions by updated_at), and per-work rows for Analisis.
// Contracts without a bid (direct hires) still appear per work.
// Pending hanya dihitung di job yang masih open: bid pending sisa
// di job filled/cancelled (data lama sebelum cancel menutup bid)
// tidak boleh menggelembungkan badge Penawaran selamanya.
func (s *server) loadDashboardJobs(ctx context.Context, userID string) (dashboardJobs, error) {
	jobs := dashboardJobs{
		Totals: []dashboardJobTotals{},
		Series: []dashboardJobPoint{},
		ByWork: []dashboardJobWork{},
	}
	byRole := map[string]*dashboardJobTotals{}
	ensure := func(jobType string) *dashboardJobTotals {
		role := jobRole(jobType)
		if row, ok := byRole[role]; ok {
			return row
		}
		jobs.Totals = append(jobs.Totals, dashboardJobTotals{Role: role})
		row := &jobs.Totals[len(jobs.Totals)-1]
		byRole[role] = row
		return row
	}
	rows, err := s.pool.Query(ctx,
		`SELECT j.type, COUNT(*),
		        COUNT(*) FILTER (WHERE b.status = 'pending' AND j.status = 'open'),
		        COUNT(*) FILTER (WHERE b.status = 'accepted'),
		        COUNT(*) FILTER (WHERE b.status = 'rejected'),
		        COUNT(*) FILTER (WHERE b.status = 'withdrawn')
		   FROM job_bids b
		   JOIN marketplace_jobs j ON j.id = b.job_id
		  WHERE b.bidder_id = $1
		  GROUP BY j.type`, userID)
	if err != nil {
		return jobs, err
	}
	for rows.Next() {
		var jobType string
		var offers, pending, accepted, rejected, withdrawn int64
		if err := rows.Scan(&jobType, &offers, &pending, &accepted, &rejected, &withdrawn); err != nil {
			rows.Close()
			return jobs, err
		}
		row := ensure(jobType)
		row.Offers, row.Pending, row.Accepted = offers, pending, accepted
		row.Rejected, row.Withdrawn = rejected, withdrawn
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return jobs, err
	}
	rows, err = s.pool.Query(ctx,
		`SELECT type,
		        COUNT(*) FILTER (WHERE status IN ('active', 'disputed', 'payment_failed')),
		        COUNT(*) FILTER (WHERE status = 'completed'),
		        COUNT(*) FILTER (WHERE status = 'cancelled')
		   FROM contracts WHERE worker_id = $1 GROUP BY type`, userID)
	if err != nil {
		return jobs, err
	}
	for rows.Next() {
		var jobType string
		var active, completed, cancelled int64
		if err := rows.Scan(&jobType, &active, &completed, &cancelled); err != nil {
			rows.Close()
			return jobs, err
		}
		row := ensure(jobType)
		row.ContractsActive = active
		row.ContractsCompleted = completed
		row.ContractsCancelled = cancelled
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return jobs, err
	}
	rows, err = s.pool.Query(ctx,
		`WITH events AS (
		   SELECT (b.created_at AT TIME ZONE 'Asia/Jakarta')::date AS day,
		          j.type, 1 AS sent, 0 AS accepted, 0 AS rejected
		     FROM job_bids b JOIN marketplace_jobs j ON j.id = b.job_id
		    WHERE b.bidder_id = $1
		   UNION ALL
		   SELECT (b.updated_at AT TIME ZONE 'Asia/Jakarta')::date,
		          j.type, 0,
		          CASE WHEN b.status = 'accepted' THEN 1 ELSE 0 END,
		          CASE WHEN b.status = 'rejected' THEN 1 ELSE 0 END
		     FROM job_bids b JOIN marketplace_jobs j ON j.id = b.job_id
		    WHERE b.bidder_id = $1 AND b.status IN ('accepted', 'rejected')
		 )
		 SELECT to_char(day, 'YYYY-MM-DD'), type,
		        SUM(sent), SUM(accepted), SUM(rejected)
		   FROM events
		  WHERE day >= (now() AT TIME ZONE 'Asia/Jakarta')::date - 29
		  GROUP BY day, type ORDER BY day ASC, type ASC`, userID)
	if err != nil {
		return jobs, err
	}
	for rows.Next() {
		var pt dashboardJobPoint
		var jobType string
		if err := rows.Scan(&pt.Date, &jobType, &pt.Sent, &pt.Accepted, &pt.Rejected); err != nil {
			rows.Close()
			return jobs, err
		}
		pt.Role = jobRole(jobType)
		jobs.Series = append(jobs.Series, pt)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return jobs, err
	}
	rows, err = s.pool.Query(ctx,
		`WITH bid_agg AS (
		   SELECT j.novel_id, j.type, COUNT(*) AS offers,
		          COUNT(*) FILTER (WHERE b.status = 'pending' AND j.status = 'open') AS pending,
		          COUNT(*) FILTER (WHERE b.status = 'accepted') AS accepted,
		          COUNT(*) FILTER (WHERE b.status = 'rejected') AS rejected,
		          COUNT(*) FILTER (WHERE b.status = 'withdrawn') AS withdrawn,
		          MAX(b.created_at) AS last_offer_at
		     FROM job_bids b JOIN marketplace_jobs j ON j.id = b.job_id
		    WHERE b.bidder_id = $1
		    GROUP BY j.novel_id, j.type
		 ), contract_agg AS (
		   SELECT novel_id, type,
		          COUNT(*) FILTER (WHERE status IN ('active', 'disputed', 'payment_failed')) AS active,
		          COUNT(*) FILTER (WHERE status = 'completed') AS completed
		     FROM contracts WHERE worker_id = $1
		    GROUP BY novel_id, type
		 ), keys AS (
		   SELECT novel_id, type FROM bid_agg
		   UNION
		   SELECT novel_id, type FROM contract_agg
		 )
		 SELECT n.id::text, n.slug, n.title, n.language, k.type,
		        COALESCE(ba.offers, 0), COALESCE(ba.pending, 0),
		        COALESCE(ba.accepted, 0), COALESCE(ba.rejected, 0),
		        COALESCE(ba.withdrawn, 0),
		        COALESCE(ca.active, 0), COALESCE(ca.completed, 0),
		        ba.last_offer_at
		   FROM keys k
		   JOIN novels n ON n.id = k.novel_id
		   LEFT JOIN bid_agg ba ON ba.novel_id = k.novel_id AND ba.type = k.type
		   LEFT JOIN contract_agg ca ON ca.novel_id = k.novel_id AND ca.type = k.type
		  ORDER BY ba.last_offer_at DESC NULLS LAST, n.title ASC
		  LIMIT 100`, userID)
	if err != nil {
		return jobs, err
	}
	defer rows.Close()
	for rows.Next() {
		var work dashboardJobWork
		var jobType string
		if err := rows.Scan(&work.Novel.ID, &work.Novel.Slug, &work.Novel.Title,
			&work.Novel.Language, &jobType, &work.Offers, &work.Pending,
			&work.Accepted, &work.Rejected, &work.Withdrawn,
			&work.ContractsActive, &work.ContractsCompleted,
			&work.LastOfferAt); err != nil {
			return jobs, err
		}
		work.Role = jobRole(jobType)
		jobs.ByWork = append(jobs.ByWork, work)
	}
	return jobs, rows.Err()
}

func scanDashboardStats(row pgx.Row) (dashboardStats, error) {
	var st dashboardStats
	err := row.Scan(&st.Proposed, &st.Accepted, &st.Rejected, &st.Pending, &st.Orphaned)
	return st, err
}

const dashboardStatsSelect = `SELECT COUNT(*),
	COUNT(*) FILTER (WHERE status = 'accepted'),
	COUNT(*) FILTER (WHERE status = 'rejected'),
	COUNT(*) FILTER (WHERE status = 'pending'),
	COUNT(*) FILTER (WHERE status = 'orphaned')
  FROM chapter_suggestions WHERE author_id = $1 AND kind = 'suggestion'`

// editorDashboard: GET /author/editor-dashboard — the caller's
// contracted books as editor and/or translator (role per book; a
// translator's book is the translated novel, with source_novel
// alongside), each with chapters + pending suggestion counts, the
// caller's proposal stats on that book, contract terms, and ledger
// earnings attributed to the contract. Cancelled contracts are
// excluded; global stats/earnings cover all of the caller's work.
//
// Earnings attribution: escrow_release/retainer credits carry
// ref_type='contract'; revenue_share credits carry ref_type='chapter'
// and are attributed to the book whose novel that chapter belongs
// to. Global earnings are the plain positive ledger sum of those
// three kinds (free coins and refunds are not earnings).
func (s *server) editorDashboard(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	ctx := r.Context()
	rows, err := s.pool.Query(ctx,
		`SELECT c.id::text, c.type, c.status,
		        c.writer_id::text, w.display_name,
		        CASE WHEN c.type = 'translation' AND tn.id IS NOT NULL
		             THEN tn.id::text ELSE n.id::text END,
		        CASE WHEN c.type = 'translation' AND tn.id IS NOT NULL
		             THEN tn.slug ELSE n.slug END,
		        CASE WHEN c.type = 'translation' AND tn.id IS NOT NULL
		             THEN tn.title ELSE n.title END,
		        CASE WHEN c.type = 'translation' AND tn.id IS NOT NULL
		             THEN tn.language ELSE n.language END,
		        CASE WHEN c.type = 'translation' AND tn.id IS NOT NULL
		             THEN n.id::text END,
		        CASE WHEN c.type = 'translation' AND tn.id IS NOT NULL
		             THEN n.slug END,
		        CASE WHEN c.type = 'translation' AND tn.id IS NOT NULL
		             THEN n.title END,
		        CASE WHEN c.type = 'translation' AND tn.id IS NOT NULL
		             THEN n.language END,
		        c.scheme, c.price_per_1000_words, c.revenue_share_percent,
		        c.platform_fee_percent,
		        c.retainer_coins_per_month, c.chapters_count,
		        c.source_language, c.target_language,
		        c.escrow_total, c.escrow_released, c.escrow_refunded,
		        c.started_at, c.ended_at, c.deadline_at, c.revisions_included
		   FROM contracts c
		   JOIN users w ON w.id = c.writer_id
		   JOIN novels n ON n.id = c.novel_id
		   LEFT JOIN novels tn ON tn.id = c.translated_novel_id
		  WHERE c.worker_id = $1
		    AND c.status IN ('active', 'payment_failed', 'disputed', 'completed')
		  ORDER BY c.created_at DESC LIMIT 50`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	books := []dashboardBook{}
	for rows.Next() {
		var b dashboardBook
		var srcID, srcSlug, srcTitle, srcLang *string
		if err := rows.Scan(&b.ContractID, &b.ContractType, &b.Status,
			&b.Writer.ID, &b.Writer.DisplayName,
			&b.Novel.ID, &b.Novel.Slug, &b.Novel.Title, &b.Novel.Language,
			&srcID, &srcSlug, &srcTitle, &srcLang,
			&b.Terms.Scheme, &b.Terms.PricePer1000Words,
			&b.Terms.RevenueSharePercent, &b.Terms.PlatformFeePercent,
			&b.Terms.RetainerCoinsPerMonth,
			&b.Terms.ChaptersCount, &b.Terms.SourceLanguage,
			&b.Terms.TargetLanguage, &b.Terms.Escrow.Total,
			&b.Terms.Escrow.Released, &b.Terms.Escrow.Refunded,
			&b.Terms.StartedAt, &b.Terms.EndedAt,
			&b.DeadlineAt, &b.RevisionsIncluded); err != nil {
			rows.Close()
			s.serverError(w, err)
			return
		}
		if b.ContractType == "translation" {
			b.Role = "translator"
		} else {
			b.Role = "editor"
		}
		if srcID != nil {
			b.SourceNovel = &novelRef{
				ID: *srcID, Slug: *srcSlug, Title: *srcTitle, Language: *srcLang,
			}
		}
		b.Terms.Escrow.Held = b.Terms.Escrow.Total -
			b.Terms.Escrow.Released - b.Terms.Escrow.Refunded
		// The contract's snapshotted fee is the truth for this
		// book (0 is a valid snapshot); the platform default only
		// backfills an out-of-range legacy value.
		if b.Terms.PlatformFeePercent < 0 || b.Terms.PlatformFeePercent > 100 {
			b.Terms.PlatformFeePercent = coins.DefaultPlatformFeePercent
		}
		b.Chapters = []dashboardChapter{}
		books = append(books, b)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}

	for i := range books {
		b := &books[i]
		chapterRows, err := s.pool.Query(ctx,
			`SELECT c.id::text, c.number, c.title, c.is_published,
			        c.is_locked, c.word_count, c.updated_at,
			        (SELECT COUNT(*) FROM chapter_suggestions cs
			          WHERE cs.chapter_id = c.id AND cs.status = 'pending'),
			        (SELECT COUNT(*) FROM chapter_suggestions cs
			          WHERE cs.chapter_id = c.id AND cs.status = 'pending'
			            AND cs.author_id = $2)
			   FROM chapters c WHERE c.novel_id = $1
			  ORDER BY c.sort_order ASC, c.number ASC`,
			b.Novel.ID, u.ID)
		if err != nil {
			s.serverError(w, err)
			return
		}
		for chapterRows.Next() {
			var ch dashboardChapter
			if err := chapterRows.Scan(&ch.ID, &ch.Number, &ch.Title,
				&ch.IsPublished, &ch.IsLocked, &ch.WordCount, &ch.UpdatedAt,
				&ch.PendingSuggestions, &ch.MyPendingSuggestions); err != nil {
				chapterRows.Close()
				s.serverError(w, err)
				return
			}
			b.PendingSuggestions += ch.PendingSuggestions
			b.Chapters = append(b.Chapters, ch)
		}
		chapterRows.Close()
		if err := chapterRows.Err(); err != nil {
			s.serverError(w, err)
			return
		}
		// Contract-scoped queue chapters (see ContractChapters).
		b.ContractChapters = []dashboardChapter{}
		{
			queueNovelID := b.Novel.ID
			publishedOnly := ""
			if b.Role == "translator" && b.SourceNovel != nil {
				queueNovelID = b.SourceNovel.ID
				publishedOnly = " AND c.is_published AND (c.scheduled_at IS NULL OR c.scheduled_at <= now())"
			}
			limit := b.Terms.ChaptersCount
			if limit < 0 {
				limit = 0
			}
			queueRows, err := s.pool.Query(ctx,
				`SELECT c.id::text, c.number, c.title, c.is_published,
				        c.is_locked, c.word_count, c.updated_at,
				        (SELECT COUNT(*) FROM chapter_suggestions cs
				          WHERE cs.chapter_id = c.id AND cs.status = 'pending'),
				        (SELECT COUNT(*) FROM chapter_suggestions cs
				          WHERE cs.chapter_id = c.id AND cs.status = 'pending'
				            AND cs.author_id = $2)
				   FROM chapters c WHERE c.novel_id = $1`+publishedOnly+`
				  ORDER BY c.number ASC LIMIT $3`,
				queueNovelID, u.ID, limit)
			if err != nil {
				s.serverError(w, err)
				return
			}
			for queueRows.Next() {
				var ch dashboardChapter
				if err := queueRows.Scan(&ch.ID, &ch.Number, &ch.Title,
					&ch.IsPublished, &ch.IsLocked, &ch.WordCount, &ch.UpdatedAt,
					&ch.PendingSuggestions, &ch.MyPendingSuggestions); err != nil {
					queueRows.Close()
					s.serverError(w, err)
					return
				}
				b.ContractChapters = append(b.ContractChapters, ch)
			}
			queueRows.Close()
			if err := queueRows.Err(); err != nil {
				s.serverError(w, err)
				return
			}
		}
		b.EditorReviews = []editorChapterReview{}
		if b.Role == "editor" {
			reviews, err := s.listEditorReviews(r, b.ContractID)
			if err != nil {
				s.serverError(w, err)
				return
			}
			b.EditorReviews = reviews
			for _, rev := range reviews {
				if rev.Status == "revision" {
					b.RevisionsUsed++
				}
			}
		}
		b.Milestones = []milestone{}
		milestoneRows, err := s.pool.Query(ctx,
			`SELECT id::text, chapter_number, word_count, amount_coins, status,
			        delivered_at, accepted_at, reject_reason, reject_category,
			        rejected_at
			   FROM contract_milestones WHERE contract_id = $1
			  ORDER BY chapter_number ASC`, b.ContractID)
		if err != nil {
			s.serverError(w, err)
			return
		}
		for milestoneRows.Next() {
			var m milestone
			if err := milestoneRows.Scan(&m.ID, &m.ChapterNumber, &m.WordCount,
				&m.AmountCoins, &m.Status, &m.DeliveredAt, &m.AcceptedAt,
				&m.RejectReason, &m.RejectCategory, &m.RejectedAt); err != nil {
				milestoneRows.Close()
				s.serverError(w, err)
				return
			}
			if m.Status == "rejected" {
				b.RevisionsUsed++
			}
			b.Milestones = append(b.Milestones, m)
		}
		milestoneRows.Close()
		if err := milestoneRows.Err(); err != nil {
			s.serverError(w, err)
			return
		}
		b.Stats, err = scanDashboardStats(s.pool.QueryRow(ctx,
			dashboardStatsSelect+` AND novel_id = $2`, u.ID, b.Novel.ID))
		if err != nil {
			s.serverError(w, err)
			return
		}
		if err := s.pool.QueryRow(ctx,
			`SELECT COALESCE(SUM(amount), 0) FROM coin_ledger l
			  WHERE l.user_id = $1 AND l.amount > 0
			    AND ((l.ref_type = 'contract' AND l.ref_id = $2
			          AND l.kind IN ('escrow_release', 'retainer'))
			      OR (l.kind = 'revenue_share' AND l.ref_type = 'chapter'
			          AND EXISTS (SELECT 1 FROM chapters ch
			                       WHERE ch.id::text = l.ref_id
			                         AND ch.novel_id = $3)))`,
			u.ID, b.ContractID, b.Novel.ID).Scan(&b.EarningsCoins); err != nil {
			s.serverError(w, err)
			return
		}
	}

	stats, err := scanDashboardStats(s.pool.QueryRow(ctx, dashboardStatsSelect, u.ID))
	if err != nil {
		s.serverError(w, err)
		return
	}
	byKind := map[string]int64{"escrow_release": 0, "revenue_share": 0, "retainer": 0}
	var totalEarned int64
	earnRows, err := s.pool.Query(ctx,
		`SELECT kind, COALESCE(SUM(amount), 0) FROM coin_ledger
		  WHERE user_id = $1 AND amount > 0
		    AND kind IN ('escrow_release', 'revenue_share', 'retainer')
		  GROUP BY kind`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer earnRows.Close()
	for earnRows.Next() {
		var kind string
		var sum int64
		if err := earnRows.Scan(&kind, &sum); err != nil {
			s.serverError(w, err)
			return
		}
		byKind[kind] = sum
		totalEarned += sum
	}
	if err := earnRows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	jobs, err := s.loadDashboardJobs(ctx, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"dashboard": map[string]any{
		"books": books,
		"stats": stats,
		"jobs":  jobs,
		"earnings": map[string]any{
			"total_earned": totalEarned, "by_kind": byKind,
		},
	}})
}
