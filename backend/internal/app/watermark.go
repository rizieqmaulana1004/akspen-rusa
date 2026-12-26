package app

// Per-reader chapter watermark + behavior signals (2026-12-18).
//
// Watermark: every served chapter carries a token that is an
// HMAC of (user, chapter) under the signal key — never a raw user
// id. The reader embeds it invisibly between paragraphs, so text
// lifted by copy/scrape can be traced back through the staff-only
// lookup below. Deterrent + tracing, not absolute protection:
// OCR/screenshot/retyping strips it, which is why the real
// protection stays server-side (login, paywall, throttle).
//
// Behavior signals: the reader reports repeated copy/context-menu
// attempts on its OWN account only (auth + rate limit, kind
// allowlist). They land in user_signals as evidence for the
// anti-abuse review queue; admin decides, nothing auto-bans.

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

var watermarkTokenRe = regexp.MustCompile(`^[a-f0-9]{16}$`)

// chapterWatermarkToken derives the stable per-reader token.
func (s *server) chapterWatermarkToken(userID, chapterID string) string {
	mac := hmac.New(sha256.New, []byte(s.signalEncryptionKey()))
	mac.Write([]byte("novelovia-watermark:" + userID + ":" + chapterID))
	return hex.EncodeToString(mac.Sum(nil))[:16]
}

// recordChapterWatermark upserts the token mapping (best-effort:
// a failure must never block reading).
func (s *server) recordChapterWatermark(userID, chapterID, token string) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_, _ = s.pool.Exec(ctx,
		`INSERT INTO chapter_watermarks (token, user_id, chapter_id)
		 VALUES ($1, $2::uuid, $3::uuid)
		 ON CONFLICT (token) DO UPDATE
		   SET last_seen_at = now(),
		       seen_count = chapter_watermarks.seen_count + 1`,
		token, userID, chapterID)
}

// adminWatermarkLookup: GET /admin/abuse/watermark/{token}
// Staff-only trace of a leaked-text token to account + chapter.
func (s *server) adminWatermarkLookup(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionFlagsResolve) {
		return
	}
	token := strings.ToLower(strings.TrimSpace(chi.URLParam(r, "token")))
	if !watermarkTokenRe.MatchString(token) {
		writeError(w, http.StatusNotFound, "watermark_not_found")
		return
	}
	var userID, displayName, email, novelSlug, novelTitle string
	var chapterNumber int
	var firstSeen, lastSeen time.Time
	var seenCount int
	err := s.pool.QueryRow(r.Context(),
		`SELECT cw.user_id::text, `+staffDisplayNameSQL+`, u.email::text,
		        n.slug, n.title, c.number,
		        cw.first_seen_at, cw.last_seen_at, cw.seen_count
		   FROM chapter_watermarks cw
		   JOIN users u ON u.id = cw.user_id
		   JOIN chapters c ON c.id = cw.chapter_id
		   JOIN novels n ON n.id = c.novel_id
		  WHERE cw.token = $1`, token).
		Scan(&userID, &displayName, &email, &novelSlug, &novelTitle,
			&chapterNumber, &firstSeen, &lastSeen, &seenCount)
	if err == pgx.ErrNoRows {
		writeError(w, http.StatusNotFound, "watermark_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"token":          token,
		"user_id":        userID,
		"display_name":   displayName,
		"email":          email,
		"novel_slug":     novelSlug,
		"novel_title":    novelTitle,
		"chapter_number": chapterNumber,
		"first_seen_at":  firstSeen,
		"last_seen_at":   lastSeen,
		"seen_count":     seenCount,
	})
}

type behaviorSignalBody struct {
	Kind      string `json:"kind"`
	ChapterID string `json:"chapter_id"`
	// AKSPEN RUSA: tempat percobaan copas + cuplikan teks yang
	// dicoba disalin, buat deteksi copas dashboard admin.
	Path      string `json:"path"`
	PageTitle string `json:"page_title"`
	Snippet   string `json:"snippet"`
}

// behaviorSignal: POST /me/behavior-signal
// Own-account only (the caller is always the subject), kind
// allowlist, rate-limited at the route. Records evidence in
// user_signals; repeated attempts across days are what the
// review queue weighs — a single signal punishes nobody.
func (s *server) behaviorSignal(w http.ResponseWriter, r *http.Request) {
	u, ok := userFromContext(r.Context())
	if !ok {
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	var body behaviorSignalBody
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	switch body.Kind {
	case "copy_attempt", "context_menu", "devtools":
	default:
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	value := strings.TrimSpace(body.ChapterID)
	if value != "" && !uuidRe.MatchString(value) {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	if value == "" {
		value = "reader"
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	s.recordSignal(ctx, u.ID, body.Kind, value,
		requestCountry(r), vpnSuspected(r),
		r.Header.Get("X-Adblock-Suspected") == "1")
	// Log event copas (best-effort): lokasi + cuplikan buat
	// dashboard admin. Dipotong keras di server.
	clip := func(v string, n int) string {
		v = strings.Join(strings.Fields(v), " ")
		if len([]rune(v)) > n {
			v = string([]rune(v)[:n])
		}
		return v
	}
	_, _ = s.pool.Exec(ctx,
		`INSERT INTO akspen_copas_events (user_id, kind, path, page_title, snippet)
		 VALUES ($1::uuid, $2, $3, $4, $5)`,
		u.ID, body.Kind, clip(body.Path, 300), clip(body.PageTitle, 200), clip(body.Snippet, 500))
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}
