// Standalone (no API client imports) so the chart math is unit
// testable under node --test; lib/studio.ts re-exports these types.
export type EarningsCategory =
  | "writer"
  | "editor"
  | "translator"
  | "illustrator"
  | "voice_over"
  | "gift"
  | "original_author"
  | "other";

export const EARNINGS_CATEGORIES: EarningsCategory[] = [
  "writer",
  "editor",
  "translator",
  "illustrator",
  "voice_over",
  "gift",
  "original_author",
  "other",
];

export interface EarningsSeriesPoint {
  date: string;
  coins: number;
  byCategory: Record<EarningsCategory, number>;
}

export interface EarningsSeries {
  range: 7 | 14 | 30 | 90 | 365 | "all";
  granularity: "day" | "week" | "month";
  timezone: string;
  total: number;
  today: number;
  todayByCategory: Record<EarningsCategory, number>;
  categoryTotals: Record<EarningsCategory, number>;
  points: EarningsSeriesPoint[];
}

/** Chart category filter: "total" is the default view — every
 *  category stacked. Picking a category isolates that source. */
export type EarningsCategoryFilter = EarningsCategory | "total";

export const EARNINGS_CATEGORY_COLORS: Record<EarningsCategory, string> = {
  writer: "#0284c7",
  editor: "#0d9488",
  translator: "#7c3aed",
  illustrator: "#d97706",
  voice_over: "#e11d48",
  gift: "#16a34a",
  original_author: "#475569",
  other: "#94a3b8",
};

export function earningsPointValue(
  point: EarningsSeriesPoint,
  filter: EarningsCategoryFilter,
): number {
  return filter === "total" ? point.coins : point.byCategory[filter];
}

export function earningsRangeTotal(
  series: EarningsSeries,
  filter: EarningsCategoryFilter,
): number {
  return filter === "total" ? series.total : series.categoryTotals[filter];
}

export function earningsTodayValue(
  series: EarningsSeries,
  filter: EarningsCategoryFilter,
): number {
  return filter === "total" ? series.today : series.todayByCategory[filter];
}

/** Stacked segments for one bar, largest category order fixed by
 *  EARNINGS_CATEGORIES; a category filter yields one segment. */
export function earningsSegments(
  point: EarningsSeriesPoint,
  filter: EarningsCategoryFilter,
): { category: EarningsCategory; coins: number }[] {
  const cats =
    filter === "total" ? EARNINGS_CATEGORIES : [filter];
  return cats
    .map((category) => ({ category, coins: point.byCategory[category] }))
    .filter((seg) => seg.coins !== 0);
}

/** Signed label for a coin delta: "+5", "-5", "0" — never "+-5"
 * (clawback days) and never "+0". `format` renders the absolute
 * value (locale grouping); the sign is owned here. */
export function formatSignedCoins(
  value: number,
  format: (abs: number) => string,
): string {
  if (value > 0) return `+${format(value)}`;
  if (value < 0) return `-${format(-value)}`;
  return format(0);
}

export interface BarGeometry {
  /** Zero line, % of chart height from the bottom. */
  baselinePct: number;
  /** Per value: bar height % and whether it hangs below zero. */
  bars: { heightPct: number; negative: boolean }[];
}

/** Diverging bar geometry: positive bars rise from the zero
 * line, negative (clawback) bars hang below it, scaled by the
 * full min..max range so a negative day is visibly negative —
 * never a small positive-looking stub. All-positive series keep
 * the baseline at the bottom (unchanged look); a minimum stub
 * keeps tiny non-zero days visible. */
export function barGeometry(values: readonly number[]): BarGeometry {
  const max = Math.max(0, ...values);
  const min = Math.min(0, ...values);
  const range = max - min || 1;
  return {
    baselinePct: min === 0 ? 0 : (-min / range) * 100,
    bars: values.map((value) => ({
      heightPct:
        value === 0 ? 0 : Math.max(3, (Math.abs(value) / range) * 100),
      negative: value < 0,
    })),
  };
}
