package app

// Chargeback / refund clawback engine (migration 000056).
//
// A refund used to claw only the buyer's paid bucket: buy 700 with a
// stolen card, unlock an alt's chapters, chargeback — the buyer's
// paid bucket was empty, pending_clawback was flagged, and the
// creator's earned coins stayed payoutable. The platform ate it.
//
// Now a refund first ATTRIBUTES the order's coins to where they
// actually ended up, replaying the buyer's ledger with FIFO
// purchase lots (oldest bought coins are spent first, matching the
// free -> purchased -> earned spend order):
//
//   - unspent purchased balance        -> claw the buyer
//   - unlock revenue splits            -> claw writer/translator/
//     editor/voice/original/platform/dispute-hold recipients,
//     proportional to each credit's paid part
//   - escrow holds                     -> pool attribution; draws
//     (release/fee) claw the worker/platform, the undrawn pool is
//     frozen by returning the gross slice to the employer and
//     clawing the purchased part (escrow_refunded grows, so later
//     releases shrink instead of minting)
//   - retainer payments                -> claw editor/platform
//   - dispute holds later released     -> claw the final recipient
//   - penalty-destroyed coins          -> already recovered
//   - anything untraceable (legacy)    -> buyer debt, never forgiven
//
// Partial refunds claw every allocation proportionally (cumulative
// rounding, so the parts sum exactly to the refunded coin target).
// Collection takes the recipient's balance first (earned-attributed
// part from earned, then purchased, then free — never negative),
// then consumes pending/approved payout holds (reducing or
// cancelling the request), and whatever is left — already paid out
// or already spent — stays as debt_coins on the allocation. Debt
// blocks/reduces payout (payout.go summary + sweep) until collected
// from a later balance. Every collection is a kind='refund' ledger
// row plus an audit row, keyed by the allocation's cumulative
// collected total, so webhook replays and admin retries collect
// only target - collected and can never double-claw.
//
// Honest limits: attribution is FIFO-fungible, not coin-serialised
// (coins have no serial numbers); a recipient who already spent
// earned coins onward owes debt rather than the downstream
// recipient being chased; plagiarism-redirected earnings stay
// attributed to the plagiarist (debt if already clawed away).

import (
	"context"
	"encoding/json"
	"errors"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"novelovia/backend/internal/coins"
)

type clawAllocation struct {
	ID               string
	OrderID          string
	UserID           string
	SourceKey        string
	SourceLedgerID   *string
	Kind             string
	Attributed       int64
	AttributedEarned int64
	Gross            int64 // escrow pool gross slice
	Target           int64
	Collected        int64
	Debt             int64
	Metadata         map[string]any
	// collectDelta is this run's allowed collection (target -
	// collected, globally capped); not persisted directly.
	collectDelta int64
}

func (a *clawAllocation) metaInt(key string) int64 {
	if a.Metadata == nil {
		return 0
	}
	switch v := a.Metadata[key].(type) {
	case float64:
		return int64(v)
	case int64:
		return v
	case json.Number:
		n, _ := v.Int64()
		return n
	}
	return 0
}

func (a *clawAllocation) metaString(key string) string {
	if a.Metadata == nil {
		return ""
	}
	s, _ := a.Metadata[key].(string)
	return s
}

// --- Attribution simulation -------------------------------------------------

type simLedgerRow struct {
	ID        string
	UserID    string
	Amount    int64
	Kind      string
	Key       string
	RefType   string
	RefID     string
	Paid      int64
	Free      int64
	Earned    int64
	Metadata  map[string]any
	CreatedAt time.Time
}

func (r simLedgerRow) unbucketed() bool {
	return r.Paid == 0 && r.Free == 0 && r.Earned == 0
}

// paidPart is the credit's paid-bucket part, classifying legacy
// unbucketed rows by kind (same rule as coins.LedgerBucketSumsSQL).
func (r simLedgerRow) paidPart() int64 {
	if r.unbucketed() {
		if coins.BucketKindPaid(r.Kind) {
			return r.Amount
		}
		return 0
	}
	return r.Paid
}

// purchasedDebit is how much of a debit came out of the purchased
// (paid-but-not-earned) bucket.
func (r simLedgerRow) purchasedDebit() int64 {
	if r.Amount >= 0 {
		return 0
	}
	if r.unbucketed() {
		switch r.Kind {
		case coins.KindUnlockSpend, coins.KindEscrowHold,
			coins.KindRetainer, coins.KindPenalty, coins.KindRefund:
			return -r.Amount
		}
		return 0
	}
	if r.Paid >= 0 {
		return 0
	}
	p := -(r.Paid - r.Earned)
	if p < 0 {
		return 0
	}
	return p
}

const simLedgerCols = `id::text, user_id::text, amount, kind,
	idempotency_key, COALESCE(ref_type,''), COALESCE(ref_id,''),
	paid_amount, free_amount, earned_amount, metadata, created_at`

func scanSimRows(rows pgx.Rows) ([]simLedgerRow, error) {
	defer rows.Close()
	out := []simLedgerRow{}
	for rows.Next() {
		var r simLedgerRow
		var raw json.RawMessage
		if err := rows.Scan(&r.ID, &r.UserID, &r.Amount, &r.Kind,
			&r.Key, &r.RefType, &r.RefID, &r.Paid, &r.Free,
			&r.Earned, &raw, &r.CreatedAt); err != nil {
			return nil, err
		}
		r.Metadata = map[string]any{}
		_ = json.Unmarshal(raw, &r.Metadata)
		out = append(out, r)
	}
	return out, rows.Err()
}

