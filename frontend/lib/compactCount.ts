// Compact count for tight surfaces (phone top-bar coin pill):
// 1136 -> "1 rb" (id) / "1K" (en), so a large balance can
// never push the profile icon off a phone screen. Small counts
// stay exact. Full numbers remain in aria-label/title and on
// wider screens via formatCount in lib/i18n.
//
// Compact values always round DOWN to a whole unit, never with a
// decimal: 134999 -> "134 rb", not "134,9 rb" and not "135 rb".

import type { UiLanguage } from "./dictionaries";

/**
 * Truncate a value to the whole compact unit Intl would pick for it
 * (rb/jt/M/...), so formatting it with maximumFractionDigits: 0 can
 * never round it up. Values under 1000 truncate to a whole number.
 * Negative values truncate toward zero (magnitude rounds down).
 */
export function floorCompactValue(n: number, compactFrom = 1000): number {
  const safe = Number.isFinite(n) ? n : 0;
  const abs = Math.abs(safe);
  if (abs < compactFrom) return Math.trunc(safe);
  const unit = 1000 ** Math.min(5, Math.floor(Math.log10(abs) / 3));
  return Math.sign(safe) * Math.floor(abs / unit) * unit;
}

export function formatCompactCount(n: number, lang: UiLanguage): string {
  const safe = Number.isFinite(n) ? n : 0;
  return new Intl.NumberFormat(lang === "id" ? "id-ID" : "en-US", {
    notation: Math.abs(safe) >= 1000 ? "compact" : "standard",
    maximumFractionDigits: 0,
  }).format(floorCompactValue(safe));
}
