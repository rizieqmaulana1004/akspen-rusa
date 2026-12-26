// Flashcard SRS + catatan kosakata pribadi (Tools Bahasa
// Asing tahap 1): data member tersimpan di akun backend VPS
// utama (000121), bukan localStorage dan bukan panel mana
// pun. Jadwal SM-2 dihitung server; client hanya mengirim
// nilai ingatan. authFetch membawa cookie sesi + CSRF.

import { authFetch } from "./api";

export interface Flashcard {
  id: string;
  language: string;
  word: string;
  meaning: string;
  example: string;
  note: string;
  source: string;
  deck: string;
  cardType: "basic" | "cloze";
  repetitions: number;
  easeFactor: number;
  intervalDays: number;
  lapses: number;
  dueAt: string;
  lastReviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VocabNote {
  id: string;
  language: string;
  title: string;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface FlashcardInput {
  language: string;
  word: string;
  meaning: string;
  example?: string;
  note?: string;
  source?: "manual" | "kamus" | "fonetik" | "konjugasi";
  deck?: string;
  card_type?: "basic" | "cloze";
}

export interface SrsDaily {
  newLimit: number;
  reviewLimit: number;
  newUsed: number;
  reviewUsed: number;
  newRemaining: number;
  reviewRemaining: number;
}

export interface FlashcardDeck {
  name: string;
  total: number;
  due: number;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

export function normalizeFlashcard(raw: unknown): Flashcard | null {
  const r = asRecord(raw);
  if (!r || !str(r.id) || !str(r.word)) return null;
  return {
    id: str(r.id),
    language: str(r.language) || "en",
    word: str(r.word),
    meaning: str(r.meaning),
    example: str(r.example),
    note: str(r.note),
    source: str(r.source) || "manual",
    deck: str(r.deck) || "Umum",
    cardType: r.card_type === "cloze" ? "cloze" : "basic",
    repetitions: num(r.repetitions),
    easeFactor: num(r.ease_factor) || 2.5,
    intervalDays: num(r.interval_days),
    lapses: num(r.lapses),
    dueAt: str(r.due_at),
    lastReviewedAt: typeof r.last_reviewed_at === "string"
      ? r.last_reviewed_at : null,
    createdAt: str(r.created_at),
    updatedAt: str(r.updated_at),
  };
}

export function normalizeVocabNote(raw: unknown): VocabNote | null {
  const r = asRecord(raw);
  if (!r || !str(r.id) || !str(r.title)) return null;
  return {
    id: str(r.id),
    language: str(r.language) || "en",
    title: str(r.title),
    body: str(r.body),
    createdAt: str(r.created_at),
    updatedAt: str(r.updated_at),
  };
}

export interface FlashcardList {
  cards: Flashcard[];
  dueCount: number;
  total: number;
  decks: FlashcardDeck[];
  daily: SrsDaily | null;
}

function normalizeDaily(raw: unknown): SrsDaily | null {
  const r = asRecord(raw);
  if (!r) return null;
  return {
    newLimit: num(r.new_limit), reviewLimit: num(r.review_limit),
    newUsed: num(r.new_used), reviewUsed: num(r.review_used),
    newRemaining: num(r.new_remaining),
    reviewRemaining: num(r.review_remaining),
  };
}

/** Sisi depan kartu cloze: {{...}} disembunyikan. */
export function clozePrompt(text: string): string {
  return text.replace(/\{\{[^}]*\}\}/g, "[...]");
}

export function clozeAnswer(text: string): string {
  return text.replace(/\{\{/g, "").replace(/\}\}/g, "");
}

/** Parse impor TSV/CSV sederhana: kata<TAB>arti<TAB>contoh
 *  per baris (format Anki dasar), atau JSON {cards:[...]}. */
export function parseFlashcardImportText(
  text: string, language: string, deck: string,
): FlashcardInput[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const data: unknown = JSON.parse(trimmed);
      const list = Array.isArray(data)
        ? data
        : (asRecord(data)?.cards as unknown[] | undefined) ?? [];
      return list.flatMap((item) => {
        const r = asRecord(item);
        if (!r || !str(r.word) || !str(r.meaning)) return [];
        return [{
          language: str(r.language) || language,
          word: str(r.word), meaning: str(r.meaning),
          example: str(r.example) || undefined,
          note: str(r.note) || undefined,
          deck: str(r.deck) || deck || undefined,
          card_type: r.card_type === "cloze" ? "cloze" as const : "basic" as const,
        }];
      });
    } catch {
      return [];
    }
  }
  return trimmed.split("\n").flatMap((line) => {
    const parts = line.split("\t").length > 1
      ? line.split("\t") : line.split(";");
    const [word, meaning, example] = parts.map((x) => x.trim());
    if (!word || !meaning) return [];
    return [{
      language, word, meaning,
      example: example || undefined,
      deck: deck || undefined,
      card_type: (word + (example ?? "")).includes("{{")
        ? "cloze" as const : "basic" as const,
    }];
  });
}

