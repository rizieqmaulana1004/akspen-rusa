package coins

import (
	"context"
	"database/sql"
)

// SharedDeviceTx reports whether two accounts share a device signal
// (persistent device_id or fingerprint). Earned income between
// same-device accounts is stripped to non-cashable: bought coins
// must not be laundered into withdrawable earned through an alt
// account on the same device. IP alone never counts (shared wifi).
// Missing user_signals table (minimal test schemas) = not shared.
func SharedDeviceTx(ctx context.Context, tx *sql.Tx, a, b string) bool {
	if a == "" || b == "" || a == b {
		return a == b && a != ""
	}
	var exists bool
	if err := tx.QueryRowContext(ctx,
		`SELECT to_regclass('user_signals') IS NOT NULL`).Scan(&exists); err != nil || !exists {
		return false
	}
	var n int
	err := tx.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM user_signals x
		  JOIN user_signals y
		    ON x.signal_type = y.signal_type
		   AND x.signal_hash = y.signal_hash
		 WHERE x.user_id = $1 AND y.user_id = $2
		   AND x.signal_type IN ('device', 'device_id')`, a, b).Scan(&n)
	return err == nil && n > 0
}
