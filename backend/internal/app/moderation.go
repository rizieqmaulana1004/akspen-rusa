package app

// Moderation + staff admin queue (migration 000039):
//
//   - POST /reports                       any logged-in user reports a
//     comment / novel / chapter / user profile (one OPEN report
//     per reporter+target).
//   - GET  /admin/reports                 staff queue (?status=).
//   - POST /admin/reports/{id}/resolve    staff: dismiss |
//     hide_comment | takedown_novel (is_public=false), audited.
//   - POST /admin/users/{id}/suspend      owner only.
//   - POST /admin/users/{id}/unsuspend    owner only.
//   - GET  /admin/audit-log               employee/owner, newest first.
//   - GET  /admin/overview                employee/owner: open reports,
//     disputed cover/audiobook deals, unreleased dispute holds,
//     coin-abuse flags — one screen for the moderation queue.
//
// Authorization: operational queues sit behind requireAuth +
// requireRole("admin") (employee admin + owner super_admin) and every
// handler ALSO re-checks staffCan so a mis-wired route cannot open
// the queue. Suspend/unsuspend are owner-only (staffCan), and an
// employee may not hide/take down content owned by a staff account.
// Every staff mutation writes admin_audit_log (000021 table,
// actor_id/details columns) in the SAME transaction as the mutation.
// Coins are only ever READ here (dispute-hold totals); nothing in
// this file moves money.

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

	"novelovia/backend/internal/coins"
)

// --- Pure predicates (unit-tested without a DB) ---------------------------

func validReportTargetType(t string) bool {
	return t == "comment" || t == "novel" || t == "chapter" || t == "contract" || t == "user"
}

// validReportAction: dismiss fits any target; hide_comment only a
// comment; takedown_novel a novel, or a chapter (its novel is taken
// down). Anything else is a client error, never a silent no-op.
func validReportAction(action, targetType string) bool {
	switch action {
	case "dismiss":
		return validReportTargetType(targetType)
	case "hide_comment":
		return targetType == "comment"
	case "takedown_novel":
		return targetType == "novel" || targetType == "chapter"
	}
	return false
}

func validModerationReason(reason string) bool {
	n := utf8.RuneCountInString(strings.TrimSpace(reason))
	return n >= 3 && n <= 1000
}

// canSuspendUser is the hierarchy for suspend/unsuspend. Returns ""
// when allowed, else the machine error code:
//   - nobody suspends themselves (no self-lockout / self-unlock);
//   - Maulana 2026-12-15: admin+super_admin may ban users, but an
//     employee never targets a staff account;
//   - the owner may suspend anyone but themselves.
func canSuspendUser(actorID, actorRole, targetID, targetRole string) string {
	if strings.EqualFold(actorID, targetID) {
		return "cannot_suspend_self"
	}
	if !employeeMayTargetAccount(actorRole, targetRole) {
		return "forbidden"
	}
	return ""
}

// suspendedBlocksMethod: a suspended account keeps read access
// (library, already-unlocked chapters) but every write is refused.
// Safe methods pass; everything else is a write.
func suspendedBlocksMethod(method string) bool {
	switch method {
	case http.MethodGet, http.MethodHead, http.MethodOptions:
		return false
	}
	return true
}

// --- Suspension enforcement ----------------------------------------------

// rejectIfSuspended writes 403 account_suspended and returns true
// when the user is suspended (or the check itself failed — fail
// closed for writes). Handlers that mutate call this directly so
// enforcement holds even before the middleware below is wired.
func (s *server) rejectIfSuspended(w http.ResponseWriter, r *http.Request, u user) bool {
	var suspendedAt *time.Time
	err := s.pool.QueryRow(r.Context(),
		`SELECT suspended_at FROM users WHERE id = $1`, u.ID).Scan(&suspendedAt)
	if err != nil {
		s.serverError(w, err)
		return true
	}
	if suspendedAt != nil {
		writeError(w, http.StatusForbidden, "account_suspended")
		return true
	}
	return false
}

