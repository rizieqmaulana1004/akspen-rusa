package app

// Chapter + paragraph comments (Maulana, 2026-12-13).
//
// A comment is either chapter-level (paragraph_index NULL) or anchored
// to one rendered paragraph (paragraph_index = 0-based index into
// chunkBody's split of the chapter body — the exact order the reader
// renders, so frontend and backend always agree on which paragraph a
// comment belongs to).
//
// Access rule mirrors getChapterContent: comments are only visible /
// postable by users who may read the chapter (free chapter, unlocked,
// the novel's author, or staff). A locked chapter returns 403 with no
// comment data, so comments can never leak locked content.

import (
	"encoding/base64"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

type commentJSON struct {
	ID             string    `json:"id"`
	ChapterID      string    `json:"chapter_id"`
	ParentID       *string   `json:"parent_id"`
	ParagraphIndex *int      `json:"paragraph_index"`
	Body           string    `json:"body"`
	Author         userRef   `json:"author"`
	CreatedAt      time.Time `json:"created_at"`
	UpdatedAt      time.Time `json:"updated_at"`
}

type userRef struct {
	ID           string              `json:"id"`
	DisplayName  string              `json:"display_name"`
	Achievements *achievementSummary `json:"achievements,omitempty"`
}

const commentCols = `c.id::text, c.chapter_id::text, c.parent_id::text, c.paragraph_index,
	c.body, c.user_id::text, u.display_name, c.created_at, c.updated_at`

func scanComment(row pgx.Row) (commentJSON, error) {
	var c commentJSON
	var para *int
	var parent *string
	err := row.Scan(&c.ID, &c.ChapterID, &parent, &para, &c.Body,
		&c.Author.ID, &c.Author.DisplayName, &c.CreatedAt, &c.UpdatedAt)
	c.ParagraphIndex = para
	c.ParentID = parent
	return c, err
}

// chapterForComments resolves a chapter id and enforces read access.
// It returns the chapter body (for paragraph-count validation) and
// false after writing the error response when access is denied:
// 404 unknown/unpublished chapter, 403 locked and not entitled.
func (s *server) chapterForComments(w http.ResponseWriter, r *http.Request, u user) (chapterID, body, authorID string, ok bool) {
	chapterID = chi.URLParam(r, "id")
	var isLocked, entitled, isAdult bool
	var unlockCost int
	err := s.pool.QueryRow(r.Context(),
		`SELECT c.body, c.is_locked, c.unlock_cost_coins, n.author_id::text,
		        EXISTS (SELECT 1 FROM chapter_unlocks cu
		                 WHERE cu.user_id = $2 AND cu.chapter_id = c.id),
		        `+adultNovelPredicate+`
		   FROM chapters c
		   JOIN novels n ON n.id = c.novel_id
		   LEFT JOIN novels fo ON fo.id = n.fanfic_of_novel_id
		  WHERE c.id = $1 AND c.is_published
		    AND n.deleted_at IS NULL AND c.deleted_at IS NULL
		    AND (n.takedown_at IS NULL OR n.author_id = $2
		         OR EXISTS (SELECT 1 FROM users su WHERE su.id = $2
		                      AND su.role IN ('admin', 'super_admin')))
		    AND (c.moderation_hidden_at IS NULL OR n.author_id = $2
		         OR EXISTS (SELECT 1 FROM users su WHERE su.id = $2
		                      AND su.role IN ('admin', 'super_admin')))
		    AND (c.scheduled_at IS NULL OR c.scheduled_at <= now()
		         OR n.author_id = $2
		         OR EXISTS (SELECT 1 FROM users su WHERE su.id = $2
		                      AND su.role IN ('admin', 'super_admin')))
		    AND ((n.is_public AND (n.fanfic_of_novel_id IS NULL OR n.fanfic_status = 'accepted'))
		         OR n.author_id = $2 OR fo.author_id = $2
		         OR EXISTS (SELECT 1 FROM users su WHERE su.id = $2
		                      AND su.role IN ('admin', 'super_admin')))`,
		chapterID, u.ID).Scan(&body, &isLocked, &unlockCost, &authorID, &entitled, &isAdult)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return "", "", "", false
	}
	if err != nil {
		// Malformed UUID etc.: treat as not found, leak nothing.
		writeError(w, http.StatusNotFound, "chapter_not_found")
		return "", "", "", false
	}
	if adultBlockedFor(isAdult, u.ShowAdultContent, authorID == u.ID, isAdmin(u)) {
		writeError(w, http.StatusForbidden, "adult_content_hidden")
		return "", "", "", false
	}
	if (isLocked || unlockCost > 0) && !entitled && authorID != u.ID && !isAdmin(u) {
		writeError(w, http.StatusForbidden, "chapter_locked")
		return "", "", "", false
	}
	return chapterID, body, authorID, true
}

