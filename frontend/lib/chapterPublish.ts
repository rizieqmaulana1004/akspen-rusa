// Publish word floor (Maulana, lowered 1,000 -> 700 on
// 2026-12-16): a published chapter needs at least 700 words —
// prolog/epilog included. That covers publishing/scheduling and
// every later edit of a live or scheduled chapter (direct edit,
// editor suggestion, find & replace, version restore, bulk,
// translator milestone): shrinking it under 700 is rejected.
// Drafts may be shorter. The backend enforces the floor
// (chapter_too_short, with word_count/min_words/missing_words);
// this module only drives the editor UI (counts, hints, and
// formatting those server counts into error messages).

export const MIN_CHAPTER_WORDS = 700;

/** Words still needed before publish/schedule unlocks (0 = ready). */
export function missingChapterWords(wordCount: number): number {
  return Math.max(0, MIN_CHAPTER_WORDS - wordCount);
}

export function chapterMeetsPublishFloor(wordCount: number): boolean {
  return missingChapterWords(wordCount) === 0;
}

/**
 * "(640/700, -60)" from a chapter_too_short error (ApiError-like
 * with a `data` payload, or the payload itself, e.g. an accept-all
 * skipped result). Null when the server sent no usable counts, so
 * callers fall back to the plain localized message.
 */
export function chapterTooShortDetail(err: unknown): string | null {
  const data =
    err !== null && typeof err === "object"
      ? ((err as { data?: unknown }).data ?? err)
      : null;
  if (data === null || typeof data !== "object") return null;
  const fields = data as Record<string, unknown>;
  const words =
    typeof fields.word_count === "number" ? fields.word_count : null;
  if (words === null) return null;
  const min =
    typeof fields.min_words === "number"
      ? fields.min_words
      : MIN_CHAPTER_WORDS;
  const missing =
    typeof fields.missing_words === "number"
      ? fields.missing_words
      : Math.max(0, min - words);
  return `(${words}/${min}, -${missing})`;
}

// ---------------------------------------------------------------------------
// Publish scheduling (Rizieq, 2026-12-18): clicking Publish opens a
// dialog — Publish Now or Schedule Publish — and scheduling lets the
// author pick date, month, year, hour, and minute. Times are always
// Asia/Jakarta (WIB, fixed UTC+7, no DST) regardless of device zone,
// so "19.30" means 19.30 WIB for every author. These helpers are
// pure so the dialog logic is testable; the backend still enforces
// everything (700-word floor, scheduled chapters hidden until due).
// ---------------------------------------------------------------------------

export interface ScheduleParts {
  year: number;
  /** 1-12 */
  month: number;
  /** 1-31 */
  day: number;
  /** 0-23, Asia/Jakarta */
  hour: number;
  /** 0-59 */
  minute: number;
}

const JAKARTA_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Calendar/clock parts of an instant as seen in Asia/Jakarta. */
export function jakartaParts(date: Date): ScheduleParts {
  const shifted = new Date(date.getTime() + JAKARTA_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  };
}

/** Days in a month (month 1-12), leap years included. */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * ISO instant for Jakarta wall-clock parts, or null when the parts
 * do not form a real date/time (e.g. 31 February, hour 24).
 */
export function schedulePartsToIso(parts: ScheduleParts): string | null {
  const { year, month, day, hour, minute } = parts;
  if (
    !Number.isInteger(year) || year < 2000 || year > 2100 ||
    month < 1 || month > 12 ||
    day < 1 || day > daysInMonth(year, month) ||
    hour < 0 || hour > 23 ||
    minute < 0 || minute > 59
  ) {
    return null;
  }
  return new Date(
    Date.UTC(year, month - 1, day, hour, minute) - JAKARTA_OFFSET_MS,
  ).toISOString();
}

/** A schedule is usable only strictly in the future. */
export function isFutureSchedule(parts: ScheduleParts, now: Date): boolean {
  const iso = schedulePartsToIso(parts);
  return iso !== null && new Date(iso).getTime() > now.getTime();
}

/**
 * Default picker value: the existing schedule when it is still in
 * the future (rescheduling), otherwise tomorrow 19.00 WIB — a sane
 * release time the author can adjust.
 */
export function defaultScheduleParts(
  initialScheduledAt: string | null | undefined,
  now: Date,
): ScheduleParts {
  if (initialScheduledAt) {
    const existing = new Date(initialScheduledAt);
    if (!Number.isNaN(existing.getTime()) && existing.getTime() > now.getTime()) {
      return jakartaParts(existing);
    }
  }
  const tomorrow = jakartaParts(new Date(now.getTime() + 24 * 60 * 60 * 1000));
  return { ...tomorrow, hour: 19, minute: 0 };
}

/** "Sabtu, 20 Des 2026, 19.30 WIB" / "Saturday, 20 Dec 2026, 19:30 WIB". */
export function formatScheduleSummary(
  parts: ScheduleParts,
  lang: "id" | "en",
): string | null {
  const iso = schedulePartsToIso(parts);
  if (!iso) return null;
  const date = new Date(iso);
  const locale = lang === "id" ? "id-ID" : "en-GB";
  const day = new Intl.DateTimeFormat(locale, {
    timeZone: "Asia/Jakarta",
    weekday: "long",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
  const pad = (n: number) => String(n).padStart(2, "0");
  const time =
    lang === "id"
      ? `${pad(parts.hour)}.${pad(parts.minute)}`
      : `${pad(parts.hour)}:${pad(parts.minute)}`;
  return `${day}, ${time} WIB`;
}
