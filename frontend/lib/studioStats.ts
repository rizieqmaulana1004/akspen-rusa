// frontend/lib/studioStats.ts — pure writing-stats helpers for Studio.
// No I/O, no React: streaks, daily-target ring math, word formatting.
// Dates are local calendar days as "YYYY-MM-DD" strings throughout, so
// streak math never drifts across timezones.

export interface DayWords {
  /** Local calendar day, "YYYY-MM-DD". */
  date: string;
  words: number;
}

/** Words = whitespace-separated tokens containing a letter or digit. */
export function countWords(text: string): number {
  if (!text) return 0;
  let count = 0;
  for (const token of text.split(/\s+/)) {
    if (/[\p{L}\p{N}]/u.test(token)) count += 1;
  }
  return count;
}

/** Full grouped count: 12.345 (id) / 12,345 (en). Negatives clamp to 0. */
export function formatWordCount(words: number, lang: "id" | "en" = "id"): string {
  const n = Math.max(0, Math.round(words || 0));
  return n.toLocaleString(lang === "en" ? "en-US" : "id-ID");
}

/**
 * Compact count for cards/rings: 950, 1 rb / 1k, 3 jt / 3M.
 * Always rounds DOWN to a whole unit, never a decimal:
 * 134999 -> "134 rb", not "134,9 rb" and not "135 rb".
 */
export function formatWordsCompact(words: number, lang: "id" | "en" = "id"): string {
  const n = Math.max(0, words || 0);
  if (n < 1000) return String(Math.floor(n));
  if (n < 1_000_000) return `${Math.floor(n / 1000)}${lang === "id" ? " rb" : "k"}`;
  return `${Math.floor(n / 1_000_000)}${lang === "id" ? " jt" : "M"}`;
}

/** Percent of a word target reached, clamped 0-100. No target = 0. */
export function targetPercent(words: number, target: number): number {
  if (!target || target <= 0) return 0;
  const pct = ((words || 0) / target) * 100;
  return Math.min(100, Math.max(0, pct));
}

export interface TargetRing {
  /** 0-100, clamped. */
  percent: number;
  /** SVG circle circumference for the given radius. */
  circumference: number;
  /** stroke-dashoffset that draws `percent` of the ring. */
  dashOffset: number;
  reached: boolean;
  /** Words still needed (0 once reached / when no target). */
  remaining: number;
}

/** Geometry + progress for an SVG daily-target ring. */
export function targetRing(words: number, target: number, radius: number): TargetRing {
  const percent = targetPercent(words, target);
  const circumference = 2 * Math.PI * Math.max(0, radius);
  return {
    percent,
    circumference,
    dashOffset: circumference * (1 - percent / 100),
    reached: target > 0 && words >= target,
    remaining: target > 0 ? Math.max(0, target - Math.max(0, words || 0)) : 0,
  };
}

/** Local "YYYY-MM-DD" for a Date (defaults to now). */
export function dayKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const DAY_MS = 86_400_000;

/** Parse "YYYY-MM-DD" to a UTC epoch day number; null when invalid. */
function epochDay(key: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  // Reject overflow dates like 2026-02-31 rolling into March.
  const back = new Date(ms);
  if (
    back.getUTCFullYear() !== Number(m[1]) ||
    back.getUTCMonth() !== Number(m[2]) - 1 ||
    back.getUTCDate() !== Number(m[3])
  ) {
    return null;
  }
  return ms / DAY_MS;
}

function keyOfEpochDay(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** Merge duplicate days (sum words), drop invalid dates/negative words. */
export function normalizeDailyWords(days: DayWords[]): DayWords[] {
  const byDay = new Map<string, number>();
  for (const d of days ?? []) {
    if (!d || epochDay(d.date) === null) continue;
    const words = Math.max(0, Math.round(d.words || 0));
    byDay.set(d.date, (byDay.get(d.date) ?? 0) + words);
  }
  return [...byDay.entries()]
    .map(([date, words]) => ({ date, words }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export interface Streak {
  /** Consecutive writing days ending today (or yesterday if today is
   *  still unwritten — the streak is alive until the day ends). */
  current: number;
  longest: number;
  wroteToday: boolean;
  /** Most recent writing day, or null when never written. */
  lastActiveDate: string | null;
  totalActiveDays: number;
}

/**
 * Writing streak from per-day word counts. A day counts when
 * words >= minWords (default 1). `today` is a "YYYY-MM-DD" key
 * (defaults to the local today) — pass it explicitly in tests/SSR.
 */
export function computeStreak(
  days: DayWords[],
  today: string = dayKey(),
  minWords = 1,
): Streak {
  const active = normalizeDailyWords(days)
    .filter((d) => d.words >= Math.max(1, minWords))
    .map((d) => epochDay(d.date) as number)
    .sort((a, b) => a - b);
  if (active.length === 0) {
    return { current: 0, longest: 0, wroteToday: false, lastActiveDate: null, totalActiveDays: 0 };
  }
  let longest = 1;
  let run = 1;
  for (let i = 1; i < active.length; i += 1) {
    run = active[i] === active[i - 1] + 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  const todayDay = epochDay(today);
  const last = active[active.length - 1];
  const wroteToday = todayDay !== null && last === todayDay;
  let current = 0;
  if (todayDay !== null && (last === todayDay || last === todayDay - 1)) {
    current = 1;
    for (let i = active.length - 1; i > 0; i -= 1) {
      if (active[i - 1] === active[i] - 1) current += 1;
      else break;
    }
  }
  return {
    current,
    longest,
    wroteToday,
    lastActiveDate: keyOfEpochDay(last),
    totalActiveDays: active.length,
  };
}

/** Zero-filled series for the last `count` days ending at `today` (chart). */
export function dailySeries(
  days: DayWords[],
  count = 7,
  today: string = dayKey(),
): DayWords[] {
  const end = epochDay(today);
  if (end === null || count <= 0) return [];
  const byDay = new Map(normalizeDailyWords(days).map((d) => [d.date, d.words]));
  const out: DayWords[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const date = keyOfEpochDay(end - i);
    out.push({ date, words: byDay.get(date) ?? 0 });
  }
  return out;
}

/** Mean words/day over the last `windowDays` days (zero days included). */
export function averageWordsPerDay(
  days: DayWords[],
  windowDays = 7,
  today: string = dayKey(),
): number {
  if (windowDays <= 0) return 0;
  const series = dailySeries(days, windowDays, today);
  if (series.length === 0) return 0;
  return series.reduce((sum, d) => sum + d.words, 0) / windowDays;
}

/** Estimated reading time in whole minutes (min 1 for non-empty text). */
export function readingTimeMinutes(words: number, wordsPerMinute = 200): number {
  if (!words || words <= 0) return 0;
  return Math.max(1, Math.round(words / Math.max(1, wordsPerMinute)));
}
