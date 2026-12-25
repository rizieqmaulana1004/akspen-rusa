// frontend/lib/coinsApi.ts — coin packages/orders, coin events,
// referral, and check-in streak. Kept beside lib/api.ts (same
// authFetch / token discipline) like lib/platformApi.ts.
//
// Contract (backend, parallel batch — all under /api/v1):
//   GET  /coins/packages
//   POST /coins/orders {package_id}
//   GET  /me/coin-orders
//   POST /coins/orders/{id}/sandbox-pay
//   POST /coins/orders/{id}/sync-status
//   GET  /coins/events?q=&category=&genre=&status=&sort=&limit=&offset=
//        -> {events,total,limit,offset,facets:{categories,genres}}
//   POST /coins/events/{id}/claim
//   GET  /me/referral
//   GET  /me/streak
//   POST /me/streak/check-in {timezone}
//
// Money rule: the client never decides prices or rewards; it renders
// what the server returns. Payment provider is Midtrans Snap: the
// order response may carry snap_token + client_key (loaded into
// Snap.js, sandbox vs production by `mode`) and/or a redirect_url.
// No key is ever hardcoded in the frontend — client_key comes only
// from the API response. Without backend keys the provider stays in
// sandbox mode and the UI labels it clearly.

import { authFetch } from "./api";
import {
  parseStreakCheckIn,
  type StreakCheckInResult,
} from "./checkInToast";
import {
  asRecord,
  pickBool,
  pickNumber,
  pickObject,
  pickRows,
  pickString,
  type ApiRecord,
} from "./apiShape";
import {
  buildCoinEventsQuery,
  parseCoinEventsPage,
  type CoinEventQuery,
  type CoinEventsPage,
} from "./coinEvents";

export type {
  CoinEventFacet,
  CoinEventFacets,
  CoinEventQuery,
  CoinEventsPage,
  CoinEventSort,
  CoinEventStatusFilter,
} from "./coinEvents";

export interface CoinPackage {
  id: string;
  coins: number;
  priceIdr: number;
  bonusCoins: number;
  active: boolean;
}

export interface CoinPackagesResult {
  packages: CoinPackage[];
  /** Payment provider/mode when the API reports it (e.g. midtrans/live). */
  provider: string;
  mode: string;
}

export async function fetchCoinPackages(): Promise<CoinPackagesResult> {
  const data = await authFetch<unknown>("/api/v1/coins/packages");
  const envelope = asRecord(data);
  const packages = pickRows(data, "packages", "items")
    .map((row) => ({
      id: pickString(row, "id"),
      coins: pickNumber(row, "coins"),
      priceIdr: pickNumber(row, "price_idr"),
      bonusCoins: pickNumber(row, "bonus_coins"),
      // Contract sends `active`; a missing flag means sellable.
      active: row.active === undefined ? true : pickBool(row, "active"),
    }))
    .filter((pkg) => pkg.id && pkg.active);
  return {
    packages,
    provider: pickString(envelope, "provider"),
    mode: pickString(envelope, "mode"),
  };
}

export interface CoinOrderCreated {
  orderId: string;
  /** e.g. "midtrans" for Snap, or the internal sandbox provider. */
  provider: string;
  /** "live" | "sandbox" — the UI labels anything sandbox clearly. */
  mode: string;
  checkoutUrl: string;
  instructions: string;
  /** Midtrans Snap token + client key, only ever from the API. */
  snapToken: string;
  redirectUrl: string;
  clientKey: string;
}

export async function createCoinOrder(
  packageId: string,
): Promise<CoinOrderCreated> {
  const data = asRecord(
    await authFetch<unknown>("/api/v1/coins/orders", {
      method: "POST",
      body: JSON.stringify({ package_id: packageId }),
    }),
  );
  const order = pickObject(data, "order");
  // Midtrans fields may sit on the envelope or inside `order`.
  const field = (...keys: string[]) =>
    pickString(order, ...keys) || pickString(data, ...keys);
  return {
    orderId: field("order_id", "id"),
    provider: field("provider"),
    mode: field("mode"),
    checkoutUrl: field("checkout_url"),
    instructions: field("instructions"),
    snapToken: field("snap_token"),
    redirectUrl: field("redirect_url"),
    clientKey: field("client_key"),
  };
}

