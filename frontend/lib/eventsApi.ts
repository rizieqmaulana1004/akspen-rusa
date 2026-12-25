// frontend/lib/eventsApi.ts — Acara/event catalogue only.
// AKSPEN RUSA events carry no currency, reward, or claim flow:
// members browse, join, and follow contest rankings.
//
//   GET  /api/v1/events?q=&category=&genre=&status=&sort=&limit=&offset=
//   POST /api/v1/events/{id}/join
//   GET  /api/v1/events/{id}/contest
//   GET  /api/v1/admin/events/{id}/contest (staff preview)

import { authFetch } from "./api";
import {
  asRecord,
  pickBool,
  pickNumber,
  pickRows,
  pickString,
  type ApiRecord,
} from "./apiShape";
import {
  buildEventsQuery,
  parseEventsPage,
  type EventQuery,
  type EventsPage,
} from "./eventQuery";

export type {
  EventFacet,
  EventFacets,
  EventQuery,
  EventsPage,
  EventSort,
  EventStatusFilter,
} from "./eventQuery";

export interface AkspenEvent {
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
  participantsCount: number;
  joined: boolean;
  target: number;
  startsAt: string;
  endsAt: string;
  progress: number;
}

export function toAkspenEvent(row: ApiRecord): AkspenEvent {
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
    participantsCount: Math.max(0, pickNumber(row, "participants_count")),
    joined: pickBool(row, "joined"),
    target: pickNumber(row, "target"),
    startsAt: pickString(row, "starts_at"),
    endsAt: pickString(row, "ends_at"),
    progress: pickNumber(row, "progress"),
  };
}

/** One page of events, filtered/sorted/paged by the server. */
export async function fetchEvents(
  params: EventQuery = {},
): Promise<EventsPage<AkspenEvent>> {
  const data = await authFetch<unknown>(
    `/api/v1/events?${buildEventsQuery(params)}`,
  );
  return parseEventsPage(data, params, toAkspenEvent);
}

/** Join an admin event (idempotent server-side). */
export async function joinEvent(
  eventId: string,
): Promise<{ joined: boolean; participantsCount: number }> {
  const data = asRecord(
    await authFetch<unknown>(
      `/api/v1/events/${encodeURIComponent(eventId)}/join`,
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
  };
}

export async function fetchEventContest(
  eventId: string,
  admin = false,
): Promise<ContestEntry[]> {
  const base = admin ? "/api/v1/admin/events" : "/api/v1/events";
  const data = await authFetch<unknown>(
    `${base}/${encodeURIComponent(eventId)}/contest`,
  );
  return pickRows(data, "entries", "winners").map(toContestEntry);
}
