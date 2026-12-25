// Check-in toast copy. Regression guard for the "+true coins" bug:
// the backend returns `granted` as a boolean plus a separate amount;
// lib/api.ts normalizes it to a number, and this formatter is the
// last line of defense — a non-numeric granted value can never be
// interpolated into the toast.

/**
 * Normalize the check-in API payload to a coin amount.
 *
 * Backend contract (internal/coins checkIn): `granted` is a boolean
 * and `amount` is the coin count (10 on a fresh grant, 0 on a
 * same-day replay / flagged account). The "+true coins" toast came
 * from interpolating the boolean `granted` as if it were the amount,
 * so `amount` is authoritative whenever the server sends it. The
 * boolean-only fallback (daily amount 10) only covers a pre-amount
 * backend; a numeric `granted` is accepted for the same reason.
 */
export function normalizeCheckInGranted(data: unknown): number {
  if (!data || typeof data !== "object") return 0;
  const { amount, granted } = data as { amount?: unknown; granted?: unknown };
  if (typeof amount === "number" && Number.isFinite(amount)) {
    return Math.max(0, Math.floor(amount));
  }
  if (typeof granted === "number" && Number.isFinite(granted)) {
    return Math.max(0, Math.floor(granted));
  }
  return granted === true ? 10 : 0;
}

export interface StreakCheckInResult {
  /** Total coins actually granted by this check-in (daily + bonus). */
  amount: number;
  /** Streak-bonus portion of `amount` (0 on ordinary days). */
  bonusCoins: number;
  /** Current streak in days after this check-in. */
  streak: number;
  balance: number;
  /** True when today was already claimed (nothing new granted). */
  alreadyCheckedIn: boolean;
}

function coinCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.floor(value))
    : 0;
}

/**
 * Parse POST /me/streak/check-in. Backend contract (checkin.go
 * streakCheckIn): `checkin_coins` is the daily grant, `bonus_coins`
 * the streak bonus on top, `streak` is the whole streak VIEW object
 * (`current_streak` inside it), plus `balance` and
 * `already_checked_in`. The "+0 koin" toast came from reading a
 * nonexistent `amount` field (and `streak` as a number) here, so
 * the toast showed +0 / 0 hari while the coins really landed. The
 * success copy says the bonus is INCLUDED ("Termasuk bonus…"), so
 * `amount` is the total actually granted.
 */
export function parseStreakCheckIn(data: unknown): StreakCheckInResult {
  const record =
    data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  const streakView =
    record.streak && typeof record.streak === "object"
      ? (record.streak as Record<string, unknown>)
      : {};
  const bonusCoins = coinCount(record.bonus_coins);
  // `amount` fallback only covers a hypothetical older shape; the
  // real field is checkin_coins and wins whenever present.
  const checkinCoins =
    record.checkin_coins !== undefined
      ? coinCount(record.checkin_coins)
      : coinCount(record.amount);
  return {
    amount: checkinCoins + bonusCoins,
    bonusCoins,
    streak:
      coinCount(streakView.current_streak) ||
      coinCount(record.current_streak) ||
      coinCount(record.streak),
    balance: coinCount(record.balance),
    alreadyCheckedIn: record.already_checked_in === true,
  };
}

export interface CheckInToastLabels {
  done: string;
  already: string;
  coins: string;
}

/**
 * Toast text for a check-in result. `granted` is the coin amount
 * (> 0 when newly granted, 0 when already checked in today).
 */
export function checkInToast(
  granted: unknown,
  labels: CheckInToastLabels,
  formatAmount: (n: number) => string = (n) => String(n),
): string {
  const amount =
    typeof granted === "number" && Number.isFinite(granted) && granted > 0
      ? Math.floor(granted)
      : 0;
  if (amount === 0) return labels.already;
  return `${labels.done}: +${formatAmount(amount)} ${labels.coins}`;
}
