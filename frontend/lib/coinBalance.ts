// Purchased-vs-free coin balance split (Batch D). The API may
// report the split under several field spellings (top level or a
// nested breakdown object); the UI shows the split only when BOTH
// numbers are really present and otherwise falls back to the
// plain total — never invents a split client-side.

export interface CoinBalanceSplit {
  paid: number;
  free: number;
}

const PAID_KEYS = [
  "paid_balance",
  "purchased_balance",
  "balance_paid",
  "coins_paid",
  "paid_coins",
  "purchased_coins",
] as const;

const FREE_KEYS = [
  "free_balance",
  "bonus_balance",
  "balance_free",
  "coins_free",
  "free_coins",
  "bonus_coins_balance",
] as const;

function numField(
  record: Record<string, unknown>,
  keys: readonly string[],
): number | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return null;
}

export function parseCoinBalanceSplit(
  data: unknown,
): CoinBalanceSplit | null {
  if (!data || typeof data !== "object") return null;
  const record = data as Record<string, unknown>;
  let paid = numField(record, PAID_KEYS);
  let free = numField(record, FREE_KEYS);
  if (paid === null || free === null) {
    for (const nestKey of ["balance_breakdown", "breakdown", "balances"]) {
      const nested = record[nestKey];
      if (nested && typeof nested === "object") {
        const inner = nested as Record<string, unknown>;
        paid ??= numField(inner, [...PAID_KEYS, "paid", "purchased"]);
        free ??= numField(inner, [...FREE_KEYS, "free", "bonus"]);
      }
    }
  }
  if (paid === null || free === null) return null;
  return { paid, free };
}
