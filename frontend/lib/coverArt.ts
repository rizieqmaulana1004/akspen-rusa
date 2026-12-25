// Cover-art classification for rendering.
//
// Generated placeholder covers were stored in cover_url as SVG data
// URIs by older dev seeds, in several variants over time: saturated
// pink/purple gradients with bokeh "bubble" circles and a giant
// initial, solid saturated grounds with circles, CSS-gradient styles,
// and the later flat typographic seed SVG. Detecting only the
// <linearGradient>/<radialGradient> tag missed the bubble/solid
// variants, so pink/purple placeholder art still showed in the
// catalog. Those rows live in the user's database, so re-seeding is
// the only way to rewrite them — the UI must not depend on that.
//
// Rule: any SVG data URI is a generated placeholder, never real
// cover art — except seedall's marked typographic covers, which
// are deliberate cover art and render as images.
// cover art. Real covers are uploaded raster files (/uploads/…),
// external http(s) art, or embedded raster data URIs (the seed
// novels' JPEG art in lib/covers.ts). SVG placeholders render as the
// flat typographic NovelCover instead (title + author + genre on an
// ice/graphite ground) on every surface that goes through
// usableCoverUrl / NovelCover.

const SVG_DATA_URI = /^data:image\/svg(?:\+xml)?(?:;[^,]*)?,/i;
// Legacy generated covers could also be stored as a /covers/*.svg
// path (the API mapping already special-cases that prefix). Real
// uploads live under /uploads/covers/<random>.jpg|png|webp and
// external art keeps its own URL — neither matches this.
const LEGACY_COVER_PATH = /(?:^|\/)covers\/[^/?#]+\.svg(?:[?#].*)?$/i;

/**
 * True when `url` is a generated placeholder cover: an SVG data URI
 * in any encoding (url-escaped, base64, charset meta, any case,
 * surrounding whitespace).
 */
export function isLegacyGradientCover(url: string | null | undefined): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  // seedall typographic covers carry a seedall-cover marker and ARE
  // the requested cover art: rejecting them left seed/backfilled
  // books coverless in the hero (black backdrop) and in Manajemen
  // Novel, even though cover_url was filled in the DB.
  if (trimmed.includes("seedall-cover")) return false;
  if (SVG_DATA_URI.test(trimmed)) return true;
  // Only the legacy /covers/ namespace, never /uploads/covers/ art.
  return (
    LEGACY_COVER_PATH.test(trimmed) && !trimmed.includes("/uploads/covers/")
  );
}

/** Alias with the broader meaning (all generated SVG placeholders). */
export const isGeneratedPlaceholderCover = isLegacyGradientCover;

/**
 * The cover URL that may actually render, or null when the stored
 * value is a generated SVG placeholder (render typographic instead).
 */
export function usableCoverUrl(
  url: string | null | undefined,
): string | null {
  if (!url || isLegacyGradientCover(url)) return null;
  return url;
}

/**
 * True for seedall's marked typographic cover: real cover art on
 * cards/detail, but its baked-in author/title/genre text must not
 * sit behind the hero slide's own title/meta (they collided in
 * Rizieq's 2026-12-19 screenshot). Hero uses the clean typographic
 * ground instead; raster/external art stays full-bleed.
 */
export function isTypographicCover(url: string | null | undefined): boolean {
  return !!url && url.includes("seedall-cover");
}

/** Cover art suitable as a full-bleed hero background, or null. */
export function heroCoverUrl(url: string | null | undefined): string | null {
  if (isTypographicCover(url)) return null;
  return usableCoverUrl(url);
}
