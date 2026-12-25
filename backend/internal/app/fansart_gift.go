package app

// Gift fansart/cosplay (Rizieq 2026-12-20): pembaca memberi
// hadiah koin ke post fansart/cosplay Komunitas. Pembagian
// server-side: platform = platform_fee_percent (dynamic,
// default 30), penulis novel asal =
// fansart_author_share_percent (dynamic, default 20), pembuat
// fansart menerima sisanya (default 50). Pembuat == penulis
// novel asal: bagian penulis menyatu ke dia (default 70).
// Ledger earned bucket source-traced seperti gift biasa: hanya
// porsi koin berbayar pengirim yang jadi earned (cashable);
// platform earned selalu 0. Idempotency per pengirim+key;
// gift ke post sendiri ditolak; saldo dicek ledger.

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	"novelovia/backend/internal/coins"
)

const defaultFansartAuthorSharePercent = 20

type fansartShare struct {
	userID  string
	role    string // creator | novel_author | platform
	percent int
	amount  int64
}

// fansartGiftSplit membagi gross: platform fee% dan penulis
// author% di-floor, pembuat menerima sisa persis (jumlah selalu
// = gross, sisa pembulatan ke pembuat). Fee+author yang melebihi
// 100 dipotong dari bagian penulis dulu, lalu platform, supaya
// pembuat tidak pernah negatif. Share 0 koin dihilangkan
// (ledger CHECK amount <> 0). Pembuat == penulis: satu share
// creator sebesar sisa+author.
func fansartGiftSplit(gross int64, feePercent, authorPercent int,
	creatorID, novelAuthorID string) []fansartShare {
	if feePercent < 0 {
		feePercent = 0
	}
	if feePercent > 100 {
		feePercent = 100
	}
	if authorPercent < 0 {
		authorPercent = 0
	}
	if authorPercent > 100-feePercent {
		authorPercent = 100 - feePercent
	}
	platformAmt := gross * int64(feePercent) / 100
	authorAmt := gross * int64(authorPercent) / 100
	creatorAmt := gross - platformAmt - authorAmt
	creatorPercent := 100 - feePercent - authorPercent
	if creatorID == novelAuthorID {
		creatorAmt += authorAmt
		creatorPercent += authorPercent
		authorAmt = 0
	}
	var shares []fansartShare
	if creatorAmt > 0 {
		shares = append(shares, fansartShare{
			userID: creatorID, role: "creator",
			percent: creatorPercent, amount: creatorAmt,
		})
	}
	if authorAmt > 0 {
		shares = append(shares, fansartShare{
			userID: novelAuthorID, role: "novel_author",
			percent: authorPercent, amount: authorAmt,
		})
	}
	if platformAmt > 0 {
		shares = append(shares, fansartShare{
			userID: coins.PlatformUserID, role: "platform",
			percent: feePercent, amount: platformAmt,
		})
	}
	return shares
}

