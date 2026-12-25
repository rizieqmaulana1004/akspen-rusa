// Share card (Kartu Bagikan): the author-customizable card shown
// when a novel is shared — preview dialog, Studio editor, and the
// dynamic Open Graph image all read the same shape + palette here,
// so what the author previews is what WhatsApp/X/Facebook render.
//
// Backend contract: novel payloads carry
//   share_card: { headline, quote, theme, layout }
// and PATCH /author/novels/{slug}/share-card accepts a partial
// body. Older backends omit the field entirely — normalizeShareCard
// degrades to the default card instead of breaking the page.
//
// Flat colors only (no gradients), inside the AKSPEN RUSA family:
// ice / graphite are the brand grounds, paper + rose are quiet
// author-chosen alternatives for romance/paperback moods.

import { DEFAULT_LOCALE, withLocale, type Locale } from "./locale.ts";

export type ShareCardTheme = "ice" | "graphite" | "paper" | "rose";
export type ShareCardLayout = "classic" | "bold" | "minimal";

export interface ShareCard {
  /** Author's hook line, max 80 chars; "" = fall back to synopsis. */
  headline: string;
  /** Memorable quote from the story, max 200 chars; "" = none. */
  quote: string;
  theme: ShareCardTheme;
  layout: ShareCardLayout;
}

/** Partial PATCH body for updateShareCard (lib/api.ts). */
export type ShareCardInput = Partial<ShareCard>;

export const MAX_SHARE_HEADLINE = 80;
export const MAX_SHARE_QUOTE = 200;

export const SHARE_CARD_THEMES: ShareCardTheme[] = [
  "ice",
  "graphite",
  "paper",
  "rose",
];

export const SHARE_CARD_LAYOUTS: ShareCardLayout[] = [
  "classic",
  "bold",
  "minimal",
];

export const DEFAULT_SHARE_CARD: ShareCard = {
  headline: "",
  quote: "",
  theme: "ice",
  layout: "classic",
};

function cleanText(raw: unknown, max: number): string {
  if (typeof raw !== "string") return "";
  return raw.trim().slice(0, max);
}

/**
 * Toleran normalisasi share_card dari API: field hilang (backend
 * lama), null, tipe salah, atau enum tak dikenal semuanya jatuh ke
 * default — kartu bagikan tidak boleh membuat halaman detail gagal
 * render hanya karena payload lama/aneh.
 */
export function normalizeShareCard(raw: unknown): ShareCard {
  let value: unknown = raw;
  // Tolerate a wrapped payload ({ share_card: {...} }) too.
  if (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    "share_card" in value
  ) {
    value = (value as { share_card: unknown }).share_card;
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return { ...DEFAULT_SHARE_CARD };
  }
  const obj = value as Record<string, unknown>;
  const theme = SHARE_CARD_THEMES.includes(obj.theme as ShareCardTheme)
    ? (obj.theme as ShareCardTheme)
    : DEFAULT_SHARE_CARD.theme;
  const layout = SHARE_CARD_LAYOUTS.includes(obj.layout as ShareCardLayout)
    ? (obj.layout as ShareCardLayout)
    : DEFAULT_SHARE_CARD.layout;
  return {
    headline: cleanText(obj.headline, MAX_SHARE_HEADLINE),
    quote: cleanText(obj.quote, MAX_SHARE_QUOTE),
    theme,
    layout,
  };
}

/** True when the author actually customized anything. */
export function isCustomShareCard(card: ShareCard): boolean {
  return (
    card.headline.trim() !== "" ||
    card.quote.trim() !== "" ||
    card.theme !== DEFAULT_SHARE_CARD.theme ||
    card.layout !== DEFAULT_SHARE_CARD.layout
  );
}

// ---------------------------------------------------------------------------
// Flat theme palette — one source for the React preview and the OG
// image (Satori cannot read Tailwind classes, so hex lives here).
// ---------------------------------------------------------------------------

export interface ShareCardPalette {
  /** Card ground. */
  bg: string;
  /** Raised surface (cover placeholder / quote block). */
  surface: string;
  text: string;
  muted: string;
  accent: string;
  /** Text on an accent-filled element. */
  onAccent: string;
  border: string;
  /** Logo right-page color on this ground (left page stays ice). */
  logoInk: string;
}

export const SHARE_CARD_PALETTES: Record<ShareCardTheme, ShareCardPalette> = {
  ice: {
    bg: "#E0F2FE",
    surface: "#FFFFFF",
    text: "#21262B",
    muted: "#4E6373",
    accent: "#0369A1",
    onAccent: "#FFFFFF",
    border: "#A9D6F2",
    logoInk: "#1D2B3A",
  },
  graphite: {
    bg: "#111113",
    surface: "#1C1C1F",
    text: "#F4F4F5",
    muted: "#A1A1AA",
    accent: "#38BDF8",
    onAccent: "#082F49",
    border: "#2E2E33",
    logoInk: "#FFFFFF",
  },
  paper: {
    bg: "#FAF5EA",
    surface: "#FFFDF7",
    text: "#2B2620",
    muted: "#756A58",
    accent: "#96690F",
    onAccent: "#FFFFFF",
    border: "#E4D7BE",
    logoInk: "#2B2620",
  },
  rose: {
    bg: "#FBEAEE",
    surface: "#FFFFFF",
    text: "#33222A",
    muted: "#7E5A66",
    accent: "#B23A48",
    onAccent: "#FFFFFF",
    border: "#EFC3CC",
    logoInk: "#33222A",
  },
};

// ---------------------------------------------------------------------------
// Share text + intent URLs
// ---------------------------------------------------------------------------

/** Collapse whitespace and cut at a word boundary with an ellipsis. */
export function truncateText(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.5 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

/** Short synopsis for cards/share text (one or two sentences). */
export function briefSynopsis(synopsis: string, max = 140): string {
  return truncateText(synopsis ?? "", max);
}

export interface ShareTextInput {
  title: string;
  authorName: string;
  synopsis?: string;
  url: string;
  lang?: "id" | "en";
  /** Author headline wins over the synopsis when present. */
  headline?: string;
}

/**
 * Teks bagikan: "{judul} oleh {penulis} — {sinopsis ringkas}
 * Baca selengkapnya di AKSPEN RUSA: {url}". Headline custom penulis
 * menggantikan sinopsis; tanpa keduanya kalimat tetap utuh.
 */
export function shareText(input: ShareTextInput): string {
  const en = input.lang === "en";
  const hook = briefSynopsis(input.headline?.trim() || input.synopsis || "", 160);
  const byline = en
    ? `${input.title} by ${input.authorName}`
    : `${input.title} oleh ${input.authorName}`;
  const tail = en
    ? `Read more on AKSPEN RUSA: ${input.url}`
    : `Baca selengkapnya di AKSPEN RUSA: ${input.url}`;
  return hook ? `${byline} — ${hook} ${tail}` : `${byline}. ${tail}`;
}

/** Canonical novel URL for sharing from a known origin. The key is
 * the novel ID — slug URLs no longer resolve. */
export function novelShareUrl(
  origin: string,
  novelId: string,
  locale: Locale = DEFAULT_LOCALE,
): string {
  return `${origin.replace(/\/$/, "")}${withLocale(
    `/novel/${encodeURIComponent(novelId)}`,
    locale,
  )}`;
}

export function whatsappShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function xShareUrl(text: string): string {
  return `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`;
}

export function facebookShareUrl(url: string, quote?: string): string {
  const base = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`;
  return quote ? `${base}&quote=${encodeURIComponent(quote)}` : base;
}
