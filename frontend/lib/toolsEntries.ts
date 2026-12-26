// Client dataset panel AKSPEN lewat proxy backend
// GET /api/v1/tools/entries?q=&type=&limit=&offset=
// (backend/internal/app/akspen_tools_api.go).
//
// Kontrak entri panel: {type, term, meaning, example, detail,
// source, license, source_id}; respons {total, count, results,
// has_more, next_offset, source}. `detail` memuat kategori/
// bahasa sebagai pasangan "kategori: …; bahasa: …" (segmen lain
// bebas, mis. "harfiah: …" / "sinonim: …").
//
// Backend menjawab source "panel" bila panel hidup, atau
// "local_fallback" (subset kecil backend) bila panel mati.
// Frontend sengaja TIDAK memakai subset backend itu: tiap tool
// punya dataset lokal/admin sendiri yang lebih kaya, jadi
// local_fallback diperlakukan sebagai "panel tidak aktif" dan
// tool menampilkan fallback lokalnya utuh.

import { API_URL } from "./apiUrl.ts";

export const TOOL_ENTRY_TYPES = [
  "idiom",
  "kosakata",
  "istilah",
  "kolokasi",
  "aksara",
  "bahasa-daerah",
  "ipa",
  "konjugasi",
] as const;

export type ToolEntryType = (typeof TOOL_ENTRY_TYPES)[number];

/**
 * Source_id asli dataset panel per type (panel v2.1.0,
 * akspen-api-panel commit 522bc48). Satu type bisa berasal
 * dari beberapa sumber. Dipakai dokumentasi/registry dan
 * kill switch admin; atribusi member tetap dari field
 * source/license per entri, bukan dari daftar ini. Registry
 * lisensinya: lib/sourceRegistry.ts (id yang sama).
 */
export const PANEL_SOURCE_ID_ASSUMPTIONS: Record<string, string[]> = {
  idiom: ["kaikki-sastra", "wikipedia-id-ungkapan"],
  kosakata: ["kaikki-sastra", "wikisumber-kosakata-klasik"],
  istilah: ["kaikki-sastra", "wikipedia-id-ungkapan"],
  kolokasi: ["korpus-kolokasi"],
  aksara: ["unicode-aksara", "kaikki-bahasa-daerah"],
  "bahasa-daerah": ["kaikki-bahasa-daerah"],
};

export interface ToolEntry {
  type: string;
  term: string;
  meaning: string;
  example: string;
  /** Sisa detail setelah kategori/bahasa dicabut. */
  detail: string;
  category: string;
  language: string;
  source: string;
  license: string;
  sourceId: string;
}

export interface ToolsEntriesPage {
  total: number;
  count: number;
  results: ToolEntry[];
  hasMore: boolean;
  nextOffset: number | null;
  /** "panel" | "local_fallback" | "" dari backend. */
  source: string;
  /** true hanya bila data benar dari panel. */
  panel: boolean;
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

const CATEGORY_LABELS: Record<string, string> = {
  idiom: "Idiom",
  peribahasa: "Peribahasa",
  majas: "Majas",
};

export function normalizeCategoryLabel(raw: string): string {
  const value = raw.trim();
  if (!value) return "";
  return (
    CATEGORY_LABELS[value.toLowerCase()] ??
    value.charAt(0).toUpperCase() + value.slice(1)
  );
}

/**
 * Cabut kategori/bahasa dari detail panel. Format yang
 * diterima: segmen "kategori: Idiom", "jenis: Peribahasa",
 * "bahasa: Jawa" dipisah ";" / "|" / baris baru, atau detail
 * utuh berisi satu kata kategori ("Peribahasa"). Segmen lain
 * dikembalikan sebagai sisa detail buat popup.
 */
export function parseEntryDetail(detail: string): {
  category: string;
  language: string;
  rest: string;
} {
  const whole = detail.trim();
  if (CATEGORY_LABELS[whole.toLowerCase()]) {
    return { category: CATEGORY_LABELS[whole.toLowerCase()], language: "", rest: "" };
  }
  let category = "";
  let language = "";
  const rest: string[] = [];
  for (const segment of whole.split(/[;|\n]/)) {
    const part = segment.trim();
    if (!part) continue;
    const match = part.match(/^([^:]{2,24}):\s*(.+)$/);
    const key = match?.[1].trim().toLowerCase() ?? "";
    if (match && (key === "kategori" || key === "category" || key === "jenis")) {
      category = normalizeCategoryLabel(match[2]);
    } else if (match && (key === "bahasa" || key === "language")) {
      language = match[2].trim();
    } else {
      rest.push(part);
    }
  }
  return { category, language, rest: rest.join("; ") };
}

export function normalizeToolEntry(
  raw: unknown,
  fallbackType = "",
): ToolEntry | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const term = str(rec.term);
  const meaning = str(rec.meaning) || str(rec.definition);
  if (!term || !meaning) return null;
  const parsed = parseEntryDetail(str(rec.detail));
  return {
    type: str(rec.type) || fallbackType,
    term,
    meaning,
    example: str(rec.example),
    detail: parsed.rest,
    category:
      normalizeCategoryLabel(str(rec.category)) || parsed.category,
    language: str(rec.language) || str(rec.bahasa) || parsed.language,
    source: str(rec.source),
    license: str(rec.license),
    sourceId: str(rec.source_id),
  };
}