export function flashcardsToTsv(cards: FlashcardInput[]): string {
  return cards.map((c) =>
    [c.word, c.meaning, c.example ?? ""].join("\t")).join("\n");
}

export async function fetchFlashcards(opts: {
  language?: string;
  q?: string;
  due?: boolean;
  limit?: number;
  deck?: string;
} = {}): Promise<FlashcardList> {
  const params = new URLSearchParams();
  if (opts.language) params.set("language", opts.language);
  if (opts.deck) params.set("deck", opts.deck);
  if (opts.q) params.set("q", opts.q);
  if (opts.due) params.set("due", "1");
  if (opts.limit) params.set("limit", String(opts.limit));
  const qs = params.toString();
  const data = await authFetch<unknown>(
    `/api/v1/akspen-flashcards${qs ? `?${qs}` : ""}`,
  );
  const root = asRecord(data);
  const list = Array.isArray(root?.cards) ? root.cards : [];
  return {
    cards: list
      .map(normalizeFlashcard)
      .filter((c): c is Flashcard => c !== null),
    dueCount: num(root?.due_count),
    total: num(root?.total),
    decks: (Array.isArray(root?.decks) ? root.decks : []).flatMap(
      (d) => {
        const r = asRecord(d);
        return r && str(r.name)
          ? [{ name: str(r.name), total: num(r.total), due: num(r.due) }]
          : [];
      }),
    daily: normalizeDaily(root?.daily),
  };
}

export async function createFlashcard(
  input: FlashcardInput,
): Promise<Flashcard> {
  const data = await authFetch<unknown>("/api/v1/akspen-flashcards", {
    method: "POST",
    body: JSON.stringify(input),
  });
  const card = normalizeFlashcard(asRecord(data)?.card);
  if (!card) throw new Error("Respons kartu tidak terbaca.");
  return card;
}

export async function updateFlashcard(
  id: string,
  patch: Partial<FlashcardInput>,
): Promise<Flashcard> {
  const data = await authFetch<unknown>(
    `/api/v1/akspen-flashcards/${encodeURIComponent(id)}`,
    { method: "PATCH", body: JSON.stringify(patch) },
  );
  const card = normalizeFlashcard(asRecord(data)?.card);
  if (!card) throw new Error("Respons kartu tidak terbaca.");
  return card;
}

