package coins

// HTTP handlers for COIN_SPEC.md §5 — the layer that was still missing
// after the ledger (coins.go) was tested. Standard library only
// (net/http ServeMux, Go 1.22+ patterns), so "dia" can mount Routes()
// in the Chi backend as-is or copy the handlers into Chi routes.
//
// Security rules carried over from the spec:
//   - No handler accepts an amount (or a user_id) from the client.
//     Bodies are decoded with DisallowUnknownFields, so a body like
//     {"amount": 9999} is a 400, not a grant. Amounts are the server
//     constants below (COIN_SPEC §2 defaults, still changeable).
//   - The user comes only from Handler.Auth, which the backend wires
//     to its session/JWT middleware. There is deliberately no default:
//     a nil Auth answers 501 instead of trusting a header.
//   - Read rewards require heartbeat proof (§3): >= 2 heartbeats,
//     >= 25s apart, scroll monotonic and >= 80%, session duration
//     >= max(60s, 30s per 1000 words), session <= 4h old.
//   - Rate limiting (§3: heartbeat 3/min/user, check-in 5/day/user,
//     unlock 30/min/user) stays with the backend's Redis limiter —
//     mount these routes behind it. The 25s heartbeat gap is also
//     enforced here in the DB, so it holds even without Redis.
//
// Not included, on purpose: payment webhook (§4 — provider undecided,
// COIN_SPEC §0 no. 3) and admin adjust/abuse-flag endpoints (§5 —
// need the backend's admin role check).
//
// Fase 1 adaptation (copied from workspace/aksara-coin/go): the schema now
// has chapters.is_locked / unlock_cost_coins and chapter_unlocks, so
// unlock checks the chapter state and records the entitlement atomically
// with the spend (UnlockChapterWithEntitlement), and heartbeat/complete
// verify the user may actually access the chapter (free, unlocked, the
// novel's author, or admin) before creating or crediting a session.

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"novelovia/backend/internal/dberr"
)

// Authenticator returns the logged-in user's ID for a request.
// Wire it to the backend's auth middleware; ok=false means 401.
type Authenticator func(r *http.Request) (userID string, ok bool)

// Handler serves the coin endpoints. Zero amounts fall back to the
// COIN_SPEC §2 defaults. Now is injectable for tests; nil = time.Now.
type Handler struct {
	DB   *sql.DB
	Auth Authenticator
	Now  func() time.Time

	CheckinAmount int64
	ReadReward    int64
	DailyReadCap  int64
	// UnlockCost is kept for compatibility; the actual price charged is
	// the chapter's own unlock_cost_coins (server-side, default 10).
	UnlockCost int64
	// Rates, when set, supplies live console-managed amounts
	// (checkin, read reward, daily read cap) per request; zero
	// values fall back to the fields/defaults above. Wired by the
	// app server from platform_settings (000047).
	Rates func(ctx context.Context) (checkin, readReward, dailyReadCap int64)
}

func (h Handler) now() time.Time {
	if h.Now != nil {
		return h.Now()
	}
	return time.Now()
}

func (h Handler) amounts(ctx context.Context) (checkin, readReward, dailyCap int64) {
	checkin, readReward, dailyCap = h.CheckinAmount, h.ReadReward, h.DailyReadCap
	if h.Rates != nil {
		// Console rates are exact: 0 disables that reward.
		return h.Rates(ctx)
	}
	if checkin == 0 {
		checkin = DefaultCheckinAmount
	}
	if readReward == 0 {
		readReward = DefaultReadReward
	}
	if dailyCap == 0 {
		dailyCap = DefaultDailyReadCap
	}
	return checkin, readReward, dailyCap
}
func (h Handler) checkinAmount(ctx context.Context) int64 {
	c, _, _ := h.amounts(ctx)
	return c
}
func (h Handler) readReward(ctx context.Context) int64 {
	_, r, _ := h.amounts(ctx)
	return r
}
func (h Handler) dailyReadCap(ctx context.Context) int64 {
	_, _, d := h.amounts(ctx)
	return d
}
func (h Handler) unlockCost() int64 {
	if h.UnlockCost != 0 {
		return h.UnlockCost
	}
	return DefaultUnlockCost
}

