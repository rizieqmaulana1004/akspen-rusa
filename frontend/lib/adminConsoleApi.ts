// frontend/lib/adminConsoleApi.ts — admin dashboard, coin events,
// content moderation, coin orders/refund, and the coin ledger.
// Kept beside lib/api.ts (same authFetch discipline) like
// lib/platformApi.ts; the API enforces the admin vs super_admin
// matrix server-side, the UI only mirrors it honestly (403s are
// surfaced, refund/ledger are hidden from plain admins).
//
// Contract (backend, parallel batch — all under /api/v1):
//   GET   /admin/dashboard
//   GET/POST /admin/coin-events, PATCH /admin/coin-events/{id}
//   GET   /admin/novels?q=
//   POST  /admin/novels/{slug}/takedown | /restore
//   GET   /admin/comments, DELETE /admin/comments/{id}
//   GET   /admin/coin-orders, POST /admin/coin-orders/{id}/refund
//   GET   /admin/coin-ledger?kind=

import { authFetch, resolveCoverUrl } from "./api";
import { LONG_OPERATION_TIMEOUT_MS } from "./apiRetry";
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
  toCoinEvent,
  toContestEntry,
  type CoinEvent,
  type ContestEntry,
} from "./coinsApi";
import { toDeviceDetail, type DeviceDetail } from "./abuseFlagExplain.ts";

export interface AdminDashboard {
  totals: {
    users: number;
    novels: number;
    chapters: number;
    coinsInCirculation: number;
    ordersPaid: number;
    eventsActive: number;
    reportsOpen: number;
    disputesOpen: number;
    abuseFlagsOpen: number;
  };
  series: { date: string; signups: number; orders: number }[];
  queues: { reports: ApiRecord[]; disputes: ApiRecord[] };
}

export async function fetchAdminDashboard(): Promise<AdminDashboard> {
  const data = asRecord(await authFetch<unknown>("/api/v1/admin/dashboard"));
  const totals = asRecord(data.totals);
  const queues = asRecord(data.queues);
  return {
    totals: {
      users: pickNumber(totals, "users"),
      novels: pickNumber(totals, "novels"),
      chapters: pickNumber(totals, "chapters"),
      coinsInCirculation: pickNumber(totals, "coins_in_circulation"),
      ordersPaid: pickNumber(totals, "orders_paid"),
      eventsActive: pickNumber(totals, "events_active"),
      reportsOpen: pickNumber(totals, "reports_open"),
      disputesOpen: pickNumber(totals, "disputes_open"),
      abuseFlagsOpen: pickNumber(totals, "abuse_flags_open"),
    },
    series: pickRows(data, "series", "daily").map((row) => ({
      date: pickString(row, "date"),
      signups: pickNumber(row, "signups"),
      orders: pickNumber(row, "orders"),
    })),
    queues: {
      reports: pickRows(queues, "reports"),
      disputes: pickRows(queues, "disputes"),
    },
  };
}

export interface AdminCoinEvent extends CoinEvent {
  active: boolean;
}

export async function adminListCoinEvents(): Promise<AdminCoinEvent[]> {
  const data = await authFetch<unknown>("/api/v1/admin/coin-events");
  return pickRows(data, "events", "items").map((row) => ({
    ...toCoinEvent(row),
    // Backend field is is_active; "active" was the old wrong guess
    // that made every event look active.
    active:
      row.is_active === undefined && row.active === undefined
        ? true
        : pickBool(row, "is_active", "active"),
  }));
}

export interface CoinEventInput {
  title_id: string;
  title_en: string;
  description_id: string;
  description_en: string;
  terms_id: string;
  terms_en: string;
  type: string;
  /** Filter slugs for the Acara page; genre may be "". */
  category: string;
  genre: string;
  banner_url: string;
  audience: string;
  template: string;
  recurrence: string;
  max_participants: number;
  max_claims: number;
  contest_metric: string;
  contest_novel_id: string;
  winner_count: number;
  target: number;
  reward_coins: number;
  starts_at: string;
  ends_at: string;
  active: boolean;
}

/**
 * Translate the console form shape to the backend contract
 * (economy.go coinEventBody, strict decoder): event_type /
 * is_active, and ends_at omitted when empty — the old payload
 * sent type/active/ends_at:"" and every create/edit/toggle
 * failed with 400 invalid_body. Exported for tests.
 */
export function toCoinEventPayload(
  input: Partial<CoinEventInput>,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  if (input.title_id !== undefined) payload.title_id = input.title_id;
  if (input.title_en !== undefined) payload.title_en = input.title_en;
  if (input.description_id !== undefined)
    payload.description_id = input.description_id;
  if (input.description_en !== undefined)
    payload.description_en = input.description_en;
  if (input.terms_id !== undefined) payload.terms_id = input.terms_id;
  if (input.terms_en !== undefined) payload.terms_en = input.terms_en;
  if (input.type !== undefined) payload.event_type = input.type;
  // Category/genre slugs ride along trimmed; an empty genre is a
  // real value (clearing it on edit), so it is sent, not omitted.
  if (input.category !== undefined)
    payload.category = input.category.trim().toLowerCase();
  if (input.genre !== undefined)
    payload.genre = input.genre.trim().toLowerCase();
  // Banner: send the stored path ("" clears it); the upload helper
  // returns an absolute display URL, so strip back to the path.
  if (input.banner_url !== undefined) {
    const raw = input.banner_url.trim();
    const at = raw.indexOf("/uploads/banners/");
    payload.banner_url = at > 0 ? raw.slice(at) : raw;
  }
  if (input.target !== undefined) payload.target = input.target;
  if (input.reward_coins !== undefined)
    payload.reward_coins = input.reward_coins;
  if (input.starts_at !== undefined && input.starts_at.trim() !== "")
    payload.starts_at = input.starts_at;
  if (input.ends_at !== undefined && input.ends_at.trim() !== "")
    payload.ends_at = input.ends_at;
  if (input.active !== undefined) payload.is_active = input.active;
  if (input.audience !== undefined) payload.audience = input.audience;
  if (input.template !== undefined) payload.template = input.template;
  if (input.recurrence !== undefined) payload.recurrence = input.recurrence;
  if (input.max_participants !== undefined)
    payload.max_participants = input.max_participants;
  if (input.max_claims !== undefined) payload.max_claims = input.max_claims;
  if (input.contest_metric !== undefined)
    payload.contest_metric = input.contest_metric;
  if (input.contest_novel_id !== undefined)
    payload.contest_novel_id = input.contest_novel_id.trim();
  if (input.winner_count !== undefined)
    payload.winner_count = input.winner_count;
  return payload;
}