export async function deleteFlashcard(id: string): Promise<void> {
  await authFetch<unknown>(
    `/api/v1/akspen-flashcards/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
}

/** Nilai ingatan SM-2: 1 lupa, 3 sulit, 4 ingat, 5 mudah. */
export type ReviewGrade = 1 | 3 | 4 | 5;

export async function reviewFlashcard(
  id: string,
  grade: ReviewGrade,
): Promise<Flashcard> {
  const data = await authFetch<unknown>(
    `/api/v1/akspen-flashcards/${encodeURIComponent(id)}/review`,
    { method: "POST", body: JSON.stringify({ grade }) },
  );
  const card = normalizeFlashcard(asRecord(data)?.card);
  if (!card) throw new Error("Respons kartu tidak terbaca.");
  return card;
}

export async function fetchVocabNotes(opts: {
  language?: string;
  q?: string;
} = {}): Promise<VocabNote[]> {
  const params = new URLSearchParams();
  if (opts.language) params.set("language", opts.language);
  if (opts.q) params.set("q", opts.q);
  const qs = params.toString();
  const data = await authFetch<unknown>(
    `/api/v1/akspen-vocab-notes${qs ? `?${qs}` : ""}`,
  );
  const list = asRecord(data)?.notes;
  return (Array.isArray(list) ? list : [])
    .map(normalizeVocabNote)
    .filter((n): n is VocabNote => n !== null);
}

export async function createVocabNote(input: {
  language: string;
  title: string;
  body: string;
}): Promise<VocabNote> {
  const data = await authFetch<unknown>("/api/v1/akspen-vocab-notes", {
    method: "POST",
    body: JSON.stringify(input),
  });
  const note = normalizeVocabNote(asRecord(data)?.note);
  if (!note) throw new Error("Respons catatan tidak terbaca.");
  return note;
}

export async function updateVocabNote(
  id: string,
  patch: Partial<{ language: string; title: string; body: string }>,
): Promise<VocabNote> {
  const data = await authFetch<unknown>(
    `/api/v1/akspen-vocab-notes/${encodeURIComponent(id)}`,
    { method: "PATCH", body: JSON.stringify(patch) },
  );
  const note = normalizeVocabNote(asRecord(data)?.note);
  if (!note) throw new Error("Respons catatan tidak terbaca.");
  return note;
}

export async function deleteVocabNote(id: string): Promise<void> {
  await authFetch<unknown>(
    `/api/v1/akspen-vocab-notes/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
}

/** Pesan error Bahasa Indonesia dari kode backend flashcard. */
export function flashcardErrorMessage(err: unknown): string {
  const code = String(
    (err as { code?: unknown; error?: unknown })?.code ??
      (err as { error?: unknown })?.error ?? "",
  );
  const status = (err as { status?: unknown })?.status;
  if (code.includes("flashcard_exists")) {
    return "Kata itu sudah ada di flashcard-mu untuk bahasa ini.";
  }
  if (code.includes("flashcard_limit_reached")) {
    return "Flashcard-mu sudah penuh. Hapus kartu lama dulu.";
  }
  if (code.includes("vocab_note_limit_reached")) {
    return "Catatan kosakatamu sudah penuh. Hapus catatan lama dulu.";
  }
  if (status === 401) return "Masuk dulu supaya tersimpan di akunmu.";
  if (status === 404) return "Kartu/catatan itu sudah tidak ada.";
  return "Belum bisa disimpan. Coba lagi sebentar.";
}


export async function fetchSrsSettings(): Promise<{
  dailyNewLimit: number; dailyReviewLimit: number; daily: SrsDaily | null;
}> {
  const data = await authFetch<unknown>("/api/v1/akspen-srs-settings");
  const root = asRecord(data);
  const settings = asRecord(root?.settings);
  return {
    dailyNewLimit: num(settings?.daily_new_limit) || 20,
    dailyReviewLimit: num(settings?.daily_review_limit) || 200,
    daily: normalizeDaily(root?.daily),
  };
}

export async function updateSrsSettings(
  dailyNewLimit: number, dailyReviewLimit: number,
): Promise<void> {
  await authFetch<unknown>("/api/v1/akspen-srs-settings", {
    method: "PUT",
    body: JSON.stringify({
      daily_new_limit: dailyNewLimit,
      daily_review_limit: dailyReviewLimit,
    }),
  });
}

export async function importFlashcards(
  cards: FlashcardInput[],
): Promise<{ imported: number; skipped: number; errors: number }> {
  const data = await authFetch<unknown>("/api/v1/akspen-flashcards/import", {
    method: "POST",
    body: JSON.stringify({ cards }),
  });
  const root = asRecord(data);
  return {
    imported: num(root?.imported),
    skipped: num(root?.skipped_duplicates),
    errors: Array.isArray(root?.errors) ? root.errors.length : 0,
  };
}

export async function exportFlashcards(): Promise<FlashcardInput[]> {
  const data = await authFetch<unknown>("/api/v1/akspen-flashcards/export");
  const list = asRecord(data)?.cards;
  if (!Array.isArray(list)) return [];
  return list.flatMap((item) => {
    const r = asRecord(item);
    if (!r || !str(r.word)) return [];
    return [{
      language: str(r.language) || "en",
      word: str(r.word), meaning: str(r.meaning),
      example: str(r.example) || undefined,
      note: str(r.note) || undefined,
      deck: str(r.deck) || undefined,
      card_type: r.card_type === "cloze" ? "cloze" as const : "basic" as const,
    }];
  });
}