// Routes returns the §5 user endpoints as one http.Handler.
func (h Handler) Routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /api/v1/coins/check-in", h.withUser(h.checkIn))
	mux.HandleFunc("GET /api/v1/me/coins", h.withUser(h.meCoins))
	mux.HandleFunc("POST /api/v1/reading/heartbeat", h.withUser(h.heartbeat))
	mux.HandleFunc("POST /api/v1/reading/complete", h.withUser(h.complete))
	mux.HandleFunc("POST /api/v1/chapters/{id}/unlock", h.withUser(h.unlock))
	return mux
}

type userHandler func(w http.ResponseWriter, r *http.Request, userID string)

func (h Handler) withUser(next userHandler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if h.Auth == nil {
			writeError(w, http.StatusNotImplemented, "auth_not_configured", nil)
			return
		}
		userID, ok := h.Auth(r)
		if !ok || userID == "" {
			writeError(w, http.StatusUnauthorized, "unauthorized", nil)
			return
		}
		next(w, r, userID)
	}
}

// errorMessagesID mirrors the app package's human messages for the
// codes this package emits, so every error body carries the same
// {"error": code, "message": "..."} shape.
var errorMessagesID = map[string]string{
	"auth_not_configured":         "Autentikasi belum dikonfigurasi di server ini.",
	"unauthorized":                "Sesi berakhir. Masuk kembali untuk melanjutkan.",
	"invalid_body":                "Ada isian yang belum valid. Periksa kembali.",
	"database_unavailable":        "Database tidak terjangkau. Coba lagi beberapa saat lagi.",
	"internal":                    "Server mengalami gangguan. Coba lagi beberapa saat lagi.",
	"chapter_not_found":           "Bab tidak ditemukan.",
	"chapter_locked":              "Bab ini Terkunci.",
	"price_changed":               "Harga Bab ini baru saja berubah. Periksa harga terbarunya.",
	"email_verification_required": "Verifikasi email terlebih dahulu untuk membuka Bab berbayar, atau tunggu hingga akun berusia 24 jam.",
	"insufficient_balance":        "Saldo Koin belum mencukupi.",
	"session_not_found":           "Sesi baca tidak ditemukan.",
	"session_closed":              "Sesi baca sudah ditutup.",
	"session_expired":             "Sesi baca kedaluwarsa. Muat ulang Bab untuk memulai sesi baru.",
	"heartbeat_too_fast":          "Sinyal baca dikirim terlalu cepat.",
	"scroll_regressed":            "Posisi baca tidak valid.",
}

func writeError(w http.ResponseWriter, status int, code string, extra map[string]any) {
	body := map[string]any{"error": code, "message": errorMessagesID[code]}
	for k, v := range extra {
		body[k] = v
	}
	writeJSON(w, status, body)
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

// decodeStrict reads one JSON object and rejects unknown fields —
// that is what makes {"amount": ...} a 400 instead of a grant.
// An empty body is allowed only when allowEmpty is true.
func decodeStrict(w http.ResponseWriter, r *http.Request, dst any, allowEmpty bool) bool {
	r.Body = http.MaxBytesReader(w, r.Body, 8192)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		if allowEmpty && errors.Is(err, io.EOF) {
			return true
		}
		writeError(w, http.StatusBadRequest, "invalid_body", nil)
		return false
	}
	if dec.More() {
		writeError(w, http.StatusBadRequest, "invalid_body", nil)
		return false
	}
	return true
}

func (h Handler) serverError(w http.ResponseWriter, err error) {
	// Client disconnect: peer is gone, stay silent. Transient
	// pooler/database failure: retryable 503, not a generic 500.
	// Never leak DB errors (they name tables/columns) either way.
	if dberr.IsCanceled(err) {
		w.WriteHeader(499) // client closed request; no body
		return
	}
	if dberr.IsTransient(err) {
		w.Header().Set("Retry-After", "2")
		writeError(w, http.StatusServiceUnavailable, "database_unavailable", nil)
		return
	}
	writeError(w, http.StatusInternalServerError, "internal", nil)
}

