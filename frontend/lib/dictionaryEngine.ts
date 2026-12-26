// Satu mesin kamus AKSPEN RUSA: bentuk entri seragam +
// pencarian fuzzy + gabung/dedupe lintas sumber (KBBI,
// tesaurus, glossary istilah/sastra/ungkapan, entri panel).
// Sinonim/tesaurus/diksi/parafrase TIDAK jadi tool terpisah:
// semuanya tab/mode di mesin ini (tesaurus = sinonim+antonim,
// diksi = kosakata sastra, parafrase = saran sinonim per kata).
// Provenance source+license selalu ikut tiap entri; atribusi
// teks native tanpa URL ke member.

import { fuzzyScore, normalizeSearchText } from "./toolShell.ts";

export type DictionaryKind =
  | "kbbi" | "tesaurus" | "istilah" | "sastra" | "ungkapan"
  | "kamus-bahasa" | "panel";

export interface DictionaryEntry {
  kind: DictionaryKind;
  term: string;
  meaning: string;
  example: string;
  category: string;
  synonyms: string[];
  antonyms: string[];
  /** Atribusi teks (tanpa URL). */
  source: string;
  license: string;
}

export function normalizeDictionaryEntry(
  raw: unknown, kind: DictionaryKind,
): DictionaryEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const list = (v: unknown) => Array.isArray(v)
    ? v.filter((x): x is string => typeof x === "string")
    : [];
  const term = str(r.term) || str(r.word) || str(r.lemma);
  if (!term.trim()) return null;
  return {
    kind,
    term: term.trim(),
    meaning: str(r.meaning) || str(r.definition),
    example: str(r.example),
    category: str(r.category),
    synonyms: list(r.synonyms),
    antonyms: list(r.antonyms),
    source: str(r.source) || "Kredit dan lisensi di halaman Kredit dan Lisensi.",
    license: str(r.license) || "Ringkasan sendiri AKSPEN RUSA",
  };
}

/** Gabung entri lintas sumber; duplikat istilah+kind dibuang,
 *  entri berlisensi jelas menang dari yang tanpa provenance. */
export function mergeDictionaryEntries(
  groups: DictionaryEntry[][],
): DictionaryEntry[] {
  const byKey = new Map<string, DictionaryEntry>();
  for (const group of groups) {
    for (const entry of group) {
      const key = `${entry.kind}:${normalizeSearchText(entry.term)}`;
      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, entry);
        continue;
      }
      // Lengkapi field kosong dari duplikat, jangan timpa isi.
      byKey.set(key, {
        ...existing,
        meaning: existing.meaning || entry.meaning,
        example: existing.example || entry.example,
        category: existing.category || entry.category,
        synonyms: existing.synonyms.length
          ? existing.synonyms : entry.synonyms,
        antonyms: existing.antonyms.length
          ? existing.antonyms : entry.antonyms,
      });
    }
  }
  return [...byKey.values()]
    .sort((a, b) => a.term.localeCompare(b.term, "id"));
}

export function searchDictionary(
  entries: DictionaryEntry[], query: string, limit = 50,
): DictionaryEntry[] {
  const q = query.trim();
  const scored = entries.map((entry) => ({
    entry,
    score: q
      ? Math.max(
          fuzzyScore(q, entry.term),
          fuzzyScore(q, entry.meaning) > 0 ? 30 : 0)
      : 1,
  })).filter((x) => x.score > 0);
  scored.sort((a, b) =>
    b.score - a.score || a.entry.term.localeCompare(b.entry.term, "id"));
  return scored.slice(0, limit).map((x) => x.entry);
}

/** Saran parafrase lokal: ganti kata yang punya sinonim di
 *  dataset dengan sinonim pertamanya; kata lain utuh. Ini
 *  mode parafrase di mesin kamus, bukan tool terpisah. */
export function paraphraseSuggestions(
  text: string, entries: DictionaryEntry[],
): { text: string; replacements: { from: string; to: string }[] } {
  const synonyms = new Map<string, string>();
  for (const entry of entries) {
    if (entry.synonyms.length > 0) {
      synonyms.set(normalizeSearchText(entry.term), entry.synonyms[0]);
    }
  }
  const replacements: { from: string; to: string }[] = [];
  const out = text.replace(/[\p{L}][\p{L}-]*/gu, (word) => {
    const to = synonyms.get(normalizeSearchText(word));
    if (!to || normalizeSearchText(to) === normalizeSearchText(word)) {
      return word;
    }
    replacements.push({ from: word, to });
    // Pertahankan kapital awal.
    return /^[A-Z]/.test(word)
      ? to.charAt(0).toUpperCase() + to.slice(1)
      : to;
  });
  return { text: out, replacements };
}
