// Cek KBBI + sinonim buat Tools Belajar — dataset lokal di
// server AKSPEN sendiri (backend/internal/app/kbbi.go, dataset
// GitHub dyazincahya/KBBI-SQL-database dipadatkan + diindeks di
// server). TANPA API luar sama sekali (koreksi Rizieq
// 2026-12-25). Data kamus © Badan Pengembangan dan Pembinaan
// Bahasa; atribusi ditampilkan di UI.
//
//   GET /api/v1/kbbi?q=dimana          entri / arahan baku
//   GET /api/v1/kbbi/autocomplete?q=di saran awalan lokal
// Kata tidak baku diarahkan server ke bentuk bakunya
// (dimana -> di mana) sekalian entri bentuk baku itu.

import { API_URL } from "./apiUrl.ts";
import { bentukBaku } from "./kataBaku.ts";

export interface KbbiMeaning {
  wordClass: string;
  definition: string;
  examples: string[];
}

export interface KbbiEntry {
  lemma: string;
  syllables: string;
  phonetic: string;
  meanings: KbbiMeaning[];
  synonyms: string[];
  antonyms: string[];
  etymology: string;
  /** Dataset lokal server AKSPEN. */
  source: "lokal";
  fromCache: boolean;
}

export type KbbiResult =
  | { kind: "found"; entry: KbbiEntry; baku: string | null }
  | { kind: "not-found"; suggestions: string[]; baku: string | null }
  | { kind: "unavailable"; message: string; suggestions: string[]; baku: string | null };

const CACHE_KEY = "akspen-kbbi-cache-v2";
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CACHE_MAX = 100;
const TIMEOUT_MS = 8000;

type CachedEntry = Omit<KbbiEntry, "fromCache">;
const memoryCache = new Map<string, { at: number; entry: CachedEntry }>();
const autocompleteCache = new Map<string, string[]>();

function readStoredCache(): Record<string, { at: number; entry: CachedEntry }> {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, { at: number; entry: CachedEntry }>)
      : {};
  } catch {
    return {};
  }
}

function cacheGet(word: string): CachedEntry | null {
  const hit = memoryCache.get(word);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.entry;
  const stored = readStoredCache()[word];
  if (stored && Date.now() - stored.at < CACHE_TTL_MS && stored.entry) {
    memoryCache.set(word, stored);
    return stored.entry;
  }
  return null;
}

function cachePut(word: string, entry: CachedEntry): void {
  const record = { at: Date.now(), entry };
  memoryCache.set(word, record);
  try {
    const stored = readStoredCache();
    stored[word] = record;
    const keys = Object.keys(stored).sort(
      (a, b) => (stored[b]?.at ?? 0) - (stored[a]?.at ?? 0),
    );
    for (const key of keys.slice(CACHE_MAX)) delete stored[key];
    localStorage.setItem(CACHE_KEY, JSON.stringify(stored));
  } catch {
    // localStorage penuh/ditolak: cache memori tetap jalan.
  }
}

