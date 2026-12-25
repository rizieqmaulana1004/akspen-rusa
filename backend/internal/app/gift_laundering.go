package app

import "context"

// Gift laundering guard (Rizieq 2026-12-20): reciprocal gifts
// (A->B then B->A, similar amount, close in time), circular
// gifts (A->B->C->A), and gifts between accounts sharing a
// device/IP signal never produce withdrawable earned. The gift
// itself still lands as spendable coins; only the earned
// (cashable) part is stripped, an anti-abuse flag is recorded,
// and admin decides. One-way gifts from genuine readers keep
// normal earned.

func (s *server) giftLaunderingRisk(ctx context.Context, senderID string, receiverIDs []string, amount int64) (bool, string) {
	for _, receiverID := range receiverIDs {
		if receiverID == "" || receiverID == senderID {
			continue
		}
		var shared int
		_ = s.pool.QueryRow(ctx, `
			SELECT COUNT(*) FROM user_signals a
			  JOIN user_signals b
			    ON a.signal_type = b.signal_type
			   AND a.signal_hash = b.signal_hash
			 WHERE a.user_id = $1 AND b.user_id = $2
			   AND a.signal_type IN ('device', 'device_id', 'ip')`,
			senderID, receiverID).Scan(&shared)
		if shared > 0 {
			return true, "shared_device_or_ip"
		}
		// Reciprocal: receiver gifted sender a similar amount
		// within 30 days (gift_receive ref_id = sender).
		var reciprocal int
		_ = s.pool.QueryRow(ctx, `
			SELECT COUNT(*) FROM coin_ledger
			 WHERE kind = 'gift_receive' AND user_id = $1
			   AND ref_id = $2
			   AND created_at > now() - interval '30 days'
			   AND amount >= $3 / 2 AND amount <= $3 * 2`,
			senderID, receiverID, amount).Scan(&reciprocal)
		if reciprocal > 0 {
			return true, "reciprocal_gift"
		}
		// Circular: receiver -> X -> sender within 30 days.
		var circular int
		_ = s.pool.QueryRow(ctx, `
			SELECT COUNT(*) FROM coin_ledger a
			  JOIN coin_ledger b
			    ON b.kind = 'gift_receive' AND b.user_id = $1
			   AND b.ref_id = a.user_id::text
			 WHERE a.kind = 'gift_receive' AND a.ref_id = $2
			   AND a.user_id <> $1::uuid AND a.user_id <> $2::uuid
			   AND a.created_at > now() - interval '30 days'
			   AND b.created_at > now() - interval '30 days'`,
			senderID, receiverID).Scan(&circular)
		if circular > 0 {
			return true, "circular_gift"
		}
	}
	return false, ""
}

func (s *server) flagGiftLaundering(ctx context.Context, senderID string, receiverIDs []string, amount int64, reason string) {
	createAbuseFlag(ctx, poolExec{s}, senderID,
		"fansart_gift_related_accounts", 60,
		map[string]any{"receiver_ids": receiverIDs, "amount": amount,
			"reason": reason, "earned_stripped": true})
}
