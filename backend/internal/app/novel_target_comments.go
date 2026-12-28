package app

// Editor comments per novel target (Rizieq, 2026-12-21; migrations
// 000083 + 000086): a contracted editor can comment on the cover,
// synopsis, title, tags, conflict structure, outline, notes,
// characters/terms, and the novel
// detail itself — not only on chapters — without editing anything
// directly. Clicking a target (or an outline/structure node) opens
// the comment modal; the clicked node/tag context is stored
// server-side so the author knows exactly what was commented on. The
// novel author replies in the same thread (the editor can answer
// back). Replies are rows with parent_id set, inheriting the
// parent's novel + target server-side.
//
// Authz: list/create = the novel author or a worker holding an
// ACTIVE editor contract on the novel (contracts.novel_id, status
// exactly 'active', like editChapter). Reply = novel author, the
// comment's author, or an active editor contracted on the novel.
// Staff get no special pass. Everyone else is 403; unknown novel or
// comment is 404. There is no edit/delete surface: comments are a
// discussion record, the author acts on them by editing the target.

import (
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

var novelCommentTargets = map[string]bool{
	"cover": true, "synopsis": true, "title": true, "tag": true,
	"structure": true, "outline": true, "detail": true,
	"notes": true, "character": true,
}

type novelTargetCommentReply struct {
	ID            string    `json:"id"`
	AuthorID      string    `json:"author_id"`
	Author        partyRef  `json:"author"`
	IsNovelAuthor bool      `json:"is_novel_author"`
	Body          string    `json:"body"`
	CreatedAt     time.Time `json:"created_at"`
}

type novelTargetComment struct {
	ID            string                    `json:"id"`
	NovelID       string                    `json:"novel_id"`
	Target        string                    `json:"target"`
	ContextKey    string                    `json:"context_key,omitempty"`
	ContextLabel  string                    `json:"context_label,omitempty"`
	AuthorID      string                    `json:"author_id"`
	Author        partyRef                  `json:"author"`
	IsNovelAuthor bool                      `json:"is_novel_author"`
	Body          string                    `json:"body"`
	CreatedAt     time.Time                 `json:"created_at"`
	Replies       []novelTargetCommentReply `json:"replies"`
}

// targetCommentAccess resolves slug + caller access for target
// comments. Writes the error and returns ok=false when denied.
func (s *server) targetCommentAccess(w http.ResponseWriter, r *http.Request, u user, slug string) (novelID, novelAuthorID, novelTitle string, isAuthor bool, ok bool) {
	err := s.pool.QueryRow(r.Context(),
		`SELECT id::text, author_id::text, title FROM novels
		  WHERE slug = $1 AND deleted_at IS NULL`, slug).
		Scan(&novelID, &novelAuthorID, &novelTitle)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "novel_not_found")
		return "", "", "", false, false
	}
	if err != nil {
		s.serverError(w, err)
		return "", "", "", false, false
	}
	if novelAuthorID == u.ID {
		return novelID, novelAuthorID, novelTitle, true, true
	}
	var contracted bool
	err = s.pool.QueryRow(r.Context(),
		`SELECT EXISTS (SELECT 1 FROM contracts
		                 WHERE novel_id = $1 AND worker_id = $2
		                   AND type = 'editor' AND status = 'active')`,
		novelID, u.ID).Scan(&contracted)
	if err != nil {
		s.serverError(w, err)
		return "", "", "", false, false
	}
	if !contracted {
		writeError(w, http.StatusForbidden, "forbidden")
		return "", "", "", false, false
	}
	return novelID, novelAuthorID, novelTitle, false, true
}

const targetCommentCols = `tc.id::text, tc.novel_id::text, tc.target,
	COALESCE(tc.context_key, ''), COALESCE(tc.context_label, ''),
	tc.author_id::text, pu.display_name, tc.author_id = n.author_id,
	tc.body, tc.created_at`

func scanTargetComment(row pgx.Row) (novelTargetComment, error) {
	var c novelTargetComment
	err := row.Scan(&c.ID, &c.NovelID, &c.Target,
		&c.ContextKey, &c.ContextLabel, &c.AuthorID,
		&c.Author.DisplayName, &c.IsNovelAuthor, &c.Body, &c.CreatedAt)
	c.Author.ID = c.AuthorID
	c.Replies = []novelTargetCommentReply{}
	return c, err
}