type purchaseLot struct {
	orderID   string // "" = purchased-like coins not from an order
	remaining int64
}

type escrowPoolSim struct {
	gross  int64 // undrawn gross
	paid   int64 // undrawn paid part
	target int64 // undrawn target-order purchased part
}

// allocateProportional splits total across weights with cumulative
// rounding so the parts sum exactly to total.
func allocateProportional(total int64, weights []int64) []int64 {
	out := make([]int64, len(weights))
	var weightSum int64
	for _, w := range weights {
		if w > 0 {
			weightSum += w
		}
	}
	if total <= 0 || weightSum <= 0 {
		return out
	}
	var cumWeight, cumOut int64
	for i, w := range weights {
		if w <= 0 {
			continue
		}
		cumWeight += w
		target := cumWeight * total / weightSum
		out[i] = target - cumOut
		cumOut = target
	}
	return out
}

// attributeOrderCoins replays the buyer's ledger and returns where
// the order's coins ended up. The sum of Attributed is the order's
// coin count (unattributed remainder included), never more.
func attributeOrderCoins(ctx context.Context, tx pgx.Tx,
	order coinOrder) ([]*clawAllocation, error) {
	buyerRows, err := func() ([]simLedgerRow, error) {
		rows, err := tx.Query(ctx,
			`SELECT `+simLedgerCols+` FROM coin_ledger
			  WHERE user_id = $1 ORDER BY created_at, id`, order.UserID)
		if err != nil {
			return nil, err
		}
		return scanSimRows(rows)
	}()
	if err != nil {
		return nil, err
	}
	// Escrow pool draws by anyone (worker/fee credits are not on
	// the buyer's ledger; the refund credit is, and is de-duped).
	drawRows, err := func() ([]simLedgerRow, error) {
		rows, err := tx.Query(ctx,
			`SELECT `+simLedgerCols+` FROM coin_ledger
			  WHERE amount > 0
			    AND kind IN ('escrow_release','escrow_refund','platform_fee')
			    AND ref_type IN ('contract','cover_contract','audiobook_project')
			    AND idempotency_key NOT LIKE 'retainer-%'
			  ORDER BY created_at, id`)
		if err != nil {
			return nil, err
		}
		return scanSimRows(rows)
	}()
	if err != nil {
		return nil, err
	}
	// Unlock split credits for this reader, grouped by chapter.
	unlockCredits := map[string][]simLedgerRow{}
	{
		rows, err := tx.Query(ctx,
			`SELECT `+simLedgerCols+` FROM coin_ledger
			  WHERE idempotency_key LIKE $1 ORDER BY created_at, id`,
			"unlock-split:"+order.UserID+":%")
		if err != nil {
			return nil, err
		}
		credits, err := scanSimRows(rows)
		if err != nil {
			return nil, err
		}
		for _, c := range credits {
			// Key is unlock-split:<reader>:<chapter>:<role>;
			// ref_id is the chapter except for dispute holds
			// (contract), so the key is the reliable grouping.
			chapterID := c.RefID
			if parts := strings.Split(c.Key, ":"); len(parts) == 4 {
				chapterID = parts[2]
			}
			unlockCredits[chapterID] = append(unlockCredits[chapterID], c)
		}
	}
	// Retainer credits keyed by the debit's suffix
	// (retainer:<contract>:<period> -> retainer-pay:/retainer-fee:).
	retainerCredits := map[string][]simLedgerRow{}
	{
		keys := []string{}
		for _, r := range buyerRows {
			if r.Kind == coins.KindRetainer && r.Amount < 0 &&
				strings.HasPrefix(r.Key, "retainer:") {
				suffix := strings.TrimPrefix(r.Key, "retainer:")
				keys = append(keys, "retainer-pay:"+suffix,
					"retainer-fee:"+suffix)
			}
		}
		if len(keys) > 0 {
			rows, err := tx.Query(ctx,
				`SELECT `+simLedgerCols+` FROM coin_ledger
				  WHERE idempotency_key = ANY($1)
				  ORDER BY created_at, id`, keys)
			if err != nil {
				return nil, err
			}
			credits, err := scanSimRows(rows)
			if err != nil {
				return nil, err
			}
			for _, c := range credits {
				suffix := strings.TrimPrefix(c.Key, "retainer-pay:")
				suffix = strings.TrimPrefix(suffix, "retainer-fee:")
				retainerCredits[suffix] = append(retainerCredits[suffix], c)
			}
		}
	}
	// Gift credits keyed by the sender debit's idempotency suffix
	// (gift-send:<sender>:<key> -> gift-receive:<sender>:<key>).
	giftCredits := map[string][]simLedgerRow{}
	{
		keys := []string{}
		for _, r := range buyerRows {
			if r.Kind == coins.KindGiftSend && r.Amount < 0 &&
				strings.HasPrefix(r.Key, "gift-send:") {
				keys = append(keys, "gift-receive:"+strings.TrimPrefix(r.Key, "gift-send:"))
			}
		}
		if len(keys) > 0 {
			rows, err := tx.Query(ctx,
				`SELECT `+simLedgerCols+` FROM coin_ledger
				  WHERE idempotency_key = ANY($1)
				  ORDER BY created_at, id`, keys)
			if err != nil {
				return nil, err
			}
			credits, err := scanSimRows(rows)
			if err != nil {
				return nil, err
			}
			for _, c := range credits {
				suffix := strings.TrimPrefix(c.Key, "gift-receive:")
				giftCredits[suffix] = append(giftCredits[suffix], c)
			}
		}
	}
	// Dispute releases: hold ledger id -> final recipient credit.
	disputeReleaseByHold := map[string]simLedgerRow{}
	{
		rows, err := tx.Query(ctx,
			`SELECT `+simLedgerCols+` FROM coin_ledger
			  WHERE kind = 'revenue_share'
			    AND idempotency_key LIKE 'dispute-release:%:recipient'`)
		if err != nil {
			return nil, err
		}
		credits, err := scanSimRows(rows)
		if err != nil {
			return nil, err
		}
		for _, c := range credits {
			if holdID, _ := c.Metadata["hold_id"].(string); holdID != "" {
				disputeReleaseByHold[holdID] = c
			}
		}
	}

	allocs := map[string]*clawAllocation{}
	addAlloc := func(a *clawAllocation) {
		if a.Attributed <= 0 {
			return
		}
		if prev, ok := allocs[a.SourceKey]; ok {
			prev.Attributed += a.Attributed
			prev.AttributedEarned += a.AttributedEarned
			if prev.AttributedEarned > prev.Attributed {
				prev.AttributedEarned = prev.Attributed
			}
			return
		}
		allocs[a.SourceKey] = a
	}
	// creditAlloc attributes targetPurchased (the order-funded part
	// of a spend) across the recipient credits it funded,
	// proportional to each credit's paid part. Any remainder the
	// credits cannot account for is unattributed buyer debt.
	creditAlloc := func(targetPurchased, sourcePaid int64,
		credits []simLedgerRow) {
		if targetPurchased <= 0 {
			return
		}
		weights := make([]int64, len(credits))
		var weightSum int64
		for i, c := range credits {
			weights[i] = c.paidPart()
			if weights[i] < 0 {
				weights[i] = 0
			}
			weightSum += weights[i]
		}
		total := targetPurchased
		if sourcePaid > 0 && weightSum < sourcePaid {
			total = targetPurchased * weightSum / sourcePaid
		}
		parts := allocateProportional(total, weights)
		var allocated int64
		for i, c := range credits {
			if parts[i] <= 0 {
				continue
			}
			allocated += parts[i]
			kind := "revenue"
			switch c.Kind {
			case coins.KindPlatformFee:
				kind = "platform_fee"
			case coins.KindDisputeHold:
				kind = "dispute_hold"
			case coins.KindEscrowRelease:
				kind = "escrow_release"
			case coins.KindRetainer:
				kind = "retainer"
			}
			earned := int64(0)
			if weights[i] > 0 && c.Earned > 0 {
				earned = parts[i] * c.Earned / weights[i]
				if earned > parts[i] {
					earned = parts[i]
				}
			}
			userID, sourceID := c.UserID, c.ID
			// A dispute hold that was later released belongs to
			// the final recipient now, not the platform. The
			// source key stays the hold row so partial-claw
			// collection history carries over.
			if c.Kind == coins.KindDisputeHold {
				if rel, ok := disputeReleaseByHold[c.ID]; ok {
					userID, sourceID, kind = rel.UserID, rel.ID, "revenue"
				}
			}
			sid := sourceID
			addAlloc(&clawAllocation{
				OrderID: order.ID, UserID: userID,
				SourceKey: "ledger:" + c.ID, SourceLedgerID: &sid,
				Kind: kind, Attributed: parts[i],
				AttributedEarned: earned,
				Metadata: map[string]any{
					"credit_kind": c.Kind, "credit_key": c.Key,
					"ref_type": c.RefType, "ref_id": c.RefID,
				},
			})
		}
		if remainder := targetPurchased - allocated; remainder > 0 {
			addAlloc(&clawAllocation{
				OrderID: order.ID, UserID: order.UserID,
				SourceKey: "unattributed", Kind: "unattributed",
				Attributed: remainder, Metadata: map[string]any{},
			})
		}
	}

	var lots []purchaseLot
	drawLots := func(amount int64, preferOrder string) (targetDrawn int64) {
		// FIFO, except a refund of another order prefers that
		// order's lot (it clawed that order's coins first).
		orderIdx := make([]int, len(lots))
		for i := range lots {
			orderIdx[i] = i
		}
		if preferOrder != "" {
			sort.SliceStable(orderIdx, func(a, b int) bool {
				pa := lots[orderIdx[a]].orderID == preferOrder
				pb := lots[orderIdx[b]].orderID == preferOrder
				return pa && !pb
			})
		}
		for _, i := range orderIdx {
			if amount <= 0 {
				break
			}
			take := min(amount, lots[i].remaining)
			if take <= 0 {
				continue
			}
			lots[i].remaining -= take
			amount -= take
			if lots[i].orderID == order.ID {
				targetDrawn += take
			}
		}
		return targetDrawn
	}
	pools := map[string]*escrowPoolSim{}
	poolKey := func(refType, refID string) string { return refType + ":" + refID }

	// Interleave buyer rows with pool draws chronologically.
	type event struct {
		row     simLedgerRow
		isDraw  bool
		buyerIx int
	}
	events := []event{}
	buyerRowIDs := map[string]bool{}
	for i, r := range buyerRows {
		buyerRowIDs[r.ID] = true
		events = append(events, event{row: r, buyerIx: i})
	}
	for _, r := range drawRows {
		if buyerRowIDs[r.ID] {
			continue // escrow_refund to buyer: already a buyer row
		}
		events = append(events, event{row: r, isDraw: true, buyerIx: -1})
	}
	priority := func(e event) int {
		if e.isDraw {
			return 2
		}
		switch {
		case e.row.Kind == coins.KindPurchase:
			return 0
		case e.row.Kind == coins.KindEscrowHold:
			return 1
		case e.row.Kind == coins.KindEscrowRefund:
			return 2
		}
		return 3
	}
	sort.SliceStable(events, func(i, j int) bool {
		if !events[i].row.CreatedAt.Equal(events[j].row.CreatedAt) {
			return events[i].row.CreatedAt.Before(events[j].row.CreatedAt)
		}
		return priority(events[i]) < priority(events[j])
	})

	processPoolDraw := func(r simLedgerRow) {
		pool := pools[poolKey(r.RefType, r.RefID)]
		if pool == nil || pool.gross <= 0 {
			return // pool not funded by this buyer (or already empty)
		}
		drawGross := r.Amount
		drawPaid := r.paidPart()
		var targetDraw int64
		if drawGross >= pool.gross {
			targetDraw = pool.target
		} else {
			targetDraw = pool.target * drawGross / pool.gross
		}
		pool.gross -= drawGross
		if pool.gross < 0 {
			pool.gross = 0
		}
		pool.paid -= drawPaid
		if pool.paid < 0 {
			pool.paid = 0
		}
		pool.target -= targetDraw
		if pool.target < 0 {
			pool.target = 0
		}
		if targetDraw <= 0 {
			return
		}
		if clawback, _ := r.Metadata["chargeback_clawback"].(bool); clawback {
			// Our own pool claw: coins were collected, they do
			// not return to the buyer's lots. The pool
			// allocation's collected history (merged at upsert)
			// keeps the attribution total conserved.
			return
		}
		if r.Kind == coins.KindEscrowRefund && r.UserID == order.UserID {
			// Employer got their composition back: target part
			// re-enters the lot queue, as does any other
			// purchased part of the refund.
			lots = append(lots, purchaseLot{orderID: order.ID, remaining: targetDraw})
			other := drawPaid - r.Earned - targetDraw
			if other > 0 {
				lots = append(lots, purchaseLot{orderID: "", remaining: other})
			}
			return
		}
		kind := "escrow_release"
		if r.Kind == coins.KindPlatformFee {
			kind = "platform_fee"
		}
		earned := min(targetDraw, max(r.Earned, 0))
		sid := r.ID
		addAlloc(&clawAllocation{
			OrderID: order.ID, UserID: r.UserID,
			SourceKey: "ledger:" + r.ID, SourceLedgerID: &sid,
			Kind: kind, Attributed: targetDraw,
			AttributedEarned: earned,
			Metadata: map[string]any{
				"credit_kind": r.Kind, "credit_key": r.Key,
				"ref_type": r.RefType, "ref_id": r.RefID,
			},
		})
	}

	for _, e := range events {
		r := e.row
		if e.isDraw {
			processPoolDraw(r)
			continue
		}
		switch {
		case r.Kind == coins.KindPurchase && r.Amount > 0:
			lotOrder := ""
			if r.RefType == "coin_order" {
				lotOrder = r.RefID
			} else if strings.HasPrefix(r.Key, "purchase:order:") {
				lotOrder = strings.TrimPrefix(r.Key, "purchase:order:")
			}
			lots = append(lots, purchaseLot{orderID: lotOrder, remaining: r.Amount})
		case r.Kind == coins.KindEscrowRefund && r.Amount > 0:
			processPoolDraw(r)
		case r.Kind == coins.KindUnlockSpend && r.Amount < 0:
			target := drawLots(r.purchasedDebit(), "")
			sourcePaid := -r.Paid
			if r.unbucketed() {
				sourcePaid = -r.Amount
			}
			// The unlock_spend debit carries no ref_id; its
			// key is unlock:<reader>:<chapter>.
			chapterID := r.RefID
			if parts := strings.Split(r.Key, ":"); len(parts) == 3 {
				chapterID = parts[2]
			}
			creditAlloc(target, sourcePaid, unlockCredits[chapterID])
		case r.Kind == coins.KindEscrowHold && r.Amount < 0:
			target := drawLots(r.purchasedDebit(), "")
			key := poolKey(r.RefType, r.RefID)
			pool := pools[key]
			if pool == nil {
				pool = &escrowPoolSim{}
				pools[key] = pool
			}
			pool.gross += -r.Amount
			paid := -r.Paid
			if r.unbucketed() {
				paid = -r.Amount
			}
			pool.paid += paid
			pool.target += target
		case r.Kind == coins.KindRetainer && r.Amount < 0:
			target := drawLots(r.purchasedDebit(), "")
			sourcePaid := -r.Paid
			if r.unbucketed() {
				sourcePaid = -r.Amount
			}
			suffix := strings.TrimPrefix(r.Key, "retainer:")
			creditAlloc(target, sourcePaid, retainerCredits[suffix])
		case r.Kind == coins.KindGiftSend && r.Amount < 0:
			target := drawLots(r.purchasedDebit(), "")
			sourcePaid := -r.Paid
			if r.unbucketed() {
				sourcePaid = -r.Amount
			}
			suffix := strings.TrimPrefix(r.Key, "gift-send:")
			creditAlloc(target, sourcePaid, giftCredits[suffix])
		case r.Kind == coins.KindRefund && r.Amount < 0:
			// A refund debit is collection, not a spend. This
			// order's own claw rows must not shrink attribution
			// (collected history lives on the allocations); a
			// refund of another order consumed that order's lot.
			otherOrder, _ := r.Metadata["order_id"].(string)
			if otherOrder == "" &&
				strings.HasPrefix(r.Key, "refund:order:") {
				rest := strings.TrimPrefix(r.Key, "refund:order:")
				if ix := strings.LastIndex(rest, ":"); ix > 0 {
					otherOrder = rest[:ix]
				}
			}
			if otherOrder != order.ID {
				drawLots(r.purchasedDebit(), otherOrder)
			}
		case r.Amount < 0:
			// Penalty / adjustment / payout_hold / anything else:
			// purchased coins destroyed or cashed out by the
			// buyer. Penalty-destroyed coins were already
			// recovered by the platform.
			target := drawLots(r.purchasedDebit(), "")
			if target > 0 {
				kind, key := "unattributed", "unattributed"
				if r.Kind == coins.KindPenalty {
					kind, key = "destroyed", "destroyed"
				}
				addAlloc(&clawAllocation{
					OrderID: order.ID, UserID: order.UserID,
					SourceKey: key, Kind: kind, Attributed: target,
					Metadata: map[string]any{},
				})
			}
		case r.Amount > 0:
			// Other credits: a paid-but-not-earned part is
			// purchased-like balance for FIFO purposes (e.g. a
			// plagiarism redirect's purchased part). Earned and
			// free parts never enter the purchase-lot queue.
			if r.Kind != coins.KindPayoutReturn {
				if other := r.paidPart() - r.Earned; other > 0 {
					lots = append(lots, purchaseLot{orderID: "", remaining: other})
				}
			}
		}
	}

	// Unspent target lot + undrawn pools.
	var unspent int64
	for _, lot := range lots {
		if lot.orderID == order.ID {
			unspent += lot.remaining
		}
	}
	addAlloc(&clawAllocation{
		OrderID: order.ID, UserID: order.UserID,
		SourceKey: "buyer_unspent", Kind: "buyer_balance",
		Attributed: unspent, Metadata: map[string]any{},
	})
	for key, pool := range pools {
		if pool.target <= 0 {
			continue
		}
		refType, refID, _ := strings.Cut(key, ":")
		gross := pool.target
		if pool.paid > 0 {
			gross = pool.gross * pool.target / pool.paid
			if gross < pool.target {
				gross = pool.target
			}
			if gross > pool.gross {
				gross = pool.gross
			}
		}
		addAlloc(&clawAllocation{
			OrderID: order.ID, UserID: order.UserID,
			SourceKey: "escrow_pool:" + key, Kind: "escrow_pool",
			Attributed: pool.target, Gross: gross,
			Metadata: map[string]any{
				"ref_type": refType, "ref_id": refID,
			},
		})
	}

	out := make([]*clawAllocation, 0, len(allocs))
	var total int64
	for _, a := range allocs {
		out = append(out, a)
		total += a.Attributed
	}
	// Conservation: attribution can never exceed the order, and
	// any shortfall is unattributed buyer debt.
	if total < int64(order.Coins) {
		short := int64(order.Coins) - total
		found := false
		for _, a := range out {
			if a.SourceKey == "unattributed" {
				a.Attributed += short
				found = true
			}
		}
		if !found {
			out = append(out, &clawAllocation{
				OrderID: order.ID, UserID: order.UserID,
				SourceKey: "unattributed", Kind: "unattributed",
				Attributed: short, Metadata: map[string]any{},
			})
		}
		total = int64(order.Coins)
	}
	sortAllocations(out)
	if total > int64(order.Coins) {
		weights := make([]int64, len(out))
		for i, a := range out {
			weights[i] = a.Attributed
		}
		parts := allocateProportional(int64(order.Coins), weights)
		for i, a := range out {
			if a.Attributed > 0 {
				a.AttributedEarned = a.AttributedEarned * parts[i] / a.Attributed
				a.Gross = a.Gross * parts[i] / a.Attributed
			}
			a.Attributed = parts[i]
		}
	}
	return out, nil
}