// commentPage is one page of comments plus pagination metadata.
type commentPage struct {
	comments   []commentJSON
	total      int64
	limit      int
	offset     int
	nextCursor *string
}

// parseCommentPagination reads ?limit=&offset=&cursor=. Cursor and
// offset are mutually exclusive. Defaults: limit 100 (max 200).
func parseCommentPagination(w http.ResponseWriter, r *http.Request) (limit, offset int, cursorAt *time.Time, cursorID string, ok bool) {
	q := r.URL.Query()
	limit = 100
	if v := q.Get("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > 200 {
			writeError(w, http.StatusBadRequest, "invalid_query")
			return 0, 0, nil, "", false
		}
		limit = n
	}
	if v := q.Get("offset"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 0 || n > 100000 {
			writeError(w, http.StatusBadRequest, "invalid_query")
			return 0, 0, nil, "", false
		}
		offset = n
	}
	if v := q.Get("cursor"); v != "" {
		if q.Get("offset") != "" {
			writeError(w, http.StatusBadRequest, "invalid_query")
			return 0, 0, nil, "", false
		}
		raw, err := base64.RawURLEncoding.DecodeString(v)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid_query")
			return 0, 0, nil, "", false
		}
		ts, id, found := strings.Cut(string(raw), "|")
		at, err := time.Parse(time.RFC3339Nano, ts)
		if !found || err != nil || !uuidRe.MatchString(id) {
			writeError(w, http.StatusBadRequest, "invalid_query")
			return 0, 0, nil, "", false
		}
		cursorAt, cursorID = &at, id
	}
	return limit, offset, cursorAt, cursorID, true
}

func encodeCommentCursor(c commentJSON) string {
	raw := c.CreatedAt.UTC().Format(time.RFC3339Nano) + "|" + c.ID
	return base64.RawURLEncoding.EncodeToString([]byte(raw))
}

// queryCommentsPage fetches one page (limit+1 probe for next_cursor)
// plus the total count for the same filter.
func (s *server) queryCommentsPage(r *http.Request, chapterID string, para *int,
	limit, offset int, cursorAt *time.Time, cursorID string) (commentPage, error) {
	page := commentPage{comments: []commentJSON{}, limit: limit, offset: offset}
	if err := s.pool.QueryRow(r.Context(),
		`SELECT COUNT(*) FROM comments
		  WHERE chapter_id = $1 AND hidden_at IS NULL
		    AND paragraph_index IS NOT DISTINCT FROM $2`,
		chapterID, para).Scan(&page.total); err != nil {
		return page, err
	}
	var cursorIDArg any
	if cursorAt != nil {
		cursorIDArg = cursorID
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+commentCols+`
		   FROM comments c
		   JOIN users u ON u.id = c.user_id
		  WHERE c.chapter_id = $1 AND c.hidden_at IS NULL
		    AND c.paragraph_index IS NOT DISTINCT FROM $2
		    AND ($3::timestamptz IS NULL
		         OR (c.created_at, c.id) > ($3::timestamptz, $4::uuid))
		  ORDER BY c.created_at ASC, c.id ASC
		  LIMIT $5 OFFSET $6`,
		chapterID, para, cursorAt, cursorIDArg, limit+1, offset)
	if err != nil {
		return page, err
	}
	defer rows.Close()
	for rows.Next() {
		c, err := scanComment(rows)
		if err != nil {
			return page, err
		}
		page.comments = append(page.comments, c)
	}
	if err := rows.Err(); err != nil {
		return page, err
	}
	{
		ids := []string{}
		for _, c := range page.comments {
			ids = append(ids, c.Author.ID)
		}
		sums := s.achievementSummariesFor(r.Context(), ids)
		for i := range page.comments {
			if sum, ok := sums[page.comments[i].Author.ID]; ok {
				page.comments[i].Author.Achievements = &sum
			}
		}
	}
	if len(page.comments) > limit {
		page.comments = page.comments[:limit]
		cursor := encodeCommentCursor(page.comments[limit-1])
		page.nextCursor = &cursor
	}
	return page, nil
}

func (p commentPage) fields() map[string]any {
	return map[string]any{
		"comments": p.comments, "total": p.total,
		"limit": p.limit, "offset": p.offset,
		"next_cursor": p.nextCursor,
	}
}

