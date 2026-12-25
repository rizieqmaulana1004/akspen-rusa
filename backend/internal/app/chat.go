package app

// Chat (Maulana, 2026-12-16): three lanes in one system —
//  1. support: any reader/creator <-> admin (staff reply from the
//     console, participant_b NULL, one thread per user);
//  2. creator <-> creator direct;
//  3. reader <-> creator direct.
// Reader<->reader direct chat is deliberately not offered (the
// platform bridges readers to creators, and it keeps spam surface
// small). Staff chat like members on the ordinary endpoints (an
// admin who writes is reachable as a creator); the support inbox
// itself stays in /admin/chat/*.
//
// Anti-spam basics, server-side: per-route rate limit, burst cap
// (20 msgs/min), duplicate-body cap, new-conversation cap
// (10/day), body length cap, block enforcement both ways, and
// reports landing in the console. Messages are append-only.

import (
	"context"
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

type chatPeer struct {
	ID             string  `json:"id"`
	DisplayName    string  `json:"display_name"`
	Username       *string `json:"username"`
	AvatarURL      *string `json:"avatar_url"`
	Classification string  `json:"classification"`
}

type chatConversation struct {
	ID          string    `json:"id"`
	Kind        string    `json:"kind"`
	Status      string    `json:"status"`
	Peer        *chatPeer `json:"peer"`
	LastBody    string    `json:"last_body"`
	LastAt      time.Time `json:"last_message_at"`
	LastFromMe  bool      `json:"last_from_me"`
	Unread      int       `json:"unread_count"`
	BlockedByMe bool      `json:"blocked_by_me"`
	BlockedMe   bool      `json:"blocked_me"`
	// PeerLastReadAt is when the other side last read this thread
	// (null = never): the direct peer, participant_a for staff
	// viewing support, or the newest staff read for a user viewing
	// their support thread. Drives "dibaca" ticks client-side.
	PeerLastReadAt *time.Time `json:"peer_last_read_at"`
	CreatedAt      time.Time  `json:"created_at"`
	participantA   string
	participantB   *string
}

type chatMessage struct {
	ID             string    `json:"id"`
	ConversationID string    `json:"conversation_id"`
	SenderID       string    `json:"sender_id"`
	SenderName     string    `json:"sender_name"`
	SenderIsStaff  bool      `json:"sender_is_staff"`
	Body           string    `json:"body"`
	CreatedAt      time.Time `json:"created_at"`
}

// chatAccess: may u see/post in this conversation? Participants for
// direct; the owner or any staff for support.
func chatAccess(u user, conv chatConversation) bool {
	if conv.Kind == "support" {
		return isAdmin(u) || conv.participantA == u.ID
	}
	return conv.participantA == u.ID ||
		(conv.participantB != nil && *conv.participantB == u.ID)
}

func (s *server) loadChatConversation(ctx context.Context, id string) (chatConversation, error) {
	var c chatConversation
	err := s.pool.QueryRow(ctx, `
		SELECT id::text, kind, status, participant_a::text,
		       participant_b::text, last_message_at, created_at
		  FROM chat_conversations WHERE id = $1`, id).
		Scan(&c.ID, &c.Kind, &c.Status, &c.participantA, &c.participantB,
			&c.LastAt, &c.CreatedAt)
	return c, err
}

// creatorActivitySQL is true when the user acts as a creator,
// whatever their registration account_type says: a reader account
// that became an author (role='author'), took a worker capability
// (editor/translator/illustrator/voice_over), or owns a novel is a
// creator for chat lanes. classifyUser alone returned "reader" for
// those accounts (account_type wins there), which made
// reader<->creator chat reject exactly the creators readers most
// want to reach.
const creatorActivitySQL = `(
	account_type = 'creator' OR role = 'author'
	OR EXISTS (SELECT 1 FROM user_capabilities uc WHERE uc.user_id = users.id)
	OR EXISTS (SELECT 1 FROM novels nv
	            WHERE nv.author_id = users.id AND nv.deleted_at IS NULL))`

func (s *server) isCreatorUser(ctx context.Context, userID string) bool {
	var creator bool
	_ = s.pool.QueryRow(ctx,
		`SELECT `+creatorActivitySQL+` FROM users
		  WHERE id = $1 AND deleted_at IS NULL`, userID).Scan(&creator)
	return creator
}

func (s *server) chatPeerOf(ctx context.Context, userID string) *chatPeer {
	var p chatPeer
	var role string
	var accountType *string
	var creator bool
	err := s.pool.QueryRow(ctx, `
		SELECT id::text, display_name, username::text, avatar_url,
		       role, account_type, `+creatorActivitySQL+`
		  FROM users WHERE id = $1 AND deleted_at IS NULL`, userID).
		Scan(&p.ID, &p.DisplayName, &p.Username, &p.AvatarURL, &role,
			&accountType, &creator)
	if err != nil {
		return nil
	}
	p.Classification = classifyUser(role, accountType, nil)
	if creator && p.Classification != "creator" {
		// Staff with creator activity (a book, a capability) are
		// reachable in the direct lane like any creator; pure
		// staff keep their admin classification and stay on the
		// support lane only.
		p.Classification = "creator"
	}
	return &p
}

// chatLikePattern escapes LIKE wildcards so q is always a literal
// substring (a bare "%" must not match every thread/person).
func chatLikePattern(q string) string {
	esc := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(q)
	return "%" + esc + "%"
}

// chatSuspendedActiveSQL: suspension currently in force for the
// users row aliased `alias` (suspended_at set and not yet expired).
// Mirrors the requireAuth suspension check.
func chatSuspendedActiveSQL(alias string) string {
	return "(" + alias + ".suspended_at IS NOT NULL AND (" +
		alias + ".suspended_until IS NULL OR " +
		alias + ".suspended_until > now()))"
}

// chatPeerID is the "other side" of a conversation for viewer u:
// the direct counterpart, participant_a for staff viewing support,
// and "" for a user viewing their own support thread (the peer is
// the staff team, not one person).
func chatPeerID(u user, conv chatConversation) string {
	if conv.Kind == "support" {
		if isAdmin(u) {
			return conv.participantA
		}
		return ""
	}
	if conv.participantA == u.ID && conv.participantB != nil {
		return *conv.participantB
	}
	return conv.participantA
}

// fillPeerLastRead sets conv.PeerLastReadAt for viewer u (see the
// field comment). Best-effort: a failed lookup leaves it null
// rather than failing the whole thread/inbox response.
func (s *server) fillPeerLastRead(ctx context.Context, u user, conv *chatConversation) {
	var at *time.Time
	var err error
	switch {
	case conv.Kind == "support" && !isAdmin(u):
		err = s.pool.QueryRow(ctx, `
			SELECT MAX(cr.last_read_at) FROM chat_reads cr
			  JOIN users su ON su.id = cr.user_id
			 WHERE cr.conversation_id = $1
			   AND su.role IN ('admin', 'super_admin')`, conv.ID).Scan(&at)
	default:
		peerID := chatPeerID(u, *conv)
		if peerID == "" {
			return
		}
		err = s.pool.QueryRow(ctx, `
			SELECT last_read_at FROM chat_reads
			 WHERE conversation_id = $1 AND user_id = $2`,
			conv.ID, peerID).Scan(&at)
		if errors.Is(err, pgx.ErrNoRows) {
			err = nil
		}
	}
	if err == nil {
		conv.PeerLastReadAt = at
	}
}

// listChatConversations: GET /chat/conversations — inbox, newest first.
func (s *server) listChatConversations(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	s.writeChatInbox(w, r, u, false)
}

// adminListChatConversations: GET /admin/chat/conversations —
// support inbox for staff (kind=support default; kind=all adds
// reported direct threads for moderation context).
func (s *server) adminListChatConversations(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	// Support threads carry private user messages: a stripped
	// custom-permission admin must not read them (or, with
	// kind=all, direct-thread previews) just for being staff.
	if !requireStaffAction(w, u, actionChatManage) {
		return
	}
	s.writeChatInbox(w, r, u, true)
}

// writeChatInbox serves both inboxes with search + pagination:
// ?q= matches the peer's display_name/username or the last
// message body (ILIKE, wildcards escaped), ?limit= defaults to 30
// (max 100), ?offset= pages through. Response carries total +
// has_more so clients can page without guessing. Order is
// last_message_at DESC with id as a stable tie-break.
func (s *server) writeChatInbox(w http.ResponseWriter, r *http.Request, u user, staff bool) {
	query := r.URL.Query()
	search := strings.TrimSpace(query.Get("q"))
	if utf8.RuneCountInString(search) > 100 {
		writeError(w, http.StatusBadRequest, "invalid_query")
		return
	}
	limit, offset := 30, 0
	if v := query.Get("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 {
			writeError(w, http.StatusBadRequest, "invalid_query")
			return
		}
		limit = min(n, 100)
	}
	if v := query.Get("offset"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 0 || n > 100000 {
			writeError(w, http.StatusBadRequest, "invalid_query")
			return
		}
		offset = n
	}
	pattern := ""
	if search != "" {
		pattern = chatLikePattern(search)
	}
	kindFilter := query.Get("kind")
	// $1 viewer, $2 staff?, $3 kind filter, $4 search pattern.
	// Peer for search/read purposes: direct counterpart,
	// participant_a for staff on support, NULL for a user on
	// support (their peer is the staff team; a staff sender's
	// name still matches below).
	peerExpr := `CASE WHEN c.kind = 'support'
	                   THEN CASE WHEN $2 THEN c.participant_a END
	                   WHEN c.participant_a = $1 THEN c.participant_b
	                   ELSE c.participant_a END`
	where := `
		 WHERE (CASE WHEN $2 THEN ($3 = 'all' OR c.kind = 'support')
		             ELSE (c.participant_a = $1 OR c.participant_b = $1) END)
		   AND ($4 = ''
		        OR EXISTS (SELECT 1 FROM users pu
		                    WHERE pu.id = (` + peerExpr + `)
		                      AND (pu.display_name ILIKE $4
		                           OR pu.username::text ILIKE $4))
		        OR (c.kind = 'support' AND NOT $2 AND EXISTS (
		              SELECT 1 FROM chat_messages sm
		                JOIN users su ON su.id = sm.sender_id
		               WHERE sm.conversation_id = c.id
		                 AND su.role IN ('admin', 'super_admin')
		                 AND (su.display_name ILIKE $4
		                      OR su.username::text ILIKE $4)))
		        OR COALESCE((SELECT body FROM chat_messages m
		                      WHERE m.conversation_id = c.id
		                      ORDER BY m.created_at DESC, m.id DESC
		                      LIMIT 1), '') ILIKE $4)`
	args := []any{u.ID, staff, kindFilter, pattern}
	var total int
	if err := s.pool.QueryRow(r.Context(),
		`SELECT COUNT(*) FROM chat_conversations c`+where, args...).
		Scan(&total); err != nil {
		s.serverError(w, err)
		return
	}
	rows, err := s.pool.Query(r.Context(), `
		SELECT c.id::text, c.kind, c.status, c.participant_a::text,
		       c.participant_b::text, c.last_message_at, c.created_at,
		       COALESCE(lm.body, ''), COALESCE(lm.sender_id::text, ''),
		       (SELECT COUNT(*) FROM chat_messages m
		         WHERE m.conversation_id = c.id
		           AND (CASE WHEN $2 THEN m.sender_id = c.participant_a
		                     ELSE m.sender_id <> $1 END)
		           AND m.created_at > COALESCE(
		                 (SELECT last_read_at FROM chat_reads
		                   WHERE conversation_id = c.id AND user_id = $1),
		                 'epoch'::timestamptz)),
		       CASE WHEN c.kind = 'support' AND NOT $2 THEN
		              (SELECT MAX(cr.last_read_at) FROM chat_reads cr
		                 JOIN users su ON su.id = cr.user_id
		                WHERE cr.conversation_id = c.id
		                  AND su.role IN ('admin', 'super_admin'))
		            ELSE
		              (SELECT last_read_at FROM chat_reads
		                WHERE conversation_id = c.id
		                  AND user_id = (`+peerExpr+`))
		       END
		  FROM chat_conversations c
		  LEFT JOIN LATERAL (
		        SELECT body, sender_id FROM chat_messages m
		         WHERE m.conversation_id = c.id
		         ORDER BY m.created_at DESC, m.id DESC LIMIT 1) lm
		    ON true`+where+`
		 ORDER BY c.last_message_at DESC, c.id DESC
		 LIMIT $5 OFFSET $6`,
		append(args, limit, offset)...)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	convs := []chatConversation{}
	peerIDs := []string{}
	peerOf := map[int]string{}
	for rows.Next() {
		var c chatConversation
		var lastSender string
		if err := rows.Scan(&c.ID, &c.Kind, &c.Status, &c.participantA,
			&c.participantB, &c.LastAt, &c.CreatedAt, &c.LastBody,
			&lastSender, &c.Unread, &c.PeerLastReadAt); err != nil {
			s.serverError(w, err)
			return
		}
		c.LastFromMe = lastSender == u.ID
		if peerID := chatPeerID(u, c); peerID != "" {
			peerOf[len(convs)] = peerID
			peerIDs = append(peerIDs, peerID)
		}
		convs = append(convs, c)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	// Batch peer profiles + block flags: the inbox used to run two
	// queries per conversation (up to 200 round-trips per load).
	// Classification uses creatorActivitySQL like chatPeerOf, so a
	// reader account that became an author shows as creator here
	// too, not just in the thread view.
	if len(peerIDs) > 0 {
		peers := map[string]*chatPeer{}
		prows, perr := s.pool.Query(r.Context(), `
			SELECT id::text, display_name, username::text, avatar_url,
			       role, account_type, `+creatorActivitySQL+`
			  FROM users WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`,
			peerIDs)
		if perr == nil {
			for prows.Next() {
				var peer chatPeer
				var role string
				var accountType *string
				var creator bool
				if prows.Scan(&peer.ID, &peer.DisplayName, &peer.Username,
					&peer.AvatarURL, &role, &accountType, &creator) == nil {
					peer.Classification = classifyUser(role, accountType, nil)
					if creator && peer.Classification == "reader" {
						peer.Classification = "creator"
					}
					cp := peer
					peers[peer.ID] = &cp
				}
			}
			prows.Close()
		}
		blockedByMe := map[string]bool{}
		blockedMe := map[string]bool{}
		brows, berr := s.pool.Query(r.Context(), `
			SELECT blocker_id::text, blocked_id::text FROM chat_blocks
			 WHERE (blocker_id = $1 AND blocked_id = ANY($2::uuid[]))
			    OR (blocked_id = $1 AND blocker_id = ANY($2::uuid[]))`,
			u.ID, peerIDs)
		if berr == nil {
			for brows.Next() {
				var blocker, blocked string
				if brows.Scan(&blocker, &blocked) == nil {
					if blocker == u.ID {
						blockedByMe[blocked] = true
					} else {
						blockedMe[blocker] = true
					}
				}
			}
			brows.Close()
		}
		for i, peerID := range peerOf {
			convs[i].Peer = peers[peerID]
			convs[i].BlockedByMe = blockedByMe[peerID]
			convs[i].BlockedMe = blockedMe[peerID]
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"conversations": convs,
		"has_more":      offset+len(convs) < total,
		"total":         total,
	})
}

// chatUnreadCount: GET /chat/unread-count (header badge).
func (s *server) chatUnreadCount(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var n int
	err := s.pool.QueryRow(r.Context(), `
		SELECT COUNT(*) FROM chat_messages m
		  JOIN chat_conversations c ON c.id = m.conversation_id
		 WHERE (c.participant_a = $1 OR c.participant_b = $1)
		   AND m.sender_id <> $1
		   AND m.created_at > COALESCE(
		         (SELECT last_read_at FROM chat_reads
		           WHERE conversation_id = c.id AND user_id = $1),
		         'epoch'::timestamptz)`, u.ID).Scan(&n)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"unread_count": n})
}