// sortAllocations is the deterministic order used for cumulative
// rounding and collection: pool freeze first, then buyer, then
// recipients by source key, destroyed/unattributed last.
func sortAllocations(allocs []*clawAllocation) {
	rank := func(a *clawAllocation) int {
		switch a.Kind {
		case "escrow_pool":
			return 0
		case "buyer_balance":
			return 1
		case "destroyed":
			return 3
		case "unattributed":
			return 4
		}
		return 2
	}
	sort.SliceStable(allocs, func(i, j int) bool {
		if rank(allocs[i]) != rank(allocs[j]) {
			return rank(allocs[i]) < rank(allocs[j])
		}
		if allocs[i].UserID != allocs[j].UserID {
			return allocs[i].UserID < allocs[j].UserID
		}
		return allocs[i].SourceKey < allocs[j].SourceKey
	})
}

// --- Collection -------------------------------------------------------------

// clawBucketDelta builds the debit composition for collecting
// amount from a balance, preferring the bucket the allocation was
// attributed to (earned part from earned, purchased part from
// purchased, remainder from free, then any bucket left). The
// result never drives a bucket negative; collect is capped by the
// caller at the total balance.
func clawBucketDelta(amount, attributedEarnedShare int64,
	paidBal, freeBal, earnedBal int64) coins.BucketDelta {
	purchasedBal := max(paidBal-earnedBal, 0)
	earnedUse := min(amount, attributedEarnedShare, earnedBal)
	rest := amount - earnedUse
	purchasedUse := min(rest, purchasedBal)
	rest -= purchasedUse
	freeUse := min(rest, freeBal)
	rest -= freeUse
	if rest > 0 { // earned beyond the attributed share
		extra := min(rest, earnedBal-earnedUse)
		earnedUse += extra
		rest -= extra
	}
	return coins.BucketDelta{
		Paid:   -(earnedUse + purchasedUse),
		Free:   -freeUse,
		Earned: -earnedUse,
	}
}