export interface CoinOrder {
  id: string;
  coins: number;
  priceIdr: number;
  status: string;
  provider: string;
  createdAt: string;
  /** Stored Midtrans payment page for a still-payable order
   *  (resume after closing Snap); "" otherwise. */
  redirectUrl: string;
}

function toCoinOrder(row: ApiRecord): CoinOrder {
  return {
    id: pickString(row, "id", "order_id"),
    coins: pickNumber(row, "coins"),
    priceIdr: pickNumber(row, "price_idr"),
    status: pickString(row, "status") || "pending",
    provider: pickString(row, "provider"),
    createdAt: pickString(row, "created_at"),
    redirectUrl: pickString(row, "redirect_url"),
  };
}

export async function fetchMyCoinOrders(): Promise<CoinOrder[]> {
  const data = await authFetch<unknown>("/api/v1/me/coin-orders");
  return pickRows(data, "orders", "items").map(toCoinOrder);
}

export async function sandboxPayCoinOrder(
  orderId: string,
): Promise<{ status: string; balance: number }> {
  const data = asRecord(
    await authFetch<unknown>(
      `/api/v1/coins/orders/${encodeURIComponent(orderId)}/sandbox-pay`,
      { method: "POST", body: JSON.stringify({}) },
    ),
  );
  return {
    status: pickString(data, "status") || "paid",
    balance: pickNumber(data, "balance"),
  };
}

export interface CoinEvent {
  id: string;
  titleId: string;
  titleEn: string;
  descriptionId: string;
  descriptionEn: string;
  /** S&K per event dari admin; "" = S&K umum platform. */
  termsId: string;
  termsEn: string;
  type: string;
  /** Admin-set slugs for filtering (e.g. "lomba" / "fantasi"); "" = unset. */
  category: string;
  genre: string;
  /** Admin-uploaded banner path ("" = no banner). */
  bannerUrl: string;
  audience: string;
  template: string;
  recurrence: string;
  maxParticipants: number | null;
  contestMetric: string;
  contestNovelId: string;
  winnerCount: number;
  maxClaims: number | null;
  claimsCount: number;
  participantsCount: number;
  joined: boolean;
  target: number;
  rewardCoins: number;
  startsAt: string;
  endsAt: string;
  progress: number;
  claimed: boolean;
  claimable: boolean;
}

export function toCoinEvent(row: ApiRecord): CoinEvent {
  return {
    id: pickString(row, "id"),
    titleId: pickString(row, "title_id", "title"),
    titleEn: pickString(row, "title_en", "title"),
    descriptionId: pickString(row, "description_id", "description"),
    descriptionEn: pickString(row, "description_en", "description"),
    termsId: pickString(row, "terms_id"),
    termsEn: pickString(row, "terms_en"),
    type: pickString(row, "event_type", "type", "kind"),
    category: pickString(row, "category"),
    genre: pickString(row, "genre"),
    bannerUrl: pickString(row, "banner_url"),
    audience: pickString(row, "audience") || "reader",
    template: pickString(row, "template") || "card",
    recurrence: pickString(row, "recurrence") || "none",
    maxParticipants:
      row.max_participants == null
        ? null
        : pickNumber(row, "max_participants"),
    contestMetric: pickString(row, "contest_metric"),
    contestNovelId: pickString(row, "contest_novel_id"),
    winnerCount: pickNumber(row, "winner_count") || 1,
    maxClaims: row.max_claims == null ? null : pickNumber(row, "max_claims"),
    claimsCount: pickNumber(row, "claims_count"),
    participantsCount: Math.max(0, pickNumber(row, "participants_count")),
    joined: pickBool(row, "joined"),
    target: pickNumber(row, "target"),
    rewardCoins: pickNumber(row, "reward_coins"),
    startsAt: pickString(row, "starts_at"),
    endsAt: pickString(row, "ends_at"),
    progress: pickNumber(row, "progress"),
    claimed: pickBool(row, "claimed"),
    claimable:
      pickBool(row, "claimable") ||
      (!pickBool(row, "claimed") &&
        pickString(row, "event_type", "type", "kind") !== "fansart_contest" &&
        pickNumber(row, "target") > 0 &&
        pickNumber(row, "progress") >= pickNumber(row, "target")),
  };
}

