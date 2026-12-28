"use client";

// Book-cover rendering: real cover art when cover_url exists, a calm
// typographic placeholder otherwise. The placeholder is set like a
// classic clothbound edition, centered inside a hairline frame:
// author in small caps at the head, the title large in the optical
// middle between two short rules, genre under it, and the AKSPEN RUSA
// imprint at the foot — on one of four flat
// ice/graphite grounds chosen deterministically from the title, so a
// shelf of user novels reads as varied books instead of identical
// template tiles. No giant initial, no rings/circles, no gradients.
// Title/author overlay typography sits on real art only, over a flat
// graphite band at the bottom. Generated SVG placeholder covers
// still stored in older databases (gradient, pink/purple bubble, or
// flat seed variants) are detected (lib/coverArt) and rendered as
// this typographic placeholder instead of the old art.

import { useState } from "react";
import { usableCoverUrl } from "@/lib/coverArt";
import { variantImageSrc, variantSrcSet } from "@/lib/optimizedImage";

interface NovelCoverProps {
  title: string;
  author?: string;
  /** Display label for the genre (already localized by the caller). */
  genre?: string;
  coverUrl: string | null;
  /**
   * Legacy per-genre tone class from the API/mock data. Intentionally
   * unused: the placeholder stays in the flat ice/graphite family for
   * every genre instead of picking up a saturated tone accent.
   */
  coverTone: string;
  className?: string;
  alt?: string;
  /** Hide the title/author overlay on real art (e.g. cards add their own). */
  bare?: boolean;
  /** Tiny thumbnail: placeholder shows a miniature title setting. */
  compact?: boolean;
  /**
   * Shelf-card setting: slightly smaller title scale; the centered
   * composition and fixed head/foot zones keep a row of cards aligned,
   * and the reader count sits in the foot row instead of overlaying.
   */
  card?: boolean;
  /** A badge overlays the top-left corner (rank/fanfic): indent genre. */
  reserveTopLeft?: boolean;
  /** A badge overlays the top-right corner (rating/18+): genre wraps
   *  before it instead of running underneath. */
  reserveTopRight?: boolean;
  /** Formatted reader count, shown as a pill beside the author (card). */
  readsLabel?: string;
  /** Hero backdrop: typographic ground/frame only, no cover text —
   *  the hero slide sets its own title over it. */
  backdrop?: boolean;
  /**
   * Real-art fit inside the frame. Default "cover" fills the frame
   * (cards/hero). "contain" shows the whole cover uncropped —
   * novel detail header (Rizieq, 2026-12-20: pembaca harus bisa
   * lihat cover full, fill pasti kepotong).
   */
  fit?: "cover" | "contain";
}

interface CoverVariant {
  ground: string;
  title: string;
  meta: string;
  rule: string;
  hinge: string;
  frame: string;
}

// Four flat grounds, all inside the ice/graphite/white family. Dark
// mode keeps the same identity per book (a graphite cover stays
// graphite, an ice cover stays ice) instead of collapsing every
// placeholder to one surface.
const VARIANTS: CoverVariant[] = [
  {
    // Ice-soft ground, ink type (the quiet default).
    ground: "bg-ice-soft dark:bg-graphite-raised",
    title: "text-ink dark:text-white",
    meta: "text-ice-deep dark:text-ice-bright/90",
    rule: "bg-ice-deep/60 dark:bg-ice-bright/70",
    hinge: "bg-ice-deep/20 dark:bg-ice-bright/20",
    frame: "border-ice-deep/25 dark:border-ice-bright/25",
  },
  {
    // Graphite ground, white type — like a clothbound edition.
    ground: "bg-graphite-raised dark:bg-graphite-surface",
    title: "text-white",
    meta: "text-ice-bright/90",
    rule: "bg-ice/80",
    hinge: "bg-white/20",
    frame: "border-white/25",
  },
  {
    // White ground, deep-ice type, hairline frame feel.
    ground: "bg-white ring-1 ring-inset ring-ice-deep/20 dark:bg-graphite-raised dark:ring-white/15",
    title: "text-ice-deep dark:text-white",
    meta: "text-ink/55 dark:text-ice-bright/90",
    rule: "bg-ice-deep/50 dark:bg-ice-bright/70",
    hinge: "bg-ice-deep/15 dark:bg-ice-bright/20",
    frame: "border-ice-deep/20 dark:border-white/20",
  },
  {
    // Deep ice ground, white type.
    ground: "bg-ice-calm dark:bg-ice-calmHover",
    title: "text-white",
    meta: "text-ice-bright",
    rule: "bg-white/70",
    hinge: "bg-white/25",
    frame: "border-white/35",
  },
];