// collectAllocationTx collects up to delta coins for one allocation
// inside tx and returns how much was actually collected. Balance
// first, then pending/approved payout holds (reduced/cancelled),
// remainder stays debt. Ledger rows are keyed by the allocation's
// cumulative collected total after each chunk.
func collectAllocationTx(ctx context.Context, tx pgx.Tx,
	order coinOrder, alloc *clawAllocation, delta int64,
	source, actorID string) (int64, error) {
	if delta <= 0 {
		return 0, nil
	}
	if alloc.Kind == "destroyed" {
		// Penalty already took these coins; recovered by
		// definition, no second debit.
		return delta, nil
	}
	if alloc.Kind == "escrow_pool" {
		return collectEscrowPoolTx(ctx, tx, order, alloc, delta, source)
	}
	// Lock payout holds before the balance row (same order as
	// payout review: payout row -> balance) to avoid deadlocks.
	type payoutHold struct {
		id     string
		coins  int64
		rate   *int64
		status string
	}
	var holds []payoutHold
	if alloc.UserID != coins.PlatformUserID {
		rows, err := tx.Query(ctx,
			`SELECT id::text, coins, rate_idr_per_coin, status
			   FROM payout_requests
			  WHERE user_id = $1 AND status IN ('pending','approved')
			    AND rate_idr_per_coin IS NOT NULL
			  ORDER BY created_at, id FOR UPDATE`, alloc.UserID)
		if err != nil {
			return 0, err
		}
		for rows.Next() {
			var h payoutHold
			if err := rows.Scan(&h.id, &h.coins, &h.rate, &h.status); err != nil {
				rows.Close()
				return 0, err
			}
			holds = append(holds, h)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return 0, err
		}
	}
	// Lock + read the balance composition.
	if _, err := tx.Exec(ctx,
		`INSERT INTO coin_balances (user_id, balance) VALUES ($1, 0)
		 ON CONFLICT (user_id) DO NOTHING`, alloc.UserID); err != nil {
		return 0, err
	}
	if _, err := tx.Exec(ctx,
		`SELECT balance FROM coin_balances WHERE user_id = $1 FOR UPDATE`,
		alloc.UserID); err != nil {
		return 0, err
	}
	totalBal, paidBal, freeBal, earnedBal, err :=
		coinBalanceSplitEarned(ctx, tx, alloc.UserID)
	if err != nil {
		return 0, err
	}
	collected := int64(0)
	remaining := delta
	// Earned share of this chunk, proportional to the allocation.
	earnedShare := int64(0)
	if alloc.Attributed > 0 {
		earnedShare = alloc.AttributedEarned * delta / alloc.Attributed
	}
	if take := min(remaining, totalBal); take > 0 {
		debit := clawBucketDelta(take, earnedShare, paidBal, freeBal, earnedBal)
		after := alloc.Collected + collected + take
		if _, _, _, err := grantCoinsTxBucket(ctx, tx, alloc.UserID,
			-take, coins.KindRefund,
			"chargeback-claw:"+order.ID+":"+alloc.SourceKey+":"+clawItoa(after),
			"coin_order", order.ID,
			map[string]any{
				"order_id": order.ID, "source": source,
				"chargeback_clawback": true,
				"allocation_kind":     alloc.Kind,
				"source_key":          alloc.SourceKey,
				"source_ledger_id":    alloc.metaString("credit_key"),
			}, &debit); err != nil {
			return collected, err
		}
		collected += take
		remaining -= take
	}
	// Consume payout holds: return the held earned coins and claw
	// them in the same breath (net balance zero, full audit
	// trail), reducing or cancelling the request so the money
	// cannot leave while the chargeback is outstanding.
	for _, h := range holds {
		if remaining <= 0 {
			break
		}
		take := min(remaining, h.coins)
		if take <= 0 {
			continue
		}
		back := coins.BucketDelta{Paid: take, Earned: take}
		if _, _, _, err := grantCoinsTxBucket(ctx, tx, alloc.UserID,
			take, coins.KindPayoutReturn,
			"chargeback-payout-return:"+order.ID+":"+alloc.SourceKey+":"+h.id+":"+clawItoa(alloc.Collected+collected+take),
			"payout_request", h.id,
			map[string]any{
				"order_id": order.ID, "chargeback_clawback": true,
				"source_key": alloc.SourceKey,
			}, &back); err != nil {
			return collected, err
		}
		debit := coins.BucketDelta{Paid: -take, Earned: -take}
		after := alloc.Collected + collected + take
		if _, _, _, err := grantCoinsTxBucket(ctx, tx, alloc.UserID,
			-take, coins.KindRefund,
			"chargeback-claw:"+order.ID+":"+alloc.SourceKey+":"+clawItoa(after),
			"coin_order", order.ID,
			map[string]any{
				"order_id": order.ID, "source": source,
				"chargeback_clawback": true,
				"allocation_kind":     alloc.Kind,
				"source_key":          alloc.SourceKey,
				"payout_request_id":   h.id,
			}, &debit); err != nil {
			return collected, err
		}
		if take >= h.coins {
			// Fully consumed: cancel (coins column keeps the
			// original request amount; CHECK coins > 0).
			if _, err := tx.Exec(ctx,
				`UPDATE payout_requests
				    SET status = 'cancelled',
				        note = CASE WHEN note = '' THEN 'chargeback_clawback'
				                    ELSE note || ' | chargeback_clawback' END,
				        updated_at = now()
				  WHERE id = $1`, h.id); err != nil {
				return collected, err
			}
		} else {
			if _, err := tx.Exec(ctx,
				`UPDATE payout_requests
				    SET coins = coins - $2,
				        amount_idr = (coins - $2) * rate_idr_per_coin,
				        note = CASE WHEN note = '' THEN 'chargeback_clawback'
				                    ELSE note || ' | chargeback_clawback' END,
				        updated_at = now()
				  WHERE id = $1`, h.id, take); err != nil {
				return collected, err
			}
		}
		auditActor := actorID
		if auditActor == "" {
			auditActor = coins.PlatformUserID
		}
		if err := auditAdminTx(ctx, tx, auditActor,
			"payout.chargeback_reduced", "payout_request", h.id,
			map[string]any{
				"order_id": order.ID, "user_id": alloc.UserID,
				"coins_taken": take, "coins_before": h.coins,
				"status_before": h.status,
			}); err != nil {
			return collected, err
		}
		collected += take
		remaining -= take
	}
	return collected, nil
}

