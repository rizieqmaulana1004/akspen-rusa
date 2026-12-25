// Event list query/response contract for the Acara page:
// filtering, sorting, and paging happen server-side.
//
//   GET /api/v1/events?q=&category=&genre=
//       &status=all|ongoing|upcoming|done|ended
//       &sort=recommended|ending|starting|newest
//       &limit=12&offset=0
//   -> { events: [...], total, limit, offset,
//        facets: { categories: [{value, count}],
//                  genres: [{value, count}] } }
//
// Pure module (apiShape only); lib/eventsApi.ts owns the fetch.

import {
  asRecord,
  pickNumber,
  pickRows,
  pickString,
  type ApiRecord,
} from "./apiShape.ts";

export type EventStatusFilter =
  | "all"
  | "ongoing"
  | "upcoming"
  | "done"
  | "ended";

export type EventSort =
  | "recommended"
  | "ending"
  | "starting"
  | "newest";

export interface EventQuery {
  q?: string;
  category?: string;
  genre?: string;
  audience?: "reader" | "creator";
  status?: EventStatusFilter;
  sort?: EventSort;
  limit?: number;
  offset?: number;
}

export interface EventFacet {
  value: string;
  count: number;
}

export interface EventFacets {
  categories: EventFacet[];
  genres: EventFacet[];
}

export interface EventsPage<T> {
  events: T[];
  total: number;
  limit: number;
  offset: number;
  facets: EventFacets;
}

export const EVENTS_PAGE_SIZE = 12;

const STATUS_FILTERS: readonly string[] = [
  "all",
  "ongoing",
  "upcoming",
  "done",
  "ended",
];
const SORTS: readonly string[] = [
  "recommended",
  "ending",
  "starting",
  "newest",
];

/**
 * Query string for GET /events. Empty search/category/genre
 * are omitted; status/sort/limit/offset always ride along (with
 * the page defaults) so the server contract is explicit. Unknown
 * status/sort values fall back to the defaults instead of sending
 * the backend a value it must reject.
 */
export function buildEventsQuery(params: EventQuery = {}): string {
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
      : EVENTS_PAGE_SIZE;
  const offset =
    params.offset !== undefined && Number.isFinite(params.offset)
      ? Math.max(0, Math.floor(params.offset))
      : 0;
  search.set("limit", String(limit));
  search.set("offset", String(offset));
  return search.toString();
}

function parseFacets(rows: ApiRecord[]): EventFacet[] {
  const seen = new Set<string>();
  const facets: EventFacet[] = [];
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
export function parseEventsPage<T>(
  data: unknown,
  params: EventQuery,
  mapRow: (row: ApiRecord) => T,
): EventsPage<T> {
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
    limit: limit > 0 ? limit : (params.limit ?? EVENTS_PAGE_SIZE),
    offset:
      envelope.offset === undefined ? (params.offset ?? 0) : Math.max(0, offset),
    facets: {
      categories: parseFacets(pickRows(facets, "categories")),
      genres: parseFacets(pickRows(facets, "genres")),
    },
  };
}

export type EventDisplayStatus = "upcoming" | "ongoing" | "done";

/** One honest status per card from its period alone. */
export function eventDisplayStatus(
  event: { startsAt: string; endsAt: string },
  now: number = Date.now(),
): EventDisplayStatus {
  const starts = event.startsAt ? new Date(event.startsAt).getTime() : NaN;
  if (Number.isFinite(starts) && starts > now) return "upcoming";
  const ends = event.endsAt ? new Date(event.endsAt).getTime() : NaN;
  if (Number.isFinite(ends) && ends < now) return "done";
  return "ongoing";
}

/** True when the toolbar differs from the default (all/recommended). */
export function hasActiveEventFilters(params: {
  q?: string;
  category?: string;
  genre?: string;
  status?: EventStatusFilter;
  sort?: EventSort;
}): boolean {
  return Boolean(
    params.q?.trim() ||
      params.category ||
      params.genre ||
      (params.status && params.status !== "all") ||
      (params.sort && params.sort !== "recommended"),
  );
}
