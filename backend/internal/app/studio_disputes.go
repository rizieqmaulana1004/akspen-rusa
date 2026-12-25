package app

// Disputes + ratings for cover contracts and audiobook projects
// (migration 000033). Either party may dispute an active/delivered
// deal with a reason; escrow freezes (accept/cancel/review all
// require non-disputed status). Staff resolve: outcome "worker"
// releases remaining escrow to the worker (fee snapshot applies),
// outcome "writer" refunds it. Ratings open after completion or
// cancellation, one per party.

import (
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"

	"novelovia/backend/internal/coins"
)

type disputeBody struct {
	Reason string `json:"reason"`
}

func validDisputeReason(w http.ResponseWriter, r *http.Request) (string, bool) {
	var body disputeBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return "", false
	}
	body.Reason = strings.TrimSpace(body.Reason)
	if n := utf8.RuneCountInString(body.Reason); n < 3 || n > 1000 {
		writeError(w, http.StatusBadRequest, "dispute_reason_required")
		return "", false
	}
	return body.Reason, true
}

// disputeCoverContract: POST /cover-contracts/{id}/dispute
func (s *server) disputeCoverContract(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	reason, ok := validDisputeReason(w, r)
	if !ok {
		return
	}
	c, ok := s.loadCoverContract(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if c.Writer.ID != u.ID && c.Illustrator.ID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	tag, err := s.pool.Exec(r.Context(), `
		UPDATE cover_contracts
		   SET status = 'disputed', dispute_reason = $2, updated_at = now()
		 WHERE id = $1 AND status IN ('active', 'delivered')`, c.ID, reason)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	other := c.Illustrator.ID
	href := "/studio/illustrator"
	if u.ID == c.Illustrator.ID {
		other = c.Writer.ID
		href = "/studio/writer?tab=offers&part=cover&contract=" + c.ID
	}
	s.notify(r.Context(), other, u.ID, "contract_disputed", "cover",
		href, map[string]any{"actor_name": u.DisplayName})
	c.Status = "disputed"
	writeJSON(w, http.StatusOK, map[string]any{"contract": c})
}

// disputeAudiobookProject: POST /audiobook/projects/{id}/dispute
func (s *server) disputeAudiobookProject(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	reason, ok := validDisputeReason(w, r)
	if !ok {
		return
	}
	p, ok := s.loadAudiobookProject(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if p.Writer.ID != u.ID && p.VoiceActor.ID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	tag, err := s.pool.Exec(r.Context(), `
		UPDATE audiobook_projects
		   SET status = 'disputed', dispute_reason = $2, updated_at = now()
		 WHERE id = $1 AND status = 'active'`, p.ID, reason)
	if err != nil {
		s.serverError(w, err)
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	other := p.VoiceActor.ID
	href := "/studio/voice"
	if u.ID == p.VoiceActor.ID {
		other = p.Writer.ID
		href = "/studio/writer?tab=offers&part=audio&project=" + p.ID
	}
	s.notify(r.Context(), other, u.ID, "contract_disputed", "audiobook",
		href, map[string]any{"actor_name": u.DisplayName})
	p.Status = "disputed"
	writeJSON(w, http.StatusOK, map[string]any{"project": p})
}

type resolveStudioDisputeBody struct {
	Outcome string `json:"outcome"` // worker | writer
}

// resolveStudioDispute: POST /admin/studio-disputes/{refType}/{id}/resolve
// Employee or owner; the resolver may not be a party to the deal, and
// an employee may not resolve a dispute involving a staff account.
func (s *server) resolveStudioDispute(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if !requireStaffAction(w, u, actionDisputesResolve) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	refType := chi.URLParam(r, "refType")
	id := chi.URLParam(r, "id")
	if refType != "cover_contract" && refType != "audiobook_project" {
		writeError(w, http.StatusBadRequest, "invalid_ref_type")
		return
	}
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	var body resolveStudioDisputeBody
	if !decodeStrict(w, r, &body, 1024, false) {
		return
	}
	if body.Outcome != "worker" && body.Outcome != "writer" {
		writeError(w, http.StatusBadRequest, "invalid_outcome")
		return
	}
	table := "cover_contracts"
	workerCol := "illustrator_id"
	if refType == "audiobook_project" {
		table = "audiobook_projects"
		workerCol = "voice_actor_id"
	}
	ctx := r.Context()
	tx, err := s.sqlDB.BeginTx(ctx, nil)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer func() { _ = tx.Rollback() }()
	var writerID, workerID, status, writerRole, workerRole string
	var escrowTotal, escrowReleased, escrowRefunded int64
	var feePercent int
	err = tx.QueryRowContext(ctx, `
		SELECT d.writer_id::text, d.`+workerCol+`::text, d.status,
		       d.escrow_total, d.escrow_released, d.escrow_refunded,
		       d.platform_fee_percent, wu.role, ku.role
		  FROM `+table+` d
		  JOIN users wu ON wu.id = d.writer_id
		  JOIN users ku ON ku.id = d.`+workerCol+`
		 WHERE d.id = $1 FOR UPDATE OF d`, id).
		Scan(&writerID, &workerID, &status,
			&escrowTotal, &escrowReleased, &escrowRefunded, &feePercent,
			&writerRole, &workerRole)
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	if u.ID == writerID || u.ID == workerID {
		writeError(w, http.StatusForbidden, "resolver_is_party")
		return
	}
	if !employeeMayTargetAccount(u.Role, writerRole) ||
		!employeeMayTargetAccount(u.Role, workerRole) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if status != "disputed" {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	held := escrowTotal - escrowReleased - escrowRefunded
	newStatus := "cancelled"
	if body.Outcome == "worker" {
		newStatus = "completed"
		workerAmt, feeAmt := splitFee(held, feePercent)
		if err := coins.EscrowReleaseTx(ctx, tx, coins.EscrowRelease{
			RefType: refType, RefID: id, Gross: held,
			WorkerID: workerID, WorkerAmt: workerAmt, FeeAmt: feeAmt,
			WorkerKey: "dispute-release:" + refType + ":" + id,
			FeeKey:    "dispute-fee:" + refType + ":" + id,
		}); err != nil {
			s.serverError(w, err)
			return
		}
		if _, err := tx.ExecContext(ctx, `
			UPDATE `+table+`
			   SET status = $2, escrow_released = escrow_released + $3,
			       updated_at = now()
			 WHERE id = $1`, id, newStatus, held); err != nil {
			s.serverError(w, err)
			return
		}
	} else {
		if held > 0 {
			if err := coins.EscrowRefundTx(ctx, tx, coins.EscrowRefund{
				RefType: refType, RefID: id, EmployerID: writerID,
				Amount: held,
				Key:    "dispute-refund:" + refType + ":" + id,
			}); err != nil {
				s.serverError(w, err)
				return
			}
		}
		if _, err := tx.ExecContext(ctx, `
			UPDATE `+table+`
			   SET status = $2, escrow_refunded = escrow_refunded + $3,
			       updated_at = now()
			 WHERE id = $1`, id, newStatus, held); err != nil {
			s.serverError(w, err)
			return
		}
	}
	if err := tx.Commit(); err != nil {
		s.serverError(w, err)
		return
	}
	for _, party := range []string{writerID, workerID} {
		s.notify(ctx, party, u.ID, "dispute_resolved", "system",
			"/studio", map[string]any{"actor_name": u.DisplayName})
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"status": newStatus, "outcome": body.Outcome, "held_coins": held,
	})
}

type studioRatingBody struct {
	Stars   int    `json:"stars"`
	Comment string `json:"comment"`
}

// rateStudioDeal: POST /studio-deals/{refType}/{id}/rate
func (s *server) rateStudioDeal(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	refType := chi.URLParam(r, "refType")
	id := chi.URLParam(r, "id")
	if refType != "cover_contract" && refType != "audiobook_project" {
		writeError(w, http.StatusBadRequest, "invalid_ref_type")
		return
	}
	if !uuidRe.MatchString(id) {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	var body studioRatingBody
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	body.Comment = strings.TrimSpace(body.Comment)
	if body.Stars < 1 || body.Stars > 5 ||
		utf8.RuneCountInString(body.Comment) > 1000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	table, workerCol := "cover_contracts", "illustrator_id"
	if refType == "audiobook_project" {
		table, workerCol = "audiobook_projects", "voice_actor_id"
	}
	var writerID, workerID, status string
	var escrowReleased int64
	err := s.pool.QueryRow(r.Context(), `
		SELECT writer_id::text, `+workerCol+`::text, status, escrow_released
		  FROM `+table+` WHERE id = $1`, id).
		Scan(&writerID, &workerID, &status, &escrowReleased)
	if err != nil {
		writeError(w, http.StatusNotFound, "not_found")
		return
	}
	// Employer -> worker only, completed + paid, once per contract.
	if u.ID != writerID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	paid := escrowReleased > 0
	if !paid {
		_ = s.pool.QueryRow(r.Context(), `
			SELECT EXISTS (SELECT 1 FROM coin_ledger
			  WHERE user_id = $1 AND amount > 0
			    AND kind IN ('escrow_release','revenue_share','retainer')
			    AND ref_id = $2)`, workerID, id).Scan(&paid)
	}
	if status != "completed" || !paid {
		writeError(w, http.StatusConflict, "invalid_state")
		return
	}
	ratee := workerID
	_, err = s.pool.Exec(r.Context(), `
		INSERT INTO studio_ratings
		  (ref_type, ref_id, rater_id, ratee_id, stars, comment)
		VALUES ($1, $2, $3, $4, $5, $6)`,
		refType, id, u.ID, ratee, body.Stars, body.Comment)
	if err != nil {
		if strings.Contains(err.Error(), "unique") ||
			strings.Contains(err.Error(), "duplicate") {
			writeError(w, http.StatusConflict, "already_rated")
			return
		}
		s.serverError(w, err)
		return
	}
	s.notify(r.Context(), ratee, u.ID, "rating_new", "contracts",
		"/studio", map[string]any{"actor_name": u.DisplayName})
	writeJSON(w, http.StatusCreated, map[string]any{"ok": true})
}
