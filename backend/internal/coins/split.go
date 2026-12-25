package coins

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
)

// GrantCoinsTx is the exported transaction core: the caller owns tx and
// MUST roll back on error (see grantCoinsTx). Marketplace handlers use
// it so escrow/retainer ledger rows commit atomically with the contract
// state change that caused them.
func GrantCoinsTx(ctx context.Context, tx *sql.Tx, g Grant) (balanceAfter int64, granted bool, err error) {
	if err := validateGrant(g); err != nil {
		return 0, false, err
	}
	return grantCoinsTx(ctx, tx, g)
}

// GrantCoinsTxDelta is GrantCoinsTx plus the applied bucket split,
// for callers that must trace a debit's composition into the
// credits it funds (retainer: writer debit -> editor earned).
func GrantCoinsTxDelta(ctx context.Context, tx *sql.Tx, g Grant) (balanceAfter int64, granted bool, delta BucketDelta, err error) {
	if err := validateGrant(g); err != nil {
		return 0, false, BucketDelta{}, err
	}
	return grantCoinsTxDelta(ctx, tx, g)
}

// SplitShare is one party's cut of a gross coin amount.
type SplitShare struct {
	UserID  string
	Role    string // "writer" | "translator" | "editor" | "voice_over" | "original_author" | "platform"
	Percent int
	Amount  int64
}

// ComputeSplit divides gross among translator/editor/platform percents
// (floored) and gives the writer the remainder, so shares always sum
// exactly to gross. Zero-amount shares are omitted (ledger CHECK
// amount <> 0).
func ComputeSplit(gross int64, writerID string, translator *SplitShare, editor *SplitShare) []SplitShare {
	return computeSplit(gross, writerID, DefaultPlatformFeePercent, translator, editor, nil)
}

// ComputeSplitWithFee is ComputeSplit with an explicit platform fee
// percent — the snapshot a contract was agreed under
// (contracts.platform_fee_percent), so a fee change never rewrites an
// existing deal. Worker percents are of gross and stay as agreed; the
// writer keeps the remainder and shares always sum to gross.
func ComputeSplitWithFee(gross int64, writerID string, feePercent int, translator *SplitShare, editor *SplitShare) []SplitShare {
	return computeSplit(gross, writerID, feePercent, translator, editor, nil)
}

// ComputeSplitFanfic is ComputeSplit plus the original author's
// licensed fanfic share (Fase 3): original.Percent of gross goes to
// the original author, the fanfic writer keeps the remainder.
func ComputeSplitFanfic(gross int64, writerID string, translator, editor, original *SplitShare) []SplitShare {
	return computeSplit(gross, writerID, DefaultPlatformFeePercent, translator, editor, original)
}

// ComputeSplitFanficWithFee is ComputeSplitFanfic with a snapshotted
// platform fee percent (see ComputeSplitWithFee).
func ComputeSplitFanficWithFee(gross int64, writerID string, feePercent int, translator, editor, original *SplitShare) []SplitShare {
	return computeSplit(gross, writerID, feePercent, translator, editor, original)
}

