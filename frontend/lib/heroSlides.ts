// frontend/lib/heroSlides.ts — Promo slides for the homepage hero carousel.
//
// The hero is AKSPEN RUSA's promo space: featured novels, events, and platform
// promos rotate in one sliding banner. Novel slides are built from the
// live feed in HomeClient; promo slides are defined here so they are easy
// to add, reorder, or replace later (e.g. when an admin panel manages
// them, this config becomes the fallback/default set).
//
// To add a promo: append an entry below. Text is bilingual (id/en);
// keep the flat ice-blue/graphite design — no gradients, no stock imagery.

import { isGeneratedPlaceholderCover } from "./coverArt.ts";

export interface PromoSlide {
  kind: "promo";
  /** Stable id, also used as React key. */
  id: string;
  kicker: { id: string; en: string };
  title: { id: string; en: string };
  body: { id: string; en: string };
  ctaLabel: { id: string; en: string };
  ctaHref: string;
  secondaryLabel?: { id: string; en: string };
  secondaryHref?: string;
  /** Big flat glyph shown as decoration on the panel. */
  glyph: string;
  /** Admin slide kind: event / novel / banner / marketplace / custom. */
  slideKind?: string;
  /** Uploaded banner image (absolute URL), when the admin set one. */
  imageUrl?: string | null;
  /** Recommended novel joined by the API for kind='novel' slides. */
  novel?: {
    id?: string;
    slug: string;
    title: string;
    author: string;
    genre: string;
    synopsis: string;
    coverUrl: string | null;
    isAdult?: boolean;
  } | null;
}

export const PROMO_SLIDES: PromoSlide[] = [
  {
    kind: "promo",
    id: "event-lomba-menulis",
    kicker: { id: "Event", en: "Event" },
    title: {
      id: "Lomba Menulis AKSPEN RUSA",
      en: "The AKSPEN RUSA Writing Contest",
    },
    body: {
      id: "Kirim novel berserimu dan temukan pembacamu di komunitas.",
      en: "Submit your serial novel and find your readers in the community.",
    },
    ctaLabel: { id: "Ikut Lomba", en: "Enter the Contest" },
    ctaHref: "/register",
    secondaryLabel: { id: "Jelajahi Novel", en: "Explore Novels" },
    secondaryHref: "/jelajahi?sort=popular",
    glyph: "✎",
  },
];

/**
 * A slide may only enter the carousel when it can render filled:
 * novel slides need the joined novel (slug + title), banner slides
 * need a real uploaded image (a generated SVG placeholder cover
 * would paint a near-black void), and every other promo needs a
 * title and a destination. Incomplete admin/seed rows are skipped
 * instead of rendering an empty black frame (2026-12-19, after
 * seedall the hero showed a black box on phones).
 */
export function isUsableHeroPromoSlide(slide: PromoSlide): boolean {
  const hasTitle = Boolean(slide.title.id.trim() || slide.title.en.trim());
  if (slide.slideKind === "novel") {
    return Boolean(slide.novel?.slug.trim() && slide.novel?.title.trim());
  }
  if (slide.slideKind === "banner") {
    return Boolean(
      slide.imageUrl?.trim() &&
        !isGeneratedPlaceholderCover(slide.imageUrl) &&
        hasTitle,
    );
  }
  return hasTitle && Boolean(slide.ctaHref.trim());
}

export function usableHeroPromoSlides(slides: PromoSlide[]): PromoSlide[] {
  return slides.filter(isUsableHeroPromoSlide);
}