// requireNotSuspended is the integration point for global write
// enforcement: wire it after requireAuth (server.go) and every
// non-GET/HEAD/OPTIONS request from a suspended account is refused
// with 403 account_suspended, while reads keep working. Login
// itself must additionally refuse suspended accounts in auth.go
// (coordinator wiring — this file deliberately does not edit it).
func (s *server) requireNotSuspended(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if suspendedBlocksMethod(r.Method) {
			if u, ok := userFromContext(r.Context()); ok &&
				s.rejectIfSuspended(w, r, u) {
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

func requireStaff(w http.ResponseWriter, u user) bool {
	if !isAdmin(u) {
		writeError(w, http.StatusForbidden, "forbidden")
		return false
	}
	return true
}

func parseAdminLimit(w http.ResponseWriter, r *http.Request, def, max int) (int, bool) {
	limit := def
	if v := r.URL.Query().Get("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 {
			writeError(w, http.StatusBadRequest, "invalid_query")
			return 0, false
		}
		limit = min(n, max)
	}
	return limit, true
}

// --- Reports ---------------------------------------------------------------

type reportJSON struct {
	ID               string     `json:"id"`
	ReporterID       string     `json:"reporter_id"`
	ReporterName     string     `json:"reporter_name,omitempty"`
	TargetType       string     `json:"target_type"`
	TargetID         string     `json:"target_id"`
	Reason           string     `json:"reason"`
	Status           string     `json:"status"`
	ResolutionAction *string    `json:"resolution_action"`
	ResolvedBy       *string    `json:"resolved_by"`
	CreatedAt        time.Time  `json:"created_at"`
	ResolvedAt       *time.Time `json:"resolved_at"`
	// Target context for the staff queue (empty on create response).
	TargetSlug     string     `json:"target_slug,omitempty"`
	TargetTitle    string     `json:"target_title,omitempty"`
	ChapterNumber  *int       `json:"chapter_number,omitempty"`
	CommentBody    string     `json:"comment_body,omitempty"`
	CommentHidden  *time.Time `json:"comment_hidden_at,omitempty"`
	NovelIsPublic  *bool      `json:"novel_is_public,omitempty"`
	TargetOwnerID  string     `json:"target_owner_id,omitempty"`
	TargetOwnerNam string     `json:"target_owner_name,omitempty"`
}

type createReportBody struct {
	TargetType string `json:"target_type"`
	TargetID   string `json:"target_id"`
	Reason     string `json:"reason"`
}

// reportTargetOwner resolves the target and returns its owner's id.
// The target must be visible to the reporter under the same rules as
// reading it (public novel / live chapter / entitled for a locked
// chapter's comments, or owner/original-author/staff), so reports
// cannot be used to probe private drafts or locked content.
// ok=false after writing 404 target_not_found.
func (s *server) reportTargetOwner(w http.ResponseWriter, r *http.Request, u user, targetType, targetID string) (string, bool) {
	staff := `EXISTS (SELECT 1 FROM users su WHERE su.id = $2
	                   AND su.role IN ('admin', 'super_admin'))`
	publicNovel := `(n.is_public AND (n.fanfic_of_novel_id IS NULL
	                   OR n.fanfic_status = 'accepted'))`
	var query string
	switch targetType {
	case "comment":
		query = `SELECT c.user_id::text
		   FROM comments c
		   JOIN chapters ch ON ch.id = c.chapter_id
		   JOIN novels n ON n.id = ch.novel_id
		   LEFT JOIN novels fo ON fo.id = n.fanfic_of_novel_id
		  WHERE c.id = $1 AND c.hidden_at IS NULL
		    AND ((` + publicNovel + ` AND ch.is_published
		          AND (ch.scheduled_at IS NULL OR ch.scheduled_at <= now()))
		         OR n.author_id = $2 OR fo.author_id = $2
		         OR c.user_id = $2 OR ` + staff + `)
		    AND (NOT (ch.is_locked OR ch.unlock_cost_coins > 0)
		         OR EXISTS (SELECT 1 FROM chapter_unlocks cu
		                     WHERE cu.user_id = $2 AND cu.chapter_id = ch.id)
		         OR n.author_id = $2 OR c.user_id = $2 OR ` + staff + `)`
	case "novel":
		query = `SELECT n.author_id::text
		   FROM novels n
		   LEFT JOIN novels fo ON fo.id = n.fanfic_of_novel_id
		  WHERE n.id = $1
		    AND (` + publicNovel + ` OR n.author_id = $2
		         OR fo.author_id = $2 OR ` + staff + `)`
	case "contract":
		// Owner for abuse-flag purposes is the other party; only a
		// party (or staff) may report a contract.
		query = `SELECT CASE WHEN c.writer_id = $2 THEN c.worker_id::text
		                     ELSE c.writer_id::text END
		   FROM contracts c
		  WHERE c.id = $1
		    AND (c.writer_id = $2 OR c.worker_id = $2 OR ` + staff + `)`
	case "user":
		// Profile report (Rizieq, 2026-12-20): the target user is
		// their own owner, so self-report is refused by the caller
		// check; staff profiles are reportable too (evidence for
		// the queue, staff decide — dismiss is the only resolve
		// action for a user target).
		query = `SELECT u.id::text FROM users u WHERE u.id = $1`
	case "chapter":
		query = `SELECT n.author_id::text
		   FROM chapters c
		   JOIN novels n ON n.id = c.novel_id
		   LEFT JOIN novels fo ON fo.id = n.fanfic_of_novel_id
		  WHERE c.id = $1
		    AND ((` + publicNovel + ` AND c.is_published
		          AND (c.scheduled_at IS NULL OR c.scheduled_at <= now()))
		         OR n.author_id = $2 OR fo.author_id = $2 OR ` + staff + `)`
	}
	var ownerID string
	err := s.pool.QueryRow(r.Context(), query, targetID, u.ID).Scan(&ownerID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "target_not_found")
		return "", false
	}
	if err != nil {
		s.serverError(w, err)
		return "", false
	}
	return ownerID, true
}

// createReport: POST /reports (auth).
func (s *server) createReport(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if s.rejectIfSuspended(w, r, u) {
		return
	}
	var body createReportBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	body.TargetType = strings.ToLower(strings.TrimSpace(body.TargetType))
	body.Reason = strings.TrimSpace(body.Reason)
	if !validReportTargetType(body.TargetType) ||
		!uuidRe.MatchString(body.TargetID) ||
		!validModerationReason(body.Reason) {
		writeError(w, http.StatusBadRequest, "invalid_report")
		return
	}
	ownerID, ok := s.reportTargetOwner(w, r, u, body.TargetType, body.TargetID)
	if !ok {
		return
	}
	if ownerID == u.ID && !isAdmin(u) {
		writeError(w, http.StatusBadRequest, "cannot_report_own_content")
		return
	}
	var rep reportJSON
	err := s.pool.QueryRow(r.Context(),
		`INSERT INTO reports (reporter_id, target_type, target_id, reason)
		 VALUES ($1, $2, $3, $4)
		 RETURNING id::text, reporter_id::text, target_type,
		           target_id::text, reason, status, created_at`,
		u.ID, body.TargetType, body.TargetID, body.Reason).
		Scan(&rep.ID, &rep.ReporterID, &rep.TargetType, &rep.TargetID,
			&rep.Reason, &rep.Status, &rep.CreatedAt)
	if isUniqueViolation(err) {
		// Partial unique index: one open report per reporter+target.
		writeError(w, http.StatusConflict, "report_already_open")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	// Plagiarism reports also enter the abuse review queue against
	// the content owner (flag only — staff decide, no auto-punish).
	lowerReason := strings.ToLower(body.Reason)
	if strings.Contains(lowerReason, "plagiar") ||
		strings.Contains(lowerReason, "menjiplak") ||
		strings.Contains(lowerReason, "jiplak") ||
		strings.Contains(lowerReason, "copy") {
		createAbuseFlag(r.Context(), poolExec{s}, ownerID, "plagiarism", 40,
			map[string]any{
				"detector": "user_report", "report_id": rep.ID,
				"target_type": body.TargetType, "target_id": body.TargetID,
			})
	}
	writeJSON(w, http.StatusCreated, map[string]any{"report": rep})
}

// listAdminReports: GET /admin/reports?status=open|actioned|dismissed|all
// (employee or owner). Oldest first — the queue is worked front to back.
func (s *server) listAdminReports(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionReportsRead) {
		return
	}
	status := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("status")))
	if status == "" {
		status = "open"
	}
	if status != "open" && status != "actioned" &&
		status != "dismissed" && status != "all" {
		writeError(w, http.StatusBadRequest, "invalid_query")
		return
	}
	limit, ok := parseAdminLimit(w, r, 100, 200)
	if !ok {
		return
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT r.id::text, r.reporter_id::text, ru.display_name,
		        r.target_type, r.target_id::text, r.reason, r.status,
		        r.resolution_action, r.resolved_by::text,
		        r.created_at, r.resolved_at,
		        COALESCE(nv.slug, cn.slug, cmn.slug, ''),
		        COALESCE(nv.title, ch.title, cch.title, tu.display_name, ''),
		        COALESCE(ch.number, cch.number),
		        COALESCE(cm.body, ''), cm.hidden_at,
		        COALESCE(nv.is_public, cn.is_public, cmn.is_public),
		        COALESCE(cm.user_id::text, nv.author_id::text,
		                 cn.author_id::text, cmn.author_id::text,
		                 tu.id::text, ''),
		        COALESCE(ou.display_name, '')
		   FROM reports r
		   JOIN users ru ON ru.id = r.reporter_id
		   LEFT JOIN novels nv
		     ON r.target_type = 'novel' AND nv.id = r.target_id
		   LEFT JOIN chapters ch
		     ON r.target_type = 'chapter' AND ch.id = r.target_id
		   LEFT JOIN novels cn ON cn.id = ch.novel_id
		   LEFT JOIN comments cm
		     ON r.target_type = 'comment' AND cm.id = r.target_id
		   LEFT JOIN chapters cch ON cch.id = cm.chapter_id
		   LEFT JOIN novels cmn ON cmn.id = cch.novel_id
		   LEFT JOIN users tu
		     ON r.target_type = 'user' AND tu.id = r.target_id
		   LEFT JOIN users ou
		     ON ou.id = COALESCE(cm.user_id, nv.author_id,
		                         cn.author_id, cmn.author_id, tu.id)
		  WHERE ($1 = 'all' OR r.status = $1)
		  ORDER BY r.created_at ASC, r.id ASC
		  LIMIT $2`, status, limit)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	reports := []reportJSON{}
	for rows.Next() {
		var rep reportJSON
		if err := rows.Scan(&rep.ID, &rep.ReporterID, &rep.ReporterName,
			&rep.TargetType, &rep.TargetID, &rep.Reason, &rep.Status,
			&rep.ResolutionAction, &rep.ResolvedBy,
			&rep.CreatedAt, &rep.ResolvedAt,
			&rep.TargetSlug, &rep.TargetTitle, &rep.ChapterNumber,
			&rep.CommentBody, &rep.CommentHidden, &rep.NovelIsPublic,
			&rep.TargetOwnerID, &rep.TargetOwnerNam); err != nil {
			s.serverError(w, err)
			return
		}
		reports = append(reports, rep)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"reports": reports})
}

type resolveReportBody struct {
	Action string `json:"action"` // dismiss | hide_comment | takedown_novel
	Note   string `json:"note"`   // optional, audit-log only
}

// resolveReport: POST /admin/reports/{id}/resolve (employee or owner;
// hide/takedown of staff-owned content is owner-only).
// The report row, the hide/takedown, sibling-report closure and the
// audit entry commit in one transaction.
func (s *server) resolveReport(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionReportsResolve) || s.rejectIfSuspended(w, r, u) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "report_not_found")
		return
	}
	var body resolveReportBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	body.Action = strings.ToLower(strings.TrimSpace(body.Action))
	body.Note = strings.TrimSpace(body.Note)
	if utf8.RuneCountInString(body.Note) > 1000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var targetType, targetID, status string
	err = tx.QueryRow(ctx,
		`SELECT target_type, target_id::text, status
		   FROM reports WHERE id = $1 FOR UPDATE`, id).
		Scan(&targetType, &targetID, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "report_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if !validReportAction(body.Action, targetType) {
		writeError(w, http.StatusBadRequest, "invalid_action")
		return
	}
	if status != "open" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	if body.Action != "dismiss" && !isSuperAdmin(u) {
		// Hide/takedown acts on the content owner's account: an
		// employee may not do that to a staff account. Dismissing a
		// report is queue hygiene and stays employee work. A missing
		// target keeps the existing target_missing behaviour.
		var ownerRole string
		err := tx.QueryRow(ctx,
			`SELECT ou.role FROM users ou
			  WHERE ou.id = COALESCE(
			    (SELECT cm.user_id FROM comments cm
			      WHERE $1 = 'comment' AND cm.id = $2),
			    (SELECT nv.author_id FROM novels nv
			      WHERE $1 = 'novel' AND nv.id = $2),
			    (SELECT cn.author_id FROM chapters ch
			      JOIN novels cn ON cn.id = ch.novel_id
			      WHERE $1 = 'chapter' AND ch.id = $2))`,
			targetType, targetID).Scan(&ownerRole)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			s.serverError(w, err)
			return
		}
		if err == nil && !employeeMayTargetAccount(u.Role, ownerRole) {
			writeError(w, http.StatusForbidden, "forbidden")
			return
		}
	}

	details := map[string]any{
		"action": body.Action, "target_type": targetType,
		"target_id": targetID, "note": body.Note,
	}
	newStatus := "actioned"
	novelID := ""
	switch body.Action {
	case "dismiss":
		newStatus = "dismissed"
	case "hide_comment":
		tag, err := tx.Exec(ctx,
			`UPDATE comments
			    SET hidden_at = COALESCE(hidden_at, now()),
			        updated_at = now()
			  WHERE id = $1`, targetID)
		if err != nil {
			s.serverError(w, err)
			return
		}
		details["target_missing"] = tag.RowsAffected() == 0
	case "takedown_novel":
		if targetType == "novel" {
			novelID = targetID
		} else { // chapter report: take down its novel
			err := tx.QueryRow(ctx,
				`SELECT novel_id::text FROM chapters WHERE id = $1`,
				targetID).Scan(&novelID)
			if errors.Is(err, pgx.ErrNoRows) {
				details["target_missing"] = true
				novelID = ""
			} else if err != nil {
				s.serverError(w, err)
				return
			}
		}
		if novelID != "" {
			var wasPublic bool
			err := tx.QueryRow(ctx,
				`SELECT is_public FROM novels WHERE id = $1 FOR UPDATE`,
				novelID).Scan(&wasPublic)
			if errors.Is(err, pgx.ErrNoRows) {
				details["target_missing"] = true
				novelID = ""
			} else if err != nil {
				s.serverError(w, err)
				return
			} else {
				// Remember pre-takedown visibility for restore
				// (000045); a repeat takedown keeps the FIRST
				// stored value, not the already-hidden state.
				if _, err := tx.Exec(ctx,
					`UPDATE novels
					    SET is_public = false,
					        takedown_was_public = CASE
					          WHEN takedown_at IS NULL THEN $2
					          ELSE takedown_was_public END,
					        takedown_at = COALESCE(takedown_at, now()),
					        updated_at = now()
					  WHERE id = $1`, novelID, wasPublic); err != nil {
					s.serverError(w, err)
					return
				}
				details["novel_id"] = novelID
				details["was_public"] = wasPublic
			}
		}
	}

	if _, err := tx.Exec(ctx,
		`UPDATE reports
		    SET status = $2, resolution_action = $3,
		        resolved_by = $4, resolved_at = now()
		  WHERE id = $1`, id, newStatus, body.Action, u.ID); err != nil {
		s.serverError(w, err)
		return
	}

	// Hide/takedown moots sibling open reports on the same target
	// (and, for a takedown, open reports on the novel / its chapters).
	siblings := int64(0)
	if body.Action != "dismiss" {
		tag, err := tx.Exec(ctx,
			`UPDATE reports
			    SET status = 'actioned', resolution_action = $2,
			        resolved_by = $3, resolved_at = now()
			  WHERE status = 'open' AND id <> $1
			    AND ((target_type = $4 AND target_id = $5)
			         OR (target_type = 'novel'
			             AND target_id = NULLIF($6, '')::uuid)
			         OR (target_type = 'chapter'
			             AND target_id IN (SELECT id FROM chapters
			                                WHERE novel_id = NULLIF($6, '')::uuid)))`,
			id, body.Action, u.ID, targetType, targetID, novelID)
		if err != nil {
			s.serverError(w, err)
			return
		}
		siblings = tag.RowsAffected()
	}
	details["sibling_reports_closed"] = siblings

	if err := auditAdminTx(ctx, tx, u.ID, "report.resolve", "report", id,
		details); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok": true, "status": newStatus, "action": body.Action,
		"sibling_reports_closed": siblings,
	})
}

// --- Suspend / unsuspend ---------------------------------------------------

type suspendUserBody struct {
	Reason string `json:"reason"`
}

// suspendOrUnsuspend shares the hierarchy + audit path. Suspend
// requires a reason, revokes refresh tokens (existing access tokens
// die at expiry; write actions are refused immediately by
// rejectIfSuspended / requireNotSuspended), and never touches coins.
func (s *server) suspendOrUnsuspend(w http.ResponseWriter, r *http.Request, suspend bool) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionSuspendUser) || s.rejectIfSuspended(w, r, u) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) || strings.EqualFold(id, coins.PlatformUserID) {
		writeError(w, http.StatusNotFound, "user_not_found")
		return
	}
	var body suspendUserBody
	if !decodeStrict(w, r, &body, 4096, !suspend) {
		return
	}
	body.Reason = strings.TrimSpace(body.Reason)
	if suspend && !validModerationReason(body.Reason) {
		writeError(w, http.StatusBadRequest, "suspend_reason_required")
		return
	}
	if utf8.RuneCountInString(body.Reason) > 1000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var targetRole string
	var suspendedAt, suspendedUntil *time.Time
	err = tx.QueryRow(ctx,
		`SELECT role, suspended_at, suspended_until FROM users
		  WHERE id = $1 AND id <> $2 AND deleted_at IS NULL FOR UPDATE`,
		id, coins.PlatformUserID).Scan(&targetRole, &suspendedAt, &suspendedUntil)
	// A lapsed temporary suspension is not an active suspension,
	// even if no request has lazily cleared it yet.
	if suspendedAt != nil && suspendedUntil != nil &&
		!suspendedUntil.After(time.Now()) {
		suspendedAt = nil
	}
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "user_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if code := canSuspendUser(u.ID, u.Role, id, targetRole); code != "" {
		status := http.StatusForbidden
		if code == "cannot_suspend_self" {
			status = http.StatusBadRequest
		}
		writeError(w, status, code)
		return
	}
	if suspend && suspendedAt != nil {
		writeError(w, http.StatusConflict, "already_suspended")
		return
	}
	if !suspend && suspendedAt == nil {
		writeError(w, http.StatusConflict, "not_suspended")
		return
	}

	action := "user.unsuspend"
	if suspend {
		action = "user.suspend"
		if _, err := tx.Exec(ctx,
			// suspended_until cleared: a stale lapsed deadline
			// must not auto-lift this (permanent) suspension on
			// the target's next request.
			`UPDATE users
			    SET suspended_at = now(), suspended_until = NULL,
			        suspend_reason = $2, updated_at = now()
			  WHERE id = $1`, id, body.Reason); err != nil {
			s.serverError(w, err)
			return
		}
		if _, err := tx.Exec(ctx,
			`UPDATE refresh_tokens SET revoked_at = now()
			  WHERE user_id = $1 AND revoked_at IS NULL`, id); err != nil {
			s.serverError(w, err)
			return
		}
	} else {
		if _, err := tx.Exec(ctx,
			`UPDATE users
			    SET suspended_at = NULL, suspended_until = NULL,
			        suspend_reason = '', updated_at = now()
			  WHERE id = $1`, id); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if err := auditAdminTx(ctx, tx, u.ID, action, "user", id,
		map[string]any{"reason": body.Reason, "target_role": targetRole}); err != nil {
		s.serverError(w, err)
		return
	}
	var outSuspendedAt *time.Time
	var outReason string
	if err := tx.QueryRow(ctx,
		`SELECT suspended_at, suspend_reason FROM users WHERE id = $1`, id).
		Scan(&outSuspendedAt, &outReason); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok": true,
		"user": map[string]any{
			"id": id, "suspended_at": outSuspendedAt,
			"suspend_reason": outReason,
		},
	})
}

// suspendUser: POST /admin/users/{id}/suspend {reason} (owner only).
func (s *server) suspendUser(w http.ResponseWriter, r *http.Request) {
	s.suspendOrUnsuspend(w, r, true)
}

// unsuspendUser: POST /admin/users/{id}/unsuspend {reason?} (owner only).
func (s *server) unsuspendUser(w http.ResponseWriter, r *http.Request) {
	s.suspendOrUnsuspend(w, r, false)
}

// --- Audit log ---------------------------------------------------------------

type auditLogEntry struct {
	ID         string          `json:"id"`
	ActorID    *string         `json:"actor_id"`
	ActorName  string          `json:"actor_name,omitempty"`
	Action     string          `json:"action"`
	TargetType string          `json:"target_type"`
	TargetID   string          `json:"target_id"`
	Details    json.RawMessage `json:"details"`
	CreatedAt  time.Time       `json:"created_at"`
}

// listAdminAuditLog: GET /admin/audit-log?limit=&action= (employee or owner).
// Reads the existing 000021 table (actor_id / details columns).
func (s *server) listAdminAuditLog(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionAuditLogRead) {
		return
	}
	limit, ok := parseAdminLimit(w, r, 100, 200)
	if !ok {
		return
	}
	action := strings.TrimSpace(r.URL.Query().Get("action"))
	if len(action) > 100 {
		writeError(w, http.StatusBadRequest, "invalid_query")
		return
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT a.id::text, a.actor_id::text, COALESCE(au.display_name, ''),
		        a.action, a.target_type, a.target_id, a.details,
		        a.created_at
		   FROM admin_audit_log a
		   LEFT JOIN users au ON au.id = a.actor_id
		  WHERE ($1 = '' OR a.action = $1)
		  ORDER BY a.created_at DESC, a.id DESC
		  LIMIT $2`, action, limit)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	entries := []auditLogEntry{}
	for rows.Next() {
		var e auditLogEntry
		var details []byte
		if err := rows.Scan(&e.ID, &e.ActorID, &e.ActorName, &e.Action,
			&e.TargetType, &e.TargetID, &details, &e.CreatedAt); err != nil {
			s.serverError(w, err)
			return
		}
		e.Details = json.RawMessage(details)
		entries = append(entries, e)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"entries": entries})
}

