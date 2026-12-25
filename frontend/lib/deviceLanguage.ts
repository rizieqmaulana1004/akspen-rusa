// Device language detection (Maulana, 2026-12-17): the UI
// language defaults to each device's own language instead of a
// hardcoded Indonesian default. A manual choice (cookie /
// localStorage) always wins; detection only fills the gap and is
// never persisted, so changing the device language changes the
// default on the next visit. Supported UI languages: id, en.
// Malay (ms) readers get Indonesian (mutually intelligible);
// an explicit unsupported language falls back to English for the
// global audience, but no signal at all (crawler / missing header)
// defaults to Indonesian, the platform's home language, so SSR
// title and body never mix EN chrome with ID content.

import type { UiLanguage } from "./dictionaries";

function languageForTag(tag: string): UiLanguage | null {
  const primary = tag.trim().toLowerCase().split(/[-_]/)[0];
  if (primary === "id" || primary === "ms" || primary === "in") return "id";
  if (primary === "en") return "en";
  return null;
}

/** From an Accept-Language header value, honoring q weights. */
export function detectLanguageFromHeader(
  header: string | null | undefined,
): UiLanguage {
  if (header) {
    const ranked = header
      .split(",")
      .map((part, index) => {
        const [tag, ...params] = part.trim().split(";");
        const qParam = params.find((p) => p.trim().startsWith("q="));
        const q = qParam ? Number(qParam.trim().slice(2)) : 1;
        return { tag: tag ?? "", q: Number.isFinite(q) ? q : 0, index };
      })
      .filter((entry) => entry.tag && entry.tag !== "*" && entry.q > 0)
      .sort((a, b) => b.q - a.q || a.index - b.index);
    for (const entry of ranked) {
      const lang = languageForTag(entry.tag);
      if (lang) return lang;
    }
    return "en";
  }
  return "id";
}

/** From navigator.languages (already preference-ordered). */
export function detectLanguageFromList(
  languages: readonly string[] | null | undefined,
): UiLanguage {
  if (languages && languages.length > 0) {
    for (const tag of languages) {
      const lang = languageForTag(tag);
      if (lang) return lang;
    }
    return "en";
  }
  return "id";
}