func clawItoa(v int64) string {
	if v == 0 {
		return "0"
	}
	neg := v < 0
	if neg {
		v = -v
	}
	b := []byte{}
	for v > 0 {
		b = append([]byte{byte('0' + v%10)}, b...)
		v /= 10
	}
	if neg {
		b = append([]byte{'-'}, b...)
	}
	return string(b)
}

// collectEscrowPoolTx freezes an undrawn escrow pool slice: the
// gross slice returns to the employer as an escrow_refund draw
// (so the pool's releasable remainder shrinks), the purchased part
// is clawed as the chargeback, and the employer's free/earned part
// of the slice stays theirs. escrow_refunded on the contract row
// grows by the gross slice, capping every later release path.
func collectEscrowPoolTx(ctx context.Context, tx pgx.Tx,
	order coinOrder, alloc *clawAllocation, delta int64,
	source string) (int64, error) {
	refType := alloc.metaString("ref_type")
	refID := alloc.metaString("ref_id")
	if refType == "" || refID == "" || alloc.Attributed <= 0 {
		return 0, nil
	}
	// Gross slice for this chunk, cumulative-proportional.
	grossCollected := alloc.metaInt("gross_collected")
	grossTarget := alloc.Gross * (alloc.Collected + delta) / alloc.Attributed
	grossDelta := grossTarget - grossCollected
	if grossDelta < delta {
		grossDelta = delta
	}
	// Shrink the contract's releasable escrow first; if the
	// accounting row cannot cover the slice (already released /
	// refunded through another path), collect nothing and leave
	// debt rather than minting a refund draw.
	table := map[string]string{
		"contract":          "contracts",
		"cover_contract":    "cover_contracts",
		"audiobook_project": "audiobook_projects",
	}[refType]
	if table == "" {
		return 0, nil
	}
	tag, err := tx.Exec(ctx,
		`UPDATE `+table+`
		    SET escrow_refunded = escrow_refunded + $2, updated_at = now()
		  WHERE id = $1
		    AND escrow_total - escrow_released - escrow_refunded >= $2`,
		refID, grossDelta)
	if err != nil {
		return 0, err
	}
	if tag.RowsAffected() != 1 {
		return 0, nil
	}
	// Return the gross slice (purchased part = delta, rest free),
	// then claw the purchased part.
	credit := coins.BucketDelta{Paid: delta, Free: grossDelta - delta}
	if _, _, _, err := grantCoinsTxBucket(ctx, tx, order.UserID,
		grossDelta, coins.KindEscrowRefund,
		"chargeback-escrow-return:"+order.ID+":"+alloc.SourceKey+":"+clawItoa(alloc.Collected+delta),
		refType, refID,
		map[string]any{
			"order_id": order.ID, "chargeback_clawback": true,
			"escrow_draw": true, "gross": grossDelta,
			"pool_earned_drawn": 0, "source_key": alloc.SourceKey,
		}, &credit); err != nil {
		return 0, err
	}
	debit := coins.BucketDelta{Paid: -delta}
	if _, _, _, err := grantCoinsTxBucket(ctx, tx, order.UserID,
		-delta, coins.KindRefund,
		"chargeback-claw:"+order.ID+":"+alloc.SourceKey+":"+clawItoa(alloc.Collected+delta),
		"coin_order", order.ID,
		map[string]any{
			"order_id": order.ID, "source": source,
			"chargeback_clawback": true,
			"allocation_kind":     alloc.Kind,
			"source_key":          alloc.SourceKey,
			"escrow_gross":        grossDelta,
		}, &debit); err != nil {
		return 0, err
	}
	if alloc.Metadata == nil {
		alloc.Metadata = map[string]any{}
	}
	alloc.Metadata["gross_collected"] = grossCollected + grossDelta
	return delta, nil
}