export function normalizeToolsEntriesPage(
  data: unknown,
  fallbackType = "",
): ToolsEntriesPage {
  const root = asRecord(data);
  const list = Array.isArray(root?.results) ? root.results : [];
  const results = list
    .map((item) => normalizeToolEntry(item, fallbackType))
    .filter((e): e is ToolEntry => e !== null);
  const total =
    typeof root?.total === "number" && root.total >= 0
      ? root.total
      : results.length;
  const nextOffset =
    typeof root?.next_offset === "number" ? root.next_offset : null;
  const source = str(root?.source);
  return {
    total,
    count: typeof root?.count === "number" ? root.count : results.length,
    results,
    hasMore:
      typeof root?.has_more === "boolean"
        ? root.has_more
        : nextOffset !== null && nextOffset < total,
    nextOffset,
    source,
    panel: source === "panel",
  };
}

export async function fetchToolsEntries(opts: {
  q?: string;
  type: string;
  limit?: number;
  offset?: number;
  signal?: AbortSignal;
}): Promise<ToolsEntriesPage> {
  const params = new URLSearchParams({
    q: (opts.q ?? "").trim(),
    type: opts.type,
    limit: String(Math.min(Math.max(opts.limit ?? 50, 1), 100)),
    offset: String(Math.max(opts.offset ?? 0, 0)),
  });
  const res = await fetch(
    `${API_URL}/api/v1/tools/entries?${params.toString()}`,
    { cache: "no-store", credentials: "include", signal: opts.signal },
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return normalizeToolsEntriesPage(
    (await res.json()) as unknown,
    opts.type,
  );
}

/* ---------- Bentuk tampil bersama (panel + lokal + admin) ---------- */

export type DisplayEntryOrigin = "panel" | "lokal" | "admin";

export interface DisplayEntry {
  key: string;
  term: string;
  category: string;
  meaning: string;
  example: string;
  detail: string;
  source: string;
  license: string;
  origin: DisplayEntryOrigin;
}

export function panelToDisplay(
  entry: ToolEntry,
  defaultCategory = "",
): DisplayEntry {
  return {
    key: `panel-${entry.type}-${entry.term.toLowerCase()}`,
    term: entry.term,
    // Bahasa daerah/aksara: bahasa jadi label filter utama.
    category: entry.category || entry.language || defaultCategory,
    meaning: entry.meaning,
    example: entry.example,
    detail: entry.detail,
    source: entry.source,
    license: entry.license,
    origin: "panel",
  };
}

/**
 * Gabung beberapa daftar menurut urutan prioritas (daftar
 * pertama menang). Dedupe per istilah ternormalisasi; beri
 * keyOf khusus bila istilah sama boleh tampil beda kategori
 * (mis. bahasa daerah: kata sama, bahasa beda).
 */
export function mergeDisplayEntries(
  lists: readonly (readonly DisplayEntry[])[],
  keyOf: (e: DisplayEntry) => string = (e) => e.term.trim().toLowerCase(),
): DisplayEntry[] {
  const seen = new Set<string>();
  const out: DisplayEntry[] = [];
  for (const list of lists) {
    for (const entry of list) {
      const key = keyOf(entry);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(entry);
    }
  }
  return out;
}

/** Saring daftar lokal/admin di client (panel disaring server). */
export function filterDisplayEntries(
  entries: readonly DisplayEntry[],
  query: string,
  category: string,
): DisplayEntry[] {
  const q = query.trim().toLowerCase();
  return entries.filter((e) => {
    if (category && e.category !== category) return false;
    if (!q) return true;
    return [e.term, e.category, e.meaning, e.example, e.detail]
      .join(" ")
      .toLowerCase()
      .includes(q);
  });
}

/** Atribusi teks popup: nama sumber + lisensi, tanpa URL. */
export function attributionText(source: string, license: string): string {
  const clean = (v: string) =>
    v.replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim();
  const parts = [clean(source), clean(license)].filter(Boolean);
  return parts.join(" · ");
}
