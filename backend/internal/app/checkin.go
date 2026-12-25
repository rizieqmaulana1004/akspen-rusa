package app

// One check-in path (Batch A). There used to be two: the legacy
// POST /coins/check-in (internal/coins, Asia/Jakarta day, no streak
// row) and POST /me/streak/check-in (user-timezone day, streak row).
// A user whose timezone differed from Jakarta could collect from
// BOTH on the same local day — the keys and day windows disagreed.
// Now both endpoints run performCheckIn below: one transaction, one
// day definition (the user's stored timezone), one idempotency key
// shape, the streak row as the anti-replay anchor, and the abuse
// hold honoured on both. The legacy endpoint keeps its response
// shape; the streak endpoint keeps its richer one.
//
// Timezone hopping: changing timezone (PATCH /me/timezone or the
// streak body's timezone) updates the stored preference, but the
// streak row remembers the timezone of the last check-in. When the
// effective timezone differs from that, eligibility is ALSO judged
// in the previous timezone: hopping east to reach "tomorrow" early
// does not grant until the previous timezone's day has actually
// rolled over past the last check-in date. Hopping west is already
// covered by nextStreak (today <= last date never grants).

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"

	"novelovia/backend/internal/coins"
)

type checkInResult struct {
	CheckinCoins   int64
	Balance        int64
	PaidBalance    int64
	FreeBalance    int64
	CheckinGranted bool
	BonusCoins     int64
	AlreadyToday   bool
	AccountFlagged bool
	Timezone       string
	CurrentStreak  int
}

