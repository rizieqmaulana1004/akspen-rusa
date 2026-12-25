// Cek KBBI + sinonim buat Tools Belajar.
//
// Sumber utama: API JSON gratis kbbi.net
//   GET https://www.kbbi.net/api/v1/entri/{lemma}.json
//   GET https://www.kbbi.net/api/v1/cari?q=…&json
//   GET https://www.kbbi.net/api/autocomplete?q=…
// Cadangan bila kbbi.net mati/ditolak: raf555 kbbi-api
//   GET https://kbbi.raf555.dev/api/v1/entry/{lemma}
// Data KBBI © Badan Pengembangan dan Pembinaan Bahasa;
// dipakai nonkomersial untuk komunitas belajar, atribusi
// ditampilkan di UI. Respons kedua API dibaca defensif
// (nama field bervariasi) dan hasil di-cache di client
// (memori + localStorage 7 hari, maks 100 entri) supaya
// kata yang sama tidak ditembak berulang — jangan scraping
// agresif: autocomplete di-debounce UI, satu kata satu
// permintaan, tidak ada crawling daftar kata.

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
  /** Sumber yang benar-benar menjawab, buat atribusi UI. */
  source: "kbbi.net" | "raf555";
  fromCache: boolean;
}

export type KbbiResult =
  | { kind: "found"; entry: KbbiEntry }
  | { kind: "not-found"; suggestions: string[] }
  | { kind: "unavailable"; message: string };

const KBBI_NET = "https://www.kbbi.net";
const RAF555 = "https://kbbi.raf555.dev";
const CACHE_KEY = "akspen-kbbi-cache-v1";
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

