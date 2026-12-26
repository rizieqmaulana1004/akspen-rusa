package app

// In-app notification center (migration 000028). Events insert one
// row for the counterparty — never for the actor themself — and the
// bell renders kind + payload through i18n templates, so copy lives
// in the dictionaries, not in stored rows. Payload is display
// context only (actor name, novel title, chapter number); locked
// chapter text is never copied here. Notification failure must
// never fail the business action that caused it: notify() is
// best-effort and swallows its own errors after the action commits.

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"
)

var notificationCategories = []string{
	"comments", "contracts", "marketplace", "fanfic",
	"suggestions", "cover", "audiobook", "system", "chapters",
	// Komunitas (000067): post_like/post_comment.
	"community",
	// AKSPEN RUSA: komentar materi + ujian praktik.
	"materi", "praktik",
	// Analisis Admin (000120): antrean + hasil penilaian.
	"analisis",
}

// notifyAkspenStaff mengirim notifikasi ke semua staff aktif
// (Admin + Super User, maks 50) untuk antrean kerja AKSPEN,
// mis. kiriman praktik baru menunggu penilaian. Best-effort.
func (s *server) notifyAkspenStaff(ctx context.Context, actorID, kind, category, href string, payload map[string]any) {
	rows, err := s.pool.Query(ctx,
		`SELECT id::text FROM users
		  WHERE role IN ('admin', 'super_admin')
		    AND deleted_at IS NULL AND suspended_at IS NULL
		  ORDER BY created_at LIMIT 50`)
	if err != nil {
		return
	}
	defer rows.Close()
	ids := []string{}
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	for _, id := range ids {
		s.notify(ctx, id, actorID, kind, category, href, payload)
	}
}

func validNotificationCategory(category string) bool {
	for _, c := range notificationCategories {
		if c == category {
			return true
		}
	}
	return false
}

// notify inserts one notification for recipientID unless it is the
// actor themself or the recipient disabled the category. href is an
// internal path the bell deep-links to.
func (s *server) notify(ctx context.Context, recipientID, actorID, kind, category, href string, payload map[string]any) {
	if recipientID == "" || recipientID == actorID {
		return
	}
	if !validNotificationCategory(category) {
		category = "system"
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		raw = []byte("{}")
	}
	var actor any
	if actorID != "" {
		actor = actorID
	}
	_, _ = s.pool.Exec(ctx, `
		INSERT INTO notifications (user_id, actor_id, kind, category, href, payload)
		SELECT $1, $2, $3, $4, $5, $6
		WHERE NOT EXISTS (
		  SELECT 1 FROM notification_preferences
		   WHERE user_id = $1 AND category = $4 AND enabled = false)`,
		recipientID, actor, kind, category, href, raw)
}

type notificationJSON struct {
	ID        string          `json:"id"`
	Kind      string          `json:"kind"`
	Category  string          `json:"category"`
	Href      string          `json:"href"`
	Payload   json.RawMessage `json:"payload"`
	Read      bool            `json:"read"`
	CreatedAt time.Time       `json:"created_at"`
}

// listNotifications: GET /me/notifications?limit=30 — newest first,
// plus the unread badge count in the same response.
func (s *server) listNotifications(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	limit := 30
	if raw := r.URL.Query().Get("limit"); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil && parsed > 0 {
			limit = parsed
		}
	}
	if limit > 100 {
		limit = 100
	}
	rows, err := s.pool.Query(r.Context(), `
		SELECT id::text, kind, category, href, payload,
		       read_at IS NOT NULL, created_at
		  FROM notifications
		 WHERE user_id = $1
		 ORDER BY created_at DESC
		 LIMIT $2`, u.ID, limit)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	items := []notificationJSON{}
	for rows.Next() {
		var item notificationJSON
		if err := rows.Scan(&item.ID, &item.Kind, &item.Category, &item.Href,
			&item.Payload, &item.Read, &item.CreatedAt); err != nil {
			s.serverError(w, err)
			return
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	var unread int64
	if err := s.pool.QueryRow(r.Context(), `
		SELECT COUNT(*) FROM notifications
		 WHERE user_id = $1 AND read_at IS NULL`, u.ID).Scan(&unread); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"notifications": items, "unread_count": unread,
	})
}