func computeSplit(gross int64, writerID string, feePercent int, extras ...*SplitShare) []SplitShare {
	if feePercent < 0 {
		feePercent = 0
	}
	if feePercent > 100 {
		feePercent = 100
	}
	platformAmt := gross * int64(feePercent) / 100
	// Non-writer, non-platform percents may not exceed the remaining
	// (100-fee)%: if translator+editor+original promises add up past it
	// (each was negotiated separately), scale them down
	// proportionally so the writer remainder never goes negative and
	// shares still sum exactly to gross.
	totalExtra := 0
	for _, e := range extras {
		totalExtra += percentOf(e)
	}
	scale := 1.0
	if max := 100 - feePercent; totalExtra > max {
		scale = float64(max) / float64(totalExtra)
	}
	var extraShares []SplitShare
	var extraAmt int64
	extraPercent := 0
	for _, e := range extras {
		if e == nil {
			continue
		}
		pct := int(float64(e.Percent) * scale)
		amt := gross * int64(pct) / 100
		extraPercent += pct
		extraAmt += amt
		if amt > 0 {
			s := *e
			s.Percent = pct
			s.Amount = amt
			extraShares = append(extraShares, s)
		}
	}
	writerAmt := gross - platformAmt - extraAmt
	shares := []SplitShare{}
	if writerAmt > 0 {
		shares = append(shares, SplitShare{
			UserID:  writerID,
			Role:    "writer",
			Percent: 100 - feePercent - extraPercent,
			Amount:  writerAmt,
		})
	}
	shares = append(shares, extraShares...)
	if platformAmt > 0 {
		shares = append(shares, SplitShare{
			UserID: PlatformUserID, Role: "platform",
			Percent: feePercent, Amount: platformAmt,
		})
	}
	return shares
}

func percentOf(s *SplitShare) int {
	if s == nil {
		return 0
	}
	return s.Percent
}

// shareContract is a revenue-share contract that earns from a novel
// unlock, with its status: a 'disputed' contract still earns its
// percent, but the coins are held by the platform (dispute_hold)
// instead of being paid out — or silently falling through to the
// writer as remainder, which is what excluding disputed contracts
// from the split used to do.
type shareContract struct {
	share      *SplitShare
	contractID string
	disputed   bool
	// feePercent is the platform fee snapshotted when the contract
	// was agreed (contracts.platform_fee_percent, 000021).
	feePercent int
}

// activeShareContract finds the revenue-share contract that earns from a
// novel unlock: the translator contract whose translated novel this is,
// or the editor contract responsible for this novel. Editor share
// continues while payment_failed (only edit permission pauses; the
// editor already did the work). Returns nil when there is none — which
// includes Fase 1 databases where the contracts table may not exist yet
// is NOT handled here: migration 000004 is required for Fase 2 unlocks.
func activeShareContract(ctx context.Context, tx *sql.Tx, query string, novelID string) (*shareContract, error) {
	var workerID, contractID, status string
	var percent, feePercent int
	err := tx.QueryRowContext(ctx, query, novelID).
		Scan(&workerID, &percent, &contractID, &status, &feePercent)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &shareContract{
		share:      &SplitShare{UserID: workerID, Percent: percent},
		contractID: contractID,
		disputed:   status == "disputed",
		feePercent: feePercent,
	}, nil
}

