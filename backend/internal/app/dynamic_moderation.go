package app

// Dynamic content moderation (Maulana 2026-12-15): admin+super_admin
// takedown/restore/delete any content type from the dashboard —
// novel, chapter, comment, audiobook, cover, marketplace listing,
// public profile — always with a reason, always audit-logged.
// Takedown is reversible (restore returns the prior state);
// delete is soft where history matters (novel/chapter rows stay
// for ledger integrity, hidden everywhere public).

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"novelovia/backend/internal/coins"
)

var moderationTypes = map[string]bool{
	"novel": true, "chapter": true, "comment": true,
	"audiobook": true, "cover": true, "listing": true, "profile": true,
}

type moderationItem struct {
	Type      string `json:"type"`
	ID        string `json:"id"`
	Title     string `json:"title"`
	OwnerName string `json:"owner_name"`
	Status    string `json:"status"`
	Detail    string `json:"detail"`
	// Inspection extras (2026-12-16): cover thumbnail, owner id
	// for warn/ban, and the novel slug for cover/chapter rows so
	// the console can open the novel/chapter reader directly.
	CoverURL  string `json:"cover_url"`
	OwnerID   string `json:"owner_id"`
	NovelSlug string `json:"novel_slug"`
}

// listModerationContent: GET /admin/moderation/content?type=&q=
func (s *server) listModerationContent(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionContentModeration) {
		return
	}
	typ := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("type")))
	if typ == "" {
		typ = "novel"
	}
	if !moderationTypes[typ] {
		writeError(w, http.StatusBadRequest, "invalid_query")
		return
	}
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	if len(q) > 100 {
		writeError(w, http.StatusBadRequest, "invalid_query")
		return
	}
	like := "%" + strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(q) + "%"
	var query string
	switch typ {
	case "novel":
		query = `SELECT 'novel', n.slug, n.title, u.display_name,
		   CASE WHEN n.deleted_at IS NOT NULL THEN 'deleted'
		        WHEN n.takedown_at IS NOT NULL THEN 'taken_down'
		        WHEN n.is_public THEN 'public' ELSE 'private' END,
		   n.genre, COALESCE(n.cover_url, ''), u.id::text, n.slug
		  FROM novels n JOIN users u ON u.id = n.author_id
		 WHERE ($1 = '%%' OR n.title ILIKE $1 OR n.slug ILIKE $1
		        OR u.display_name ILIKE $1)
		 ORDER BY n.updated_at DESC LIMIT 100`
	case "chapter":
		query = `SELECT 'chapter', c.id::text,
		   n.title || ' — Bab ' || c.number || ': ' || c.title,
		   u.display_name,
		   CASE WHEN c.deleted_at IS NOT NULL THEN 'deleted'
		        WHEN c.moderation_hidden_at IS NOT NULL THEN 'taken_down'
		        WHEN c.is_published THEN 'published' ELSE 'draft' END,
		   n.slug, COALESCE(n.cover_url, ''), u.id::text, n.slug
		  FROM chapters c JOIN novels n ON n.id = c.novel_id
		  JOIN users u ON u.id = n.author_id
		 WHERE ($1 = '%%' OR c.title ILIKE $1 OR n.title ILIKE $1
		        OR u.display_name ILIKE $1)
		 ORDER BY c.updated_at DESC LIMIT 100`
	case "comment":
		query = `SELECT 'comment', c.id::text, left(c.body, 120),
		   u.display_name,
		   CASE WHEN c.hidden_at IS NOT NULL THEN 'taken_down'
		        ELSE 'visible' END,
		   n.title, COALESCE(n.cover_url, ''), u.id::text, n.slug
		  FROM comments c JOIN users u ON u.id = c.user_id
		  JOIN chapters ch ON ch.id = c.chapter_id
		  JOIN novels n ON n.id = ch.novel_id
		 WHERE ($1 = '%%' OR c.body ILIKE $1 OR u.display_name ILIKE $1)
		 ORDER BY c.created_at DESC LIMIT 100`
	case "audiobook":
		query = `SELECT 'audiobook', p.id::text, n.title, u.display_name,
		   COALESCE((SELECT cm.status FROM content_moderation cm
		              WHERE cm.content_type = 'audiobook'
		                AND cm.content_id = p.id::text), p.status),
		   p.language, COALESCE(n.cover_url, ''), u.id::text, n.slug
		  FROM audiobook_projects p JOIN novels n ON n.id = p.novel_id
		  JOIN users u ON u.id = p.writer_id
		 WHERE ($1 = '%%' OR n.title ILIKE $1 OR u.display_name ILIKE $1)
		 ORDER BY p.created_at DESC LIMIT 100`
	case "cover":
		query = `SELECT 'cover', n.slug, n.title, u.display_name,
		   COALESCE((SELECT cm.status FROM content_moderation cm
		              WHERE cm.content_type = 'cover'
		                AND cm.content_id = n.id::text),
		            CASE WHEN n.cover_url IS NULL THEN 'no_cover'
		                 ELSE 'visible' END),
		   COALESCE(n.cover_url, ''), COALESCE(n.cover_url, ''),
		   u.id::text, n.slug
		  FROM novels n JOIN users u ON u.id = n.author_id
		 WHERE n.deleted_at IS NULL
		   AND ($1 = '%%' OR n.title ILIKE $1 OR u.display_name ILIKE $1)
		 ORDER BY n.updated_at DESC LIMIT 100`
	case "listing":
		query = `SELECT 'listing', x.id, x.title, x.owner_name,
		   COALESCE((SELECT cm.status FROM content_moderation cm
		              WHERE cm.content_type = 'listing'
		                AND cm.content_id = x.id), x.status),
		   x.detail, '', '', ''
		  FROM (
		    SELECT 'marketplace:' || j.id::text AS id,
		           j.type || ' — ' || n.title AS title,
		           u.display_name AS owner_name, j.status,
		           left(j.description, 120) AS detail, j.created_at
		      FROM marketplace_jobs j JOIN novels n ON n.id = j.novel_id
		      JOIN users u ON u.id = j.writer_id
		    UNION ALL
		    SELECT 'cover:' || j.id::text, 'cover — ' || n.title,
		           u.display_name, j.status, left(j.brief, 120), j.created_at
		      FROM cover_jobs j JOIN novels n ON n.id = j.novel_id
		      JOIN users u ON u.id = j.writer_id
		    UNION ALL
		    SELECT 'audiobook:' || j.id::text, 'audiobook — ' || n.title,
		           u.display_name, j.status, '', j.created_at
		      FROM audiobook_jobs j JOIN novels n ON n.id = j.novel_id
		      JOIN users u ON u.id = j.writer_id
		  ) x
		 WHERE ($1 = '%%' OR x.title ILIKE $1 OR x.owner_name ILIKE $1)
		 ORDER BY x.created_at DESC LIMIT 100`
	case "profile":
		query = `SELECT 'profile', x.id, x.title, x.owner_name,
		   COALESCE((SELECT cm.status FROM content_moderation cm
		              WHERE cm.content_type = 'profile'
		                AND cm.content_id = x.id), 'visible'),
		   x.detail, '', '', ''
		  FROM (
		    SELECT 'worker:' || wp.user_id::text || ':' || wp.capability AS id,
		           wp.capability || ' — ' || u.display_name AS title,
		           u.display_name AS owner_name, wp.headline AS detail
		      FROM worker_profiles wp JOIN users u ON u.id = wp.user_id
		    UNION ALL
		    SELECT 'voice:' || vp.user_id::text,
		           'voice — ' || u.display_name, u.display_name, ''
		      FROM voice_profiles vp JOIN users u ON u.id = vp.user_id
		    UNION ALL
		    SELECT 'illustrator:' || ip.user_id::text,
		           'illustrator — ' || u.display_name, u.display_name, ''
		      FROM illustrator_profiles ip JOIN users u ON u.id = ip.user_id
		  ) x
		 WHERE ($1 = '%%' OR x.title ILIKE $1 OR x.owner_name ILIKE $1)
		 ORDER BY x.title LIMIT 100`
	}
	rows, err := s.pool.Query(r.Context(), query, like)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	items := []moderationItem{}
	for rows.Next() {
		var it moderationItem
		if err := rows.Scan(&it.Type, &it.ID, &it.Title, &it.OwnerName,
			&it.Status, &it.Detail, &it.CoverURL, &it.OwnerID,
			&it.NovelSlug); err != nil {
			s.serverError(w, err)
			return
		}
		items = append(items, it)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

type contentModerationBody struct {
	Reason string `json:"reason"`
}

// moderateContent: POST /admin/moderation/{type}/{id}/takedown|
// restore|delete. Reason required for takedown/delete.
func (s *server) moderateContent(w http.ResponseWriter, r *http.Request, action string) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionContentModeration) {
		return
	}
	typ := chi.URLParam(r, "type")
	id := chi.URLParam(r, "id")
	if !moderationTypes[typ] || id == "" || len(id) > 200 {
		writeError(w, http.StatusNotFound, "content_not_found")
		return
	}
	var body contentModerationBody
	if !decodeStrict(w, r, &body, 4096, action == "restore") {
		return
	}
	body.Reason = strings.TrimSpace(body.Reason)
	if action != "restore" && !validModerationReason(body.Reason) {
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

	changed, ownerRole, err := applyModeration(ctx, tx, typ, id, action, body.Reason, u.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "content_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	// Employees never moderate staff-owned content.
	if !employeeMayTargetAccount(u.Role, ownerRole) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if err := auditAdminTx(ctx, tx, u.ID, "moderation."+typ+"_"+action,
		typ, id, map[string]any{
			"reason": body.Reason, "changed": changed}); err != nil {
		s.serverError(w, err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok": true, "type": typ, "id": id, "action": action,
		"changed": changed})
}

func (s *server) moderationTakedown(w http.ResponseWriter, r *http.Request) {
	s.moderateContent(w, r, "takedown")
}
func (s *server) moderationRestore(w http.ResponseWriter, r *http.Request) {
	s.moderateContent(w, r, "restore")
}
func (s *server) moderationDelete(w http.ResponseWriter, r *http.Request) {
	s.moderateContent(w, r, "delete")
}

// upsertContentModeration records takedown/delete state + snapshot.
// A delete after takedown keeps the original snapshot so restore
// can still return the pre-takedown state.
func upsertContentModeration(ctx context.Context, tx pgx.Tx, typ, id, status, reason, actorID string, snapshot map[string]any) error {
	raw, _ := json.Marshal(snapshot)
	_, err := tx.Exec(ctx, `
		INSERT INTO content_moderation
		  (content_type, content_id, status, reason, snapshot, actor_id)
		VALUES ($1,$2,$3,$4,$5::jsonb,$6)
		ON CONFLICT (content_type, content_id) DO UPDATE
		  SET status = EXCLUDED.status, reason = EXCLUDED.reason,
		      snapshot = CASE WHEN content_moderation.status = 'taken_down'
		                           AND EXCLUDED.status = 'deleted'
		                      THEN content_moderation.snapshot
		                      ELSE EXCLUDED.snapshot END,
		      actor_id = EXCLUDED.actor_id, updated_at = now()`,
		typ, id, status, reason, string(raw), actorID)
	return err
}

func clearContentModeration(ctx context.Context, tx pgx.Tx, typ, id string) (map[string]any, bool, error) {
	var raw []byte
	err := tx.QueryRow(ctx,
		`DELETE FROM content_moderation
		  WHERE content_type = $1 AND content_id = $2
		  RETURNING snapshot`, typ, id).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, false, nil
	}
	if err != nil {
		return nil, false, err
	}
	snap := map[string]any{}
	_ = json.Unmarshal(raw, &snap)
	return snap, true, nil
}

var _ = coins.PlatformUserID