function variantFor(title: string): CoverVariant {
  // Small stable hash (djb2-ish) so the same book always gets the
  // same ground, on every page and every render.
  let hash = 5381;
  for (let i = 0; i < title.length; i += 1) {
    hash = ((hash << 5) + hash + title.charCodeAt(i)) >>> 0;
  }
  return VARIANTS[hash % VARIANTS.length];
}

// Longer titles step down so the centered block keeps its balance
// instead of shrinking into a corner of empty ground.
function titleSizeClass(title: string, card: boolean): string {
  const len = title.trim().length;
  // A single long word ("ROMANSA"-style genre/title on a narrow
  // card) must step down too, not just long titles: length alone
  // let short titles with one wide word clip at the frame.
  const longest = title
    .trim()
    .split(/\s+/)
    .reduce((m, w) => Math.max(m, w.length), 0);
  // Sizes are container-relative (cqw; .aks-cover is the query
  // container): fixed px steps overflowed the 104px hero cover
  // on phones — author + 4 title lines + genre exceeded the
  // 139px frame and clipped (HP re-audit). The clamp ceilings
  // preserve the old px sizes at shelf/detail widths.
  if (longest >= 13) return "text-[length:clamp(11px,9.5cqw,17px)]";
  if (longest >= 11) return "text-[length:clamp(12px,11cqw,19px)]";
  if (card) {
    if (len <= 14) return "text-[length:clamp(14px,16.5cqw,28px)]";
    if (len <= 28) return "text-[length:clamp(13px,14cqw,24px)]";
    if (len <= 45) return "text-[length:clamp(12px,12cqw,21px)]";
    if (len <= 65) return "text-[length:clamp(11px,10.5cqw,18px)]";
    // 15-word titles (the max) at 16px needed 5+ lines in a
    // ~150px card and clipped against genre/foot (re-audit
    // 2026-12-16); step down so 4 clamped lines fit the frame.
    return "text-[length:clamp(10px,8.5cqw,15px)]";
  }
  if (len <= 14) return "text-[length:clamp(15px,17cqw,31px)]";
  if (len <= 28) return "text-[length:clamp(14px,14.5cqw,26px)]";
  if (len <= 45) return "text-[length:clamp(13px,12.5cqw,23px)]";
  if (len <= 65) return "text-[length:clamp(12px,11cqw,20px)]";
  return "text-[length:clamp(10px,9cqw,16px)]";
}

// Miniature (ranking/search/studio rows, 40-60px wide): the title is
// the ONLY text — author/genre at 6px were unreadable noise, and the
// row beside the cover already carries them. Size steps down by the
// longest word so a word like "Oliver" fits whole on one line instead
// of breaking mid-word ("Olive r") under overflow-wrap:anywhere.
function compactTitleSizeClass(title: string): string {
  const words = title.trim().split(/\s+/).filter(Boolean);
  const longest = words.reduce((m, w) => Math.max(m, w.length), 0);
  if (longest <= 5 && title.trim().length <= 22) return "text-[length:clamp(8px,19cqw,11px)]";
  if (longest <= 7) return "text-[length:clamp(7.5px,17cqw,10px)]";
  if (longest <= 9) return "text-[length:clamp(7px,15cqw,9px)]";
  return "text-[length:clamp(6.5px,13cqw,8px)]";
}

function EyeIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-3 w-3 shrink-0"
    >
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export function NovelCover({
  title,
  author,
  genre,
  coverUrl,
  className = "aspect-[3/4] w-full",
  alt,
  bare = false,
  compact = false,
  card = false,
  reserveTopLeft = false,
  reserveTopRight = false,
  readsLabel,
  backdrop = false,
  fit = "cover",
}: NovelCoverProps) {
  // Hero backdrop always uses the ice ground: the graphite variant
  // under the hero scrim rendered as an empty black box (seed
  // novels have generated SVG covers, so they take this path).
  const variant = backdrop ? VARIANTS[0] : variantFor(title);
  // A cover URL that 404s (deleted upload, dead host) falls back to
  // the typographic placeholder instead of a broken-image void.
  const [failedArt, setFailedArt] = useState<string | null>(null);
  const [failedVariant, setFailedVariant] = useState<string | null>(null);
  const rawArt = usableCoverUrl(coverUrl);
  const artUrl = rawArt && rawArt !== failedArt ? rawArt : null;
  // Cover unggahan sendiri (lokal /uploads lama atau R2 media)
  // diminta sebagai varian WebP seukuran tampilannya: kartu
  // 400w, detail/retina 800w, utama 1200w. Varian gagal ->
  // berkas asli, asli gagal -> placeholder tipografi.
  const variantSrc =
    artUrl && artUrl !== failedVariant
      ? variantImageSrc(artUrl, 800)
      : null;
  const displaySrcSet = variantSrc
    ? variantSrcSet(artUrl as string, [400, 800], 1200)
    : undefined;

  return (
    <span
      className={`aks-cover group/cover relative block overflow-hidden ${
        backdrop
          ? ""
          : "rounded-r-md rounded-l-[3px] shadow-cover ring-1 ring-black/10 transition-shadow duration-300 group-hover:shadow-lift dark:ring-white/10"
      } ${className}`}
    >
      {artUrl ? (
        // Plain <img>: cover_url host is unknown ahead of time, so next/image
        // remotePatterns cannot be configured yet.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={variantSrc ?? artUrl}
          srcSet={displaySrcSet}
          sizes="(max-width: 640px) 45vw, 320px"
          alt={alt ?? title}
          className={`absolute inset-0 h-full w-full transition duration-500 ease-out group-hover/cover:scale-[1.04] ${
            fit === "contain" ? "object-contain" : "object-cover"
          }`}
          loading="lazy"
          onError={() => {
            if (variantSrc) setFailedVariant(artUrl);
            else setFailedArt(artUrl);
          }}
        />
      ) : (
        <span
          role="img"
          aria-label={alt ?? title}
          className={`absolute inset-0 block ${variant.ground}`}
        >
          {/* Hinge line next to the spine: the one structural detail. */}
          <span
            aria-hidden="true"
            className={`absolute inset-y-0 left-[11%] w-px ${variant.hinge}`}
          />
          {/* Hairline frame inside the spine, like a clothbound
              edition's stamped border. */}
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute bottom-[4.5%] left-[10%] right-[5%] top-[4.5%] border ${variant.frame}`}
          />
          {backdrop ? null : compact ? (
            // Miniature of the same centered setting, title only
            // (see compactTitleSizeClass): whole words, no
            // overflow-wrap:anywhere, wider text column.
            <span className="absolute inset-0 flex flex-col items-center justify-center px-[13%] py-[8%] text-center">
              <span
                aria-hidden="true"
                className={`mb-1 block h-px w-4 ${variant.rule}`}
              />
              <span
                className={`line-clamp-4 break-words font-reader font-bold leading-[1.15] [hyphens:none] ${compactTitleSizeClass(title)} ${variant.title}`}
              >
                {title}
              </span>
              <span
                aria-hidden="true"
                className={`mt-1 block h-px w-4 ${variant.rule}`}
              />
            </span>
          ) : (
            <span className="absolute inset-0 flex flex-col items-center px-[11%] py-[6%] text-center">
              {/* Head: author in small caps. Badge reservations pad
                  this line so rank/rating pills never sit on it.
                  Height is em-relative (2 lines at the author size),
                  not a fixed 1.9rem: on a 104px hero cover the fixed
                  zones + fixed rule margins summed past the frame
                  and the title clipped mid-line (audit 2026-12-16). */}
              <span
                className={`aks-cover-author line-clamp-2 min-h-[2.6em] w-full break-words text-[length:clamp(8px,6.5cqw,11px)] font-semibold uppercase leading-snug tracking-[0.04em] ${
                  reserveTopLeft ? "pl-10" : ""
                } ${reserveTopRight ? "pr-14" : ""} ${variant.meta}`}
              >
                {author ?? ""}
              </span>
              {/* Optical middle: rule, title, rule, genre. The block
                  centers in the remaining height on every card, so a
                  one-word title and a three-line title both sit in
                  the middle of the cover instead of sinking. */}
              <span className="flex min-h-0 w-full flex-1 flex-col items-center justify-center overflow-hidden py-[2%]">
                <span aria-hidden="true" className="mb-[clamp(4px,3.5cqw,12px)] flex items-center gap-2">
                  <span className={`block h-px w-7 ${variant.rule}`} />
                  <span className={`block h-[5px] w-[5px] rotate-45 ${variant.rule}`} />
                  <span className={`block h-px w-7 ${variant.rule}`} />
                </span>
                <span
                  className={`line-clamp-4 break-words font-reader font-bold leading-[1.18] [hyphens:none] ${titleSizeClass(title, card)} ${variant.title}`}
                >
                  {title}
                </span>
                <span aria-hidden="true" className="mt-[clamp(4px,3.5cqw,12px)] flex items-center gap-2">
                  <span className={`block h-px w-7 ${variant.rule}`} />
                  <span className={`block h-[5px] w-[5px] rotate-45 ${variant.rule}`} />
                  <span className={`block h-px w-7 ${variant.rule}`} />
                </span>
                {genre && (
                  <span
                    className={`aks-cover-genre mt-[clamp(4px,3.5cqw,12px)] line-clamp-1 w-full break-words text-[length:clamp(8px,6.5cqw,11px)] font-semibold uppercase leading-snug tracking-[0.04em] min-[480px]:line-clamp-2 ${variant.meta}`}
                  >
                    {genre}
                  </span>
                )}
              </span>
              {/* Foot: imprint left, reader count right. */}
              <span className={`aks-cover-foot flex min-h-[1.25rem] w-full items-center justify-between gap-2`}>
                <span
                  aria-hidden="true"
                  className={`aks-cover-imprint shrink-0 text-[length:clamp(7px,5.5cqw,9px)] font-semibold uppercase tracking-[0.1em] ${variant.meta}`}
                >
                  AKSPEN RUSA
                </span>
                {readsLabel && (
                  <span className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded bg-white/90 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-ink/70 ring-1 ring-ink/10 dark:bg-graphite dark:text-white/75 dark:ring-white/15">
                    <EyeIcon />
                    {readsLabel}
                  </span>
                )}
              </span>
            </span>
          )}
        </span>
      )}

      {/* Thin flat spine strip */}
      {!backdrop && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-[5%] border-r border-white/10 bg-black/15"
        />
      )}

      {/* Real art only: placeholder already carries its own typography,
          so no dark band is stacked on top of it. */}
      {artUrl && !bare && !backdrop && (
        <span className="absolute inset-x-0 bottom-0 block bg-graphite/70 py-3 pl-[12%] pr-3 text-left">
          <span className="line-clamp-2 break-words font-reader text-[length:clamp(12px,10cqw,16px)] font-bold leading-snug text-white">
            {title}
          </span>{" "}
          {author && (
            <span className="mt-1 line-clamp-1 break-words text-[length:clamp(8px,6.5cqw,10px)] font-semibold uppercase leading-snug tracking-[0.04em] text-ice-bright">
              {author}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
