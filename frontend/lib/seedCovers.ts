// Client-safe seed-cover addressing.
//
// The seed cover ART (7 base64 JPEGs, ~890 kB) lives in
// lib/covers.ts and is imported ONLY by the server route handler
// app/seed-covers/[slug]/route.ts. It used to be imported by
// lib/api.ts + lib/mock.ts, which put the whole 890 kB into every
// route's First Load JS (editor 972 kB) — the editor paid for
// catalog art it never shows. Client code now references the art
// by URL; the browser fetches/caches each cover as an image, in
// parallel with (not ahead of) the page JS.

export const SEED_COVER_SLUGS: ReadonlySet<string> = new Set([
  "senja-di-pelabuhan-sunda",
  "surat-untuk-nirmala",
  "arsitek-hujan",
  "menara-kertas",
  "gema-lembah-anai",
  "peron-terakhir-pukul-enam",
  "tinta-di-tengah-malam",
]);

/**
 * URL of the embedded seed art for `slug`, or null when the novel
 * is not a seed novel (render its real cover_url / placeholder).
 */
export function seedCoverUrl(slug: string | null | undefined): string | null {
  if (!slug || !SEED_COVER_SLUGS.has(slug)) return null;
  return `/seed-covers/${slug}`;
}
