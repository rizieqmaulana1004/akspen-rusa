package app

// Reader -> author coin gifts (Maulana 2026-12-16). Server-side
// ledger only: gift_send debit + gift_receive credit in one
// transaction, idempotency-keyed. Earned tracing mirrors unlock
// revenue: only the sender's paid-coin share becomes the author's
// earned (cashable) bucket; free/check-in/event coins arrive as
// free bucket and can never be laundered into payout money.
// Self-gift is refused; staff accounts cannot gift (console-only).

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"unicode/utf8"

	"novelovia/backend/internal/coins"
)

const maxGiftCoins = 10000

type giftBody struct {
	NovelSlug      string `json:"novel_slug"`
	AuthorID       string `json:"author_id"`
	Amount         int64  `json:"amount"`
	Message        string `json:"message"`
	IdempotencyKey string `json:"idempotency_key"`
}

// sendGift: POST /coins/gift {novel_slug|author_id, amount,
// message?, idempotency_key}
func (s *server) sendGift(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if isAdmin(u) {
		writeError(w, http.StatusForbidden, "staff_console_only")
		return
	}
	var body giftBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	body.NovelSlug = strings.TrimSpace(body.NovelSlug)
	body.AuthorID = strings.TrimSpace(body.AuthorID)
	body.Message = strings.TrimSpace(body.Message)
	body.IdempotencyKey = strings.TrimSpace(body.IdempotencyKey)
	if body.Amount < 1 || body.Amount > maxGiftCoins ||
		body.IdempotencyKey == "" || len(body.IdempotencyKey) > 128 ||
		utf8.RuneCountInString(body.Message) > 200 ||
		(body.NovelSlug == "") == (body.AuthorID == "") {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	ctx := r.Context()
	var authorID, authorName, novelID, novelSlug, novelTitle string
	var err error
	if body.NovelSlug != "" {
		err = s.pool.QueryRow(ctx,
			`SELECT n.author_id::text, au.display_name, n.id::text, n.slug, n.title
			   FROM novels n JOIN users au ON au.id = n.author_id
			  WHERE n.slug = $1 AND n.is_public AND n.deleted_at IS NULL
			    AND n.takedown_at IS NULL
			    AND au.deleted_at IS NULL
			    AND au.role NOT IN ('admin', 'super_admin')`,
			body.NovelSlug).Scan(&authorID, &authorName, &novelID, &novelSlug, &novelTitle)
	} else {
		if !uuidRe.MatchString(body.AuthorID) {
			writeError(w, http.StatusNotFound, "author_not_found")
			return
		}
		err = s.pool.QueryRow(ctx,
			`SELECT id::text, display_name FROM users
			  WHERE id = $1 AND deleted_at IS NULL
			    AND role NOT IN ('admin','super_admin')`,
			body.AuthorID).Scan(&authorID, &authorName)
	}
	if err != nil {
		writeError(w, http.StatusNotFound, "author_not_found")
		return
	}
	if authorID == u.ID {
		writeError(w, http.StatusBadRequest, "self_gift")
		return
	}
	if authorID == coins.PlatformUserID {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	laundering, launderingReason := s.giftLaunderingRisk(ctx, u.ID, []string{authorID}, body.Amount)
	if laundering {
		s.flagGiftLaundering(ctx, u.ID, []string{authorID}, body.Amount, launderingReason)
	}
	if held, _ := s.clusterHoldForUser(ctx, authorID); held {
		writeError(w, http.StatusConflict, "gift_held_review")
		return
	}
	if held, _ := s.clusterHoldForUser(ctx, u.ID); held {
		writeError(w, http.StatusConflict, "gift_held_review")
		return
	}

	meta, _ := json.Marshal(map[string]any{
		"from_user_id": u.ID, "to_user_id": authorID,
		"novel_slug": novelSlug, "message": body.Message,
	})
	tx, err := s.sqlDB.BeginTx(ctx, nil)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback() }()

	balanceAfter, granted, delta, err := coins.GrantCoinsTxDelta(ctx, tx, coins.Grant{
		UserID:         u.ID,
		Amount:         -body.Amount,
		Kind:           coins.KindGiftSend,
		IdempotencyKey: "gift-send:" + u.ID + ":" + body.IdempotencyKey,
		RefType:        "gift",
		RefID:          authorID,
		Metadata:       string(meta),
	})
	if errors.Is(err, coins.ErrInsufficientBalance) {
		writeError(w, http.StatusConflict, "insufficient_balance")
		return
	}
	if errors.Is(err, coins.ErrIdempotencyMismatch) {
		writeError(w, http.StatusConflict, "idempotency_mismatch")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if granted {
		// Source-traced credit: paid share of the debit becomes
		// earned; free share stays free.
		paidShare := -delta.Paid
		bucket := coins.BucketDelta{
			Paid:   paidShare,
			Free:   body.Amount - paidShare,
			Earned: paidShare,
		}
		if laundering {
			// Same-device gift: spendable, never cashable earned.
			bucket.Earned = 0
		}
		if _, _, err := coins.GrantCoinsTx(ctx, tx, coins.Grant{
			UserID:         authorID,
			Amount:         body.Amount,
			Kind:           coins.KindGiftReceive,
			IdempotencyKey: "gift-receive:" + u.ID + ":" + body.IdempotencyKey,
			RefType:        "gift",
			RefID:          u.ID,
			Metadata:       string(meta),
			Bucket:         &bucket,
		}); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if err := tx.Commit(); err != nil {
		s.serverError(w, err)
		return
	}
	if granted {
		href := "/coins"
		if novelID != "" {
			href = "/novel/" + novelID
		}
		s.notify(ctx, authorID, u.ID, "gift_received", "system", href,
			map[string]any{
				"actor_name": u.DisplayName, "amount": body.Amount,
				"novel_title": novelTitle, "novel_id": novelID,
				"novel_slug": novelSlug,
				"message":    body.Message,
			})
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok": true, "granted": granted, "amount": body.Amount,
		"balance": balanceAfter, "author_name": authorName,
	})
}