// rewardHeld reports whether an admin-confirmed abuse flag holds this
// user's free-coin rewards (check-in + read reward). Open flags are
// only a review queue — one fast heartbeat must not silently ban a
// user from rewards before a human looks at it.
func (h Handler) rewardHeld(ctx context.Context, userID string) bool {
	var held bool
	err := h.DB.QueryRowContext(ctx,
		`SELECT EXISTS (SELECT 1 FROM coin_abuse_flags
		                 WHERE user_id = $1 AND status = 'confirmed')`,
		userID).Scan(&held)
	return err == nil && held
}

// POST /api/v1/coins/check-in — standalone handler, idempotent per
// WIB day, no body. The Novelovia app does NOT mount this route:
// it serves /coins/check-in from the unified streak check-in core
// (app.performCheckIn) so the two paths cannot both pay.
func (h Handler) checkIn(w http.ResponseWriter, r *http.Request, userID string) {
	var body struct{}
	if !decodeStrict(w, r, &body, true) {
		return
	}
	if h.rewardHeld(r.Context(), userID) {
		var balance int64
		_ = h.DB.QueryRowContext(r.Context(),
			`SELECT COALESCE(SUM(amount),0) FROM coin_ledger WHERE user_id = $1`, userID).Scan(&balance)
		writeJSON(w, http.StatusOK, map[string]any{
			"balance": balance, "granted": false, "amount": 0, "reason": "account_flagged",
		})
		return
	}
	balance, granted, err := CheckIn(r.Context(), h.DB, userID, h.checkinAmount(r.Context()))
	if err != nil {
		h.serverError(w, err)
		return
	}
	amount := int64(0)
	if granted {
		amount = h.checkinAmount(r.Context())
	}
	resp := map[string]any{"balance": balance, "granted": granted, "amount": amount}
	if !granted {
		resp["reason"] = "already_checked_in"
	}
	writeJSON(w, http.StatusOK, resp)
}

// GET /api/v1/me/coins?limit=&offset= — balance + own ledger page.
func (h Handler) meCoins(w http.ResponseWriter, r *http.Request, userID string) {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	if limit <= 0 || limit > 100 {
		limit = 20
	}
	offset, _ := strconv.Atoi(r.URL.Query().Get("offset"))
	if offset < 0 || offset > 100000 {
		offset = 0
	}
	ctx := r.Context()
	// Balance from the ledger (single source of truth), plus the
	// state the header/check-in UI needs so it never has to guess:
	// whether today's check-in already landed and how much of the
	// daily read-reward cap is used.
	var balance, readEarnedToday int64
	var checkedInToday bool
	loc, locErr := time.LoadLocation(WIB)
	if locErr != nil {
		loc = time.UTC
	}
	dayKey := "checkin:" + userID + ":" + h.now().In(loc).Format("2006-01-02")
	err := h.DB.QueryRowContext(ctx,
		`SELECT COALESCE((SELECT SUM(amount) FROM coin_ledger WHERE user_id = $1), 0),
		        EXISTS (SELECT 1 FROM coin_ledger
		                 WHERE user_id = $1 AND idempotency_key = $2),
		        COALESCE((SELECT SUM(amount) FROM coin_ledger
		                   WHERE user_id = $1 AND kind = 'read_reward'
		                     AND created_at >= $3), 0)`,
		userID, dayKey, dayStartWIB()).Scan(&balance, &checkedInToday, &readEarnedToday)
	if err != nil {
		h.serverError(w, err)
		return
	}
	_, paidBalance, freeBalance, err := BalanceSplit(ctx, h.DB, userID)
	if err != nil {
		h.serverError(w, err)
		return
	}
	rows, err := h.DB.QueryContext(ctx,
		`SELECT amount, kind, balance_after, paid_amount, free_amount, created_at FROM coin_ledger
		  WHERE user_id = $1 ORDER BY created_at DESC, id DESC
		  LIMIT $2 OFFSET $3`, userID, limit, offset)
	if err != nil {
		h.serverError(w, err)
		return
	}
	defer rows.Close()
	type entry struct {
		Amount       int64     `json:"amount"`
		PaidAmount   int64     `json:"paid_amount"`
		FreeAmount   int64     `json:"free_amount"`
		Kind         string    `json:"kind"`
		BalanceAfter int64     `json:"balance_after"`
		CreatedAt    time.Time `json:"created_at"`
	}
	ledger := []entry{}
	for rows.Next() {
		var e entry
		if err := rows.Scan(&e.Amount, &e.Kind, &e.BalanceAfter,
			&e.PaidAmount, &e.FreeAmount, &e.CreatedAt); err != nil {
			h.serverError(w, err)
			return
		}
		ledger = append(ledger, e)
	}
	if err := rows.Err(); err != nil {
		h.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"balance": balance, "paid_balance": paidBalance,
		"free_balance": freeBalance, "ledger": ledger,
		"checked_in_today":   checkedInToday,
		"checkin_amount":     h.checkinAmount(r.Context()),
		"read_reward_amount": h.readReward(r.Context()),
		"read_earned_today":  readEarnedToday,
		"daily_read_cap":     h.dailyReadCap(r.Context()),
	})
}