/**
 * One page of coin events, filtered/sorted/paged by the server
 * (see lib/coinEvents.ts for the contract). The Acara tab loads
 * exactly the page its toolbar asks for — never the whole list.
 */
export async function fetchCoinEvents(
  params: CoinEventQuery = {},
): Promise<CoinEventsPage<CoinEvent>> {
  const data = await authFetch<unknown>(
    `/api/v1/coins/events?${buildCoinEventsQuery(params)}`,
  );
  return parseCoinEventsPage(data, params, toCoinEvent);
}

export async function claimCoinEvent(
  eventId: string,
): Promise<{ rewardCoins: number; balance: number }> {
  const data = asRecord(
    await authFetch<unknown>(
      `/api/v1/coins/events/${encodeURIComponent(eventId)}/claim`,
      { method: "POST", body: JSON.stringify({}) },
    ),
  );
  return {
    rewardCoins: pickNumber(data, "reward_coins"),
    balance: pickNumber(data, "balance"),
  };
}

/** Join an admin event (idempotent server-side). */
export async function joinCoinEvent(
  eventId: string,
): Promise<{ joined: boolean; participantsCount: number }> {
  const data = asRecord(
    await authFetch<unknown>(
      `/api/v1/coins/events/${encodeURIComponent(eventId)}/join`,
      { method: "POST", body: JSON.stringify({}) },
    ),
  );
  return {
    joined: pickBool(data, "joined"),
    participantsCount: Math.max(0, pickNumber(data, "participants_count")),
  };
}

export interface ContestEntry {
  rank: number;
  postId: string;
  kind: string;
  authorName: string;
  username: string;
  avatarUrl: string;
  imageUrl: string;
  imageLocked: boolean;
  novelId: string;
  novelTitle: string;
  metricValue: number;
  winnerPaid: boolean;
  rewardCoins: number;
}

export function toContestEntry(row: ApiRecord): ContestEntry {
  return {
    rank: pickNumber(row, "rank"),
    postId: pickString(row, "post_id"),
    kind: pickString(row, "kind"),
    authorName: pickString(row, "author_name"),
    username: pickString(row, "username"),
    avatarUrl: pickString(row, "avatar_url"),
    imageUrl: pickString(row, "image_url"),
    imageLocked: pickBool(row, "image_locked"),
    novelId: pickString(row, "novel_id"),
    novelTitle: pickString(row, "novel_title"),
    metricValue: pickNumber(row, "metric_value"),
    winnerPaid: pickBool(row, "winner_paid"),
    rewardCoins: pickNumber(row, "reward_coins"),
  };
}

export async function fetchEventContest(
  eventId: string,
  admin = false,
): Promise<ContestEntry[]> {
  const base = admin ? "/api/v1/admin/coin-events" : "/api/v1/coins/events";
  const data = await authFetch<unknown>(
    `${base}/${encodeURIComponent(eventId)}/contest`,
  );
  return pickRows(data, "entries", "winners").map(toContestEntry);
}

export interface ReferralInfo {
  enabled: boolean;
  code: string;
  linkPath: string;
  stats: {
    invited: number;
    qualified: number;
    rewarded: number;
    coinsEarned: number;
  };
  history: {
    displayName: string;
    status: string;
    createdAt: string;
    rewardCoins: number;
  }[];
}

