"use client";

// Bahasa UI: satu saja, Indonesia (Rizieq, 2026-12-25 "gausah
// pake bahasa, cuma bahasa indo aja"). Tidak ada prefix bahasa
// di URL, tidak ada pemilih bahasa, cookie/localStorage bahasa
// lama diabaikan. Provider selalu memberi lang "id" dan
// dictionary Indonesia; setLang no-op dipertahankan agar pemakai
// lama tetap compile. Ini terpisah dari bahasa konten novel
// (filter katalog id/en tetap ada sebagai data karya).
// Dictionary ada di lib/dictionaries.ts (server-readable).

import { createContext, useContext, type ReactNode } from "react";
import { floorCompactValue } from "./compactCount";
import type { Genre } from "./mock";
import { dictionaries, type Dict, type UiLanguage } from "./dictionaries";

export { dictionaries };
export type { Dict, UiLanguage };

export function genreLabel(t: Dict, genre: Genre): string {
  switch (genre) {
    case "romance":
      return t.genreRomance;
    case "mystery":
      return t.genreMystery;
    case "historical":
      return t.genreHistorical;
    case "contemporary":
      return t.genreContemporary;
    case "fantasy":
      return t.genreFantasy;
    case "science-fiction":
      return t.genreScienceFiction;
    case "thriller":
      return t.genreThriller;
    case "horror":
      return t.genreHorror;
    case "comedy":
      return t.genreComedy;
    case "drama":
      return t.genreDrama;
    default:
      // Admin-added genre without a dictionary entry: prettify the
      // slug. Surfaces with taxonomy data prefer the DB label.
      return genre
        .split("-")
        .map((word) => (word ? word[0].toUpperCase() + word.slice(1) : word))
        .join(" ");
  }
}

/** Novel status label — hiatus must never render as "ongoing". */
export function novelStatusLabel(
  t: Dict,
  status: "ongoing" | "completed" | "hiatus",
): string {
  switch (status) {
    case "completed":
      return t.completed;
    case "hiatus":
      return t.statusHiatus;
    default:
      return t.ongoing;
  }
}

interface I18nContextValue {
  lang: UiLanguage;
  t: Dict;
  /** No-op: satu bahasa saja, tidak ada yang bisa diganti. */
  setLang: (lang: UiLanguage) => void;
}

const I18nContext = createContext<I18nContextValue>({
  lang: "id",
  t: dictionaries.id,
  setLang: () => undefined,
});

/** Cookie bahasa lama; tidak ditulis/dibaca lagi. */
export const LANG_COOKIE = "novelovia_ui_language";

export function I18nProvider({
  children,
}: {
  children: ReactNode;
  /** Diabaikan: bahasa UI selalu Indonesia. */
  initialLang?: UiLanguage;
}) {
  return (
    <I18nContext.Provider
      value={{ lang: "id", t: dictionaries.id, setLang: () => undefined }}
    >
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

/** Waktu relatif Bahasa Indonesia: "baru saja", "12 mnt lalu", dst.
 *  Argumen bahasa lama diterima tapi diabaikan. */
export function relativeTime(iso: string | null, _lang?: UiLanguage): string {
  if (!iso) return "";
  const diffMs = Date.now() - +new Date(iso);
  if (!Number.isFinite(diffMs)) return "";
  const minutes = Math.max(0, Math.round(diffMs / 60000));
  if (minutes < 1) return "baru saja";
  if (minutes < 60) return `${minutes} mnt lalu`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} jam lalu`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} hari lalu`;
  // Older than a month: a real date reads better than "182 hari lalu".
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(iso));
}

export function formatCount(n: number, _lang?: UiLanguage): string {
  // Never render NaN/Infinity from a missing count field.
  // Compact counts round DOWN to a whole unit, no decimal:
  // 134999 -> "134 rb", never "134,9 rb" or "135 rb".
  const safe = Number.isFinite(n) ? n : 0;
  return new Intl.NumberFormat("id-ID", {
    notation: Math.abs(safe) >= 10000 ? "compact" : "standard",
    maximumFractionDigits: 0,
  }).format(floorCompactValue(safe, 10000));
}

/** Desimal dengan pemisah Indonesia: "4,6". Rating memakai ini. */
export function formatDecimal(
  value: number,
  _lang?: UiLanguage,
  fractionDigits = 1,
): string {
  return new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value);
}

/**
 * Word-count + read-time metadata, always " · "-separated with
 * spaces: "0 kata · ±1 mnt". ~200 wpm, min 1.
 */
export function wordReadMeta(words: number, _lang?: UiLanguage): string {
  const count = Math.max(0, Math.round(words || 0));
  const minutes = Math.max(1, Math.round(count / 200));
  return `${formatCount(count)} kata · ±${formatCount(minutes)} mnt`;
}