// listComments: GET /chapters/{id}/comments
//   - no query: chapter-level comments + paragraph_counts map
//     ({"0": 3, "5": 1}) so the reader can badge paragraph icons.
//   - ?paragraph=N: comments anchored to paragraph N.
//   - ?limit=&offset= or ?limit=&cursor= paginate either listing;
//     responses carry total/limit/offset/next_cursor.
func (s *server) listComments(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	chapterID, _, _, ok := s.chapterForComments(w, r, u)
	if !ok {
		return
	}
	limit, offset, cursorAt, cursorID, ok := parseCommentPagination(w, r)
	if !ok {
		return
	}

	paraParam := r.URL.Query().Get("paragraph")
	if paraParam != "" {
		para, err := strconv.Atoi(paraParam)
		if err != nil || para < 0 {
			writeError(w, http.StatusBadRequest, "invalid_paragraph")
			return
		}
		page, err := s.queryCommentsPage(r, chapterID, &para,
			limit, offset, cursorAt, cursorID)
		if err != nil {
			s.serverError(w, err)
			return
		}
		resp := page.fields()
		resp["paragraph_index"] = para
		writeJSON(w, http.StatusOK, resp)
		return
	}

	page, err := s.queryCommentsPage(r, chapterID, nil,
		limit, offset, cursorAt, cursorID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	counts := map[string]int{}
	rows, err := s.pool.Query(r.Context(),
		`SELECT paragraph_index, count(*) FROM comments
		  WHERE chapter_id = $1 AND hidden_at IS NULL
		    AND paragraph_index IS NOT NULL
		  GROUP BY paragraph_index`, chapterID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	for rows.Next() {
		var idx, n int
		if err := rows.Scan(&idx, &n); err != nil {
			s.serverError(w, err)
			return
		}
		counts[strconv.Itoa(idx)] = n
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	resp := page.fields()
	resp["paragraph_counts"] = counts
	writeJSON(w, http.StatusOK, resp)
}

type createCommentBody struct {
	Body           string `json:"body"`
	ParagraphIndex *int   `json:"paragraph_index"`
	ParentID       string `json:"parent_id"`
}

// createComment: POST /chapters/{id}/comments (auth).
func (s *server) createComment(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	chapterID, chapterBody, _, ok := s.chapterForComments(w, r, u)
	if !ok {
		return
	}
	var body createCommentBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	body.Body = strings.TrimSpace(body.Body)
	if n := utf8.RuneCountInString(body.Body); n < 1 || n > 1000 {
		writeError(w, http.StatusBadRequest, "invalid_comment")
		return
	}
	if body.ParagraphIndex != nil {
		if *body.ParagraphIndex < 0 ||
			*body.ParagraphIndex >= len(chunkBody(chapterBody)) {
			writeError(w, http.StatusBadRequest, "invalid_paragraph")
			return
		}
	}
	// Reply: parent must be a visible comment on this chapter; the
	// reply inherits its paragraph anchor and threads under it.
	var parentID any
	parentAuthorID := ""
	if body.ParentID != "" {
		if !uuidRe.MatchString(body.ParentID) {
			writeError(w, http.StatusNotFound, "comment_not_found")
			return
		}
		var parentPara *int
		err := s.pool.QueryRow(r.Context(),
			`SELECT user_id::text, paragraph_index FROM comments
			  WHERE id = $1 AND chapter_id = $2 AND hidden_at IS NULL`,
			body.ParentID, chapterID).Scan(&parentAuthorID, &parentPara)
		if err != nil {
			writeError(w, http.StatusNotFound, "comment_not_found")
			return
		}
		parentID = body.ParentID
		body.ParagraphIndex = parentPara
	}
	row := s.pool.QueryRow(r.Context(),
		`INSERT INTO comments (chapter_id, user_id, paragraph_index, body, parent_id)
		 VALUES ($1, $2, $3, $4, $5)
		 RETURNING id::text, chapter_id::text, parent_id::text, paragraph_index, body,
		           user_id::text, $6, created_at, updated_at`,
		chapterID, u.ID, body.ParagraphIndex, body.Body, parentID, u.DisplayName)
	c, err := scanComment(row)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if parentAuthorID != "" && parentAuthorID != u.ID {
		s.notifyCommentReply(r.Context(), c.ID, parentAuthorID, u)
	} else {
		s.notifyNovelAuthor(r.Context(), chapterID, u.ID, u.DisplayName, "comment_new")
	}
	writeJSON(w, http.StatusCreated, map[string]any{"comment": c})
}

// deleteComment: DELETE /chapters/{id}/comments/{commentId}
// The comment's author, the NOVEL's author (moderating their own
// book's comments), or staff may delete.
func (s *server) deleteComment(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	chapterID, _, novelAuthorID, ok := s.chapterForComments(w, r, u)
	if !ok {
		return
	}
	commentID := chi.URLParam(r, "commentId")
	var ownerID string
	err := s.pool.QueryRow(r.Context(),
		`SELECT user_id::text FROM comments
		  WHERE id = $1 AND chapter_id = $2 AND hidden_at IS NULL`,
		commentID, chapterID).Scan(&ownerID)
	if err != nil {
		writeError(w, http.StatusNotFound, "comment_not_found")
		return
	}
	if ownerID != u.ID && novelAuthorID != u.ID && !isAdmin(u) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if _, err := s.pool.Exec(r.Context(),
		`DELETE FROM comments WHERE id = $1`, commentID); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}