// POST /api/v1/chapters/{id}/unlock — checks the chapter is published,
// then spends + records the chapter_unlocks entitlement atomically.
// Free chapter / author / admin / already entitled: no charge.
//
// The body may carry expected_price: the price the reader saw and
// confirmed. It is never the amount charged (that is always the
// chapter's server-side price) — it only guards against the price
// having changed between rendering the paywall and tapping unlock,
// which answers 409 price_changed with the current cost and charges
// nothing. A fresh (< 24h) email-unverified account gets
// 403 email_verification_required for paid chapters (sybil gate);
// check-in/read rewards still accrue in the meantime.
func (h Handler) unlock(w http.ResponseWriter, r *http.Request, userID string) {
	var body struct {
		ExpectedPrice *int64 `json:"expected_price"`
	}
	if !decodeStrict(w, r, &body, true) {
		return
	}
	if body.ExpectedPrice != nil && *body.ExpectedPrice < 0 {
		writeError(w, http.StatusBadRequest, "invalid_body", nil)
		return
	}
	res, err := UnlockChapterWithEntitlementExpected(r.Context(), h.DB, userID,
		r.PathValue("id"), body.ExpectedPrice)
	if errors.Is(err, ErrChapterNotFound) {
		writeError(w, http.StatusNotFound, "chapter_not_found", nil)
		return
	}
	if errors.Is(err, ErrPriceChanged) {
		writeJSON(w, http.StatusConflict, map[string]any{
			"error": "price_changed", "message": errorMessagesID["price_changed"], "cost": res.Cost,
			"expected_price": *body.ExpectedPrice, "balance": res.Balance,
		})
		return
	}
	if errors.Is(err, ErrEmailVerificationRequired) {
		writeJSON(w, http.StatusForbidden, map[string]any{
			"error": "email_verification_required", "message": errorMessagesID["email_verification_required"], "cost": res.Cost,
			"balance": res.Balance,
		})
		return
	}
	if errors.Is(err, ErrInsufficientBalance) {
		writeJSON(w, http.StatusPaymentRequired, map[string]any{
			"error": "insufficient_balance", "message": errorMessagesID["insufficient_balance"], "cost": res.Cost,
			"balance": res.Balance, "shortfall": res.Cost - res.Balance,
		})
		return
	}
	if err != nil {
		h.serverError(w, err)
		return
	}
	_, paidBalance, freeBalance, _ := BalanceSplit(r.Context(), h.DB, userID)
	writeJSON(w, http.StatusOK, map[string]any{
		"balance": res.Balance, "paid_balance": paidBalance,
		"free_balance":     freeBalance,
		"unlocked":         true,
		"already_unlocked": res.AlreadyUnlocked, "cost": res.Cost,
		"charged": res.Charged,
	})
}