// performCheckIn is the single daily check-in implementation.
// requestedTZ ("" = keep stored) is validated by the caller.
func (s *server) performCheckIn(ctx context.Context, u user, requestedTZ string) (checkInResult, error) {
	var res checkInResult
	tz, err := userTimezone(ctx, s.pool, u.ID)
	if err != nil {
		return res, err
	}
	if requestedTZ != "" {
		tz = requestedTZ
	}
	res.Timezone = tz
	rates := s.loadCoinRates(ctx)
	res.CheckinCoins = int64(rates.CheckinRewardCoins)
	if !rates.CheckinEnabled {
		res.CheckinCoins = 0
	}
	loc := loadTimezone(tz)
	now := time.Now()
	today := dateIn(now, loc)
	dayStart := time.Date(now.In(loc).Year(), now.In(loc).Month(), now.In(loc).Day(),
		0, 0, 0, 0, loc)

	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return res, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if requestedTZ != "" {
		if _, err := tx.Exec(ctx,
			`UPDATE users SET timezone = $2, updated_at = now() WHERE id = $1`,
			u.ID, tz); err != nil {
			return res, err
		}
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO user_streaks (user_id, timezone) VALUES ($1, $2)
		 ON CONFLICT (user_id) DO NOTHING`, u.ID, tz); err != nil {
		return res, err
	}
	var storedCurrent, longest int
	var lastDate *time.Time
	var streakTZ string
	if err := tx.QueryRow(ctx,
		`SELECT current_streak, longest_streak, last_checkin_date, timezone
		   FROM user_streaks WHERE user_id = $1 FOR UPDATE`, u.ID).
		Scan(&storedCurrent, &longest, &lastDate, &streakTZ); err != nil {
		return res, err
	}
	last := ""
	if lastDate != nil {
		last = lastDate.Format("2006-01-02")
	}
	newCurrent, alreadyToday := nextStreak(storedCurrent, last, today)
	res.CurrentStreak = newCurrent

	// Timezone-hop guard: if the timezone changed since the last
	// check-in, the previous timezone must also have rolled past
	// the last check-in date before another grant.
	if !alreadyToday && last != "" && streakTZ != "" && streakTZ != tz &&
		validTimezoneName(streakTZ) {
		prevToday := dateIn(now, loadTimezone(streakTZ))
		if dayDiff(last, prevToday) <= 0 {
			alreadyToday = true
			res.CurrentStreak = storedCurrent
			if res.CurrentStreak < 1 {
				res.CurrentStreak = 1
			}
		}
	}
	res.AlreadyToday = alreadyToday

	// Confirmed abuse flag holds free-coin rewards (same rule the
	// legacy coins handler applied; the streak path used to skip
	// it). No grant, no streak advance.
	var held bool
	if err := tx.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM coin_abuse_flags
		                 WHERE user_id = $1 AND status = 'confirmed')`,
		u.ID).Scan(&held); err != nil {
		return res, err
	}
	if held {
		res.AccountFlagged = true
		res.Balance, res.PaidBalance, res.FreeBalance, err =
			coinBalanceSplit(ctx, tx, u.ID)
		if err != nil {
			return res, err
		}
		return res, tx.Commit(ctx)
	}

	// Daily grant. Skipped when the streak row already says today
	// (replay / hop backwards / hop east too early) or a check-in
	// ledger row already exists inside today's local window
	// (pre-unification legacy grants).
	skipGrant := alreadyToday
	if !skipGrant {
		var paidToday bool
		if err := tx.QueryRow(ctx,
			`SELECT EXISTS (SELECT 1 FROM coin_ledger
			                 WHERE user_id = $1 AND kind = 'checkin'
			                   AND created_at >= $2 AND created_at < $3)`,
			u.ID, dayStart, dayStart.AddDate(0, 0, 1)).Scan(&paidToday); err != nil {
			return res, err
		}
		if paidToday {
			skipGrant = true
		}
	}
	var balance int64
	if skipGrant {
		if balance, err = coinBalance(ctx, tx, u.ID); err != nil {
			return res, err
		}
	} else if !rates.CheckinEnabled || rates.CheckinRewardCoins <= 0 {
		// Toggle admin / console rate 0 disables the check-in
		// grant (streak still advances below).
		if balance, err = coinBalance(ctx, tx, u.ID); err != nil {
			return res, err
		}
	} else {
		var granted bool
		balance, granted, err = grantCoinsTx(ctx, tx, u.ID, int64(rates.CheckinRewardCoins),
			coins.KindCheckin, "checkin:"+u.ID+":"+today, "streak", "",
			map[string]any{"date": today, "timezone": tz})
		if err != nil {
			return res, err
		}
		res.CheckinGranted = granted
	}

	// Streak bonus for the day just reached (idempotent key).
	if bonus := streakBonusFor(newCurrent, rates); bonus > 0 && !alreadyToday {
		var granted bool
		balance, granted, err = grantCoinsTx(ctx, tx, u.ID, bonus,
			"streak_bonus",
			"streak-bonus:"+u.ID+":"+today+":"+strconv.Itoa(newCurrent),
			"streak", "", map[string]any{"streak_day": newCurrent, "date": today})
		if err != nil {
			return res, err
		}
		if granted {
			res.BonusCoins = bonus
		}
	}

	if !alreadyToday && !skipGrant {
		if newCurrent > longest {
			longest = newCurrent
		}
		if _, err := tx.Exec(ctx,
			`UPDATE user_streaks SET current_streak = $2, longest_streak = $3,
			        last_checkin_date = $4::date, timezone = $5, updated_at = now()
			  WHERE user_id = $1`,
			u.ID, newCurrent, longest, today, tz); err != nil {
			return res, err
		}
	} else if skipGrant && !alreadyToday {
		// A check-in was already paid today through the old path:
		// anchor the streak row to today so tomorrow extends
		// instead of resetting, without granting again.
		if newCurrent > longest {
			longest = newCurrent
		}
		if _, err := tx.Exec(ctx,
			`UPDATE user_streaks SET current_streak = $2, longest_streak = $3,
			        last_checkin_date = $4::date, timezone = $5, updated_at = now()
			  WHERE user_id = $1`,
			u.ID, newCurrent, longest, today, tz); err != nil {
			return res, err
		}
	}
	if !alreadyToday {
		// Bukti tanggal check-in untuk progres campaign
		// absen/streak, walau hadiah sedang dimatikan admin.
		if _, err := tx.Exec(ctx,
			`INSERT INTO user_checkins (user_id, checkin_date, timezone)
			 VALUES ($1, $2::date, $3) ON CONFLICT DO NOTHING`,
			u.ID, today, tz); err != nil {
			return res, err
		}
	}
	res.Balance = balance
	_, res.PaidBalance, res.FreeBalance, err = coinBalanceSplit(ctx, tx, u.ID)
	if err != nil {
		return res, err
	}
	if err := tx.Commit(ctx); err != nil {
		return res, err
	}
	// A check-in may qualify this account as a referee.
	s.qualifyPendingReferrals(ctx, u.ID)
	return res, nil
}

type streakCheckInBody struct {
	Timezone string `json:"timezone"`
}

// streakCheckIn: POST /me/streak/check-in {timezone?}.
func (s *server) streakCheckIn(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if s.rejectIfSuspended(w, r, u) {
		return
	}
	var body streakCheckInBody
	if !decodeStrict(w, r, &body, 4096, true) {
		return
	}
	if body.Timezone != "" && !validTimezoneName(body.Timezone) {
		writeError(w, http.StatusBadRequest, "invalid_timezone")
		return
	}
	res, err := s.performCheckIn(r.Context(), u, body.Timezone)
	if err != nil {
		s.serverError(w, err)
		return
	}
	view, err := s.buildStreakView(r.Context(), u.ID, res.Timezone)
	if err != nil {
		s.serverError(w, err)
		return
	}
	var checkinCoins int64
	if res.CheckinGranted {
		checkinCoins = res.CheckinCoins
	}
	out := map[string]any{
		"streak": view, "balance": res.Balance,
		"paid_balance": res.PaidBalance, "free_balance": res.FreeBalance,
		"checkin_coins": checkinCoins, "bonus_coins": res.BonusCoins,
		"already_checked_in": res.AlreadyToday || !res.CheckinGranted,
	}
	if res.AccountFlagged {
		out["reason"] = "account_flagged"
	}
	writeJSON(w, http.StatusOK, out)
}

