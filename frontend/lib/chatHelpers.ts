// Pure chat helpers (error mapping, date separators, read
// receipts, inbox page merging) — unit-tested in
// chatHelpers.test.ts so ChatClient stays presentational.

/** Window event fired after a thread is read, so the header
 * unread badge refreshes immediately instead of on its poll. */
export const CHAT_READ_EVENT = "novelovia:chat-read";

export type ChatErrorKey =
  | "chat.errBlocked"
  | "chat.errClosed"
  | "chat.errRate"
  | "chat.errCreator"
  | "chat.errNotFound"
  | "chat.errUnavailable"
  | "chat.errInvalid"
  | "chat.errGeneric";

const BY_CODE: Record<string, ChatErrorKey> = {
  chat_blocked: "chat.errBlocked",
  chat_closed: "chat.errClosed",
  chat_rate_limited: "chat.errRate",
  rate_limited: "chat.errRate",
  chat_creator_required: "chat.errCreator",
  chat_not_found: "chat.errNotFound",
  chat_unavailable: "chat.errUnavailable",
  invalid_body: "chat.errInvalid",
};

/** Map any thrown chat failure to a friendly dictionary key.
 * Reads ApiError's `.code` (or raw `.data.error`) without
 * importing lib/api, so this module stays dependency-free. */
export function chatErrorKey(err: unknown): ChatErrorKey {
  if (err && typeof err === "object") {
    const e = err as {
      code?: unknown;
      status?: unknown;
      data?: { error?: unknown };
    };
    const code =
      typeof e.code === "string" && e.code
        ? e.code
        : typeof e.data?.error === "string"
          ? e.data.error
          : "";
    if (code && BY_CODE[code]) return BY_CODE[code];
    if (e.status === 429) return "chat.errRate";
    if (e.status === 404) return "chat.errNotFound";
  }
  return "chat.errGeneric";
}

/** Local calendar-day key (not UTC) so separators flip at the
 * reader's midnight, matching the bubble timestamps. */
export function localDayKey(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

export type DaySeparatorKind = "today" | "yesterday" | "date";

/** Which separator label a message day gets; null on bad input. */
export function daySeparatorKind(
  iso: string,
  now: Date = new Date(),
): DaySeparatorKind | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  if (localDayKey(d) === localDayKey(now)) return "today";
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (localDayKey(d) === localDayKey(yesterday)) return "yesterday";
  return "date";
}

/** True when `iso` starts a new local day vs the previous
 * message (or is the first message). */
export function startsNewDay(
  prevIso: string | null | undefined,
  iso: string,
): boolean {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  if (!prevIso) return true;
  const prev = new Date(prevIso);
  if (Number.isNaN(prev.getTime())) return true;
  return localDayKey(prev) !== localDayKey(d);
}

/** Read receipt: peer read at/after this message was sent. */
export function isReadByPeer(
  messageIso: string,
  peerLastReadAt: string | null | undefined,
): boolean {
  if (!peerLastReadAt) return false;
  const sent = new Date(messageIso).getTime();
  const read = new Date(peerLastReadAt).getTime();
  if (Number.isNaN(sent) || Number.isNaN(read)) return false;
  return read >= sent;
}

export function isValidReportReason(reason: string): boolean {
  return reason.trim().length >= 3;
}

/** IG-style username search: "@nama", " @nama ", "nama" all
 * query the bare username. */
export function normalizePeopleQuery(raw: string): string {
  return raw.trim().replace(/^@+/, "").trim();
}

export interface ScrollMetrics {
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
}

/** Near enough to the bottom that auto-scroll won't yank the
 * reader away from history they are reading. */
export function isNearBottom(m: ScrollMetrics, threshold = 120): boolean {
  return m.scrollHeight - m.scrollTop - m.clientHeight <= threshold;
}

/** Merge a refreshed first inbox page into the loaded list:
 * fresh page first (new order/previews/unread), previously
 * paginated extras kept after it, deduped by id. */
export function mergeInboxPage<T extends { id: string }>(
  existing: T[],
  page: T[],
): T[] {
  const inPage = new Set(page.map((c) => c.id));
  return [...page, ...existing.filter((c) => !inPage.has(c.id))];
}

/** Append the next inbox page, deduped by id. */
export function appendInboxPage<T extends { id: string }>(
  existing: T[],
  page: T[],
): T[] {
  const seen = new Set(existing.map((c) => c.id));
  return [...existing, ...page.filter((c) => !seen.has(c.id))];
}

/** Report status label key; unknown statuses stay honest via
 * the generic open label only for "open", else null (caller
 * shows the raw value rather than inventing a label). */
export function chatReportStatusKey(
  status: string,
): "chat.reportOpen" | "chat.reportActioned" | "chat.reportDismissed" | null {
  if (status === "open") return "chat.reportOpen";
  if (status === "actioned") return "chat.reportActioned";
  if (status === "dismissed") return "chat.reportDismissed";
  return null;
}