// --- Admin overview ----------------------------------------------------------

type disputedDeal struct {
	ID            string    `json:"id"`
	RefType       string    `json:"ref_type"` // cover_contract | audiobook_project | contract
	Writer        userRef   `json:"writer"`
	Worker        userRef   `json:"worker"`
	NovelSlug     string    `json:"novel_slug"`
	NovelTitle    string    `json:"novel_title"`
	EscrowHeld    int64     `json:"escrow_held_coins"`
	DisputeReason string    `json:"dispute_reason,omitempty"`
	UpdatedAt     time.Time `json:"updated_at"`
}

type disputeHoldGroup struct {
	ContractID     string `json:"contract_id"`
	ContractStatus string `json:"contract_status"`
	Holds          int64  `json:"holds"`
	TotalCoins     int64  `json:"total_coins"`
}

// adminOverview: GET /admin/overview (employee or owner). Read-only summary of
// every queue staff work from: open reports, disputed studio deals
// (cover + audiobook), disputed marketplace contracts, unreleased
// dispute holds (coin_ledger dispute_hold rows with no matching
// dispute_release — same definition as coins.ReleaseDisputeHoldsTx),
// and coin-abuse flags. Lists are capped; counts are exact.
func (s *server) adminOverview(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionAdminOverview) {
		return
	}
	ctx := r.Context()
	var openReports, openFlags, confirmedFlags, suspendedUsers int64
	var disputedCover, disputedAudio, disputedContracts int64
	var oldestOpenReport *time.Time
	err := s.pool.QueryRow(ctx,
		`SELECT
		   (SELECT COUNT(*) FROM reports WHERE status = 'open'),
		   (SELECT MIN(created_at) FROM reports WHERE status = 'open'),
		   (SELECT COUNT(*) FROM coin_abuse_flags WHERE status = 'open'),
		   (SELECT COUNT(*) FROM coin_abuse_flags WHERE status = 'confirmed'),
		   (SELECT COUNT(*) FROM users WHERE suspended_at IS NOT NULL),
		   (SELECT COUNT(*) FROM cover_contracts WHERE status = 'disputed'),
		   (SELECT COUNT(*) FROM audiobook_projects WHERE status = 'disputed'),
		   (SELECT COUNT(*) FROM contracts WHERE status = 'disputed')`).
		Scan(&openReports, &oldestOpenReport, &openFlags, &confirmedFlags,
			&suspendedUsers, &disputedCover, &disputedAudio,
			&disputedContracts)
	if err != nil {
		s.serverError(w, err)
		return
	}

	disputed := func(refType, table, workerCol, reasonCol string) ([]disputedDeal, error) {
		rows, err := s.pool.Query(ctx,
			`SELECT d.id::text, d.writer_id::text, wu.display_name,
			        d.`+workerCol+`::text, ku.display_name,
			        n.slug, n.title,
			        d.escrow_total - d.escrow_released - d.escrow_refunded,
			        `+reasonCol+`, d.updated_at
			   FROM `+table+` d
			   JOIN users wu ON wu.id = d.writer_id
			   JOIN users ku ON ku.id = d.`+workerCol+`
			   JOIN novels n ON n.id = d.novel_id
			  WHERE d.status = 'disputed'
			  ORDER BY d.updated_at ASC, d.id ASC
			  LIMIT 50`)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		deals := []disputedDeal{}
		for rows.Next() {
			var d disputedDeal
			d.RefType = refType
			if err := rows.Scan(&d.ID, &d.Writer.ID, &d.Writer.DisplayName,
				&d.Worker.ID, &d.Worker.DisplayName,
				&d.NovelSlug, &d.NovelTitle, &d.EscrowHeld,
				&d.DisputeReason, &d.UpdatedAt); err != nil {
				return nil, err
			}
			deals = append(deals, d)
		}
		return deals, rows.Err()
	}
	coverDeals, err := disputed("cover_contract", "cover_contracts",
		"illustrator_id", "d.dispute_reason")
	if err != nil {
		s.serverError(w, err)
		return
	}
	audioDeals, err := disputed("audiobook_project", "audiobook_projects",
		"voice_actor_id", "d.dispute_reason")
	if err != nil {
		s.serverError(w, err)
		return
	}
	contractDeals, err := disputed("contract", "contracts",
		"worker_id", "''")
	if err != nil {
		s.serverError(w, err)
		return
	}

	// Unreleased dispute holds, grouped per contract. Read-only:
	// releasing stays on POST /admin/contracts/{id}/dispute-holds/release.
	var holdCount, holdCoins int64
	if err := s.pool.QueryRow(ctx,
		`SELECT COUNT(*), COALESCE(SUM(h.amount), 0)
		   FROM coin_ledger h
		  WHERE h.kind = 'dispute_hold' AND h.ref_type = 'contract'
		    AND NOT EXISTS (
		      SELECT 1 FROM coin_ledger rel
		       WHERE rel.kind = 'dispute_release'
		         AND rel.metadata->>'hold_id' = h.id::text)`).
		Scan(&holdCount, &holdCoins); err != nil {
		s.serverError(w, err)
		return
	}
	holdRows, err := s.pool.Query(ctx,
		`SELECT h.ref_id, COALESCE(c.status, ''), COUNT(*), SUM(h.amount)
		   FROM coin_ledger h
		   LEFT JOIN contracts c ON c.id::text = h.ref_id
		  WHERE h.kind = 'dispute_hold' AND h.ref_type = 'contract'
		    AND NOT EXISTS (
		      SELECT 1 FROM coin_ledger rel
		       WHERE rel.kind = 'dispute_release'
		         AND rel.metadata->>'hold_id' = h.id::text)
		  GROUP BY h.ref_id, c.status
		  ORDER BY MIN(h.created_at) ASC
		  LIMIT 50`)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer holdRows.Close()
	holdGroups := []disputeHoldGroup{}
	for holdRows.Next() {
		var g disputeHoldGroup
		if err := holdRows.Scan(&g.ContractID, &g.ContractStatus,
			&g.Holds, &g.TotalCoins); err != nil {
			s.serverError(w, err)
			return
		}
		holdGroups = append(holdGroups, g)
	}
	if err := holdRows.Err(); err != nil {
		s.serverError(w, err)
		return
	}

	flagRows, err := s.pool.Query(ctx,
		`SELECT f.id::text, f.user_id::text, u.display_name, f.reason,
		        f.evidence::text, f.status, f.created_at, f.resolved_at
		   FROM coin_abuse_flags f
		   JOIN users u ON u.id = f.user_id
		  WHERE f.status = 'open'
		  ORDER BY f.created_at ASC, f.id ASC
		  LIMIT 10`)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer flagRows.Close()
	flags := []abuseFlag{}
	for flagRows.Next() {
		var f abuseFlag
		if err := flagRows.Scan(&f.ID, &f.UserID, &f.DisplayName, &f.Reason,
			&f.Evidence, &f.Status, &f.CreatedAt, &f.ResolvedAt); err != nil {
			s.serverError(w, err)
			return
		}
		flags = append(flags, f)
	}
	if err := flagRows.Err(); err != nil {
		s.serverError(w, err)
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"reports": map[string]any{
			"open": openReports, "oldest_open_at": oldestOpenReport,
		},
		"studio_disputes": map[string]any{
			"cover": coverDeals, "cover_count": disputedCover,
			"audiobook": audioDeals, "audiobook_count": disputedAudio,
		},
		"disputed_contracts":       contractDeals,
		"disputed_contracts_count": disputedContracts,
		"dispute_holds": map[string]any{
			"holds": holdCount, "total_coins": holdCoins,
			"contracts": holdGroups,
		},
		"coin_abuse_flags": map[string]any{
			"open": openFlags, "confirmed": confirmedFlags,
			"recent_open": flags,
		},
		"suspended_users": suspendedUsers,
	})
}
