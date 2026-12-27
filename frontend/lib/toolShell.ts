// Kerangka tools bersama AKSPEN RUSA (audit Nabila):
// favorit, riwayat terakhir dibuka, simpan hasil, contoh +
// batas input per tool, dan antrean tamu yang terbawa login.
//
// Tamu: favorit/riwayat/hasil/pending flashcard disimpan di
// localStorage perangkat ini. Sesudah login, hasil + pending
// flashcard diklaim ke akun (POST /akspen-tool-saves/claim +
// createFlashcard), favorit disinkron ke server. Fungsi murni
// di file ini diuji di toolShell.test.ts; I/O localStorage di
// komponen pemakai lewat helper load/save di bawah.

export const TOOL_FAVORITES_KEY = "akspen-tool-favorites";
export const TOOL_HISTORY_KEY = "akspen-tool-history";
export const TOOL_SAVES_KEY = "akspen-tool-saves-guest";
export const PENDING_FLASHCARDS_KEY = "akspen-pending-flashcards";
export const TOOL_HISTORY_MAX = 12;
export const TOOL_SAVES_MAX = 50;

export interface ToolSaveRecord {
  toolSlug: string;
  title: string;
  inputText: string;
  resultText: string;
  savedAt: number;
}

export interface PendingFlashcard {
  language: string;
  word: string;
  meaning: string;
  example?: string;
  source?: string;
  queuedAt: number;
}

/** Batas karakter input per tool (satu sumber buat UI + validasi). */
export const TOOL_INPUT_LIMITS: Record<string, number> = {
  "analisis-bab": 30000,
  "analisis-dialog": 30000,
  "analisis-narasi": 30000,
  "hitung-kata": 100000,
  "cek-ejaan": 20000,
  "cek-kemiripan": 20000,
  "show-dont-tell": 20000,
  "cek-pov": 20000,
  "tanya-ai": 4000,
  translate: 5000,
  "koreksi-kalimat": 2000,
};

export function toolInputLimit(slug: string): number {
  return TOOL_INPUT_LIMITS[slug] ?? 10000;
}

/** Contoh siap coba per tool (tombol "Pakai Contoh"). */
export const TOOL_EXAMPLES: Record<string, string> = {
  "cek-ejaan": "Saya pergi ke pasar di pagi hari, lalu membeli sayur-sayuran.",
  "hitung-kata": "Senja turun perlahan. Ia menatap cakrawala, menunggu kapal yang tak kunjung pulang.",
  "analisis-dialog": "\"Kau sudah makan?\" tanya Ibu.\n\"Sudah,\" jawabku pelan. \"Tadi di warung.\"",
  "show-dont-tell": "Ia sangat marah dan sedih. Tangannya gemetar, napasnya memburu, dan ia membanting pintu.",
  "cek-pov": "Aku membuka pintu. Dia menatapku dari seberang ruangan, dan aku tahu ia menyembunyikan sesuatu.",
  puisi: "Senja di tepi danau\nangin membawa rindu\nbulan naik perlahan\nmenemani hatiku",
};

export function toolExample(slug: string): string {
  return TOOL_EXAMPLES[slug] ?? "";
}

// --- Favorit + riwayat (murni) ------------------------------------

export function toggleFavorite(slugs: string[], slug: string): string[] {
  return slugs.includes(slug)
    ? slugs.filter((s) => s !== slug)
    : [...slugs, slug];
}

export function pushHistory(history: string[], slug: string): string[] {
  return [slug, ...history.filter((s) => s !== slug)]
    .slice(0, TOOL_HISTORY_MAX);
}

export function parseStringList(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.filter((x): x is string =>
      typeof x === "string" && /^[a-z0-9][a-z0-9-]{0,79}$/.test(x));
  } catch {
    return [];
  }
}

// --- Simpan hasil tamu -> klaim login ------------------------------

export function parseToolSaves(raw: string | null): ToolSaveRecord[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.filter((x): x is ToolSaveRecord => {
      if (!x || typeof x !== "object") return false;
      const r = x as Record<string, unknown>;
      return typeof r.toolSlug === "string" &&
        typeof r.resultText === "string" &&
        r.resultText.trim() !== "";
    }).slice(0, TOOL_SAVES_MAX);
  } catch {
    return [];
  }
}

export function addToolSave(
  saves: ToolSaveRecord[], save: ToolSaveRecord,
): ToolSaveRecord[] {
  return [save, ...saves].slice(0, TOOL_SAVES_MAX);
}