// searchChatPeople: GET /chat/people?q= — who can I start a chat
// with? Lane rules mirror startDirectChat: a creator may reach
// creators and readers, a reader only creators (reader<->reader
// stays closed). Empty q is creator discovery (newest first, max
// 20); q of 2+ chars searches display_name/username, and an exact
// username match (with or without "@", case-insensitive — the
// Instagram-style way Maulana asked for) always sorts first.
// Self, pure staff (no creator activity — support lane only), the
// platform system user, deleted and actively suspended accounts,
// and anyone in a block relationship with me (either direction)
// are never listed. Staff who write appear like any creator.
func (s *server) searchChatPeople(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	q = strings.TrimPrefix(q, "@")
	q = strings.TrimSpace(q)
	if utf8.RuneCountInString(q) > 100 {
		writeError(w, http.StatusBadRequest, "invalid_query")
		return
	}
	if q != "" && utf8.RuneCountInString(q) < 2 {
		writeJSON(w, http.StatusOK, map[string]any{"people": []chatPeer{}})
		return
	}
	meCreator := classificationForUser(u) == "creator" ||
		s.isCreatorUser(r.Context(), u.ID)
	// $1 me, $2 platform user, $3 pattern ('' = discovery),
	// $4 exact-username probe, $5 username-prefix pattern.
	// Discovery and the reader lane both restrict to creators;
	// only a creator searching by name also sees readers.
	creatorOnly := q == "" || !meCreator
	pattern, prefix := "", ""
	if q != "" {
		pattern = chatLikePattern(q)
		esc := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(q)
		prefix = esc + "%"
	}
	rows, err := s.pool.Query(r.Context(), `
		SELECT id::text, display_name, username::text, avatar_url,
		       role, account_type, `+creatorActivitySQL+`
		  FROM users
		 WHERE id <> $1 AND id <> $2
		   AND deleted_at IS NULL
		   AND (role NOT IN ('admin', 'super_admin') OR `+creatorActivitySQL+`)
		   AND NOT `+chatSuspendedActiveSQL("users")+`
		   AND NOT EXISTS (SELECT 1 FROM chat_blocks b
		                    WHERE (b.blocker_id = $1 AND b.blocked_id = users.id)
		                       OR (b.blocker_id = users.id AND b.blocked_id = $1))
		   AND (NOT $6 OR `+creatorActivitySQL+`)
		   AND ($3 = '' OR display_name ILIKE $3 OR username::text ILIKE $3)
		 ORDER BY (CASE WHEN $4 <> '' AND username IS NOT NULL
		                     AND lower(username::text) = lower($4)
		                THEN 0 ELSE 1 END),
		          (CASE WHEN $5 <> '' AND username::text ILIKE $5
		                THEN 0 ELSE 1 END),
		          (CASE WHEN $3 = '' THEN created_at END) DESC,
		          display_name ASC, id ASC
		 LIMIT 20`,
		u.ID, coins.PlatformUserID, pattern, q, prefix, creatorOnly)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	people := []chatPeer{}
	for rows.Next() {
		var p chatPeer
		var role string
		var accountType *string
		var creator bool
		if err := rows.Scan(&p.ID, &p.DisplayName, &p.Username,
			&p.AvatarURL, &role, &accountType, &creator); err != nil {
			s.serverError(w, err)
			return
		}
		p.Classification = classifyUser(role, accountType, nil)
		if creator && p.Classification != "creator" {
			p.Classification = "creator"
		}
		people = append(people, p)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"people": people})
}