// rowQuerier is satisfied by both *sql.DB and *sql.Tx.
type rowQuerier interface {
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

// chapterAccess reports whether the chapter exists (published) and whether
// this user may read it: free chapter, existing chapter_unlocks
// entitlement, the novel's author, or an admin. Unpublished chapters count
// as not found. A malformed chapter ID also counts as not found.
func chapterAccess(ctx context.Context, q rowQuerier, userID, chapterID string) (exists, allowed bool) {
	exists, allowed, _, _ = chapterAccessInfo(ctx, q, userID, chapterID)
	return exists, allowed
}

// chapterAccessInfo is chapterAccess plus the novel author and the
// caller's role, so reward crediting can refuse self-reads.
func chapterAccessInfo(ctx context.Context, q rowQuerier, userID, chapterID string) (exists, allowed bool, authorID, role string) {
	var locked, published, entitled bool
	var unlockCost int64
	err := q.QueryRowContext(ctx,
		`SELECT c.is_locked, c.unlock_cost_coins,
		        c.is_published
		          -- Moderation/deletion/adult gates mirror the
		          -- reader: no paying for, or earning read
		          -- rewards on, hidden or 18+-gated chapters.
		          AND c.deleted_at IS NULL AND n.deleted_at IS NULL
		          AND (n.takedown_at IS NULL OR n.author_id = $2
		               OR u.role IN ('admin', 'super_admin'))
		          AND (c.moderation_hidden_at IS NULL OR n.author_id = $2
		               OR u.role IN ('admin', 'super_admin'))
		          AND (u.show_adult_content OR n.author_id = $2
		               OR u.role IN ('admin', 'super_admin')
		               OR NOT EXISTS (SELECT 1 FROM novel_tags nt
		                               JOIN tags t ON t.id = nt.tag_id
		                              WHERE nt.novel_id = n.id
		                                AND t.facet = 'age_rating'
		                                AND (t.slug = 'age-18' OR t.label_id = '18+')))
		          AND (c.scheduled_at IS NULL OR c.scheduled_at <= now()
		               OR n.author_id = $2
		               OR u.role IN ('admin', 'super_admin'))
		          AND ((n.is_public AND (n.fanfic_of_novel_id IS NULL
		               OR n.fanfic_status = 'accepted'))
		               OR n.author_id = $2
		               OR fo.author_id = $2
		               OR u.role IN ('admin', 'super_admin')),
		        n.author_id, u.role,
		        EXISTS (SELECT 1 FROM chapter_unlocks cu
		                 WHERE cu.user_id = $2 AND cu.chapter_id = c.id)
		   FROM chapters c
		   JOIN novels n ON n.id = c.novel_id
		   LEFT JOIN novels fo ON fo.id = n.fanfic_of_novel_id
		   JOIN users u ON u.id = $2
		  WHERE c.id = $1`, chapterID, userID).
		Scan(&locked, &unlockCost, &published, &authorID, &role, &entitled)
	if err != nil || !published {
		return false, false, "", ""
	}
	// Fail-closed: priced = paywalled even if is_locked was lost.
	return true, !(locked || unlockCost > 0) || entitled || authorID == userID || (role == "admin" || role == "super_admin"), authorID, role
}

// requireChapterAccess writes 404/403 and returns false when the user may
// not read the chapter. Locked responses carry no content, ever.
func (h Handler) requireChapterAccess(w http.ResponseWriter, r *http.Request, userID, chapterID string) bool {
	exists, allowed := chapterAccess(r.Context(), h.DB, userID, chapterID)
	if !exists {
		writeError(w, http.StatusNotFound, "chapter_not_found", nil)
		return false
	}
	if !allowed {
		writeError(w, http.StatusForbidden, "chapter_locked", nil)
		return false
	}
	return true
}

// MinReadDuration is the §3 minimum session length for a chapter:
// max(60s, 30s per 1000 words), proportional above 2000 words.
func MinReadDuration(words int) time.Duration {
	d := time.Duration(words) * 30 * time.Second / 1000
	if d < 60*time.Second {
		return 60 * time.Second
	}
	return d
}

type heartbeatBody struct {
	SessionID     string `json:"session_id"`
	ChapterID     string `json:"chapter_id"`
	ScrollPercent int    `json:"scroll_percent"`
}

// POST /api/v1/reading/heartbeat — first call (no session_id) opens
// the session, so the reader should send it immediately on chapter
// open; later calls carry the returned session_id every ~30s.
func (h Handler) heartbeat(w http.ResponseWriter, r *http.Request, userID string) {
	var body heartbeatBody
	if !decodeStrict(w, r, &body, false) {
		return
	}
	if body.ChapterID == "" || body.ScrollPercent < 0 || body.ScrollPercent > 100 {
		writeError(w, http.StatusBadRequest, "invalid_body", nil)
		return
	}
	ctx := r.Context()
	now := h.now()

	// No session (and no reward proof) for a chapter the user cannot read.
	if !h.requireChapterAccess(w, r, userID, body.ChapterID) {
		return
	}

	if body.SessionID == "" {
		var sessionID string
		err := h.DB.QueryRowContext(ctx,
			`INSERT INTO reading_sessions
			   (user_id, chapter_id, started_at, last_heartbeat_at,
			    heartbeat_count, max_scroll_percent)
			 VALUES ($1, $2, $3, $3, 1, $4)
			 RETURNING id`,
			userID, body.ChapterID, now, body.ScrollPercent).Scan(&sessionID)
		if err != nil {
			// Unknown/malformed chapter (FK) — not a server fault.
			writeError(w, http.StatusNotFound, "chapter_not_found", nil)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"session_id": sessionID, "heartbeat_count": 1,
			"max_scroll_percent": body.ScrollPercent,
		})
		return
	}

	tx, err := h.DB.BeginTx(ctx, nil)
	if err != nil {
		h.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback() }()

	var (
		ownerID, chapterID string
		startedAt, lastAt  time.Time
		count, maxScroll   int
		rewardedAt         sql.NullTime
	)
	err = tx.QueryRowContext(ctx,
		`SELECT user_id, chapter_id, started_at, last_heartbeat_at,
		        heartbeat_count, max_scroll_percent, rewarded_at
		   FROM reading_sessions WHERE id = $1 FOR UPDATE`,
		body.SessionID).Scan(&ownerID, &chapterID, &startedAt, &lastAt,
		&count, &maxScroll, &rewardedAt)
	if err != nil {
		// Unknown session, malformed UUID, or someone else's session
		// (checked next) all answer the same 404 — no existence leak.
		writeError(w, http.StatusNotFound, "session_not_found", nil)
		return
	}
	if ownerID != userID || chapterID != body.ChapterID {
		writeError(w, http.StatusNotFound, "session_not_found", nil)
		return
	}
	if rewardedAt.Valid {
		writeError(w, http.StatusConflict, "session_closed", nil)
		return
	}
	if now.Sub(startedAt) > 4*time.Hour {
		writeError(w, http.StatusGone, "session_expired", nil)
		return
	}
	if gap := now.Sub(lastAt); gap < 25*time.Second {
		// §6: too-fast heartbeat = velocity. Flag for admin review
		// (deduped to one open flag per user per hour so a script
		// cannot flood the review queue), reject the heartbeat.
		_, _ = tx.ExecContext(ctx,
			`INSERT INTO coin_abuse_flags (user_id, reason, evidence)
			 SELECT $1, 'velocity', jsonb_build_object('gap_seconds', $2::float8)
			  WHERE NOT EXISTS (
			    SELECT 1 FROM coin_abuse_flags
			     WHERE user_id = $1 AND reason = 'velocity'
			       AND status = 'open' AND created_at > $3)`,
			userID, gap.Seconds(), now.Add(-time.Hour))
		_ = tx.Commit()
		writeJSON(w, http.StatusTooManyRequests, map[string]any{
			"error": "heartbeat_too_fast", "message": errorMessagesID["heartbeat_too_fast"], "retry_after_seconds": 25,
		})
		return
	}
	if body.ScrollPercent < maxScroll {
		writeError(w, http.StatusBadRequest, "scroll_regressed", nil)
		return
	}
	count++
	if body.ScrollPercent > maxScroll {
		maxScroll = body.ScrollPercent
	}
	if _, err := tx.ExecContext(ctx,
		`UPDATE reading_sessions
		    SET heartbeat_count = $2, max_scroll_percent = $3,
		        last_heartbeat_at = $4
		  WHERE id = $1`,
		body.SessionID, count, maxScroll, now); err != nil {
		h.serverError(w, err)
		return
	}
	if err := tx.Commit(); err != nil {
		h.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"session_id": body.SessionID, "heartbeat_count": count,
		"max_scroll_percent": maxScroll,
	})
}

