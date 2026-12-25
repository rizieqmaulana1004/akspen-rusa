package app

// Moderation inspection (Maulana 2026-12-16): from the console an
// admin can SEE the cover, read the synopsis, and read the novel /
// chapter body before acting — then delete cover, delete chapter,
// warn the author, ban (existing suspend), or takedown, every
// action reasoned + audit-logged. Inspection is read-only and
// bypasses the public paywall/adult/visibility gates on purpose:
// staff judging content must see exactly what readers see (and
// what is hidden). Staff-only via the content-moderation action.

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"novelovia/backend/internal/coins"
)

type moderationAuthor struct {
	ID          string     `json:"id"`
	Name        string     `json:"name"`
	Role        string     `json:"role"`
	SuspendedAt *time.Time `json:"suspended_at"`
}

type moderationChapterRow struct {
	ID          string `json:"id"`
	Number      int    `json:"number"`
	Title       string `json:"title"`
	IsPublished bool   `json:"is_published"`
	IsLocked    bool   `json:"is_locked"`
	UnlockCost  int    `json:"unlock_cost_coins"`
	WordCount   int    `json:"word_count"`
	Status      string `json:"status"`
}

// moderationNovelDetail: GET /admin/moderation/novels/{slug} —
// cover, synopsis, author, status, and the chapter list (incl.
// drafts / hidden / deleted) so staff can open and read any bab.
func (s *server) moderationNovelDetail(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionContentModeration) {
		return
	}
	slug := chi.URLParam(r, "slug")
	var (
		id, title, synopsis, genre, language, status string
		coverURL                                     *string
		isPublic                                     bool
		takedownAt, deletedAt                        *time.Time
		author                                       moderationAuthor
	)
	err := s.pool.QueryRow(r.Context(), `
		SELECT n.id::text, n.title, n.synopsis, n.genre, n.language,
		       n.status, n.cover_url, n.is_public,
		       n.takedown_at, n.deleted_at,
		       u.id::text, u.display_name, u.role, u.suspended_at
		  FROM novels n JOIN users u ON u.id = n.author_id
		 WHERE n.slug = $1`, slug).Scan(
		&id, &title, &synopsis, &genre, &language, &status,
		&coverURL, &isPublic, &takedownAt, &deletedAt,
		&author.ID, &author.Name, &author.Role, &author.SuspendedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "content_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	rows, err := s.pool.Query(r.Context(), `
		SELECT id::text, number, title, is_published, is_locked,
		       unlock_cost_coins, word_count,
		       CASE WHEN deleted_at IS NOT NULL THEN 'deleted'
		            WHEN moderation_hidden_at IS NOT NULL THEN 'taken_down'
		            WHEN is_published THEN 'published'
		            ELSE 'draft' END
		  FROM chapters WHERE novel_id = $1
		 ORDER BY number LIMIT 2000`, id)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	chapters := []moderationChapterRow{}
	for rows.Next() {
		var c moderationChapterRow
		if err := rows.Scan(&c.ID, &c.Number, &c.Title, &c.IsPublished,
			&c.IsLocked, &c.UnlockCost, &c.WordCount, &c.Status); err != nil {
			s.serverError(w, err)
			return
		}
		chapters = append(chapters, c)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	novelStatus := "private"
	switch {
	case deletedAt != nil:
		novelStatus = "deleted"
	case takedownAt != nil:
		novelStatus = "taken_down"
	case isPublic:
		novelStatus = "public"
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"novel": map[string]any{
			"slug": slug, "title": title, "synopsis": synopsis,
			"genre": genre, "language": language,
			"completion_status": status, "cover_url": coverURL,
			"is_public": isPublic, "status": novelStatus,
			"author": author,
		},
		"chapters": chapters,
	})
}

// moderationChapterDetail: GET /admin/moderation/chapters/{id} —
// full chapter body for staff reading (paywall does not apply).
func (s *server) moderationChapterDetail(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionContentModeration) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "content_not_found")
		return
	}
	var (
		number, unlockCost, wordCount      int
		title, body, novelSlug, novelTitle string
		isPublished, isLocked              bool
		hiddenAt, deletedAt                *time.Time
		author                             moderationAuthor
	)
	err := s.pool.QueryRow(r.Context(), `
		SELECT c.number, c.title, c.body, c.is_published, c.is_locked,
		       c.unlock_cost_coins, c.word_count,
		       c.moderation_hidden_at, c.deleted_at,
		       n.slug, n.title,
		       u.id::text, u.display_name, u.role, u.suspended_at
		  FROM chapters c
		  JOIN novels n ON n.id = c.novel_id
		  JOIN users u ON u.id = n.author_id
		 WHERE c.id = $1`, id).Scan(
		&number, &title, &body, &isPublished, &isLocked,
		&unlockCost, &wordCount, &hiddenAt, &deletedAt,
		&novelSlug, &novelTitle,
		&author.ID, &author.Name, &author.Role, &author.SuspendedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "content_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	status := "draft"
	switch {
	case deletedAt != nil:
		status = "deleted"
	case hiddenAt != nil:
		status = "taken_down"
	case isPublished:
		status = "published"
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"chapter": map[string]any{
			"id": id, "number": number, "title": title, "body": body,
			"is_published": isPublished, "is_locked": isLocked,
			"unlock_cost_coins": unlockCost, "word_count": wordCount,
			"status": status, "novel_slug": novelSlug,
			"novel_title": novelTitle, "author": author,
		},
	})
}

type moderationWarnBody struct {
	Reason  string `json:"reason"`
	Context string `json:"context"`
}

// moderationWarnUser: POST /admin/moderation/users/{id}/warn
// {reason, context?} — sends the user a moderation-warning
// notification (bypasses notification preferences: a warning the
// user can mute is not a warning) and audit-logs it. Employees
// never warn staff accounts.
func (s *server) moderationWarnUser(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionContentModeration) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) || strings.EqualFold(id, coins.PlatformUserID) {
		writeError(w, http.StatusNotFound, "user_not_found")
		return
	}
	var body moderationWarnBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	body.Reason = strings.TrimSpace(body.Reason)
	body.Context = strings.TrimSpace(body.Context)
	if !validModerationReason(body.Reason) ||
		utf8.RuneCountInString(body.Reason) > 1000 ||
		utf8.RuneCountInString(body.Context) > 200 {
		writeError(w, http.StatusBadRequest, "moderation_reason_required")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	var targetRole, targetName string
	err = tx.QueryRow(ctx,
		`SELECT role, display_name FROM users
		  WHERE id = $1 AND id <> $2 FOR UPDATE`,
		id, coins.PlatformUserID).Scan(&targetRole, &targetName)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "user_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if !employeeMayTargetAccount(u.Role, targetRole) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	payload, _ := json.Marshal(map[string]any{
		"reason": body.Reason, "context": body.Context,
	})
	if _, err := tx.Exec(ctx, `
		INSERT INTO notifications (user_id, actor_id, kind, category, href, payload)
		VALUES ($1, $2, 'moderation_warning', 'system', '', $3)`,
		id, u.ID, payload); err != nil {
		s.serverError(w, err)
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "moderation.user_warn",
		"user", id, map[string]any{
			"reason": body.Reason, "context": body.Context,
			"target_role": targetRole}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok": true, "user": map[string]any{"id": id, "name": targetName},
	})
}