// adminChatUnreadCount: GET /admin/chat/unread-count — console
// badge: support messages from users I have not read yet.
func (s *server) adminChatUnreadCount(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionChatManage) {
		return
	}
	var n int
	err := s.pool.QueryRow(r.Context(), `
		SELECT COUNT(*) FROM chat_messages m
		  JOIN chat_conversations c ON c.id = m.conversation_id
		 WHERE c.kind = 'support' AND m.sender_id = c.participant_a
		   AND m.created_at > COALESCE(
		         (SELECT last_read_at FROM chat_reads
		           WHERE conversation_id = c.id AND user_id = $1),
		         'epoch'::timestamptz)`, u.ID).Scan(&n)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"unread_count": n})
}

type chatStartBody struct {
	UserID string `json:"user_id"`
	Body   string `json:"body"`
}

// startSupportChat: POST /chat/support — get-or-create my support
// thread, optionally with a first message.
func (s *server) startSupportChat(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body chatStartBody
	if !decodeStrict(w, r, &body, 8192, true) {
		return
	}
	var id string
	err := s.pool.QueryRow(r.Context(), `
		INSERT INTO chat_conversations (kind, participant_a)
		VALUES ('support', $1)
		ON CONFLICT (participant_a) WHERE kind = 'support'
		DO UPDATE SET status = 'open'
		RETURNING id::text`, u.ID).Scan(&id)
	if err != nil {
		s.serverError(w, err)
		return
	}
	s.finishChatStart(w, r, u, id, body.Body)
}