type completeBody struct {
	SessionID string `json:"session_id"`
}

// POST /api/v1/reading/complete — the server decides the reward.
// Failing the proof is still 200 with rewarded=false + reason (§3),
// so a normal client does not treat it as an error.
func (h Handler) complete(w http.ResponseWriter, r *http.Request, userID string) {
	var body completeBody
	if !decodeStrict(w, r, &body, false) {
		return
	}
	if body.SessionID == "" {
		writeError(w, http.StatusBadRequest, "invalid_body", nil)
		return
	}
	ctx := r.Context()
	now := h.now()

	tx, err := h.DB.BeginTx(ctx, nil)
	if err != nil {
		h.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback() }()

	var (
		ownerID, chapterID string
		startedAt          time.Time
		count, maxScroll   int
		rewardedAt         sql.NullTime
	)
	err = tx.QueryRowContext(ctx,
		`SELECT user_id, chapter_id, started_at, heartbeat_count,
		        max_scroll_percent, rewarded_at
		   FROM reading_sessions WHERE id = $1 FOR UPDATE`,
		body.SessionID).Scan(&ownerID, &chapterID, &startedAt,
		&count, &maxScroll, &rewardedAt)
	if err != nil || ownerID != userID {
		writeError(w, http.StatusNotFound, "session_not_found", nil)
		return
	}

	// Re-verify access before crediting: the entitlement may have been
	// revoked (or never existed) since the session was opened.
	exists, allowed, authorID, role := chapterAccessInfo(ctx, tx, userID, chapterID)
	if !exists || !allowed {
		_ = tx.Rollback()
		writeError(w, http.StatusForbidden, "chapter_locked", nil)
		return
	}

	reject := func(reason string) {
		_ = tx.Rollback()
		writeJSON(w, http.StatusOK, map[string]any{
			"rewarded": false, "reason": reason,
		})
	}
	if rewardedAt.Valid {
		reject("already_rewarded")
		return
	}
	// No farming your own book: the author (and staff previewing)
	// can read, but the read reward is for readers. Without this an
	// author could mint the daily cap from chapters they wrote.
	if authorID == userID || role == "admin" || role == "super_admin" {
		reject("own_chapter")
		return
	}
	if now.Sub(startedAt) > 4*time.Hour {
		reject("session_expired")
		return
	}
	if h.rewardHeld(ctx, userID) {
		reject("account_flagged")
		return
	}
	if count < 2 {
		reject("insufficient_heartbeats")
		return
	}
	if maxScroll < 80 {
		reject("scroll_incomplete")
		return
	}
	var chapterBody string
	var words int
	if err := tx.QueryRowContext(ctx,
		`SELECT body, word_count FROM chapters WHERE id = $1`, chapterID).
		Scan(&chapterBody, &words); err != nil {
		h.serverError(w, err)
		return
	}
	if words <= 0 {
		words = len(strings.Fields(chapterBody))
	}
	if now.Sub(startedAt) < MinReadDuration(words) {
		reject("read_too_fast")
		return
	}

	if h.readReward(r.Context()) <= 0 {
		reject("reward_disabled")
		return
	}
	// Proof holds. Grant through the ledger (its own transaction);
	// the session row stays locked here, so a concurrent complete of
	// the same session waits and then sees rewarded_at. A concurrent
	// session for the same chapter is stopped by the ledger key.
	balance, granted, err := GrantReadReward(ctx, h.DB, userID, chapterID,
		h.readReward(r.Context()), h.dailyReadCap(r.Context()))
	if err != nil {
		h.serverError(w, err)
		return
	}
	if !granted {
		// Either this chapter already paid (another session) or the
		// daily cap is full. Cap leaves the session unrewarded, so
		// completing again tomorrow can still pay — the cap is
		// enforced at grant time either way.
		var paid bool
		_ = tx.QueryRowContext(ctx,
			`SELECT EXISTS (SELECT 1 FROM coin_ledger
			  WHERE user_id = $1 AND idempotency_key = $2)`,
			userID, "read:"+userID+":"+chapterID).Scan(&paid)
		_ = tx.Rollback()
		reason := "daily_cap_reached"
		if paid {
			reason = "already_rewarded"
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"rewarded": false, "reason": reason, "balance": balance,
		})
		return
	}
	if _, err := tx.ExecContext(ctx,
		`UPDATE reading_sessions
		    SET rewarded_at = $2, reward_idempotency_key = $3
		  WHERE id = $1`,
		body.SessionID, now, "read:"+userID+":"+chapterID); err != nil {
		h.serverError(w, err)
		return
	}
	if err := tx.Commit(); err != nil {
		h.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"rewarded": true, "amount": h.readReward(r.Context()), "balance": balance,
	})
}