// distributeUnlockSplit credits writer/translator/editor/platform for one
// paid chapter unlock, inside the unlock transaction. Idempotency keys
// are per reader+chapter+role, so a replayed unlock never pays twice
// (the caller also only calls this when the spend actually charged).
func distributeUnlockSplit(ctx context.Context, tx *sql.Tx, readerID, chapterID, novelID, authorID string, gross, sourcePaid int64) error {
	translatorC, err := activeShareContract(ctx, tx,
		`SELECT worker_id::text, revenue_share_percent, id::text, status, platform_fee_percent FROM contracts
		  WHERE translated_novel_id = $1 AND type = 'translation'
		    AND scheme = 'revenue_share' AND status IN ('active', 'disputed')
		  ORDER BY created_at DESC LIMIT 1`, novelID)
	if err != nil {
		return err
	}
	var translator *SplitShare
	if translatorC != nil {
		translator = translatorC.share
		translator.Role = "translator"
	}
	editorC, err := activeShareContract(ctx, tx,
		`SELECT worker_id::text, revenue_share_percent, id::text, status, platform_fee_percent FROM contracts
		  WHERE novel_id = $1 AND type = 'editor'
		    AND status IN ('active', 'payment_failed', 'disputed')
		  ORDER BY created_at DESC LIMIT 1`, novelID)
	if err != nil {
		return err
	}
	var editor *SplitShare
	if editorC != nil {
		editor = editorC.share
		editor.Role = "editor"
	}
	// Fase 3: a licensed fanfic novel pays the original author their
	// agreed snapshot percent of gross (fanfic_author_share_percent,
	// set when the offer was accepted — later license edits do not
	// rewrite it). Only accepted fanfics can publish, so this is the
	// only state that can earn.
	var original *SplitShare
	var originalID string
	var originalPercent sql.NullInt64
	err = tx.QueryRowContext(ctx,
		`SELECT o.author_id::text, n.fanfic_author_share_percent
		   FROM novels n
		   JOIN novels o ON o.id = n.fanfic_of_novel_id
		  WHERE n.id = $1 AND n.fanfic_status = 'accepted'`, novelID).
		Scan(&originalID, &originalPercent)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if err == nil && originalPercent.Valid && originalPercent.Int64 > 0 {
		original = &SplitShare{
			UserID: originalID, Role: "original_author",
			Percent: int(originalPercent.Int64),
		}
	}
	// Voice-over revenue share: an audiobook project on this novel
	// earns its snapshot percent of unlocks while active/completed
	// (the narration keeps selling the book); disputed holds like
	// other contracts. Project id rides in contract_id metadata.
	voiceC, err := activeShareContract(ctx, tx,
		`SELECT voice_actor_id::text, revenue_share_percent, id::text, status,
		        platform_fee_percent FROM audiobook_projects
		  WHERE novel_id = $1 AND scheme = 'revenue_share'
		    AND status IN ('active', 'completed', 'disputed')
		  ORDER BY created_at DESC LIMIT 1`, novelID)
	if err != nil {
		return err
	}
	var voice *SplitShare
	if voiceC != nil {
		voice = voiceC.share
		voice.Role = "voice_over"
	}
	contractFor := map[string]*shareContract{
		"translator": translatorC,
		"editor":     editorC,
		"voice_over": voiceC,
	}
	// Platform fee: the snapshot from the share contract(s) earning on
	// this book, so contracts agreed under the old 10% keep it and
	// only new agreements pay the current rate. With two contracts
	// from different eras, the lower snapshot wins — the fee is never
	// raised above what any party to this book agreed to. No share
	// contract (plain or fanfic-only book): current console rate.
	// No share contract: the console-managed current rate
	// (platform_settings, 000045), falling back to the compiled
	// default when the table/row is absent (minimal test schemas).
	feePercent := DefaultPlatformFeePercent
	{
		// Two steps: referencing platform_settings in a query
		// against a schema without it (minimal coins test schema)
		// errors at parse time and aborts the whole unlock
		// transaction, to_regclass guard or not.
		var exists bool
		if err := tx.QueryRowContext(ctx,
			`SELECT to_regclass('platform_settings') IS NOT NULL`).
			Scan(&exists); err == nil && exists {
			var stored int
			if err := tx.QueryRowContext(ctx,
				`SELECT COALESCE((SELECT platform_fee_percent
				                    FROM platform_settings WHERE id = 1), $1)`,
				DefaultPlatformFeePercent).Scan(&stored); err == nil &&
				stored >= 0 && stored <= 90 {
				feePercent = stored
			}
		}
	}
	feeFromContract := false
	for _, c := range []*shareContract{translatorC, editorC, voiceC} {
		if c == nil {
			continue
		}
		if !feeFromContract || c.feePercent < feePercent {
			feePercent = c.feePercent
		}
		feeFromContract = true
	}
	shares := computeSplit(gross, authorID, feePercent, translator, editor, voice, original)
	// Source tracing (000054): only the part of each share funded
	// by the reader's PAID coins becomes earned (cashable); the
	// free-coin part stays spendable-but-not-cashable. The
	// platform share's earned is absorbed (platform revenue is
	// never cashable by anyone).
	amounts := make([]int64, len(shares))
	for i, share := range shares {
		amounts[i] = share.Amount
	}
	compositions := SplitSourceComposition(amounts, gross, sourcePaid)
	for i, share := range shares {
		kind := KindRevenueShare
		if share.Role == "platform" {
			kind = KindPlatformFee
		}
		contractID := ""
		if c := contractFor[share.Role]; c != nil {
			contractID = c.contractID
		}
		comp := compositions[i]
		if share.Role == "platform" || SharedDeviceTx(ctx, tx, readerID, share.UserID) {
			// Platform revenue, and income from a same-device
			// reader (alt account), is never cashable earned.
			comp.Earned = 0
		}
		meta := map[string]any{
			"gross": gross, "percent": share.Percent, "role": share.Role,
			"contract_id": contractID,
			"source_paid": sourcePaid, "earned": comp.Earned,
		}
		grant := Grant{
			UserID:         share.UserID,
			Amount:         share.Amount,
			Kind:           kind,
			IdempotencyKey: fmt.Sprintf("unlock-split:%s:%s:%s", readerID, chapterID, share.Role),
			RefType:        "chapter",
			RefID:          chapterID,
			Bucket:         &comp,
		}
		// Disputed contract: the worker's percent is computed exactly
		// as usual (so the writer remainder does NOT absorb it) but
		// credited to the platform as a dispute_hold, releasable to
		// the worker or the writer once an admin resolves the dispute
		// (ReleaseDisputeHoldsTx). ref points at the contract so all
		// holds for one dispute can be found and released together.
		if c := contractFor[share.Role]; c != nil && c.disputed {
			meta["held_for"] = share.UserID
			meta["chapter_id"] = chapterID
			grant.UserID = PlatformUserID
			grant.Kind = KindDisputeHold
			grant.RefType = "contract"
			grant.RefID = c.contractID
		}
		metaJSON, _ := json.Marshal(meta)
		grant.Metadata = string(metaJSON)
		if _, _, err := grantCoinsTx(ctx, tx, grant); err != nil {
			return err
		}
	}
	return nil
}