// markNotificationsRead: POST /me/notifications/read
// Body {ids:[...]} marks those, {all:true} marks everything.
// An empty/invalid body is a 400, never an implicit mark-all:
// a malformed bell request must not silently clear the badge.
func (s *server) markNotificationsRead(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body struct {
		IDs []string `json:"ids"`
		All bool     `json:"all"`
	}
	if !decodeStrict(w, r, &body, 65536, false) {
		return
	}
	if !body.All && len(body.IDs) == 0 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if len(body.IDs) > 500 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	var err error
	if body.All {
		_, err = s.pool.Exec(r.Context(), `
			UPDATE notifications SET read_at = now()
			 WHERE user_id = $1 AND read_at IS NULL`, u.ID)
	} else {
		_, err = s.pool.Exec(r.Context(), `
			UPDATE notifications SET read_at = now()
			 WHERE user_id = $1 AND read_at IS NULL AND id = ANY($2::uuid[])`,
			u.ID, body.IDs)
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	var unread int64
	if err := s.pool.QueryRow(r.Context(), `
		SELECT COUNT(*) FROM notifications
		 WHERE user_id = $1 AND read_at IS NULL`, u.ID).Scan(&unread); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"unread_count": unread})
}

// notificationPreferences: GET /me/notification-preferences
func (s *server) getNotificationPreferences(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	rows, err := s.pool.Query(r.Context(), `
		SELECT category, enabled FROM notification_preferences
		 WHERE user_id = $1`, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	prefs := map[string]bool{}
	for _, category := range notificationCategories {
		prefs[category] = true
	}
	for rows.Next() {
		var category string
		var enabled bool
		if err := rows.Scan(&category, &enabled); err != nil {
			s.serverError(w, err)
			return
		}
		prefs[category] = enabled
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"preferences": prefs})
}