export async function adminCreateCoinEvent(
  input: CoinEventInput,
): Promise<void> {
  await authFetch("/api/v1/admin/coin-events", {
    method: "POST",
    body: JSON.stringify(toCoinEventPayload(input)),
  });
}

export async function adminUpdateCoinEvent(
  id: string,
  input: Partial<CoinEventInput>,
): Promise<void> {
  await authFetch(`/api/v1/admin/coin-events/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(toCoinEventPayload(input)),
  });
}

/** Hapus event: permanen bila belum ada klaim/pemenang. */
export async function adminDeleteCoinEvent(
  id: string,
): Promise<{ deleted: boolean; deactivated: boolean }> {
  const data = asRecord(
    await authFetch<unknown>(
      `/api/v1/admin/coin-events/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    ),
  );
  return {
    deleted: pickBool(data, "deleted"),
    deactivated: pickBool(data, "deactivated"),
  };
}

/** Bayar pemenang kontes sekali klik (idempoten server). */
export async function adminPayContestWinners(
  id: string,
): Promise<{ winners: ContestEntry[]; alreadyPaid: boolean }> {
  const data = asRecord(
    await authFetch<unknown>(
      `/api/v1/admin/coin-events/${encodeURIComponent(id)}/pay-winners`,
      { method: "POST", body: JSON.stringify({}) },
    ),
  );
  return {
    winners: pickRows(data, "winners").map(toContestEntry),
    alreadyPaid: pickBool(data, "already_paid"),
  };
}

export interface AdminNovel {
  slug: string;
  title: string;
  authorName: string;
  status: string;
  takenDown: boolean;
}

export async function adminListNovels(q: string): Promise<AdminNovel[]> {
  const query = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : "";
  const data = await authFetch<unknown>(`/api/v1/admin/novels${query}`);
  return pickRows(data, "novels", "items").map((row) => {
    const author = asRecord(row.author);
    const status = pickString(row, "status");
    return {
      slug: pickString(row, "slug", "id"),
      title: pickString(row, "title"),
      authorName:
        pickString(row, "author_name") || pickString(author, "display_name", "name"),
      status,
      takenDown:
        pickBool(row, "taken_down", "is_taken_down", "takedown") ||
        status === "taken_down" ||
        status === "takedown",
    };
  });
}

export async function adminNovelTakedown(slug: string): Promise<void> {
  await authFetch(
    `/api/v1/admin/novels/${encodeURIComponent(slug)}/takedown`,
    { method: "POST", body: JSON.stringify({}) },
  );
}

