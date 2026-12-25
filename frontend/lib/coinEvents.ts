// Coin-event list query/response contract for the Acara page
// (Maulana, 2026-12-16: events will grow — many categories and
// per-genre contests — so filtering, sorting, and paging happen
// server-side, never by fetching everything and slicing locally).
//
//   GET /api/v1/coins/events?q=&category=&genre=
//       &status=all|ongoing|upcoming|claimable|done|ended
//       &sort=recommended|ending|starting|newest|reward
//       &limit=12&offset=0
//   -> { events: [...], total, limit, offset,
//        facets: { categories: [{value, count}],
//                  genres: [{value, count}] } }
//
// Pure module (apiShape only) so node --test covers it directly;
// lib/coinsApi.ts owns the actual fetch.

import {
  asRecord,
  pickNumber,
  pickRows,
  pickString,
  type ApiRecord,
} from "./apiShape.ts";

export type CoinEventStatusFilter =
  | "all"
  | "ongoing"
  | "upcoming"
  | "claimable"
  | "done"
  | "ended";

export type CoinEventSort =
  | "recommended"
  | "ending"
  | "starting"
  | "newest"
  | "reward";

export interface CoinEventQuery {
  q?: string;
  category?: string;
  genre?: string;
  audience?: "reader" | "creator";
  status?: CoinEventStatusFilter;
  sort?: CoinEventSort;
  limit?: number;
  offset?: number;
}

export interface CoinEventFacet {
  value: string;
  count: number;
}

export interface CoinEventFacets {
  categories: CoinEventFacet[];
  genres: CoinEventFacet[];
}

export interface CoinEventsPage<T> {
  events: T[];
  total: number;
  limit: number;
  offset: number;
  facets: CoinEventFacets;
}

export const COIN_EVENTS_PAGE_SIZE = 12;

const STATUS_FILTERS: readonly string[] = [
  "all",
  "ongoing",
  "upcoming",
  "claimable",
  "done",
  "ended",
];
const SORTS: readonly string[] = [
  "recommended",
  "ending",
  "starting",
  "newest",
  "reward",
];

/**
 * Query string for GET /coins/events. Empty search/category/genre
 * are omitted; status/sort/limit/offset always ride along (with
 * the page defaults) so the server contract is explicit. Unknown
 * status/sort values fall back to the defaults instead of sending
 * the backend a value it must reject.
 */
export function buildCoinEventsQuery(params: CoinEventQuery = {}): string {
  const search = new URLSearchParams();
  const q = params.q?.trim();
  if (q) search.set("q", q);
  const category = params.category?.trim();
  if (category) search.set("category", category);
  const genre = params.genre?.trim();
  if (genre) search.set("genre", genre);
  if (params.audience) search.set("audience", params.audience);
  search.set(
    "status",
    params.status && STATUS_FILTERS.includes(params.status)
      ? params.status
      : "all",
  );
  search.set(
    "sort",
    params.sort && SORTS.includes(params.sort) ? params.sort : "recommended",
  );
  const limit =
    params.limit !== undefined && Number.isFinite(params.limit)
      ? Math.max(1, Math.floor(params.limit))
      : COIN_EVENTS_PAGE_SIZE;
  const offset =
    params.offset !== undefined && Number.isFinite(params.offset)
      ? Math.max(0, Math.floor(params.offset))
      : 0;
  search.set("limit", String(limit));
  search.set("offset", String(offset));
  return search.toString();
}

function parseFacets(rows: ApiRecord[]): CoinEventFacet[] {
  const seen = new Set<string>();
  const facets: CoinEventFacet[] = [];
  for (const row of rows) {
    const value = pickString(row, "value", "slug", "name").trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    facets.push({ value, count: Math.max(0, pickNumber(row, "count")) });
  }
  return facets;
}

/**
 * Tolerant page parser: rows map through the caller's event
 * mapper; total/limit/offset fall back to the request (and the
 * row count) when the envelope omits them, so an older backend
 * without facets/paging still renders its events honestly.
 */
export function parseCoinEventsPage<T>(
  data: unknown,
  params: CoinEventQuery,
  mapRow: (row: ApiRecord) => T,
): CoinEventsPage<T> {
  const envelope = asRecord(data);
  const events = pickRows(data, "events", "items").map(mapRow);
  const facets = asRecord(envelope.facets);
  const limit = pickNumber(envelope, "limit");
  const offset = pickNumber(envelope, "offset");
  const total = pickNumber(envelope, "total");
  return {
    events,
    // A reported total smaller than the rows in hand cannot be
    // right; never show "12 dari 3 acara".
    total: Math.max(total, events.length),
    limit: limit > 0 ? limit : (params.limit ?? COIN_EVENTS_PAGE_SIZE),
    offset:
      envelope.offset === undefined ? (params.offset ?? 0) : Math.max(0, offset),
    facets: {
      categories: parseFacets(pickRows(facets, "categories")),
      genres: parseFacets(pickRows(facets, "genres")),
    },
  };
}

export type CoinEventDisplayStatus =
  | "upcoming"
  | "ongoing"
  | "claimable"
  | "done"
  | "claimed";

/**
 * One honest status per card. Claimed wins over everything; an
 * event that has not started is "upcoming" even if the server
 * already flags progress; ended-and-unclaimed is "done".
 * Claimable trusts the server flag (target reached) but never
 * before starts_at or after ends_at.
 */
export function coinEventDisplayStatus(
  event: {
    claimed: boolean;
    claimable: boolean;
    startsAt: string;
    endsAt: string;
  },
  now: number = Date.now(),
): CoinEventDisplayStatus {
  if (event.claimed) return "claimed";
  const starts = event.startsAt ? new Date(event.startsAt).getTime() : NaN;
  if (Number.isFinite(starts) && starts > now) return "upcoming";
  const ends = event.endsAt ? new Date(event.endsAt).getTime() : NaN;
  if (Number.isFinite(ends) && ends < now) return "done";
  if (event.claimable) return "claimable";
  return "ongoing";
}

/** True when the toolbar differs from the default (all/recommended). */
export function hasActiveCoinEventFilters(params: {
  q?: string;
  category?: string;
  genre?: string;
  status?: CoinEventStatusFilter;
  sort?: CoinEventSort;
}): boolean {
  return Boolean(
    params.q?.trim() ||
      params.category ||
      params.genre ||
      (params.status && params.status !== "all") ||
      (params.sort && params.sort !== "recommended"),
  );
}