// legacyCheckIn: POST /coins/check-in — same core, legacy shape.
// No body fields are accepted (an "amount" is a 400, as before).
func (s *server) legacyCheckIn(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	if s.rejectIfSuspended(w, r, u) {
		return
	}
	var body struct{}
	if !decodeStrict(w, r, &body, 4096, true) {
		return
	}
	res, err := s.performCheckIn(r.Context(), u, "")
	if err != nil {
		s.serverError(w, err)
		return
	}
	amount := int64(0)
	if res.CheckinGranted {
		amount = res.CheckinCoins
	}
	out := map[string]any{
		"balance": res.Balance, "granted": res.CheckinGranted,
		"amount": amount, "paid_balance": res.PaidBalance,
		"free_balance": res.FreeBalance,
	}
	switch {
	case res.AccountFlagged:
		out["reason"] = "account_flagged"
	case !res.CheckinGranted:
		out["reason"] = "already_checked_in"
	}
	writeJSON(w, http.StatusOK, out)
}

// meCoins: GET /me/coins?limit=&offset= — balance split + own
// ledger page. Served here (not internal/coins) so checked_in_today
// uses the same user-timezone day as performCheckIn; the coins
// package handler remains for standalone use.
func (s *server) meCoins(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	limit := 20
	if v := r.URL.Query().Get("limit"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 && n <= 100 {
			limit = n
		}
	}
	offset := 0
	if v := r.URL.Query().Get("offset"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n >= 0 && n <= 100000 {
			offset = n
		}
	}
	ctx := r.Context()
	tz, err := userTimezone(ctx, s.pool, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	loc := loadTimezone(tz)
	now := time.Now()
	today := dateIn(now, loc)
	dayStart := time.Date(now.In(loc).Year(), now.In(loc).Month(), now.In(loc).Day(),
		0, 0, 0, 0, loc)
	// Read-reward daily cap day stays Asia/Jakarta (coins spec).
	jkt := loadTimezone(coins.WIB)
	jktNow := now.In(jkt)
	readDayStart := time.Date(jktNow.Year(), jktNow.Month(), jktNow.Day(),
		0, 0, 0, 0, jkt)

	balance, paid, free, earned, err := coinBalanceSplitEarned(ctx, s.pool, u.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	var checkedInToday bool
	var readEarnedToday int64
	err = s.pool.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM user_streaks
		                 WHERE user_id = $1 AND last_checkin_date = $2::date)
		        OR EXISTS (SELECT 1 FROM coin_ledger
		                    WHERE user_id = $1 AND kind = 'checkin'
		                      AND created_at >= $3 AND created_at < $4),
		        COALESCE((SELECT SUM(amount) FROM coin_ledger
		                   WHERE user_id = $1 AND kind = 'read_reward'
		                     AND created_at >= $5), 0)`,
		u.ID, today, dayStart, dayStart.AddDate(0, 0, 1), readDayStart).
		Scan(&checkedInToday, &readEarnedToday)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		s.serverError(w, err)
		return
	}
	rows, err := s.pool.Query(ctx,
		`SELECT amount, kind, balance_after, paid_amount, free_amount, earned_amount, created_at
		   FROM coin_ledger
		  WHERE user_id = $1 ORDER BY created_at DESC, id DESC
		  LIMIT $2 OFFSET $3`, u.ID, limit, offset)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	type entry struct {
		Amount       int64     `json:"amount"`
		Kind         string    `json:"kind"`
		BalanceAfter int64     `json:"balance_after"`
		PaidAmount   int64     `json:"paid_amount"`
		FreeAmount   int64     `json:"free_amount"`
		EarnedAmount int64     `json:"earned_amount"`
		CreatedAt    time.Time `json:"created_at"`
	}
	ledger := []entry{}
	for rows.Next() {
		var e entry
		if err := rows.Scan(&e.Amount, &e.Kind, &e.BalanceAfter,
			&e.PaidAmount, &e.FreeAmount, &e.EarnedAmount, &e.CreatedAt); err != nil {
			s.serverError(w, err)
			return
		}
		ledger = append(ledger, e)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	rates := s.loadCoinRates(ctx)
	checkinAmount := rates.CheckinRewardCoins
	if !rates.CheckinEnabled {
		checkinAmount = 0
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"balance": balance, "paid_balance": paid, "free_balance": free,
		"earned_balance":     earned,
		"ledger":             ledger,
		"checked_in_today":   checkedInToday,
		"checkin_enabled":    rates.CheckinEnabled,
		"checkin_amount":     checkinAmount,
		"read_reward_amount": rates.ReadingRewardCoins,
		"read_earned_today":  readEarnedToday,
		"daily_read_cap":     rates.ReadingDailyCapCoins,
	})
}
