// Specific payout failure messages (audit HP Melfisa, head
// 69572c8; re-audit 91a1212): below_minimum / insufficient_earned
// used to surface as a generic "Terjadi kesalahan", and an
// outstanding chargeback debt silently shrank the available
// balance with no explanation in the creator panel. The backend
// sends the numbers (min_coins / requested_coins /
// shortfall_coins / available_coins / chargeback_debt_coins /
// plagiarism_debt_coins) with the error; this maps code + numbers
// to a dictionary key and its placeholders so the panel can say
// exactly what is short and why. Pure module (no React) so it is
// unit-testable with node --test.

export interface PayoutErrorInfo {
  /** Dictionary key in lib/dictionaries.ts. */
  key: string;
  /** Placeholder values for {min}/{available}/{requested}/… */
  params: Record<string, number>;
}

export interface PayoutErrorFallback {
  minCoins?: number;
  availableCoins?: number;
  requestedCoins?: number;
  chargebackDebtCoins?: number;
  plagiarismDebtCoins?: number;
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Map a payout API failure to a specific message. `fallback`
 * carries the numbers the panel already knows from the summary
 * (settings minimum / available balance / debts / typed amount)
 * for errors whose body omits them (client-side pre-checks and
 * the plain insufficient_earned race path).
 */
export function payoutErrorInfo(
  code: string,
  data: Record<string, unknown> | null | undefined,
  fallback: PayoutErrorFallback = {},
): PayoutErrorInfo {
  const min = num(data?.min_coins) ?? fallback.minCoins ?? 0;
  const available =
    num(data?.available_coins) ?? fallback.availableCoins ?? 0;
  const requested =
    num(data?.requested_coins) ?? fallback.requestedCoins ?? 0;
  const chargebackDebt =
    num(data?.chargeback_debt_coins) ?? fallback.chargebackDebtCoins ?? 0;
  const plagiarismDebt =
    num(data?.plagiarism_debt_coins) ?? fallback.plagiarismDebtCoins ?? 0;
  switch (code) {
    case "below_minimum": {
      const shortfall =
        num(data?.shortfall_coins) ?? Math.max(min - requested, 0);
      return {
        key: "payout.errBelowMinimum",
        params: { min, requested, shortfall, available },
      };
    }
    case "insufficient_earned": {
      const shortfall =
        num(data?.shortfall_coins) ?? Math.max(requested - available, 0);
      const params = {
        min,
        requested,
        shortfall,
        available,
        debt: chargebackDebt || plagiarismDebt,
        chargebackDebt,
        plagiarismDebt,
      };
      // Name the debt that is eating the matured balance: the
      // creator must know future earnings are swept against it
      // first, not just "wait for the hold to finish".
      if (chargebackDebt > 0) {
        return { key: "payout.errInsufficientChargeback", params };
      }
      if (plagiarismDebt > 0) {
        return { key: "payout.errInsufficientPlagiarism", params };
      }
      return { key: "payout.errInsufficient", params };
    }
    case "chargeback_debt":
      return {
        key: "payout.errChargebackDebt",
        params: { debt: chargebackDebt, available, min },
      };
    case "plagiarism_debt":
      return {
        key: "payout.errPlagiarismDebt",
        params: { debt: plagiarismDebt, available, min },
      };
    case "invalid_destination":
    case "destination_required":
      return { key: "payout.errDestination", params: {} };
    case "email_verification_required":
      return { key: "payout.errEmail", params: {} };
    case "payout_disabled":
      return { key: "payout.disabled", params: {} };
    default:
      return { key: "payout.errGeneric", params: {} };
  }
}

/** Fill {placeholder} values with locale-formatted numbers. */
export function fillPayoutError(
  template: string,
  params: Record<string, number>,
  format: (n: number) => string,
): string {
  return template.replace(/\{(\w+)\}/g, (_, name: string) =>
    format(params[name] ?? 0),
  );
}
