package coins

import (
	"context"
	"database/sql"
	"encoding/json"
)

// Escrow source tracing (000054).
//
// An escrow pool is funded by escrow_hold debits against a
// contract reference (contract / cover_contract /
// audiobook_project). The hold rows record exactly how much of
// the pool was free, purchased, and earned coins of the employer.
// Every draw on the pool — escrow_release to the worker, the
// platform fee, escrow_refund back to the employer — takes the
// pool's composition proportionally (cumulative rounding, so the
// parts conserve exactly and can never exceed the pool):
//
//   - Worker release: the part funded by the employer's PAID
//     coins (purchased or earned) becomes the worker's earned
//     (cashable) income; the free-funded part is spendable only.
//     This is what stops "fund a job with check-in coins, pay
//     yourself, withdraw cash".
//   - Platform fee: same composition, earned absorbed (platform
//     revenue is never cashable).
//   - Refund: the employer gets their own composition back —
//     purchased stays purchased (buy -> escrow -> cancel ->
//     withdraw stays impossible), earned stays earned, free
//     stays free.
//
// Legacy pools (funded before 000054) have paid/free backfilled
// and earned = 0, so releases from them trace paid funding
// correctly; refunds return purchased, never earned.

// EscrowRelease describes one gross draw split worker/fee.
type EscrowRelease struct {
	RefType, RefID string
	Gross          int64 // WorkerAmt + FeeAmt
	WorkerID       string
	WorkerAmt      int64
	FeeAmt         int64
	WorkerKey      string // idempotency keys
	FeeKey         string
	WorkerMetadata string // JSON object or ""
	FeeMetadata    string
}

// escrowPool reads the funded pool and prior draws for a contract
// reference inside tx.
func escrowPool(ctx context.Context, tx *sql.Tx, refType, refID string) (
	held, poolPaid, poolEarned, grossBefore, paidBefore, earnedPartBefore int64, err error) {
	err = tx.QueryRowContext(ctx,
		`SELECT COALESCE(-SUM(amount), 0),
		        COALESCE(-SUM(paid_amount), 0),
		        COALESCE(-SUM(earned_amount), 0)
		   FROM coin_ledger
		  WHERE kind = 'escrow_hold' AND ref_type = $1 AND ref_id = $2`,
		refType, refID).Scan(&held, &poolPaid, &poolEarned)
	if err != nil {
		return
	}
	// Prior draws: releases, refunds, and escrow platform fees
	// (retainer fees share the contract ref but are not pool
	// draws — excluded by key). pool_earned_drawn metadata tracks
	// how much of the pool's earned part each draw consumed.
	err = tx.QueryRowContext(ctx,
		`SELECT COALESCE(SUM(amount), 0),
		        COALESCE(SUM(paid_amount), 0),
		        COALESCE(SUM(COALESCE((metadata->>'pool_earned_drawn')::bigint, 0)), 0)
		   FROM coin_ledger
		  WHERE ref_type = $1 AND ref_id = $2 AND amount > 0
		    AND (kind IN ('escrow_release', 'escrow_refund')
		         OR (kind = 'platform_fee'
		             AND idempotency_key NOT LIKE 'retainer-%'))`,
		refType, refID).Scan(&grossBefore, &paidBefore, &earnedPartBefore)
	return
}

// escrowDrawComposition computes this draw's paid part and the
// pool-earned part it consumes, proportionally with cumulative
// rounding against prior draws.
func escrowDrawComposition(held, poolPaid, poolEarned,
	grossBefore, paidBefore, earnedPartBefore, gross int64) (paidGross, earnedPart int64) {
	if held <= 0 || gross <= 0 {
		return 0, 0
	}
	paidGross = (grossBefore+gross)*poolPaid/held - paidBefore
	if paidGross < 0 {
		paidGross = 0
	}
	if paidGross > gross {
		paidGross = gross
	}
	earnedPart = (grossBefore+gross)*poolEarned/held - earnedPartBefore
	if earnedPart < 0 {
		earnedPart = 0
	}
	if earnedPart > paidGross {
		earnedPart = paidGross
	}
	return paidGross, earnedPart
}

func mergeMetadata(raw string, extra map[string]any) string {
	m := map[string]any{}
	if raw != "" {
		_ = json.Unmarshal([]byte(raw), &m)
	}
	for k, v := range extra {
		m[k] = v
	}
	out, err := json.Marshal(m)
	if err != nil {
		return "{}"
	}
	return string(out)
}