// updateNotificationPreference: PUT /me/notification-preferences/{category}
func (s *server) updateNotificationPreference(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	category := chi.URLParam(r, "category")
	if !validNotificationCategory(category) {
		writeError(w, http.StatusBadRequest, "invalid_category")
		return
	}
	var body struct {
		Enabled bool `json:"enabled"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if _, err := s.pool.Exec(r.Context(), `
		INSERT INTO notification_preferences (user_id, category, enabled, updated_at)
		VALUES ($1, $2, $3, now())
		ON CONFLICT (user_id, category)
		DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = now()`,
		u.ID, category, body.Enabled); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"category": category, "enabled": body.Enabled,
	})
}

// notifyNovelAuthor resolves a chapter's novel/author and notifies
// the author about reader activity on it. Best-effort like notify.
func (s *server) notifyNovelAuthor(ctx context.Context, chapterID, actorID, actorName, kind string) {
	var authorID, novelID, slug, title string
	var number int
	err := s.pool.QueryRow(ctx, `
		SELECT n.author_id::text, n.id::text, n.slug, n.title, c.number
		  FROM chapters c JOIN novels n ON n.id = c.novel_id
		 WHERE c.id = $1`, chapterID).Scan(&authorID, &novelID, &slug, &title, &number)
	if err != nil {
		return
	}
	// Editor suggestions deep-link straight into the chapter's
	// suggestion mode (the old /studio?view=comments landed in the
	// reader-comments inbox with no novel/chapter context).
	// comment_new lands on the chapter itself (the old
	// /studio?view=comments inbox left with Fanshub).
	category, href := "comments",
		"/novel/"+novelID+"/chapter/"+strconv.Itoa(number)
	if kind == "suggestion_new" {
		category = "suggestions"
		href = "/studio/write/" + slug + "/" + strconv.Itoa(number) + "?panel=suggestions"
	}
	s.notify(ctx, authorID, actorID, kind, category, href,
		map[string]any{
			"actor_name": actorName, "novel_title": title,
			"novel_id": novelID, "novel_slug": slug,
			"chapter_number": number,
		})
}

// notifyContractCounterparty notifies the other party of a
// marketplace contract about an event the actor just caused.
func (s *server) notifyContractCounterparty(ctx context.Context, contractID, actorID, actorName, kind string) {
	var writerID, workerID, title string
	err := s.pool.QueryRow(ctx, `
		SELECT c.writer_id::text, c.worker_id::text, n.title
		  FROM contracts c JOIN novels n ON n.id = c.novel_id
		 WHERE c.id = $1`, contractID).Scan(&writerID, &workerID, &title)
	if err != nil {
		return
	}
	recipient := writerID
	if actorID == writerID {
		recipient = workerID
	}
	s.notify(ctx, recipient, actorID, kind, "contracts",
		"/contracts/"+contractID,
		map[string]any{"actor_name": actorName, "novel_title": title})
}

// notifyChapterPublished fans a chapter_new notification out to
// every reader who saved the novel in their library, in one
// INSERT..SELECT. Callers invoke it after the publish commits,
// only on a not-live -> live transition (manual publish, a past
// scheduled_at going live, bulk publish, milestone acceptance).
// A future-scheduled chapter whose time merely passes is claimed
// by the scheduled-release sweeper (reader_features.go, 000065),
// which calls this same fan-out.
//
// Aggregation/dedup: at most one chapter_new per reader per
// chapter ever (matched on payload chapter_id, so unpublish +
// republish and renumbering cannot spam). The novel's author and
// the actor are excluded, the "chapters" preference is honoured,
// and the chapter must actually be live-visible on a public novel
// at notify time. Payload is display context only — never body
// text, locked or otherwise.
func (s *server) notifyChapterPublished(ctx context.Context, chapterID, actorID, actorName string) {
	if chapterID == "" || actorID == "" {
		return
	}
	_, _ = s.pool.Exec(ctx, `
		INSERT INTO notifications (user_id, actor_id, kind, category, href, payload)
		SELECT le.user_id, $2::uuid, 'chapter_new', 'chapters',
		       '/novel/' || n.id::text || '/chapter/' || c.number,
		       jsonb_build_object(
		         'novel_title', n.title,
		         'chapter_number', c.number,
		         'actor_name', $3::text,
		         'chapter_id', c.id::text,
		         'novel_id', n.id::text,
		         'novel_slug', n.slug)
		  FROM chapters c
		  JOIN novels n ON n.id = c.novel_id
		  JOIN library_entries le ON le.novel_id = n.id
		 WHERE c.id = $1
		   AND c.is_published
		   AND (c.scheduled_at IS NULL OR c.scheduled_at <= now())
		   AND n.is_public
		   AND (NOT `+adultNovelPredicate+`
		        OR EXISTS (SELECT 1 FROM users ru
		                    WHERE ru.id = le.user_id
		                      AND ru.show_adult_content))
		   AND le.user_id <> n.author_id
		   AND le.user_id <> $2::uuid
		   AND NOT EXISTS (
		     SELECT 1 FROM notification_preferences p
		      WHERE p.user_id = le.user_id
		        AND p.category = 'chapters' AND p.enabled = false)
		   AND NOT EXISTS (
		     SELECT 1 FROM notifications existing
		      WHERE existing.user_id = le.user_id
		        AND existing.kind = 'chapter_new'
		        AND existing.payload->>'chapter_id' = c.id::text)`,
		chapterID, actorID, actorName)
}

// notifyFanficOffer notifies one party of a fanfic license offer
// (created, accepted, rejected, countered). Best-effort like
// notify; the actor themself is never notified.
func (s *server) notifyFanficOffer(ctx context.Context, offerID, actorID, actorName, kind, recipientID string) {
	var origTitle, fanficTitle, fanficSlug, fanficID, origID string
	err := s.pool.QueryRow(ctx, `
		SELECT orig.title, fn.title, fn.slug, fn.id::text, orig.id::text
		  FROM fanfic_offers o
		  JOIN novels orig ON orig.id = o.original_novel_id
		  JOIN novels fn ON fn.id = o.fanfic_novel_id
		 WHERE o.id = $1`, offerID).Scan(&origTitle, &fanficTitle, &fanficSlug, &fanficID, &origID)
	if err != nil {
		return
	}
	s.notify(ctx, recipientID, actorID, kind, "fanfic",
		"/studio/writer?tab=offers&part=fanfic",
		map[string]any{
			"actor_name": actorName, "novel_title": origTitle,
			"novel_id":     origID,
			"fanfic_title": fanficTitle, "fanfic_slug": fanficSlug,
			"fanfic_novel_id": fanficID,
		})
}

// notifyCommentReply notifies the author of the parent comment
// that someone replied, deep-linking to the reply in the reader.
func (s *server) notifyCommentReply(ctx context.Context, commentID, recipientID string, actor user) {
	var novelID, slug, title string
	var number int
	var para *int
	err := s.pool.QueryRow(ctx, `
		SELECT n.id::text, n.slug, n.title, c.number, cm.paragraph_index
		  FROM comments cm
		  JOIN chapters c ON c.id = cm.chapter_id
		  JOIN novels n ON n.id = c.novel_id
		 WHERE cm.id = $1`, commentID).Scan(&novelID, &slug, &title, &number, &para)
	if err != nil {
		return
	}
	href := "/novel/" + novelID + "/chapter/" + strconv.Itoa(number) +
		"?comment=" + commentID
	if para != nil {
		href += "&paragraph=" + strconv.Itoa(*para)
	}
	href += "#comment-" + commentID
	s.notify(ctx, recipientID, actor.ID, "comment_reply", "comments", href,
		map[string]any{
			"actor_name": actor.DisplayName, "novel_title": title,
			"novel_id": novelID, "novel_slug": slug,
			"chapter_number": number,
		})
}
