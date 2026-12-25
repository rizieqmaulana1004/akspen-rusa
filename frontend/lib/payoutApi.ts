// frontend/lib/payoutApi.ts — creator payout (earned-coin
// withdrawal). Contract (backend payout.go, all under /api/v1):
//   GET  /me/payouts            history + earned summary + saved destination
//   POST /me/payouts            request (holds earned coins server-side)
//   POST /me/payouts/{id}/cancel
//   PUT  /me/payout-destination save destination (encrypted server-side)
// Money rule: the client never decides rate/minimum/hold — it
// renders the server snapshot and settings.

import { authFetch } from "./api";
import {
  asRecord,
  pickBool,
  pickNumber,
  pickObject,
  pickRows,
  pickString,
  type ApiRecord,
} from "./apiShape";

export interface PayoutSettings {
  enabled: boolean;
  rateIdrPerCoin: number;
  minCoins: number;
  holdDays: number;
}

export interface PayoutSummary {
  settings: PayoutSettings;
  earnedBalance: number;
  maturedCoins: number;
  holdingCoins: number;
  plagiarismDebtCoins: number;
  /** Outstanding chargeback/refund clawback debt: deducted from
   * matured earned before availableCoins, swept from future
   * earnings first. The panel must show it, not hide it inside a
   * mysteriously low available balance. */
  chargebackDebtCoins: number;
  availableCoins: number;
  heldInPayoutsCoins: number;
  availableIdr: number;
  nextMatureAt: string;
  pendingReviewCoins: number;
  earnedFrozen: boolean;
}

export interface PayoutDestination {
  method: string;
  accountName: string;
  masked: string;
  last4: string;
}

export interface MyPayout {
  id: string;
  coins: number;
  amountIdr: number;
  rateIdrPerCoin: number;
  method: string;
  accountName: string;
  destination: string; // masked only
  status: string;
  note: string;
  transferReference: string;
  createdAt: string;
  paidAt: string;
}

function parseSettings(row: ApiRecord): PayoutSettings {
  return {
    enabled: pickBool(row, "enabled"),
    rateIdrPerCoin: pickNumber(row, "rate_idr_per_coin"),
    minCoins: pickNumber(row, "min_coins"),
    holdDays: pickNumber(row, "hold_days"),
  };
}

function parsePayout(row: ApiRecord): MyPayout {
  return {
    id: pickString(row, "id"),
    coins: pickNumber(row, "coins"),
    amountIdr: pickNumber(row, "amount_idr"),
    rateIdrPerCoin: pickNumber(row, "rate_idr_per_coin"),
    method: pickString(row, "method"),
    accountName: pickString(row, "account_name"),
    destination: pickString(row, "destination"),
    status: pickString(row, "status"),
    note: pickString(row, "note"),
    transferReference: pickString(row, "transfer_reference"),
    createdAt: pickString(row, "created_at"),
    paidAt: pickString(row, "paid_at"),
  };
}

export async function fetchMyPayouts(): Promise<{
  payouts: MyPayout[];
  summary: PayoutSummary;
  destination: PayoutDestination | null;
}> {
  const data = asRecord(await authFetch<unknown>("/api/v1/me/payouts"));
  const summaryRow = pickObject(data, "summary");
  const destRow = pickObject(data, "destination");
  return {
    payouts: pickRows(data, "payouts").map(parsePayout),
    summary: {
      settings: parseSettings(pickObject(summaryRow, "settings")),
      earnedBalance: pickNumber(summaryRow, "earned_balance"),
      maturedCoins: pickNumber(summaryRow, "matured_coins"),
      holdingCoins: pickNumber(summaryRow, "holding_coins"),
      plagiarismDebtCoins: pickNumber(
        summaryRow,
        "plagiarism_debt_coins",
      ),
      chargebackDebtCoins: pickNumber(
        summaryRow,
        "chargeback_debt_coins",
      ),
      availableCoins: pickNumber(summaryRow, "available_coins"),
      heldInPayoutsCoins: pickNumber(
        summaryRow,
        "held_in_payouts_coins",
      ),
      availableIdr: pickNumber(summaryRow, "available_idr"),
      pendingReviewCoins: pickNumber(summaryRow, "pending_review_coins"),
      earnedFrozen: pickBool(summaryRow, "earned_frozen"),
      nextMatureAt: pickString(summaryRow, "next_mature_at"),
    },
    destination:
      destRow && pickString(destRow, "method")
        ? {
            method: pickString(destRow, "method"),
            accountName: pickString(destRow, "account_name"),
            masked: pickString(destRow, "masked_destination"),
            last4: pickString(destRow, "destination_last4"),
          }
        : null,
  };
}

export async function createPayout(input: {
  coins: number;
  method?: string;
  accountName?: string;
  destination?: string;
  idempotencyKey: string;
}): Promise<MyPayout> {
  const data = asRecord(
    await authFetch<unknown>("/api/v1/me/payouts", {
      method: "POST",
      body: JSON.stringify({
        coins: input.coins,
        method: input.method ?? "",
        account_name: input.accountName ?? "",
        destination: input.destination ?? "",
        idempotency_key: input.idempotencyKey,
      }),
    }),
  );
  return parsePayout(pickObject(data, "payout"));
}

export async function cancelPayout(id: string): Promise<void> {
  await authFetch(`/api/v1/me/payouts/${encodeURIComponent(id)}/cancel`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}