// EscrowReleaseTx credits worker + platform fee for one escrow
// draw with source tracing, inside the caller's transaction.
func EscrowReleaseTx(ctx context.Context, tx *sql.Tx, r EscrowRelease) error {
	gross := r.Gross
	if gross <= 0 {
		gross = r.WorkerAmt + r.FeeAmt
	}
	if gross <= 0 {
		return nil
	}
	held, poolPaid, poolEarned, grossBefore, paidBefore, earnedBefore, err :=
		escrowPool(ctx, tx, r.RefType, r.RefID)
	if err != nil {
		return err
	}
	paidGross, earnedPart := escrowDrawComposition(held, poolPaid,
		poolEarned, grossBefore, paidBefore, earnedBefore, gross)
	// Paid composition split worker/fee; earned part split the
	// same way for pool accounting (only the worker's paid part
	// becomes cashable earned).
	comps := SplitSourceComposition(
		[]int64{r.WorkerAmt, r.FeeAmt}, gross, paidGross)
	earnedParts := SplitSourceComposition(
		[]int64{r.WorkerAmt, r.FeeAmt}, gross, earnedPart)
	if r.WorkerAmt > 0 {
		comp := comps[0]
		// Same-device employer -> worker: not cashable earned.
		var employerID string
		_ = tx.QueryRowContext(ctx,
			`SELECT user_id::text FROM coin_ledger
			  WHERE kind = 'escrow_hold' AND ref_type = $1 AND ref_id = $2
			  ORDER BY created_at LIMIT 1`, r.RefType, r.RefID).Scan(&employerID)
		if employerID != "" && SharedDeviceTx(ctx, tx, employerID, r.WorkerID) {
			comp.Earned = 0
		}
		if _, _, err := grantCoinsTx(ctx, tx, Grant{
			UserID:         r.WorkerID,
			Amount:         r.WorkerAmt,
			Kind:           KindEscrowRelease,
			IdempotencyKey: r.WorkerKey,
			RefType:        r.RefType,
			RefID:          r.RefID,
			Metadata: mergeMetadata(r.WorkerMetadata, map[string]any{
				"escrow_draw": true, "gross": gross,
				"earned":            comp.Earned,
				"pool_earned_drawn": earnedParts[0].Paid,
			}),
			Bucket: &comp,
		}); err != nil {
			return err
		}
	}
	if r.FeeAmt > 0 {
		comp := comps[1]
		comp.Earned = 0 // absorbed platform revenue
		if _, _, err := grantCoinsTx(ctx, tx, Grant{
			UserID:         PlatformUserID,
			Amount:         r.FeeAmt,
			Kind:           KindPlatformFee,
			IdempotencyKey: r.FeeKey,
			RefType:        r.RefType,
			RefID:          r.RefID,
			Metadata: mergeMetadata(r.FeeMetadata, map[string]any{
				"escrow_draw": true, "gross": gross,
				"pool_earned_drawn": earnedParts[1].Paid,
			}),
			Bucket: &comp,
		}); err != nil {
			return err
		}
	}
	return nil
}

// EscrowRefund describes returning held escrow to the employer.
type EscrowRefund struct {
	RefType, RefID string
	EmployerID     string
	Amount         int64
	Key            string
	Metadata       string
}

// EscrowRefundTx returns escrow to the employer with their own
// original composition (purchased stays purchased, earned stays
// earned), inside the caller's transaction.
func EscrowRefundTx(ctx context.Context, tx *sql.Tx, r EscrowRefund) error {
	if r.Amount <= 0 {
		return nil
	}
	held, poolPaid, poolEarned, grossBefore, paidBefore, earnedBefore, err :=
		escrowPool(ctx, tx, r.RefType, r.RefID)
	if err != nil {
		return err
	}
	paidGross, earnedPart := escrowDrawComposition(held, poolPaid,
		poolEarned, grossBefore, paidBefore, earnedBefore, r.Amount)
	comp := BucketDelta{
		Paid:   paidGross,
		Free:   r.Amount - paidGross,
		Earned: earnedPart,
	}
	_, _, err = grantCoinsTx(ctx, tx, Grant{
		UserID:         r.EmployerID,
		Amount:         r.Amount,
		Kind:           KindEscrowRefund,
		IdempotencyKey: r.Key,
		RefType:        r.RefType,
		RefID:          r.RefID,
		Metadata: mergeMetadata(r.Metadata, map[string]any{
			"escrow_draw": true, "gross": r.Amount,
			"pool_earned_drawn": earnedPart,
		}),
		Bucket: &comp,
	})
	return err
}