// startDirectChat: POST /chat/direct {user_id, body?} —
// creator<->creator or reader<->creator only.
func (s *server) startDirectChat(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	var body chatStartBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	if !uuidRe.MatchString(body.UserID) || body.UserID == u.ID {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	peer := s.chatPeerOf(r.Context(), body.UserID)
	if peer == nil || peer.Classification == "admin" ||
		peer.Classification == "super_admin" {
		writeError(w, http.StatusNotFound, "user_not_found")
		return
	}
	if s.chatPeerUnavailable(r.Context(), body.UserID) {
		writeError(w, http.StatusForbidden, "chat_unavailable")
		return
	}
	meCreator := classificationForUser(u) == "creator" ||
		s.isCreatorUser(r.Context(), u.ID)
	peerCreator := peer.Classification == "creator"
	if !meCreator && !peerCreator {
		writeError(w, http.StatusForbidden, "chat_creator_required")
		return
	}
	if blocked, _ := s.chatBlockedEither(r.Context(), u.ID, body.UserID); blocked {
		writeError(w, http.StatusForbidden, "chat_blocked")
		return
	}
	a, b := u.ID, body.UserID
	if a > b {
		a, b = b, a
	}
	// New-conversation cap (anti-spam): only counts threads I start
	// today that do not exist yet.
	var exists bool
	_ = s.pool.QueryRow(r.Context(), `
		SELECT EXISTS (SELECT 1 FROM chat_conversations
		                WHERE kind = 'direct' AND participant_a = $1
		                  AND participant_b = $2)`, a, b).Scan(&exists)
	if !exists {
		// Only threads I actually started count: the first
		// message in the thread is mine. Threads other people
		// opened with me (a popular creator's inbox) must not
		// eat my allowance to start new ones.
		var started int
		_ = s.pool.QueryRow(r.Context(), `
			SELECT COUNT(*) FROM chat_conversations c
			 WHERE c.kind = 'direct'
			   AND (c.participant_a = $1 OR c.participant_b = $1)
			   AND c.created_at > now() - interval '1 day'
			   AND (SELECT m.sender_id FROM chat_messages m
			         WHERE m.conversation_id = c.id
			         ORDER BY m.created_at ASC, m.id ASC
			         LIMIT 1) = $1`, u.ID).Scan(&started)
		if started >= 10 {
			writeError(w, http.StatusTooManyRequests, "chat_rate_limited")
			return
		}
	}
	var id string
	err := s.pool.QueryRow(r.Context(), `
		INSERT INTO chat_conversations (kind, participant_a, participant_b)
		VALUES ('direct', $1, $2)
		ON CONFLICT (participant_a, participant_b) WHERE kind = 'direct'
		DO UPDATE SET last_message_at = chat_conversations.last_message_at
		RETURNING id::text`, a, b).Scan(&id)
	if err != nil {
		s.serverError(w, err)
		return
	}
	s.finishChatStart(w, r, u, id, body.Body)
}

func (s *server) finishChatStart(w http.ResponseWriter, r *http.Request, u user, convID, firstBody string) {
	if strings.TrimSpace(firstBody) != "" {
		if _, code := s.insertChatMessage(r.Context(), u, convID, firstBody); code != "" {
			status := http.StatusBadRequest
			if code == "chat_rate_limited" {
				status = http.StatusTooManyRequests
			}
			if code == "chat_blocked" || code == "chat_closed" ||
				code == "chat_unavailable" {
				status = http.StatusForbidden
			}
			writeError(w, status, code)
			return
		}
	}
	conv, err := s.loadChatConversation(r.Context(), convID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if peerID := chatPeerID(u, conv); peerID != "" {
		conv.Peer = s.chatPeerOf(r.Context(), peerID)
	}
	s.fillPeerLastRead(r.Context(), u, &conv)
	writeJSON(w, http.StatusOK, map[string]any{"conversation": conv})
}

// chatPeerUnavailable: the account is deleted or under an active
// suspension, so direct chat with it is closed (support stays
// open — a suspended user may still need help, and staff must
// still be able to answer).
func (s *server) chatPeerUnavailable(ctx context.Context, userID string) bool {
	var unavailable bool
	_ = s.pool.QueryRow(ctx, `
		SELECT deleted_at IS NOT NULL OR `+chatSuspendedActiveSQL("users")+`
		  FROM users WHERE id = $1`, userID).Scan(&unavailable)
	return unavailable
}

func (s *server) chatBlockedEither(ctx context.Context, x, y string) (bool, error) {
	var blocked bool
	err := s.pool.QueryRow(ctx, `
		SELECT EXISTS (SELECT 1 FROM chat_blocks
		                WHERE (blocker_id = $1 AND blocked_id = $2)
		                   OR (blocker_id = $2 AND blocked_id = $1))`,
		x, y).Scan(&blocked)
	return blocked, err
}

// insertChatMessage validates + stores one message, updates the
// thread timestamp, marks it read for the sender, and notifies the
// other side (throttled: one bell per thread per hour).
func (s *server) insertChatMessage(ctx context.Context, u user, convID, rawBody string) (chatMessage, string) {
	body := strings.TrimSpace(rawBody)
	if n := utf8.RuneCountInString(body); n < 1 || n > 2000 {
		return chatMessage{}, "invalid_body"
	}
	conv, err := s.loadChatConversation(ctx, convID)
	if err != nil || !chatAccess(u, conv) {
		return chatMessage{}, "chat_not_found"
	}
	if conv.Status == "closed" && !isAdmin(u) {
		return chatMessage{}, "chat_closed"
	}
	if conv.Kind == "direct" && conv.participantB != nil {
		if blocked, _ := s.chatBlockedEither(ctx, conv.participantA, *conv.participantB); blocked {
			return chatMessage{}, "chat_blocked"
		}
		// A suspended/deleted peer cannot receive direct
		// messages; support is exempt (see chatPeerUnavailable).
		if peerID := chatPeerID(u, conv); peerID != "" &&
			s.chatPeerUnavailable(ctx, peerID) {
			return chatMessage{}, "chat_unavailable"
		}
	}
	// Anti-spam: burst + identical-body flood.
	var burst, dupes int
	_ = s.pool.QueryRow(ctx, `
		SELECT COUNT(*) FILTER (WHERE created_at > now() - interval '1 minute'),
		       COUNT(*) FILTER (WHERE body = $2
		                          AND created_at > now() - interval '5 minutes')
		  FROM chat_messages WHERE sender_id = $1`, u.ID, body).
		Scan(&burst, &dupes)
	if burst >= 20 || dupes >= 3 {
		return chatMessage{}, "chat_rate_limited"
	}
	var m chatMessage
	err = s.pool.QueryRow(ctx, `
		INSERT INTO chat_messages (conversation_id, sender_id, body)
		VALUES ($1, $2, $3)
		RETURNING id::text, conversation_id::text, sender_id::text, body, created_at`,
		convID, u.ID, body).
		Scan(&m.ID, &m.ConversationID, &m.SenderID, &m.Body, &m.CreatedAt)
	if err != nil {
		return chatMessage{}, "server_error"
	}
	m.SenderName = u.DisplayName
	m.SenderIsStaff = isAdmin(u)
	_, _ = s.pool.Exec(ctx, `
		UPDATE chat_conversations SET last_message_at = now() WHERE id = $1`, convID)
	s.markChatRead(ctx, convID, u.ID)
	s.notifyChat(ctx, u, conv)
	return m, ""
}

func (s *server) notifyChat(ctx context.Context, sender user, conv chatConversation) {
	href := "/chat?c=" + conv.ID
	payload := map[string]any{"actor_name": sender.DisplayName}
	if conv.Kind == "support" {
		if isAdmin(sender) {
			s.notify(ctx, conv.participantA, sender.ID,
				"chat_message", "system", href, payload)
			return
		}
		// User -> support: bell every staff account, throttled per
		// thread so a chatty user cannot flood the console bell.
		var recent int
		_ = s.pool.QueryRow(ctx, `
			SELECT COUNT(*) FROM notifications
			 WHERE href = $1 AND created_at > now() - interval '1 hour'`,
			"/admin/chat?c="+conv.ID).Scan(&recent)
		if recent > 0 {
			return
		}
		rows, err := s.pool.Query(ctx, `
			SELECT id::text FROM users
			 WHERE role IN ('admin', 'super_admin') AND deleted_at IS NULL`)
		if err != nil {
			return
		}
		defer rows.Close()
		for rows.Next() {
			var staffID string
			if rows.Scan(&staffID) == nil {
				s.notify(ctx, staffID, sender.ID, "chat_message",
					"system", "/admin/chat?c="+conv.ID, payload)
			}
		}
		return
	}
	recipient := conv.participantA
	if recipient == sender.ID && conv.participantB != nil {
		recipient = *conv.participantB
	}
	var recent int
	_ = s.pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM notifications
		 WHERE user_id = $1 AND href = $2
		   AND created_at > now() - interval '1 hour'`,
		recipient, href).Scan(&recent)
	if recent == 0 {
		s.notify(ctx, recipient, sender.ID, "chat_message", "system", href, payload)
	}
}

func (s *server) markChatRead(ctx context.Context, convID, userID string) {
	_, _ = s.pool.Exec(ctx, `
		INSERT INTO chat_reads (conversation_id, user_id, last_read_at)
		VALUES ($1, $2, now())
		ON CONFLICT (conversation_id, user_id)
		DO UPDATE SET last_read_at = now()`, convID, userID)
}

// listChatMessages: GET /chat/conversations/{id}/messages
// (also /admin/chat/conversations/{id}/messages for staff).
func (s *server) listChatMessages(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if isAdmin(u) && !requireStaffAction(w, u, actionChatManage) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "chat_not_found")
		return
	}
	conv, err := s.loadChatConversation(r.Context(), id)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && !chatAccess(u, conv)) {
		writeError(w, http.StatusNotFound, "chat_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	limit := 100
	if raw := r.URL.Query().Get("limit"); raw != "" {
		if parsed, perr := strconv.Atoi(raw); perr == nil && parsed > 0 && parsed <= 200 {
			limit = parsed
		}
	}
	// Older-page cursor: ?before=<RFC3339Nano>|<message id> (the
	// oldest message the client already has). Without it a thread
	// longer than one page silently lost its beginning.
	var beforeAt *time.Time
	var beforeID any
	if raw := r.URL.Query().Get("before"); raw != "" {
		ts, mid, found := strings.Cut(raw, "|")
		at, perr := time.Parse(time.RFC3339Nano, ts)
		if !found || perr != nil || !uuidRe.MatchString(mid) {
			writeError(w, http.StatusBadRequest, "invalid_query")
			return
		}
		beforeAt, beforeID = &at, mid
	}
	rows, err := s.pool.Query(r.Context(), `
		SELECT m.id::text, m.conversation_id::text, m.sender_id::text,
		       u.display_name, u.role, m.body, m.created_at
		  FROM chat_messages m JOIN users u ON u.id = m.sender_id
		 WHERE m.conversation_id = $1
		   AND ($3::timestamptz IS NULL
		        OR (m.created_at, m.id) < ($3::timestamptz, $4::uuid))
		 ORDER BY m.created_at DESC, m.id DESC LIMIT $2`,
		id, limit+1, beforeAt, beforeID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	messages := []chatMessage{}
	for rows.Next() {
		var m chatMessage
		var role string
		if err := rows.Scan(&m.ID, &m.ConversationID, &m.SenderID,
			&m.SenderName, &role, &m.Body, &m.CreatedAt); err != nil {
			s.serverError(w, err)
			return
		}
		m.SenderIsStaff = role == "admin" || role == "super_admin"
		messages = append(messages, m)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	hasMore := len(messages) > limit
	if hasMore {
		messages = messages[:limit]
	}
	// Chronological for the thread view.
	for i, j := 0, len(messages)-1; i < j; i, j = i+1, j-1 {
		messages[i], messages[j] = messages[j], messages[i]
	}
	if beforeAt == nil {
		// Only the newest page marks the thread read; paging into
		// history must not clear unread newer messages.
		s.markChatRead(r.Context(), id, u.ID)
	}
	if peerID := chatPeerID(u, conv); peerID != "" {
		conv.Peer = s.chatPeerOf(r.Context(), peerID)
	}
	s.fillPeerLastRead(r.Context(), u, &conv)
	writeJSON(w, http.StatusOK, map[string]any{
		"conversation": conv, "messages": messages, "has_more": hasMore,
	})
}

// sendChatMessage: POST /chat/conversations/{id}/messages
// (also /admin/chat/conversations/{id}/messages).
func (s *server) sendChatMessage(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if isAdmin(u) && !requireStaffAction(w, u, actionChatManage) {
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "chat_not_found")
		return
	}
	var body struct {
		Body string `json:"body"`
	}
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	m, code := s.insertChatMessage(r.Context(), u, id, body.Body)
	if code != "" {
		status := http.StatusBadRequest
		switch code {
		case "chat_not_found":
			status = http.StatusNotFound
		case "chat_blocked", "chat_closed", "chat_unavailable":
			status = http.StatusForbidden
		case "chat_rate_limited":
			status = http.StatusTooManyRequests
		case "server_error":
			status = http.StatusInternalServerError
		}
		writeError(w, status, code)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"message": m})
}

// markChatConversationRead: POST /chat/conversations/{id}/read
func (s *server) markChatConversationRead(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	id := chi.URLParam(r, "id")
	conv, err := s.loadChatConversation(r.Context(), id)
	if err != nil || !chatAccess(u, conv) {
		writeError(w, http.StatusNotFound, "chat_not_found")
		return
	}
	s.markChatRead(r.Context(), id, u.ID)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// blockChatUser / unblockChatUser: POST|DELETE /chat/users/{id}/block
func (s *server) blockChatUser(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	target := chi.URLParam(r, "id")
	if !uuidRe.MatchString(target) || target == u.ID {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	peer := s.chatPeerOf(r.Context(), target)
	if peer == nil {
		writeError(w, http.StatusNotFound, "user_not_found")
		return
	}
	// Staff are reached through support, never blocked: blocking
	// an admin would silently cut the support lane.
	if peer.Classification == "admin" ||
		peer.Classification == "super_admin" {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if _, err := s.pool.Exec(r.Context(), `
		INSERT INTO chat_blocks (blocker_id, blocked_id) VALUES ($1, $2)
		ON CONFLICT DO NOTHING`, u.ID, target); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "blocked": true})
}

func (s *server) unblockChatUser(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	target := chi.URLParam(r, "id")
	if _, err := s.pool.Exec(r.Context(), `
		DELETE FROM chat_blocks WHERE blocker_id = $1 AND blocked_id = $2`,
		u.ID, target); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "blocked": false})
}

// reportChat: POST /chat/conversations/{id}/report {reason, message_id?}
// (also /admin/chat/conversations/{id}/report for staff reporting
// the user in a support thread).
func (s *server) reportChat(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if isAdmin(u) && !requireStaffAction(w, u, actionChatManage) {
		return
	}
	id := chi.URLParam(r, "id")
	conv, err := s.loadChatConversation(r.Context(), id)
	if err != nil || !chatAccess(u, conv) {
		writeError(w, http.StatusNotFound, "chat_not_found")
		return
	}
	var body struct {
		Reason    string `json:"reason"`
		MessageID string `json:"message_id"`
	}
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	body.Reason = strings.TrimSpace(body.Reason)
	if n := utf8.RuneCountInString(body.Reason); n < 3 || n > 1000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	var reported string
	switch {
	case conv.Kind == "direct":
		reported = chatPeerID(u, conv)
	case isAdmin(u):
		// Staff reporting the user who owns the support thread.
		reported = conv.participantA
	default:
		// User reporting support: the staff member who last
		// replied. Nobody has replied yet -> there is no one
		// to report, say so honestly instead of reporting self.
		err := s.pool.QueryRow(r.Context(), `
			SELECT m.sender_id::text FROM chat_messages m
			  JOIN users su ON su.id = m.sender_id
			 WHERE m.conversation_id = $1
			   AND su.role IN ('admin', 'super_admin')
			 ORDER BY m.created_at DESC, m.id DESC LIMIT 1`, id).
			Scan(&reported)
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
		if err != nil {
			s.serverError(w, err)
			return
		}
	}
	if reported == "" || reported == u.ID {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	var messageID any
	if body.MessageID != "" {
		// The reported message must belong to THIS conversation;
		// otherwise a report could pin an unrelated message id
		// into the moderation queue as false evidence.
		var belongs bool
		if uuidRe.MatchString(body.MessageID) {
			_ = s.pool.QueryRow(r.Context(), `
				SELECT EXISTS (SELECT 1 FROM chat_messages
				                WHERE id = $1 AND conversation_id = $2)`,
				body.MessageID, id).Scan(&belongs)
		}
		if !belongs {
			writeError(w, http.StatusBadRequest, "invalid_body")
			return
		}
		messageID = body.MessageID
	}
	var reportID string
	err = s.pool.QueryRow(r.Context(), `
		INSERT INTO chat_reports
		  (reporter_id, reported_id, conversation_id, message_id, reason)
		VALUES ($1, $2, $3, $4, $5) RETURNING id::text`,
		u.ID, reported, id, messageID, body.Reason).Scan(&reportID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"report_id": reportID})
}

// --- Staff console: support inbox + chat reports -------------------

// adminSetChatStatus: POST /admin/chat/conversations/{id}/status
func (s *server) adminSetChatStatus(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionChatManage) {
		return
	}
	id := chi.URLParam(r, "id")
	var body struct {
		Status string `json:"status"`
	}
	if !decodeStrict(w, r, &body, 1024, false) {
		return
	}
	if body.Status != "open" && body.Status != "closed" {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	tag, err := s.pool.Exec(r.Context(), `
		UPDATE chat_conversations SET status = $2
		 WHERE id = $1 AND kind = 'support'`, id, body.Status)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "chat_not_found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "status": body.Status})
}

type chatReport struct {
	ID             string    `json:"id"`
	ReporterName   string    `json:"reporter_name"`
	ReportedID     string    `json:"reported_id"`
	ReportedName   string    `json:"reported_name"`
	ConversationID *string   `json:"conversation_id"`
	Reason         string    `json:"reason"`
	Status         string    `json:"status"`
	CreatedAt      time.Time `json:"created_at"`
}

// adminListChatReports: GET /admin/chat/reports
func (s *server) adminListChatReports(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionChatManage) {
		return
	}
	rows, err := s.pool.Query(r.Context(), `
		SELECT r.id::text, ru.display_name, r.reported_id::text,
		       du.display_name, r.conversation_id::text, r.reason,
		       r.status, r.created_at
		  FROM chat_reports r
		  JOIN users ru ON ru.id = r.reporter_id
		  JOIN users du ON du.id = r.reported_id
		 ORDER BY (r.status = 'open') DESC, r.created_at DESC
		 LIMIT 100`)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	reports := []chatReport{}
	for rows.Next() {
		var rep chatReport
		if err := rows.Scan(&rep.ID, &rep.ReporterName, &rep.ReportedID,
			&rep.ReportedName, &rep.ConversationID, &rep.Reason,
			&rep.Status, &rep.CreatedAt); err != nil {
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

// adminResolveChatReport: POST /admin/chat/reports/{id}/resolve
func (s *server) adminResolveChatReport(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionChatManage) {
		return
	}
	id := chi.URLParam(r, "id")
	var body struct {
		Status string `json:"status"`
	}
	if !decodeStrict(w, r, &body, 1024, false) {
		return
	}
	if body.Status != "actioned" && body.Status != "dismissed" {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	tag, err := s.pool.Exec(r.Context(), `
		UPDATE chat_reports
		   SET status = $2, resolved_by = $3, resolved_at = now()
		 WHERE id = $1`, id, body.Status, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "chat_not_found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "status": body.Status})
}