export async function fetchReferral(): Promise<ReferralInfo> {
  const data = asRecord(await authFetch<unknown>("/api/v1/me/referral"));
  const stats = asRecord(data.stats);
  return {
    enabled: data.enabled === undefined ? true : pickBool(data, "enabled"),
    code: pickString(data, "code"),
    linkPath: pickString(data, "link_path", "link"),
    stats: {
      invited: pickNumber(stats, "invited"),
      qualified: pickNumber(stats, "qualified"),
      rewarded: pickNumber(stats, "rewarded"),
      coinsEarned: pickNumber(stats, "coins_earned"),
    },
    history: pickRows(data, "history", "invites").map((row) => ({
      displayName: pickString(row, "display_name", "name"),
      status: pickString(row, "status"),
      createdAt: pickString(row, "created_at"),
      rewardCoins: pickNumber(row, "reward_coins"),
    })),
  };
}

export interface StreakInfo {
  checkinEnabled: boolean;
  streakEnabled: boolean;
  checkinCoins: number;
  currentStreak: number;
  longestStreak: number;
  todayCheckedIn: boolean;
  calendar: { date: string; checked: boolean }[];
  nextBonus: { atDay: number; coins: number } | null;
  timezone: string;
}

export async function fetchStreak(): Promise<StreakInfo> {
  const data = asRecord(await authFetch<unknown>("/api/v1/me/streak"));
  const bonus = asRecord(data.next_bonus);
  const atDay = pickNumber(bonus, "at_day");
  return {
    checkinEnabled:
      data.checkin_enabled === undefined
        ? true
        : pickBool(data, "checkin_enabled"),
    streakEnabled:
      data.streak_enabled === undefined
        ? true
        : pickBool(data, "streak_enabled"),
    checkinCoins: pickNumber(data, "checkin_coins"),
    currentStreak: pickNumber(data, "current_streak"),
    longestStreak: pickNumber(data, "longest_streak"),
    todayCheckedIn: pickBool(data, "today_checked_in"),
    calendar: pickRows(data, "calendar", "days").map((row) => ({
      date: pickString(row, "date"),
      checked: pickBool(row, "checked", "checked_in"),
    })),
    nextBonus: atDay > 0 ? { atDay, coins: pickNumber(bonus, "coins") } : null,
    timezone: pickString(data, "timezone"),
  };
}

export async function streakCheckIn(
  timezone: string,
): Promise<StreakCheckInResult> {
  const data = await authFetch<unknown>("/api/v1/me/streak/check-in", {
    method: "POST",
    body: JSON.stringify({ timezone }),
  });
  // Backend sends checkin_coins + bonus_coins and `streak` as the
  // streak view object — parseStreakCheckIn owns that contract
  // (reading `amount` here was the "+0 koin" toast bug).
  return parseStreakCheckIn(data);
}

export interface CoinOrderSyncResult {
  status: string;
  balance: number;
  granted: boolean;
  synced: boolean;
  mode: string;
  sandbox: boolean;
  message: string;
}

/**
 * Ask the backend to pull this order's status from Midtrans and
 * settle it through the webhook path. Needed on localhost, where
 * Midtrans cannot reach the webhook, so coins would otherwise
 * never land after a sandbox payment.
 */
export async function syncCoinOrderStatus(
  orderId: string,
): Promise<CoinOrderSyncResult> {
  const data = asRecord(
    await authFetch<unknown>(
      `/api/v1/coins/orders/${encodeURIComponent(orderId)}/sync-status`,
      { method: "POST", body: JSON.stringify({}) },
    ),
  );
  const order = pickObject(data, "order");
  return {
    status: pickString(data, "status") || pickString(order, "status") || "pending",
    balance: pickNumber(data, "balance"),
    granted: pickBool(data, "granted"),
    synced: pickBool(data, "synced"),
    mode: pickString(data, "mode"),
    sandbox: pickBool(data, "sandbox"),
    message: pickString(data, "message"),
  };
}