export async function adminNovelRestore(slug: string): Promise<void> {
  await authFetch(`/api/v1/admin/novels/${encodeURIComponent(slug)}/restore`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export interface AdminComment {
  id: string;
  body: string;
  authorName: string;
  novelTitle: string;
  createdAt: string;
}

export async function adminListComments(): Promise<AdminComment[]> {
  const data = await authFetch<unknown>("/api/v1/admin/comments");
  return pickRows(data, "comments", "items").map((row) => {
    const author = asRecord(row.author);
    const novel = asRecord(row.novel);
    return {
      id: pickString(row, "id"),
      body: pickString(row, "body", "text", "content"),
      authorName:
        pickString(row, "author_name", "display_name") ||
        pickString(author, "display_name", "name"),
      novelTitle: pickString(row, "novel_title") || pickString(novel, "title"),
      createdAt: pickString(row, "created_at"),
    };
  });
}

export async function adminDeleteComment(id: string): Promise<void> {
  await authFetch(`/api/v1/admin/comments/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export interface AdminCoinOrder {
  id: string;
  userName: string;
  coins: number;
  priceIdr: number;
  status: string;
  provider: string;
  createdAt: string;
}

export async function adminListCoinOrders(
  status = "",
): Promise<AdminCoinOrder[]> {
  const query = status ? `?status=${encodeURIComponent(status)}` : "";
  const data = await authFetch<unknown>(`/api/v1/admin/coin-orders${query}`);
  return pickRows(data, "orders", "items").map((row) => {
    const user = asRecord(row.user);
    return {
      id: pickString(row, "id", "order_id"),
      userName:
        pickString(row, "user_name", "display_name", "email") ||
        pickString(user, "display_name", "email"),
      coins: pickNumber(row, "coins"),
      priceIdr: pickNumber(row, "price_idr"),
      status: pickString(row, "status"),
      provider: pickString(row, "provider"),
      createdAt: pickString(row, "created_at"),
    };
  });
}

/** Super-admin only on the server; the UI hides it from plain admins. */
export async function adminRefundCoinOrder(id: string): Promise<void> {
  await authFetch(
    `/api/v1/admin/coin-orders/${encodeURIComponent(id)}/refund`,
    { method: "POST", body: JSON.stringify({}) },
  );
}

export interface CoinLedgerEntry {
  id: string;
  kind: string;
  amount: number;
  userName: string;
  reason: string;
  createdAt: string;
}

/** Super-admin only on the server; a plain admin gets a 403. */
export async function adminCoinLedger(
  kind: string,
): Promise<CoinLedgerEntry[]> {
  const query = kind ? `?kind=${encodeURIComponent(kind)}` : "";
  const data = await authFetch<unknown>(`/api/v1/admin/coin-ledger${query}`);
  return pickRows(data, "entries", "ledger", "items").map((row) => {
    const user = asRecord(row.user);
    return {
      id: pickString(row, "id"),
      kind: pickString(row, "kind", "type"),
      amount: pickNumber(row, "amount", "delta"),
      userName:
        pickString(row, "user_name", "display_name", "email", "user_id") ||
        pickString(user, "display_name", "email"),
      reason: pickString(row, "reason", "note", "description"),
      createdAt: pickString(row, "created_at"),
    };
  });
}

// ---------------------------------------------------------------------------
// Staff console: package pricing, rates/fees, payment config, finance
// (Batch D). These endpoints may not exist on the backend yet — the
// UI calls the reasonable /api/v1/admin/... routes below and shows
// the API error honestly (404 = endpoint belum tersedia) instead of
// pretending the values saved.
//   GET/POST /admin/coin-packages, PATCH /admin/coin-packages/{id}
//   GET/PATCH /admin/rates
//   GET/PATCH /admin/payment-config
//   GET /admin/finance            (super_admin only)
// ---------------------------------------------------------------------------

export interface AdminCoinPackage {
  id: string;
  coins: number;
  bonusCoins: number;
  priceIdr: number;
  active: boolean;
}

export async function adminListCoinPackages(): Promise<AdminCoinPackage[]> {
  const data = await authFetch<unknown>("/api/v1/admin/coin-packages");
  return pickRows(data, "packages", "items").map((row) => ({
    id: pickString(row, "id"),
    coins: pickNumber(row, "coins"),
    bonusCoins: pickNumber(row, "bonus_coins"),
    priceIdr: pickNumber(row, "price_idr"),
    active: row.active === undefined ? true : pickBool(row, "active"),
  }));
}

export interface CoinPackageInput {
  coins: number;
  bonus_coins: number;
  price_idr: number;
  active: boolean;
}

export async function adminCreateCoinPackage(
  input: CoinPackageInput,
): Promise<void> {
  await authFetch("/api/v1/admin/coin-packages", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function adminUpdateCoinPackage(
  id: string,
  input: Partial<CoinPackageInput>,
): Promise<void> {
  await authFetch(`/api/v1/admin/coin-packages/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

/**
 * Rate fields from the dynamic-dashboard contract; only fields the
 * API returns are rendered (and only those are PATCHed back).
 */
export const RATE_FIELDS = [
  "platform_fee_percent",
  "checkin_reward_coins",
  "reading_reward_coins",
  "reading_daily_cap_coins",
  "referral_inviter_coins",
  "referral_invitee_coins",
  "streak_day7_bonus_coins",
  "streak_day30_bonus_coins",
  "unlock_default_cost_coins",
  "event_reward_max_coins",
  "fansart_author_share_percent",
] as const;

export type RateField = (typeof RATE_FIELDS)[number];
export const RATE_TOGGLE_FIELDS = [
  "checkin_enabled",
  "referral_enabled",
  "streak_enabled",
] as const;
export type RateToggleField = (typeof RATE_TOGGLE_FIELDS)[number];
export type AdminRates = Partial<Record<RateField, number>> &
  Partial<Record<RateToggleField, boolean>>;

export async function adminGetRates(): Promise<AdminRates> {
  const data = asRecord(await authFetch<unknown>("/api/v1/admin/rates"));
  const source = asRecord(data.rates ?? data);
  const rates: AdminRates = {};
  for (const field of RATE_FIELDS) {
    const value = source[field];
    if (typeof value === "number" && Number.isFinite(value)) {
      rates[field] = value;
    }
  }
  for (const field of RATE_TOGGLE_FIELDS) {
    const value = source[field];
    if (typeof value === "boolean") rates[field] = value;
  }
  return rates;
}

export async function adminUpdateRates(rates: AdminRates): Promise<void> {
  await authFetch("/api/v1/admin/rates", {
    method: "PATCH",
    body: JSON.stringify(rates),
  });
}

export interface AdminPaymentConfig {
  provider: string;
  /** "sandbox" | "live" ("" when the API does not say). */
  mode: string;
  clientKey: string;
  /** True when a server key is configured; the value never returns. */
  serverKeyConfigured: boolean;
}

export async function adminGetPaymentConfig(): Promise<AdminPaymentConfig> {
  const data = asRecord(
    await authFetch<unknown>("/api/v1/admin/payment-config"),
  );
  const source = asRecord(data.config ?? data);
  return {
    provider: pickString(source, "provider"),
    mode: pickString(source, "mode"),
    clientKey: pickString(source, "client_key"),
    serverKeyConfigured:
      pickBool(source, "server_key_configured", "has_server_key") ||
      pickString(source, "server_key_masked") !== "",
  };
}

export interface PaymentConfigInput {
  provider: string;
  mode: string;
  client_key: string;
  /** Only sent when the admin typed a replacement. */
  server_key?: string;
}

export async function adminUpdatePaymentConfig(
  input: PaymentConfigInput,
): Promise<void> {
  await authFetch("/api/v1/admin/payment-config", {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export interface AdminFinance {
  revenueIdr: number | null;
  ordersPaid: number | null;
  refunds: number | null;
  coinsSold: number | null;
}

function pickNullableNumber(
  record: ApiRecord,
  ...keys: string[]
): number | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return null;
}

/** Super-admin only on the server; a plain admin gets a 403. */
export async function adminGetFinance(): Promise<AdminFinance> {
  const data = asRecord(await authFetch<unknown>("/api/v1/admin/finance"));
  const source = asRecord(data.finance ?? data.totals ?? data);
  return {
    revenueIdr: pickNullableNumber(
      source,
      "revenue_idr",
      "gross_revenue_idr",
      "revenue",
    ),
    ordersPaid: pickNullableNumber(source, "orders_paid", "paid_orders"),
    refunds: pickNullableNumber(source, "refunds", "orders_refunded"),
    coinsSold: pickNullableNumber(source, "coins_sold"),
  };
}

// ---------------------------------------------------------------------------
// Dynamic dashboard (Maulana, 2026-12-15): everything configurable from
// the console — taxonomy, integrations, admins/permissions, users,
// payouts, expanded moderation. Contract (all under /api/v1, Bearer):
//   GET/POST/PATCH/DELETE /admin/taxonomy[/facets[/{slug}]|/tags[/{id}]]
//   GET/PATCH /admin/integrations, POST .../smtp/test, .../whatsapp/test
//   GET/POST /admin/admins, PATCH /admin/admins/{id}/permissions,
//     DELETE /admin/admins/{id}          (super_admin only)
//   POST /admin/users, DELETE /admin/users/{id}   (admin + super_admin)
//   GET /admin/payouts?status=, POST /admin/payouts/{id}/approve|
//     reject|mark-paid
//   GET /admin/moderation/content?type=&q=,
//     POST /admin/moderation/{type}/{id}/takedown|restore|delete
// Secrets are write-only: the API returns configured flags + masked
// values, never the secret itself.
// ---------------------------------------------------------------------------

export interface AdminTaxonomyTag {
  id: string;
  slug: string;
  facet: string;
  labelId: string;
  labelEn: string;
  sortOrder: number;
  isActive: boolean;
  usageCount: number;
}

export interface AdminTaxonomyFacet {
  slug: string;
  labelId: string;
  labelEn: string;
  sortOrder: number;
  isActive: boolean;
  isSystem: boolean;
  tags: AdminTaxonomyTag[];
}

export async function adminGetTaxonomy(): Promise<AdminTaxonomyFacet[]> {
  const data = await authFetch<unknown>("/api/v1/admin/taxonomy");
  return pickRows(data, "facets", "items").map((row) => ({
    slug: pickString(row, "slug", "facet"),
    labelId: pickString(row, "label_id"),
    labelEn: pickString(row, "label_en"),
    sortOrder: pickNumber(row, "sort_order"),
    isActive: row.is_active === undefined ? true : pickBool(row, "is_active"),
    isSystem: pickBool(row, "is_system"),
    tags: pickRows(row, "tags").map((tag) => ({
      id: pickString(tag, "id"),
      slug: pickString(tag, "slug"),
      facet: pickString(tag, "facet") || pickString(row, "slug", "facet"),
      labelId: pickString(tag, "label_id"),
      labelEn: pickString(tag, "label_en"),
      sortOrder: pickNumber(tag, "sort_order"),
      isActive: tag.is_active === undefined ? true : pickBool(tag, "is_active"),
      usageCount: pickNumber(tag, "usage_count"),
    })),
  }));
}

export interface TaxonomyFacetInput {
  slug: string;
  label_id: string;
  label_en: string;
  sort_order: number;
}

export async function adminCreateTaxonomyFacet(
  input: TaxonomyFacetInput,
): Promise<void> {
  await authFetch("/api/v1/admin/taxonomy/facets", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function adminUpdateTaxonomyFacet(
  slug: string,
  input: Partial<Omit<TaxonomyFacetInput, "slug">> & { is_active?: boolean },
): Promise<void> {
  await authFetch(
    `/api/v1/admin/taxonomy/facets/${encodeURIComponent(slug)}`,
    { method: "PATCH", body: JSON.stringify(input) },
  );
}

/** 409 facet_has_tags when the facet still has tags. */
export async function adminDeleteTaxonomyFacet(slug: string): Promise<void> {
  await authFetch(
    `/api/v1/admin/taxonomy/facets/${encodeURIComponent(slug)}`,
    { method: "DELETE" },
  );
}

export interface TaxonomyTagInput {
  facet: string;
  slug: string;
  label_id: string;
  label_en: string;
  sort_order: number;
}

export async function adminCreateTaxonomyTag(
  input: TaxonomyTagInput,
): Promise<void> {
  await authFetch("/api/v1/admin/taxonomy/tags", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function adminUpdateTaxonomyTag(
  id: string,
  input: Partial<Omit<TaxonomyTagInput, "facet" | "slug">> & {
    is_active?: boolean;
  },
): Promise<void> {
  await authFetch(`/api/v1/admin/taxonomy/tags/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

/** 409 tag_in_use when novels still carry the tag. */
export async function adminDeleteTaxonomyTag(id: string): Promise<void> {
  await authFetch(`/api/v1/admin/taxonomy/tags/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

// --- Integrations (super_admin) ---------------------------------------------

export interface AdminIntegrations {
  smtp: {
    host: string;
    port: number;
    username: string;
    from: string;
    passwordConfigured: boolean;
    passwordMasked: string;
    envOverrides: string[];
  };
  whatsapp: {
    phoneNumberId: string;
    businessAccountId: string;
    accessTokenConfigured: boolean;
    accessTokenMasked: string;
    verifyTokenConfigured: boolean;
    verifyTokenMasked: string;
    envOverrides: string[];
  };
  encryptionConfigured: boolean;
}

function pickStringList(row: ApiRecord, key: string): string[] {
  const value = row[key];
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

export async function adminGetIntegrations(): Promise<AdminIntegrations> {
  const data = asRecord(await authFetch<unknown>("/api/v1/admin/integrations"));
  const smtp = asRecord(data.smtp);
  const whatsapp = asRecord(data.whatsapp);
  return {
    smtp: {
      host: pickString(smtp, "host"),
      port: pickNumber(smtp, "port"),
      username: pickString(smtp, "username"),
      from: pickString(smtp, "from"),
      passwordConfigured: pickBool(smtp, "password_configured"),
      passwordMasked: pickString(smtp, "password_masked"),
      envOverrides: pickStringList(smtp, "env_overrides"),
    },
    whatsapp: {
      phoneNumberId: pickString(whatsapp, "phone_number_id"),
      businessAccountId: pickString(whatsapp, "business_account_id"),
      accessTokenConfigured: pickBool(whatsapp, "access_token_configured"),
      accessTokenMasked: pickString(whatsapp, "access_token_masked"),
      verifyTokenConfigured: pickBool(whatsapp, "verify_token_configured"),
      verifyTokenMasked: pickString(whatsapp, "verify_token_masked"),
      envOverrides: pickStringList(whatsapp, "env_overrides"),
    },
    encryptionConfigured: pickBool(data, "encryption_configured"),
  };
}

export interface IntegrationsInput {
  smtp_host?: string;
  smtp_port?: number;
  smtp_username?: string;
  smtp_from?: string;
  /** Write-only; only sent when the admin typed a replacement. */
  smtp_password?: string;
  clear_smtp_password?: boolean;
  whatsapp_phone_number_id?: string;
  whatsapp_business_account_id?: string;
  whatsapp_access_token?: string;
  clear_whatsapp_access_token?: boolean;
  whatsapp_verify_token?: string;
  clear_whatsapp_verify_token?: boolean;
}

export async function adminUpdateIntegrations(
  input: IntegrationsInput,
): Promise<void> {
  await authFetch("/api/v1/admin/integrations", {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function adminTestSmtp(to: string): Promise<void> {
  // Backend allows the SMTP dial/send 20s; the 10s mutation
  // deadline aborted healthy slow sends.
  await authFetch(
    "/api/v1/admin/integrations/smtp/test",
    { method: "POST", body: JSON.stringify({ to }) },
    LONG_OPERATION_TIMEOUT_MS,
  );
}

export async function adminTestWhatsapp(input: {
  to: string;
  template_name: string;
  language_code: string;
}): Promise<void> {
  await authFetch(
    "/api/v1/admin/integrations/whatsapp/test",
    { method: "POST", body: JSON.stringify(input) },
    LONG_OPERATION_TIMEOUT_MS,
  );
}

// --- Admins & permissions (super_admin) --------------------------------------

export interface AdminAccount {
  id: string;
  displayName: string;
  email: string;
  role: string;
  createdAt: string;
  permissions: string[];
  permissionsCustom: boolean;
}

export interface AvailablePermission {
  key: string;
  labelId: string;
  labelEn: string;
  grantable: boolean;
}

export async function adminListAdmins(): Promise<{
  admins: AdminAccount[];
  availablePermissions: AvailablePermission[];
}> {
  const data = await authFetch<unknown>("/api/v1/admin/admins");
  return {
    admins: pickRows(data, "admins", "items").map((row) => ({
      id: pickString(row, "id"),
      displayName: pickString(row, "display_name", "name"),
      email: pickString(row, "email"),
      role: pickString(row, "role"),
      createdAt: pickString(row, "created_at"),
      permissions: pickStringList(row, "permissions"),
      permissionsCustom: pickBool(row, "permissions_custom"),
    })),
    availablePermissions: pickRows(data, "available_permissions").map(
      (row) => ({
        key: pickString(row, "key"),
        labelId: pickString(row, "label_id"),
        labelEn: pickString(row, "label_en"),
        grantable: row.grantable === undefined ? true : pickBool(row, "grantable"),
      }),
    ),
  };
}

export async function adminCreateAdmin(input: {
  email: string;
  password: string;
  display_name: string;
  permissions: string[];
}): Promise<void> {
  await authFetch("/api/v1/admin/admins", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function adminUpdateAdminPermissions(
  id: string,
  input: { permissions: string[] } | { reset: true },
): Promise<void> {
  await authFetch(
    `/api/v1/admin/admins/${encodeURIComponent(id)}/permissions`,
    { method: "PATCH", body: JSON.stringify(input) },
  );
}

/** Revokes admin access (the account itself stays a regular user). */
export async function adminRevokeAdmin(id: string): Promise<void> {
  await authFetch(`/api/v1/admin/admins/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

// --- Users (admin + super_admin) ----------------------------------------------

export async function adminCreateUser(input: {
  email: string;
  password: string;
  display_name: string;
  role: "reader" | "author";
}): Promise<void> {
  await authFetch("/api/v1/admin/users", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function adminDeleteUser(id: string): Promise<void> {
  await authFetch(`/api/v1/admin/users/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

// --- Payouts -------------------------------------------------------------------
// Earned-coin withdrawal queue (000054). Decisions are super_admin
// only server-side; destinations arrive masked, the plaintext is
// available only via the audit-logged reveal endpoint.

export interface AdminPayout {
  id: string;
  userId: string;
  displayName: string;
  email: string;
  coins: number;
  amountIdr: number;
  rateIdrPerCoin: number;
  method: string;
  accountName: string;
  destination: string; // masked
  status: string;
  note: string;
  transferReference: string;
  plagiarismDebtCoins: number;
  reviewedBy: string;
  reviewedAt: string;
  createdAt: string;
}

export interface AdminPayoutSettings {
  enabled: boolean;
  rateIdrPerCoin: number;
  minCoins: number;
  holdDays: number;
}

function parsePayoutSettings(row: ApiRecord): AdminPayoutSettings {
  return {
    enabled: pickBool(row, "enabled"),
    rateIdrPerCoin: pickNumber(row, "rate_idr_per_coin"),
    minCoins: pickNumber(row, "min_coins"),
    holdDays: pickNumber(row, "hold_days"),
  };
}

export async function adminListPayouts(status: string): Promise<{
  payouts: AdminPayout[];
  payoutEngineLive: boolean;
  settings: AdminPayoutSettings;
  canDecide: boolean;
}> {
  const query = status ? `?status=${encodeURIComponent(status)}` : "";
  const data = asRecord(
    await authFetch<unknown>(`/api/v1/admin/payouts${query}`),
  );
  return {
    payouts: pickRows(data, "payouts", "items").map((row) => ({
      id: pickString(row, "id"),
      userId: pickString(row, "user_id"),
      displayName: pickString(row, "display_name", "user_name"),
      email: pickString(row, "email"),
      coins: pickNumber(row, "coins"),
      amountIdr: pickNumber(row, "amount_idr"),
      rateIdrPerCoin: pickNumber(row, "rate_idr_per_coin"),
      method: pickString(row, "method"),
      accountName: pickString(row, "account_name"),
      destination: pickString(row, "destination"),
      status: pickString(row, "status"),
      note: pickString(row, "note"),
      transferReference: pickString(row, "transfer_reference"),
      plagiarismDebtCoins: pickNumber(row, "plagiarism_debt_coins"),
      reviewedBy: pickString(row, "reviewed_by"),
      reviewedAt: pickString(row, "reviewed_at"),
      createdAt: pickString(row, "created_at"),
    })),
    payoutEngineLive: pickBool(data, "payout_engine_live"),
    settings: parsePayoutSettings(pickObject(data, "settings")),
    canDecide: pickBool(data, "can_decide"),
  };
}

export type PayoutAction = "approve" | "reject" | "mark-paid";

export async function adminPayoutAction(
  id: string,
  action: PayoutAction,
  note: string,
  transferReference = "",
): Promise<void> {
  const body: Record<string, string> = {};
  if (note.trim()) body.note = note.trim();
  if (transferReference.trim()) {
    body.transfer_reference = transferReference.trim();
  }
  await authFetch(
    `/api/v1/admin/payouts/${encodeURIComponent(id)}/${action}`,
    { method: "POST", body: JSON.stringify(body) },
  );
}

export async function adminRevealPayoutDestination(id: string): Promise<{
  method: string;
  accountName: string;
  destination: string;
}> {
  const data = asRecord(
    await authFetch<unknown>(
      `/api/v1/admin/payouts/${encodeURIComponent(id)}/reveal-destination`,
      { method: "POST", body: JSON.stringify({}) },
    ),
  );
  return {
    method: pickString(data, "method"),
    accountName: pickString(data, "account_name"),
    destination: pickString(data, "destination"),
  };
}

export async function adminUpdatePayoutSettings(
  settings: AdminPayoutSettings,
): Promise<AdminPayoutSettings> {
  const data = asRecord(
    await authFetch<unknown>("/api/v1/admin/payout-settings", {
      method: "PATCH",
      body: JSON.stringify({
        enabled: settings.enabled,
        rate_idr_per_coin: settings.rateIdrPerCoin,
        min_coins: settings.minCoins,
        hold_days: settings.holdDays,
      }),
    }),
  );
  return parsePayoutSettings(pickObject(data, "settings"));
}

// --- Expanded moderation ---------------------------------------------------------

export const MODERATION_TYPES = [
  "novel",
  "chapter",
  "comment",
  "audiobook",
  "cover",
  "listing",
  "profile",
] as const;

export type ModerationType = (typeof MODERATION_TYPES)[number];

export interface ModerationItem {
  type: string;
  id: string;
  title: string;
  ownerName: string;
  status: string;
  detail: string;
  coverUrl: string;
  ownerId: string;
  novelSlug: string;
}

export async function adminModerationContent(
  type: ModerationType,
  q: string,
): Promise<ModerationItem[]> {
  const params = new URLSearchParams({ type });
  if (q.trim()) params.set("q", q.trim());
  const data = await authFetch<unknown>(
    `/api/v1/admin/moderation/content?${params.toString()}`,
  );
  return pickRows(data, "items", "content").map((row) => ({
    type: pickString(row, "type") || type,
    id: pickString(row, "id", "slug"),
    title: pickString(row, "title", "name"),
    ownerName: pickString(row, "owner_name", "author_name", "display_name"),
    status: pickString(row, "status"),
    detail: pickString(row, "detail", "description", "body"),
    coverUrl: resolveCoverUrl(pickString(row, "cover_url")) ?? "",
    ownerId: pickString(row, "owner_id"),
    novelSlug: pickString(row, "novel_slug"),
  }));
}

export type ModerationAction = "takedown" | "restore" | "delete";

/**
 * Reason (>= 3 chars) is required by the API for takedown/delete.
 * Returns the backend `changed` flag so the UI can say honestly
 * when the item was already in that state instead of claiming a
 * fresh takedown happened.
 */
export async function adminModerationAction(
  type: string,
  id: string,
  action: ModerationAction,
  reason: string,
): Promise<{ changed: boolean }> {
  const data = asRecord(
    await authFetch<unknown>(
      `/api/v1/admin/moderation/${encodeURIComponent(type)}/${encodeURIComponent(id)}/${action}`,
      {
        method: "POST",
        body: JSON.stringify(reason.trim() ? { reason: reason.trim() } : {}),
      },
    ),
  );
  return { changed: data.changed !== false };
}

// --- Moderation inspection: read before acting (2026-12-16) ----------------
// GET /admin/moderation/novels/{slug} (cover, synopsis, author,
// chapter list incl. drafts/hidden), GET .../chapters/{id} (full
// body, paywall bypassed for staff), POST .../users/{id}/warn
// {reason, context?} (notification + audit). Ban reuses
// adminSuspendUser; hapus cover/bab + takedown reuse
// adminModerationAction with type cover/chapter/novel.

export interface ModerationAuthor {
  id: string;
  name: string;
  role: string;
  suspended: boolean;
}

export interface ModerationNovelDetail {
  slug: string;
  title: string;
  synopsis: string;
  genre: string;
  language: string;
  completionStatus: string;
  coverUrl: string;
  isPublic: boolean;
  status: string;
  author: ModerationAuthor;
  chapters: Array<{
    id: string;
    number: number;
    title: string;
    isPublished: boolean;
    isLocked: boolean;
    unlockCost: number;
    wordCount: number;
    status: string;
  }>;
}

function toModerationAuthor(raw: unknown): ModerationAuthor {
  const row = asRecord(raw);
  return {
    id: pickString(row, "id"),
    name: pickString(row, "name"),
    role: pickString(row, "role"),
    suspended: Boolean(row.suspended_at),
  };
}

export async function adminModerationNovel(
  slug: string,
): Promise<ModerationNovelDetail> {
  const data = asRecord(
    await authFetch<unknown>(
      `/api/v1/admin/moderation/novels/${encodeURIComponent(slug)}`,
    ),
  );
  const novel = asRecord(data.novel);
  return {
    slug: pickString(novel, "slug") || slug,
    title: pickString(novel, "title"),
    synopsis: pickString(novel, "synopsis"),
    genre: pickString(novel, "genre"),
    language: pickString(novel, "language"),
    completionStatus: pickString(novel, "completion_status"),
    coverUrl: resolveCoverUrl(pickString(novel, "cover_url")) ?? "",
    isPublic: novel.is_public === true,
    status: pickString(novel, "status"),
    author: toModerationAuthor(novel.author),
    chapters: pickRows(data, "chapters").map((row) => ({
      id: pickString(row, "id"),
      number: pickNumber(row, "number"),
      title: pickString(row, "title"),
      isPublished: row.is_published === true,
      isLocked: row.is_locked === true,
      unlockCost: pickNumber(row, "unlock_cost_coins"),
      wordCount: pickNumber(row, "word_count"),
      status: pickString(row, "status"),
    })),
  };
}

export interface ModerationChapterDetail {
  id: string;
  number: number;
  title: string;
  body: string;
  isPublished: boolean;
  isLocked: boolean;
  unlockCost: number;
  wordCount: number;
  status: string;
  novelSlug: string;
  novelTitle: string;
  author: ModerationAuthor;
}

export async function adminModerationChapter(
  id: string,
): Promise<ModerationChapterDetail> {
  const data = asRecord(
    await authFetch<unknown>(
      `/api/v1/admin/moderation/chapters/${encodeURIComponent(id)}`,
    ),
  );
  const chapter = asRecord(data.chapter);
  return {
    id: pickString(chapter, "id") || id,
    number: pickNumber(chapter, "number"),
    title: pickString(chapter, "title"),
    body: pickString(chapter, "body"),
    isPublished: chapter.is_published === true,
    isLocked: chapter.is_locked === true,
    unlockCost: pickNumber(chapter, "unlock_cost_coins"),
    wordCount: pickNumber(chapter, "word_count"),
    status: pickString(chapter, "status"),
    novelSlug: pickString(chapter, "novel_slug"),
    novelTitle: pickString(chapter, "novel_title"),
    author: toModerationAuthor(chapter.author),
  };
}

export async function adminModerationWarn(
  userId: string,
  reason: string,
  context: string,
): Promise<void> {
  await authFetch(
    `/api/v1/admin/moderation/users/${encodeURIComponent(userId)}/warn`,
    {
      method: "POST",
      body: JSON.stringify({
        reason: reason.trim(),
        ...(context.trim() ? { context: context.trim() } : {}),
      }),
    },
  );
}

// --- Anti-abuse review queue (admin + super_admin) ---------------------------
// Backend actual (abuse.go, reconciled 2026-12-15):
//   GET  /admin/abuse/queue?status=open|reviewed|dismissed|
//        confirmed|all -> {flags, limits} (no status = open)
//   GET  /admin/abuse/stats?days=30 -> {days, trend: [{date,
//        total, by_reason}], by_status, open_by_reason,
//        top_detectors, active_throttles, chapter_hits_24h,
//        bot_ua_hits_24h, shared_devices_30d, monitor, limits}
//   POST /admin/abuse/flags/{id}/action {action, reason,
//        duration_hours?, amount?, target_type?, target_id?}
//        action: dismiss | warn | confirm_hold | release_hold |
//        throttle | suspend_temporary | ban_permanent |
//        takedown_content | clawback_coins
//   POST /admin/abuse/scan {} -> {ok, flags_created,
//        skipped_locked}
// Signals come from the client headers (X-Device-Fingerprint hash,
// X-Adblock-Suspected) plus server-side IP/behavior checks. IMEI is
// not available to websites; the fingerprint hash is the device hint.
// Detectors only flag for staff review — no auto-ban anywhere.

export interface AbuseRelatedAccount {
  id: string;
  displayName: string;
  email: string;
}

export interface AbuseSignal {
  type: string;
  rawValue: string;
  device: string;
  browser: string;
  os: string;
  sharedUsers: number;
  lastSeen: string;
  country: string;
  vpnSuspected: boolean;
  adblockSuspected: boolean;
}

export interface AbuseFlag {
  id: string;
  userId: string;
  displayName: string;
  email: string;
  reason: string;
  riskScore: number;
  /** Evidence as display text (string, or JSON for structured data). */
  evidence: string;
  status: string;
  createdAt: string;
  relatedAccounts: AbuseRelatedAccount[];
  signals: AbuseSignal[];
  deviceDetail: DeviceDetail | null;
}

function evidenceText(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return "";
  try {
    return JSON.stringify(value);
  } catch {
    return "";
  }
}

/**
 * status "" means every flag: the backend reads a missing status
 * as "open", so "" is sent as status=all explicitly.
 */
export async function adminAbuseQueue(status: string): Promise<AbuseFlag[]> {
  const query = `?status=${encodeURIComponent(status || "all")}`;
  const data = await authFetch<unknown>(`/api/v1/admin/abuse/queue${query}`);
  return pickRows(data, "flags", "items").map((row) => ({
    id: pickString(row, "id"),
    userId: pickString(row, "user_id"),
    displayName: pickString(row, "display_name", "user_name"),
    email: pickString(row, "email"),
    reason: pickString(row, "reason"),
    riskScore: pickNumber(row, "risk_score"),
    evidence: evidenceText(row.evidence),
    status: pickString(row, "status"),
    createdAt: pickString(row, "created_at"),
    relatedAccounts: pickRows(row, "related_accounts").map((account) => ({
      id: pickString(account, "id"),
      displayName: pickString(account, "display_name", "name"),
      email: pickString(account, "email"),
    })),
    signals: pickRows(row, "signals").map((signal) => ({
      type: pickString(signal, "type"),
      rawValue: pickString(signal, "raw_value"),
      device: pickString(signal, "device"),
      browser: pickString(signal, "browser"),
      os: pickString(signal, "os"),
      sharedUsers: pickNumber(signal, "shared_users"),
      lastSeen: pickString(signal, "last_seen"),
      country: pickString(signal, "country"),
      vpnSuspected: pickBool(signal, "vpn_suspected"),
      adblockSuspected: pickBool(signal, "adblock_suspected"),
    })),
    deviceDetail: toDeviceDetail(row.device_detail),
  }));
}

export type AbuseAction =
  | "reviewed"
  | "dismiss"
  | "warn"
  | "confirm_hold"
  | "release_hold"
  | "throttle"
  | "suspend_temporary"
  | "ban_permanent"
  | "takedown_content"
  | "clawback_coins";

export interface AbuseActionOptions {
  /** throttle (default 24, max 720); suspend_temporary (required, 1..2160). */
  durationHours?: number;
  /** clawback_coins only: coins to revoke (1..10000). */
  amount?: number;
  /** takedown_content only: "novel" + slug, or "comment" + UUID. */
  targetType?: "novel" | "comment";
  targetId?: string;
}

/**
 * One staff decision on a flag. Every action except "reviewed"
 * (queue hygiene, no punishment) requires a reason of at least 3
 * characters (backend 400 moderation_reason_required); warn sends
 * the reason to the user. Only the fields the action uses are
 * sent — the decoder is strict.
 */
export async function adminAbuseFlagAction(
  id: string,
  action: AbuseAction,
  reason: string,
  options: AbuseActionOptions = {},
): Promise<{ action: string; status: string }> {
  const data = asRecord(
    await authFetch<unknown>(
      `/api/v1/admin/abuse/flags/${encodeURIComponent(id)}/action`,
      {
        method: "POST",
        body: JSON.stringify({
          action,
          reason: reason.trim(),
          ...(options.durationHours !== undefined
            ? { duration_hours: options.durationHours }
            : {}),
          ...(options.amount !== undefined
            ? { amount: options.amount }
            : {}),
          ...(options.targetType !== undefined
            ? { target_type: options.targetType }
            : {}),
          ...(options.targetId !== undefined
            ? { target_id: options.targetId }
            : {}),
        }),
      },
    ),
  );
  return {
    action: pickString(data, "action") || action,
    status: pickString(data, "status"),
  };
}

/**
 * Runs the abuse scan now (same pass as the scheduled monitor);
 * returns how many new flags were created. skippedLocked means a
 * scan (scheduled or manual) is already running.
 */
export async function adminAbuseScan(): Promise<{
  flagsCreated: number;
  skippedLocked: boolean;
}> {
  const data = asRecord(
    await authFetch<unknown>(
      "/api/v1/admin/abuse/scan",
      { method: "POST", body: JSON.stringify({}) },
      // The scan walks chapters/signals server-side (15-minute
      // server context); the 10s mutation deadline made "Pindai
      // Sekarang" report failure while the scan kept running.
      LONG_OPERATION_TIMEOUT_MS,
    ),
  );
  return {
    flagsCreated: pickNumber(data, "flags_created", "created"),
    skippedLocked: pickBool(data, "skipped_locked"),
  };
}

export interface AbuseStatsDay {
  date: string;
  total: number;
  byReason: Record<string, number>;
}

export interface AbuseStats {
  days: number;
  trend: AbuseStatsDay[];
  byStatus: Record<string, number>;
  openByReason: Record<string, number>;
  topDetectors: { detector: string; flags: number }[];
  activeThrottles: number;
  chapterHits24h: number;
  botUaHits24h: number;
  sharedDevices30d: number;
  monitorEnabled: boolean | null;
  monitorIntervalSeconds: number | null;
}

function countMap(value: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, raw] of Object.entries(asRecord(value))) {
    if (typeof raw === "number" && Number.isFinite(raw)) out[key] = raw;
  }
  return out;
}

/** Pure mapper for GET /admin/abuse/stats (exported for tests). */
export function toAbuseStats(value: unknown): AbuseStats {
  const row = asRecord(value);
  const monitor = asRecord(row.monitor);
  return {
    days: pickNumber(row, "days") || 30,
    trend: pickRows(row, "trend")
      .map((point) => ({
        date: pickString(point, "date"),
        total: pickNumber(point, "total"),
        byReason: countMap(point.by_reason),
      }))
      .filter((point) => point.date !== ""),
    byStatus: countMap(row.by_status),
    openByReason: countMap(row.open_by_reason),
    topDetectors: pickRows(row, "top_detectors").map((detector) => ({
      detector: pickString(detector, "detector"),
      flags: pickNumber(detector, "flags"),
    })),
    activeThrottles: pickNumber(row, "active_throttles"),
    chapterHits24h: pickNumber(row, "chapter_hits_24h"),
    botUaHits24h: pickNumber(row, "bot_ua_hits_24h"),
    sharedDevices30d: pickNumber(row, "shared_devices_30d"),
    monitorEnabled:
      typeof monitor.enabled === "boolean" ? monitor.enabled : null,
    monitorIntervalSeconds:
      typeof monitor.interval_seconds === "number"
        ? monitor.interval_seconds
        : null,
  };
}

export async function adminAbuseStats(days = 30): Promise<AbuseStats> {
  const data = await authFetch<unknown>(
    `/api/v1/admin/abuse/stats?days=${encodeURIComponent(String(days))}`,
  );
  return toAbuseStats(data);
}

// --- Klaster tuyul vs wifi bersama (000080) ---------------------------
// GET /admin/abuse/clusters -> klaster perangkat/IP + skor + tier,
// klaim pending_review, banding suspend terbuka. Admin menandai
// wifi bersama/aman (membatalkan auto-suspend), melepas/menolak
// klaim tertahan, menerima/menolak banding.
export interface AbuseClusterAccount {
  id: string;
  displayName: string;
  email: string;
  suspended: boolean;
  autoSuspended: boolean;
  earnedFrozen: boolean;
}
export interface AbuseCluster {
  clusterKey: string;
  kind: string;
  riskScore: number;
  tier: string;
  reasons: string[];
  reviewVerdict: string;
  accounts: AbuseClusterAccount[];
}
export interface PendingClaim {
  id: string;
  eventTitle: string;
  displayName: string;
  rewardCoins: number;
  claimedAt: string;
}
export interface SuspensionAppeal {
  id: string;
  displayName: string;
  email: string;
  message: string;
  createdAt: string;
}
export async function adminAbuseClusters(): Promise<{
  clusters: AbuseCluster[];
  pendingClaims: PendingClaim[];
  appeals: SuspensionAppeal[];
}> {
  const data = asRecord(await authFetch<unknown>("/api/v1/admin/abuse/clusters"));
  return {
    clusters: pickRows(data, "clusters").map((row) => ({
      clusterKey: pickString(row, "cluster_key"),
      kind: pickString(row, "kind"),
      riskScore: pickNumber(row, "risk_score"),
      tier: pickString(row, "tier"),
      reasons: pickStringList(row, "reasons"),
      reviewVerdict: pickString(row, "review_verdict"),
      accounts: pickRows(row, "accounts").map((a) => ({
        id: pickString(a, "id"),
        displayName: pickString(a, "display_name"),
        email: pickString(a, "email"),
        suspended: pickBool(a, "suspended"),
        autoSuspended: pickBool(a, "auto_suspended"),
        earnedFrozen: pickBool(a, "earned_frozen"),
      })),
    })),
    pendingClaims: pickRows(data, "pending_claims").map((row) => ({
      id: pickString(row, "id"),
      eventTitle: pickString(row, "event_title"),
      displayName: pickString(row, "display_name"),
      rewardCoins: pickNumber(row, "reward_coins"),
      claimedAt: pickString(row, "claimed_at"),
    })),
    appeals: pickRows(data, "appeals").map((row) => ({
      id: pickString(row, "id"),
      displayName: pickString(row, "display_name"),
      email: pickString(row, "email"),
      message: pickString(row, "message"),
      createdAt: pickString(row, "created_at"),
    })),
  };
}
export async function adminReviewCluster(
  clusterKey: string,
  verdict: "shared_wifi" | "safe",
  note: string,
): Promise<void> {
  await authFetch<unknown>("/api/v1/admin/abuse/clusters/review", {
    method: "POST",
    body: JSON.stringify({ cluster_key: clusterKey, verdict, note }),
  });
}
export async function adminDecidePendingClaim(
  id: string,
  decision: "release" | "reject",
  reason: string,
): Promise<void> {
  await authFetch<unknown>(
    `/api/v1/admin/abuse/pending-claims/${encodeURIComponent(id)}/decide`,
    { method: "POST", body: JSON.stringify({ decision, reason }) },
  );
}
export async function adminDecideAppeal(
  id: string,
  decision: "accept" | "reject",
  reason: string,
): Promise<void> {
  await authFetch<unknown>(
    `/api/v1/admin/abuse/appeals/${encodeURIComponent(id)}/decide`,
    { method: "POST", body: JSON.stringify({ decision, reason }) },
  );
}