async function fetchJson(path: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${API_URL}${path}`, {
      headers: { Accept: "application/json" },
      credentials: "include",
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as unknown;
  } finally {
    clearTimeout(timer);
  }
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function wordList(v: unknown): string[] {
  const out: string[] = [];
  for (const item of asArray(v)) {
    if (typeof item === "string" && item.trim()) out.push(item.trim());
    else {
      const rec = asRecord(item);
      const word = str(rec?.lemma ?? rec?.kata ?? rec?.word ?? rec?.label ?? rec?.nama ?? rec?.name);
      if (word) out.push(word);
    }
  }
  return [...new Set(out)];
}

function stripHtml(text: string): string {
  return text.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
}

function toMeaning(raw: unknown): KbbiMeaning | null {
  if (typeof raw === "string") {
    const definition = stripHtml(raw);
    return definition ? { wordClass: "", definition, examples: [] } : null;
  }
  const rec = asRecord(raw);
  if (!rec) return null;
  const definition = stripHtml(
    str(rec.definition ?? rec.definisi ?? rec.makna ?? rec.submakna ?? rec.arti ?? rec.text ?? rec.deskripsi),
  );
  if (!definition) return null;
  const labels = wordList(rec.labels ?? rec.label);
  const contoh = rec.examples ?? rec.contoh;
  return {
    wordClass:
      str(rec.word_class ?? rec.kelas_kata ?? rec.kelas ?? rec.class ?? rec.pos) ||
      labels.join(", "),
    definition,
    examples: (typeof contoh === "string" && contoh.trim()
      ? [stripHtml(contoh)]
      : wordList(contoh).map(stripHtml)),
  };
}

/**
 * Normalisasi entri dataset lokal server (juga toleran bentuk
 * lama: entri objek tunggal, meanings[].submakna/kelas).
 */
export function normalizeKbbiEntry(
  data: unknown,
  fallbackLemma: string,
): CachedEntry | null {
  const root = asRecord(data);
  if (!root) return null;
  const entryRaw = asRecord(root.entry) ?? root;
  const entriesRaw = entryRaw.entries ?? entryRaw.entri ?? entryRaw.data ?? entryRaw.results;
  const entries = Array.isArray(entriesRaw)
    ? entriesRaw
    : asRecord(entriesRaw)
      ? [entriesRaw]
      : [];
  const first = asRecord(entries[0]) ?? entryRaw;
  const lemma =
    str(first.lemma ?? first.kata ?? first.word ?? first.nama ?? entryRaw.lemma ?? root.lemma) ||
    fallbackLemma;

  const meanings: KbbiMeaning[] = [];
  for (const item of entries.length > 0 ? entries : [first]) {
    const entry = asRecord(item);
    if (!entry) continue;
    const defs = asArray(
      entry.meanings ?? entry.definitions ?? entry.makna ?? entry.arti,
    );
    for (const def of defs) {
      const meaning = toMeaning(def);
      if (meaning) meanings.push(meaning);
    }
    if (defs.length === 0) {
      const meaning = toMeaning(entry);
      if (meaning) meanings.push(meaning);
    }
  }
  if (meanings.length === 0) return null;

  const thesaurus =
    asRecord(first.tesaurus ?? first.thesaurus) ??
    asRecord(entryRaw.tesaurus ?? entryRaw.thesaurus);
  const synonyms = wordList(
    thesaurus?.sinonim ?? thesaurus?.synonyms ?? first.synonyms ?? first.sinonim ?? entryRaw.synonyms,
  ).filter((w) => w.toLowerCase() !== lemma.toLowerCase());
  const antonyms = wordList(
    thesaurus?.antonim ?? thesaurus?.antonyms ?? first.antonyms ?? first.antonim ?? entryRaw.antonyms,
  );
  const etymologyRaw = first.etimologi ?? first.etymology ?? entryRaw.etymology;

  return {
    lemma,
    syllables: str(first.suku_kata ?? first.syllables ?? first.syllable ?? entryRaw.syllables),
    phonetic: str(first.fonetik ?? first.phonetic ?? first.pelafalan ?? entryRaw.phonetic),
    meanings: meanings.slice(0, 12),
    synonyms: synonyms.slice(0, 24),
    antonyms: antonyms.slice(0, 24),
    etymology: typeof etymologyRaw === "string" ? stripHtml(etymologyRaw) : "",
    source: "lokal",
  };
}

/** Saran kata dari respons server, bentuk apa pun. */
export function normalizeSuggestions(data: unknown): string[] {
  if (Array.isArray(data)) return wordList(data);
  const root = asRecord(data);
  if (!root) return [];
  const pools = [
    root.suggestions, root.saran, root.autocomplete, root.results,
    root.hasil, root.entries, root.entri, root.data,
  ];
  const out: string[] = [];
  for (const pool of pools) out.push(...wordList(pool));
  return [...new Set(out)].slice(0, 10);
}

/** Saran kilat dari indeks lokal server. UI wajib debounce. */
export async function fetchKbbiAutocomplete(q: string): Promise<string[]> {
  const key = q.trim().toLowerCase();
  if (key.length < 2) return [];
  const cached = autocompleteCache.get(key);
  if (cached) return cached;
  const baku = bentukBaku(key);
  try {
    const data = await fetchJson(
      `/api/v1/kbbi/autocomplete?q=${encodeURIComponent(key)}`,
    );
    const suggestions = [
      ...new Set([...(baku ? [baku] : []), ...normalizeSuggestions(data)]),
    ].slice(0, 8);
    if (autocompleteCache.size > 200) autocompleteCache.clear();
    autocompleteCache.set(key, suggestions);
    return suggestions;
  } catch {
    // Server tidak terjangkau: saran kata baku lokal tetap jalan.
    return baku ? [baku] : [];
  }
}

/**
 * Satu kata ke dataset lokal server AKSPEN. Kata tidak baku
 * (dimana) diarahkan ke bentuk bakunya (di mana) sekalian
 * entrinya; server mati pun status kata baku lokal tetap
 * tampil, tidak gagal total.
 */
export async function lookupKbbi(rawWord: string): Promise<KbbiResult> {
  const word = rawWord.trim().toLowerCase().replace(/\s+/g, " ");
  if (!word) return { kind: "not-found", suggestions: [], baku: null };
  const localBaku = bentukBaku(word);

  const cached = cacheGet(word);
  if (cached) {
    return { kind: "found", entry: { ...cached, fromCache: true }, baku: localBaku };
  }

  try {
    const data = await fetchJson(`/api/v1/kbbi?q=${encodeURIComponent(word)}`);
    const root = asRecord(data);
    const baku = str(root?.baku) || localBaku;
    const suggestions = normalizeSuggestions(data).filter(
      (w) => w.toLowerCase() !== word,
    );
    const entry = normalizeKbbiEntry(data, baku ?? word);
    if (entry) {
      cachePut(word, entry);
      return { kind: "found", entry: { ...entry, fromCache: false }, baku };
    }
    return { kind: "not-found", suggestions, baku };
  } catch {
    return {
      kind: "unavailable",
      message:
        "Server AKSPEN sedang tidak bisa dihubungi. Cek kata baku lokal di bawah tetap jalan; coba lagi sebentar lagi buat makna dan sinonimnya.",
      suggestions: localBaku ? [localBaku] : [],
      baku: localBaku,
    };
  }
}

export interface KbbiListItem {
  lemma: string;
  wordClass: string;
  meaning: string;
  synonyms: string[];
  antonyms: string[];
}

/** Daftar kata KBBI/tesaurus buat dijelajahi + pagination. */
export async function fetchKbbiList(
  kind: "kbbi" | "tesaurus",
  q: string,
  page: number,
  perPage = 20,
  opts?: { wordClass?: string; sort?: string },
): Promise<{ items: KbbiListItem[]; total: number; classes: string[] }> {
  const params = new URLSearchParams({
    kind,
    q: q.trim().toLowerCase(),
    page: String(page),
    per_page: String(perPage),
  });
  if (opts?.wordClass) params.set("class", opts.wordClass);
  if (opts?.sort) params.set("sort", opts.sort);
  const data = await fetchJson(`/api/v1/kbbi/list?${params.toString()}`);
  const root = asRecord(data);
  const items = asArray(root?.items).flatMap((raw) => {
    const rec = asRecord(raw);
    const lemma = str(rec?.lemma);
    if (!lemma) return [];
    return [{
      lemma,
      wordClass: str(rec?.word_class),
      meaning: str(rec?.meaning),
      synonyms: wordList(rec?.synonyms),
      antonyms: wordList(rec?.antonyms),
    }];
  });
  const total = typeof root?.total === "number" ? root.total : items.length;
  const classes = asArray(root?.classes).filter(
    (c): c is string => typeof c === "string" && c.trim() !== "",
  );
  return { items, total, classes };
}
