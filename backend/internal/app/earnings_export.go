package app

// Earnings statement export: the caller's own coin_ledger rows as
// CSV (auditable per transaction). Optional ?month=YYYY-MM filter.

import (
	"encoding/csv"
	"net/http"
	"strconv"
	"time"
)

func (s *server) exportEarningsCSV(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	month := r.URL.Query().Get("month")
	var from, to time.Time
	filtered := false
	if month != "" {
		parsed, err := time.Parse("2006-01", month)
		if err != nil {
			writeError(w, http.StatusBadRequest, "invalid_month")
			return
		}
		from = parsed
		to = parsed.AddDate(0, 1, 0)
		filtered = true
	}
	query := `
		SELECT created_at, kind, amount, balance_after,
		       COALESCE(ref_type, ''), COALESCE(ref_id, ''),
		       COALESCE(metadata::text, '{}')
		  FROM coin_ledger
		 WHERE user_id = $1`
	args := []any{u.ID}
	if filtered {
		query += ` AND created_at >= $2 AND created_at < $3`
		args = append(args, from, to)
	}
	query += ` ORDER BY created_at ASC LIMIT 10000`
	rows, err := s.pool.Query(r.Context(), query, args...)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition",
		`attachment; filename="akspen-rusa-earnings.csv"`)
	writer := csv.NewWriter(w)
	_ = writer.Write([]string{
		"created_at", "kind", "amount_coins", "balance_after",
		"ref_type", "ref_id", "metadata",
	})
	for rows.Next() {
		var createdAt time.Time
		var kind, refType, refID, metadata string
		var amount, balanceAfter int64
		if err := rows.Scan(&createdAt, &kind, &amount, &balanceAfter,
			&refType, &refID, &metadata); err != nil {
			return
		}
		_ = writer.Write([]string{
			createdAt.Format(time.RFC3339), kind,
			strconv.FormatInt(amount, 10),
			strconv.FormatInt(balanceAfter, 10),
			refType, refID, metadata,
		})
	}
	writer.Flush()
}