// sendPostGift: POST /posts/{id}/gift {amount, message?,
// idempotency_key} — hanya post fansart/cosplay yang terlihat
// viewer (strict rule, termasuk adult gate novel lampiran).
func (s *server) sendPostGift(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if isAdmin(u) {
		writeError(w, http.StatusForbidden, "staff_console_only")
		return
	}
	id := chi.URLParam(r, "id")
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "post_not_found")
		return
	}
	var body struct {
		Amount         int64  `json:"amount"`
		Message        string `json:"message"`
		IdempotencyKey string `json:"idempotency_key"`
	}
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	body.Message = strings.TrimSpace(body.Message)
	body.IdempotencyKey = strings.TrimSpace(body.IdempotencyKey)
	if body.Amount < 1 || body.Amount > maxGiftCoins ||
		body.IdempotencyKey == "" || len(body.IdempotencyKey) > 128 ||
		utf8.RuneCountInString(body.Message) > 200 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	ctx := r.Context()
	v := postViewer{id: u.ID, showAdult: u.ShowAdultContent}
	var kind, creatorID, creatorName, novelID, novelTitle string
	var novelAuthorID, novelAuthorName string
	err := s.pool.QueryRow(ctx, `
		SELECT p.kind, p.author_id::text, au.display_name,
		       n.id::text, n.title, n.author_id::text, na.display_name
		  `+postFrom+`
		 WHERE p.id = $4 AND `+strictPostVisible("$1", "$2", "$3")+`
		   AND n.id IS NOT NULL AND `+publicNovelPredicate+`
		   AND na.deleted_at IS NULL
		   AND na.role NOT IN ('admin', 'super_admin')`,
		v.arg(), v.showAdult, v.staff, id).Scan(
		&kind, &creatorID, &creatorName, &novelID, &novelTitle,
		&novelAuthorID, &novelAuthorName)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, http.StatusNotFound, "post_not_found")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	if kind != "fansart" && kind != "cosplay" {
		writeError(w, http.StatusBadRequest, "not_fanwork_post")
		return
	}
	if creatorID == u.ID {
		writeError(w, http.StatusBadRequest, "self_gift")
		return
	}
	if creatorID == coins.PlatformUserID ||
		novelAuthorID == coins.PlatformUserID {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}

	laundering, launderingReason := s.giftLaunderingRisk(ctx, u.ID, []string{creatorID, novelAuthorID}, body.Amount)
	if laundering {
		s.flagGiftLaundering(ctx, u.ID, []string{creatorID, novelAuthorID}, body.Amount, launderingReason)
	}

	if held, _ := s.clusterHoldForUser(ctx, creatorID); held {
		writeError(w, http.StatusConflict, "gift_held_review")
		return
	}
	if held, _ := s.clusterHoldForUser(ctx, u.ID); held {
		writeError(w, http.StatusConflict, "gift_held_review")
		return
	}
	rates := s.loadCoinRates(ctx)
	shares := fansartGiftSplit(body.Amount, rates.PlatformFeePercent,
		rates.FansartAuthorSharePercent, creatorID, novelAuthorID)

	meta, _ := json.Marshal(map[string]any{
		"from_user_id": u.ID, "post_id": id, "post_kind": kind,
		"creator_id": creatorID, "novel_id": novelID,
		"novel_author_id": novelAuthorID, "message": body.Message,
		"gross": body.Amount,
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
		IdempotencyKey: "fanwork-gift-send:" + u.ID + ":" + body.IdempotencyKey,
		RefType:        "post",
		RefID:          id,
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
		amounts := make([]int64, len(shares))
		for i, share := range shares {
			amounts[i] = share.amount
		}
		compositions := coins.SplitSourceComposition(
			amounts, body.Amount, -delta.Paid)
		for i, share := range shares {
			comp := compositions[i]
			kindLedger := coins.KindGiftReceive
			if share.role == "platform" {
				kindLedger = coins.KindPlatformFee
				comp.Earned = 0
			}
			if laundering {
				comp.Earned = 0
			}
			shareMeta, _ := json.Marshal(map[string]any{
				"from_user_id": u.ID, "post_id": id,
				"post_kind": kind, "role": share.role,
				"percent": share.percent, "gross": body.Amount,
				"novel_id": novelID, "message": body.Message,
			})
			if _, _, err := coins.GrantCoinsTx(ctx, tx, coins.Grant{
				UserID: share.userID,
				Amount: share.amount,
				Kind:   kindLedger,
				IdempotencyKey: "fanwork-gift-receive:" + u.ID + ":" +
					body.IdempotencyKey + ":" + share.role,
				RefType:  "post",
				RefID:    id,
				Metadata: string(shareMeta),
				Bucket:   &comp,
			}); err != nil {
				s.serverError(w, err)
				return
			}
		}
	}
	if err := tx.Commit(); err != nil {
		s.serverError(w, err)
		return
	}
	if granted {
		href := "/komunitas?post=" + id
		for _, share := range shares {
			if share.role == "platform" || share.userID == u.ID {
				continue
			}
			s.notify(ctx, share.userID, u.ID, "gift_received",
				"community", href, map[string]any{
					"actor_name": u.DisplayName, "amount": share.amount,
					"gross_amount": body.Amount, "post_kind": kind,
					"post_id": id, "novel_title": novelTitle,
					"novel_id": novelID, "role": share.role,
					"message": body.Message,
				})
		}
	}
	shareJSON := make([]map[string]any, 0, len(shares))
	for _, share := range shares {
		shareJSON = append(shareJSON, map[string]any{
			"role": share.role, "percent": share.percent,
			"amount": share.amount,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok": true, "granted": granted, "amount": body.Amount,
		"balance": balanceAfter, "creator_name": creatorName,
		"novel_author_name": novelAuthorName, "shares": shareJSON,
	})
}