/** Payload klaim ke POST /akspen-tool-saves/claim. */
export function toolSavesClaimPayload(saves: ToolSaveRecord[]) {
  return {
    saves: saves.slice(0, TOOL_SAVES_MAX).map((s) => ({
      tool_slug: s.toolSlug,
      title: s.title.slice(0, 200),
      input_text: s.inputText.slice(0, 20000),
      result_text: s.resultText.slice(0, 20000),
    })),
  };
}

// --- Pending flashcard tamu -> terbawa login ------------------------

export function parsePendingFlashcards(
  raw: string | null,
): PendingFlashcard[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.filter((x): x is PendingFlashcard => {
      if (!x || typeof x !== "object") return false;
      const r = x as Record<string, unknown>;
      return typeof r.word === "string" && r.word.trim() !== "" &&
        typeof r.meaning === "string" && r.meaning.trim() !== "" &&
        typeof r.language === "string";
    }).slice(0, 100);
  } catch {
    return [];
  }
}

export function queuePendingFlashcard(
  queue: PendingFlashcard[], card: PendingFlashcard,
): PendingFlashcard[] {
  const key = `${card.language}:${card.word.trim().toLowerCase()}`;
  const rest = queue.filter(
    (c) => `${c.language}:${c.word.trim().toLowerCase()}` !== key);
  return [...rest, card].slice(-100);
}

// --- Pencarian fuzzy bersama ----------------------------------------

export function normalizeSearchText(text: string): string {
  return text.toLowerCase().normalize("NFD")
    .replace(/[̀-ͯ]/g, "").trim().replace(/\s+/g, " ");
}

export function editDistance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j] + 1, cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev.splice(0, prev.length, ...cur);
  }
  return prev[b.length];
}

/** Skor cocok 0-100; fuzzy typo 1-2 huruf tetap dapat skor. */
export function fuzzyScore(query: string, candidate: string): number {
  const q = normalizeSearchText(query);
  const c = normalizeSearchText(candidate);
  if (!q) return 1;
  if (c === q) return 100;
  if (c.startsWith(q)) return 80;
  if (c.includes(q)) return 60;
  if (q.length < 4) return 0;
  const max = q.length >= 8 ? 2 : 1;
  let best = Infinity;
  for (const word of c.split(" ")) {
    best = Math.min(best, editDistance(q, word));
  }
  best = Math.min(best, editDistance(q, c));
  return best <= max ? 20 - best * 5 : 0;
}

export function fuzzyFilter<T>(
  items: T[], query: string, textOf: (item: T) => string,
): T[] {
  const q = query.trim();
  if (!q) return items;
  return items
    .map((item) => ({ item, score: fuzzyScore(q, textOf(item)) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.item);
}

// --- I/O localStorage (browser saja) --------------------------------

function readKey(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeKey(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch { /* penyimpanan penuh/diblokir: abaikan */ }
}

export function loadToolFavorites(): string[] {
  return parseStringList(readKey(TOOL_FAVORITES_KEY));
}

export function saveToolFavorites(slugs: string[]): void {
  writeKey(TOOL_FAVORITES_KEY, JSON.stringify(slugs));
}

export function loadToolHistory(): string[] {
  return parseStringList(readKey(TOOL_HISTORY_KEY));
}

export function recordToolVisit(slug: string): string[] {
  const next = pushHistory(loadToolHistory(), slug);
  writeKey(TOOL_HISTORY_KEY, JSON.stringify(next));
  return next;
}

export function loadGuestToolSaves(): ToolSaveRecord[] {
  return parseToolSaves(readKey(TOOL_SAVES_KEY));
}

export function saveGuestToolSave(save: ToolSaveRecord): void {
  writeKey(TOOL_SAVES_KEY,
    JSON.stringify(addToolSave(loadGuestToolSaves(), save)));
}

export function clearGuestToolSaves(): void {
  try {
    window.localStorage.removeItem(TOOL_SAVES_KEY);
  } catch { /* abaikan */ }
}

export function loadPendingFlashcards(): PendingFlashcard[] {
  return parsePendingFlashcards(readKey(PENDING_FLASHCARDS_KEY));
}

export function queueGuestFlashcard(card: PendingFlashcard): void {
  writeKey(PENDING_FLASHCARDS_KEY, JSON.stringify(
    queuePendingFlashcard(loadPendingFlashcards(), card)));
}

export function savePendingFlashcards(cards: PendingFlashcard[]): void {
  writeKey(PENDING_FLASHCARDS_KEY, JSON.stringify(cards));
}

export function clearPendingFlashcards(): void {
  try {
    window.localStorage.removeItem(PENDING_FLASHCARDS_KEY);
  } catch { /* abaikan */ }
}