// ErrInvalidDisputeOutcome is returned by ReleaseDisputeHoldsTx for an
// outcome other than "worker" / "writer".
var ErrInvalidDisputeOutcome = errors.New("coins: dispute outcome must be worker or writer")

// ReleaseDisputeHoldsTx releases every unreleased dispute_hold recorded
// against a contract, inside the caller's transaction: the platform is
// debited (dispute_release) and the recipient credited (revenue_share)
// per hold. outcome "worker" pays the held-for translator/editor (the
// dispute resolved in their favour / contract resumed); outcome
// "writer" pays the contract's writer (contract cancelled). Holds are
// matched by ref_type='contract' + ref_id, and a hold counts as
// released once a dispute_release row references it in metadata, so
// re-running the release is a no-op. Idempotency keys are per hold, so
// concurrent releases cannot pay twice. Returns how many holds were
// released and their total. The caller owns tx and must roll back on
// error; the caller is also responsible for only calling this once the
// contract is no longer disputed.
func ReleaseDisputeHoldsTx(ctx context.Context, tx *sql.Tx, contractID, outcome string) (released int, total int64, err error) {
	if outcome != "worker" && outcome != "writer" {
		return 0, 0, ErrInvalidDisputeOutcome
	}
	var writerID string
	if err := tx.QueryRowContext(ctx,
		`SELECT writer_id::text FROM contracts WHERE id = $1`, contractID).
		Scan(&writerID); err != nil {
		return 0, 0, err
	}
	rows, err := tx.QueryContext(ctx,
		`SELECT h.id::text, h.amount, COALESCE(h.metadata->>'held_for', ''),
		        COALESCE(h.metadata->>'role', ''),
		        h.paid_amount, h.free_amount, h.earned_amount
		   FROM coin_ledger h
		  WHERE h.kind = 'dispute_hold' AND h.ref_type = 'contract'
		    AND h.ref_id = $1
		    AND NOT EXISTS (
		      SELECT 1 FROM coin_ledger r
		       WHERE r.kind = 'dispute_release'
		         AND r.metadata->>'hold_id' = h.id::text)
		  ORDER BY h.created_at, h.id`, contractID)
	if err != nil {
		return 0, 0, err
	}
	type hold struct {
		id, heldFor, role string
		amount            int64
		comp              BucketDelta
	}
	var holds []hold
	for rows.Next() {
		var hd hold
		if err := rows.Scan(&hd.id, &hd.amount, &hd.heldFor, &hd.role,
			&hd.comp.Paid, &hd.comp.Free, &hd.comp.Earned); err != nil {
			rows.Close()
			return 0, 0, err
		}
		holds = append(holds, hd)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, 0, err
	}
	for _, hd := range holds {
		// Chargeback clawback (000056) may already have taken part
		// (or all) of this hold from the platform: release only
		// the remainder, scaled composition, never the clawed
		// coins a second time to the recipient.
		var clawed int64
		{
			var exists bool
			if err := tx.QueryRowContext(ctx,
				`SELECT to_regclass('payment_clawback_allocations') IS NOT NULL`).
				Scan(&exists); err == nil && exists {
				_ = tx.QueryRowContext(ctx,
					`SELECT COALESCE(SUM(collected_coins), 0)
					   FROM payment_clawback_allocations
					  WHERE source_key = 'ledger:' || $1`, hd.id).
					Scan(&clawed)
			}
		}
		if clawed >= hd.amount {
			continue
		}
		if clawed > 0 {
			remaining := hd.amount - clawed
			comp := hd.comp
			if comp.Paid == 0 && comp.Free == 0 {
				comp = BucketDelta{Paid: hd.amount}
			}
			paid := comp.Paid * remaining / hd.amount
			earned := comp.Earned * remaining / hd.amount
			if earned > paid {
				earned = paid
			}
			hd.comp = BucketDelta{
				Paid: paid, Free: remaining - paid, Earned: earned,
			}
			hd.amount = remaining
		}
		recipient := hd.heldFor
		if outcome == "writer" {
			recipient = writerID
		}
		if recipient == "" {
			return 0, 0, fmt.Errorf("coins: dispute hold %s has no held_for recipient", hd.id)
		}
		meta, _ := json.Marshal(map[string]any{
			"hold_id": hd.id, "contract_id": contractID,
			"outcome": outcome, "held_for": hd.heldFor, "role": hd.role,
		})
		// Debit the platform hold first: if the platform balance
		// cannot cover it (should be impossible — holds credited
		// it), the whole release rolls back instead of minting.
		// The hold's exact composition moves: platform debit and
		// recipient credit carry the same paid/free/earned, so a
		// disputed share keeps its cashable part (and only that).
		// Legacy holds (pre-000054, unbucketed 0/0) count as paid,
		// earned 0 — untraced, not cashable.
		comp := hd.comp
		if comp.Paid == 0 && comp.Free == 0 {
			comp = BucketDelta{Paid: hd.amount}
		}
		debit := BucketDelta{Paid: -comp.Paid, Free: -comp.Free, Earned: -comp.Earned}
		if _, _, err := grantCoinsTx(ctx, tx, Grant{
			UserID:         PlatformUserID,
			Amount:         -hd.amount,
			Kind:           KindDisputeRelease,
			IdempotencyKey: "dispute-release:" + hd.id + ":platform",
			RefType:        "contract",
			RefID:          contractID,
			Metadata:       string(meta),
			Bucket:         &debit,
		}); err != nil {
			return 0, 0, err
		}
		if _, _, err := grantCoinsTx(ctx, tx, Grant{
			UserID:         recipient,
			Amount:         hd.amount,
			Kind:           KindRevenueShare,
			IdempotencyKey: "dispute-release:" + hd.id + ":recipient",
			RefType:        "contract",
			RefID:          contractID,
			Metadata:       string(meta),
			Bucket:         &comp,
		}); err != nil {
			return 0, 0, err
		}
		released++
		total += hd.amount
	}
	return released, total, nil
}