// listTargetComments: GET /author/novels/{slug}/target-comments
// Optional ?target=cover|synopsis|title|tag|structure|outline|detail|notes|character;
// replies embedded, oldest first.
func (s *server) listTargetComments(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	target := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("target")))
	if target != "" && !novelCommentTargets[target] {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	novelID, _, _, _, ok := s.targetCommentAccess(w, r, u, chi.URLParam(r, "slug"))
	if !ok {
		return
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT `+targetCommentCols+`
		   FROM novel_target_comments tc
		   JOIN users pu ON pu.id = tc.author_id
		   JOIN novels n ON n.id = tc.novel_id
		  WHERE tc.novel_id = $1 AND tc.parent_id IS NULL
		    AND ($2 = '' OR tc.target = $2)
		  ORDER BY tc.seq ASC LIMIT 500`,
		novelID, target)
	if err != nil {
		s.serverError(w, err)
		return
	}
	comments := []novelTargetComment{}
	for rows.Next() {
		c, err := scanTargetComment(rows)
		if err != nil {
			rows.Close()
			s.serverError(w, err)
			return
		}
		comments = append(comments, c)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	if len(comments) > 0 {
		ids := make([]string, len(comments))
		index := make(map[string]int, len(comments))
		for i, c := range comments {
			ids[i] = c.ID
			index[c.ID] = i
		}
		replyRows, err := s.pool.Query(r.Context(),
			`SELECT tc.id::text, tc.parent_id::text, tc.author_id::text,
			        pu.display_name, tc.author_id = n.author_id,
			        tc.body, tc.created_at
			   FROM novel_target_comments tc
			   JOIN users pu ON pu.id = tc.author_id
			   JOIN novels n ON n.id = tc.novel_id
			  WHERE tc.parent_id = ANY($1::uuid[])
			  ORDER BY tc.seq ASC`, ids)
		if err != nil {
			s.serverError(w, err)
			return
		}
		defer replyRows.Close()
		for replyRows.Next() {
			var rep novelTargetCommentReply
			var parentID string
			if err := replyRows.Scan(&rep.ID, &parentID, &rep.AuthorID,
				&rep.Author.DisplayName, &rep.IsNovelAuthor,
				&rep.Body, &rep.CreatedAt); err != nil {
				s.serverError(w, err)
				return
			}
			rep.Author.ID = rep.AuthorID
			if i, ok := index[parentID]; ok {
				comments[i].Replies = append(comments[i].Replies, rep)
			}
		}
		if err := replyRows.Err(); err != nil {
			s.serverError(w, err)
			return
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"comments": comments})
}

type createTargetCommentBody struct {
	Target string `json:"target"`
	Body   string `json:"body"`
	// Clicked node/tag context (000086): key identifies the node
	// (structure node id, outline section, tag slug), label is the
	// human-readable name shown to the author. Both optional;
	// detail targets (title/cover/synopsis/detail) send neither.
	ContextKey   string `json:"context_key"`
	ContextLabel string `json:"context_label"`
}

// createTargetComment: POST /author/novels/{slug}/target-comments
func (s *server) createTargetComment(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body createTargetCommentBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	body.Target = strings.ToLower(strings.TrimSpace(body.Target))
	body.Body = strings.TrimSpace(body.Body)
	body.ContextKey = strings.TrimSpace(body.ContextKey)
	body.ContextLabel = strings.TrimSpace(body.ContextLabel)
	if !novelCommentTargets[body.Target] ||
		utf8.RuneCountInString(body.Body) < 1 ||
		utf8.RuneCountInString(body.Body) > 2000 ||
		utf8.RuneCountInString(body.ContextKey) > 120 ||
		utf8.RuneCountInString(body.ContextLabel) > 200 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	slug := chi.URLParam(r, "slug")
	novelID, novelAuthorID, novelTitle, isAuthor, ok :=
		s.targetCommentAccess(w, r, u, slug)
	if !ok {
		return
	}
	var contextKey, contextLabel *string
	if body.ContextKey != "" {
		contextKey = &body.ContextKey
	}
	if body.ContextLabel != "" {
		contextLabel = &body.ContextLabel
	}
	c, err := scanTargetComment(s.pool.QueryRow(r.Context(),
		`WITH tc AS (
		   INSERT INTO novel_target_comments
		     (novel_id, target, context_key, context_label, author_id, body)
		   VALUES ($1, $2, $3, $4, $5, $6)
		   RETURNING *)
		 SELECT `+targetCommentCols+`
		   FROM tc
		   JOIN users pu ON pu.id = tc.author_id
		   JOIN novels n ON n.id = tc.novel_id`,
		novelID, body.Target, contextKey, contextLabel, u.ID, body.Body))
	if err != nil {
		s.serverError(w, err)
		return
	}
	if !isAuthor {
		s.notify(r.Context(), novelAuthorID, u.ID, "target_comment_new",
			"suggestions", "/studio/novels/"+slug+"#komentar-editor",
			map[string]any{
				"actor_name": u.DisplayName, "novel_title": novelTitle,
				"novel_id": novelID, "novel_slug": slug,
				"target": body.Target,
			})
	}
	writeJSON(w, http.StatusCreated, map[string]any{"comment": c})
}

type replyTargetCommentBody struct {
	Body string `json:"body"`
}

// replyTargetComment: POST /author/target-comments/{id}/reply —
// novel author, comment author, or active editor on the novel.
func (s *server) replyTargetComment(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body replyTargetCommentBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	text := strings.TrimSpace(body.Body)
	if n := utf8.RuneCountInString(text); n < 1 || n > 2000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "comment_not_found")
		return
	}
	var novelID, novelAuthorID, novelTitle, novelSlug, target, commentAuthorID string
	var contextKey, contextLabel *string
	err := s.pool.QueryRow(r.Context(),
		`SELECT tc.novel_id::text, n.author_id::text, n.title, n.slug,
		        tc.target, tc.author_id::text,
		        tc.context_key, tc.context_label
		   FROM novel_target_comments tc
		   JOIN novels n ON n.id = tc.novel_id
		  WHERE tc.id = $1 AND tc.parent_id IS NULL`, id).
		Scan(&novelID, &novelAuthorID, &novelTitle, &novelSlug,
			&target, &commentAuthorID, &contextKey, &contextLabel)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "comment_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if u.ID != novelAuthorID && u.ID != commentAuthorID {
		var contracted bool
		err := s.pool.QueryRow(r.Context(),
			`SELECT EXISTS (SELECT 1 FROM contracts
			                 WHERE novel_id = $1 AND worker_id = $2
			                   AND type = 'editor' AND status = 'active')`,
			novelID, u.ID).Scan(&contracted)
		if err != nil {
			s.serverError(w, err)
			return
		}
		if !contracted {
			writeError(w, http.StatusForbidden, "forbidden")
			return
		}
	}
	var rep novelTargetCommentReply
	err = s.pool.QueryRow(r.Context(),
		`WITH tc AS (
		   INSERT INTO novel_target_comments
		     (novel_id, target, context_key, context_label,
		      author_id, parent_id, body)
		   VALUES ($1, $2, $3, $4, $5, $6, $7)
		   RETURNING *)
		 SELECT tc.id::text, tc.author_id::text, pu.display_name,
		        tc.author_id = n.author_id, tc.body, tc.created_at
		   FROM tc
		   JOIN users pu ON pu.id = tc.author_id
		   JOIN novels n ON n.id = tc.novel_id`,
		novelID, target, contextKey, contextLabel, u.ID, id, text).Scan(
		&rep.ID, &rep.AuthorID, &rep.Author.DisplayName,
		&rep.IsNovelAuthor, &rep.Body, &rep.CreatedAt)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23503" {
			writeError(w, http.StatusNotFound, "comment_not_found")
			return
		}
		s.serverError(w, err)
		return
	}
	rep.Author.ID = rep.AuthorID
	// Notify the other side of the thread.
	recipient, href := novelAuthorID, "/studio/novels/"+novelSlug+"#komentar-editor"
	if u.ID == novelAuthorID {
		recipient, href = commentAuthorID, "/studio/editor"
	}
	s.notify(r.Context(), recipient, u.ID, "target_comment_new",
		"suggestions", href,
		map[string]any{
			"actor_name": u.DisplayName, "novel_title": novelTitle,
			"novel_id": novelID, "novel_slug": novelSlug,
			"target": target,
		})
	writeJSON(w, http.StatusCreated, map[string]any{"reply": rep})
}