// --- Debt sweep (payout path) ----------------------------------------------

// chargebackDebtCoins is the user's outstanding chargeback debt.
func chargebackDebtCoins(ctx context.Context, q querier, userID string) int64 {
	var debt int64
	_ = q.QueryRow(ctx,
		`SELECT COALESCE(SUM(debt_coins), 0)
		   FROM payment_clawback_allocations WHERE user_id = $1`,
		userID).Scan(&debt)
	return debt
}

// sweepChargebackDebtTx collects outstanding chargeback debt from
// the user's current balance / payout holds inside tx. Called
// before payout request/approval so debt is collected from money
// that is about to leave, and any remainder blocks the payout.
func sweepChargebackDebtTx(ctx context.Context, tx pgx.Tx, userID string) (int64, error) {
	rows, err := tx.Query(ctx,
		`SELECT a.id::text, a.order_id::text, a.user_id::text,
		        a.source_key, a.source_ledger_id::text, a.kind,
		        a.attributed_coins, a.attributed_earned_coins,
		        a.gross_coins, a.target_coins, a.collected_coins,
		        a.debt_coins, a.metadata,
		        o.user_id::text, o.coins, o.price_idr, o.provider
		   FROM payment_clawback_allocations a
		   JOIN coin_orders o ON o.id = a.order_id
		  WHERE a.user_id = $1 AND a.debt_coins > 0
		  ORDER BY a.created_at, a.id
		  FOR UPDATE OF a`, userID)
	if err != nil {
		return 0, err
	}
	type debtRow struct {
		alloc clawAllocation
		order coinOrder
	}
	var debts []debtRow
	for rows.Next() {
		var d debtRow
		var raw json.RawMessage
		if err := rows.Scan(&d.alloc.ID, &d.alloc.OrderID,
			&d.alloc.UserID, &d.alloc.SourceKey,
			&d.alloc.SourceLedgerID, &d.alloc.Kind,
			&d.alloc.Attributed, &d.alloc.AttributedEarned,
			&d.alloc.Gross, &d.alloc.Target, &d.alloc.Collected,
			&d.alloc.Debt, &raw,
			&d.order.UserID, &d.order.Coins, &d.order.PriceIDR,
			&d.order.Provider); err != nil {
			rows.Close()
			return 0, err
		}
		d.order.ID = d.alloc.OrderID
		d.alloc.Metadata = map[string]any{}
		_ = json.Unmarshal(raw, &d.alloc.Metadata)
		debts = append(debts, d)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, err
	}
	var total int64
	for i := range debts {
		d := &debts[i]
		got, err := collectAllocationTx(ctx, tx, d.order,
			&d.alloc, d.alloc.Debt, "chargeback_debt_sweep", "")
		if err != nil {
			return total, err
		}
		if got <= 0 {
			continue
		}
		d.alloc.Collected += got
		d.alloc.Debt -= got
		metaRaw, _ := json.Marshal(d.alloc.Metadata)
		if _, err := tx.Exec(ctx,
			`UPDATE payment_clawback_allocations
			    SET collected_coins = $2, debt_coins = $3,
			        metadata = $4::jsonb, updated_at = now()
			  WHERE id = $1`,
			d.alloc.ID, d.alloc.Collected, d.alloc.Debt,
			string(metaRaw)); err != nil {
			return total, err
		}
		total += got
	}
	if total > 0 {
		if err := auditAdminTx(ctx, tx, coins.PlatformUserID,
			"chargeback.debt_sweep", "user", userID,
			map[string]any{"collected_coins": total}); err != nil {
			return total, err
		}
	}
	return total, nil
}

// sweepChargebackDebt runs the sweep in its own transaction
// (payout create/approve pre-step, like the plagiarism sweep).
func (s *server) sweepChargebackDebt(ctx context.Context, userID string) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := sweepChargebackDebtTx(ctx, tx, userID); err != nil {
		return
	}
	_ = tx.Commit(ctx)
}

var errChargebackDebt = errors.New("payments: outstanding chargeback debt")