async function fetchJson(url: string): Promise<{ status: number; data: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    const data: unknown = await res.json().catch(() => null);
    return { status: res.status, data };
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

/** Daftar kata dari bentuk apa pun: ["a"], [{lemma:"a"}], {sinonim:[…]}. */
function wordList(v: unknown): string[] {
  const out: string[] = [];
  for (const item of asArray(v)) {
    if (typeof item === "string" && item.trim()) out.push(item.trim());
    else {
      const rec = asRecord(item);
      const word = str(rec?.lemma ?? rec?.kata ?? rec?.word ?? rec?.label ?? rec?.nama);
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
    str(rec.definition ?? rec.definisi ?? rec.makna ?? rec.arti ?? rec.text ?? rec.deskripsi),
  );
  if (!definition) return null;
  const labels = wordList(rec.labels ?? rec.label ?? rec.kelas);
  return {
    wordClass:
      str(rec.word_class ?? rec.kelas_kata ?? rec.class ?? rec.pos) ||
      labels.join(", "),
    definition,
    examples: wordList(rec.examples ?? rec.contoh).map(stripHtml),
  };
}

/**
 * Normalisasi entri kbbi.net maupun raf555 ke satu bentuk.
 * Keduanya membungkus daftar entri (entries/entri/data) yang
 * tiap entrinya punya lemma + makna/definitions; tesaurus
 * bisa menempel di entri atau di akar respons.
 */
export function normalizeKbbiEntry(
  data: unknown,
  fallbackLemma: string,
  source: KbbiEntry["source"],
): CachedEntry | null {
  const root = asRecord(data);
  if (!root) return null;
  const entries = asArray(root.entries ?? root.entri ?? root.data ?? root.results);
  const first = asRecord(entries[0]) ?? root;
  const lemma =
    str(first.lemma ?? first.kata ?? first.word ?? first.nama ?? root.lemma) ||
    fallbackLemma;

  const meanings: KbbiMeaning[] = [];
  for (const entryRaw of entries.length > 0 ? entries : [first]) {
    const entry = asRecord(entryRaw);
    if (!entry) continue;
    const defs = asArray(
      entry.definitions ?? entry.makna ?? entry.meanings ?? entry.arti,
    );
    for (const def of defs) {
      const meaning = toMeaning(def);
      if (meaning) meanings.push(meaning);
    }
    // Bentuk datar: satu definisi langsung di entri.
    if (defs.length === 0) {
      const meaning = toMeaning(entry);
      if (meaning) meanings.push(meaning);
    }
  }
  if (meanings.length === 0) return null;

  const thesaurus =
    asRecord(first.tesaurus ?? first.thesaurus) ??
    asRecord(root.tesaurus ?? root.thesaurus);
  const synonyms = wordList(
    thesaurus?.sinonim ?? thesaurus?.synonyms ?? first.sinonim ?? first.synonyms ?? root.sinonim,
  ).filter((w) => w.toLowerCase() !== lemma.toLowerCase());
  const antonyms = wordList(
    thesaurus?.antonim ?? thesaurus?.antonyms ?? first.antonim ?? first.antonyms ?? root.antonim,
  );

  const etymologyRaw = first.etimologi ?? first.etymology ?? root.etimologi;
  const etymology =
    typeof etymologyRaw === "string"
      ? stripHtml(etymologyRaw)
      : stripHtml(str(asRecord(etymologyRaw)?.text ?? asRecord(etymologyRaw)?.asal));

  return {
    lemma,
    syllables: str(
      first.suku_kata ?? first.syllables ?? first.syllable ?? root.suku_kata,
    ),
    phonetic: str(first.fonetik ?? first.phonetic ?? first.pelafalan),
    meanings: meanings.slice(0, 12),
    synonyms: synonyms.slice(0, 24),
    antonyms: antonyms.slice(0, 24),
    etymology,
    source,
  };
}

/** Saran kata dari respons cari/autocomplete, bentuk apa pun. */
export function normalizeSuggestions(data: unknown): string[] {
  if (Array.isArray(data)) return wordList(data);
  const root = asRecord(data);
  if (!root) return [];
  const pools = [
    root.suggestions, root.saran, root.autocomplete, root.results,
    root.hasil, root.persis, root.mirip, root.entries, root.entri, root.data,
  ];
  const out: string[] = [];
  for (const pool of pools) out.push(...wordList(pool));
  return [...new Set(out)].slice(0, 10);
}

/**
 * Saran kilat buat kotak pencarian. Gagal = daftar kosong
 * (autocomplete tidak boleh mengganggu pengetikan), hasil
 * di-cache per awalan. UI wajib debounce sebelum memanggil.
 */
export async function fetchKbbiAutocomplete(q: string): Promise<string[]> {
  const key = q.trim().toLowerCase();
  if (key.length < 2) return [];
  const cached = autocompleteCache.get(key);
  if (cached) return cached;
  try {
    const { status, data } = await fetchJson(
      `${KBBI_NET}/api/autocomplete?q=${encodeURIComponent(key)}`,
    );
    if (status < 200 || status >= 300) return [];
    const suggestions = normalizeSuggestions(data).slice(0, 8);
    if (autocompleteCache.size > 200) autocompleteCache.clear();
    autocompleteCache.set(key, suggestions);
    return suggestions;
  } catch {
    return [];
  }
}

async function searchSuggestions(word: string): Promise<string[]> {
  try {
    const { status, data } = await fetchJson(
      `${KBBI_NET}/api/v1/cari?q=${encodeURIComponent(word)}&json`,
    );
    if (status < 200 || status >= 300) return [];
    return normalizeSuggestions(data).filter(
      (w) => w.toLowerCase() !== word.toLowerCase(),
    );
  } catch {
    return [];
  }
}

/**
 * Satu kata, satu permintaan (plus satu pencarian saran bila
 * tidak ketemu). Urutan: cache client -> kbbi.net -> raf555.
 * 404 dari keduanya = kata memang tidak terdaftar; jaringan/
 * server mati = "unavailable" supaya UI bisa fallback jelas
 * (cek kata baku lokal tetap jalan).
 */
export async function lookupKbbi(rawWord: string): Promise<KbbiResult> {
  const word = rawWord.trim().toLowerCase();
  if (!word) return { kind: "not-found", suggestions: [] };

  const cached = cacheGet(word);
  if (cached) return { kind: "found", entry: { ...cached, fromCache: true } };

  let sawNotFound = false;
  const attempts: { url: string; source: KbbiEntry["source"] }[] = [
    {
      url: `${KBBI_NET}/api/v1/entri/${encodeURIComponent(word)}.json`,
      source: "kbbi.net",
    },
    {
      url: `${RAF555}/api/v1/entry/${encodeURIComponent(word)}`,
      source: "raf555",
    },
  ];
  for (const attempt of attempts) {
    try {
      const { status, data } = await fetchJson(attempt.url);
      if (status === 404) {
        sawNotFound = true;
        continue;
      }
      if (status < 200 || status >= 300) continue;
      const entry = normalizeKbbiEntry(data, word, attempt.source);
      if (entry) {
        cachePut(word, entry);
        return { kind: "found", entry: { ...entry, fromCache: false } };
      }
      // 200 tapi bentuk tidak dikenal/kosong: anggap tidak
      // ketemu di sumber ini, coba sumber berikutnya.
      sawNotFound = true;
    } catch {
      // Jaringan/CORS/timeout: lanjut ke sumber cadangan.
    }
  }

  if (sawNotFound) {
    return { kind: "not-found", suggestions: await searchSuggestions(word) };
  }
  return {
    kind: "unavailable",
    message:
      "API KBBI sedang tidak bisa dihubungi (kbbi.net dan cadangan raf555 sama-sama gagal). Cek kata baku lokal di bawah tetap jalan; coba lagi sebentar lagi buat makna dan sinonimnya.",
  };
}
