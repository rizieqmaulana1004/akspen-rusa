// Novel AI premium AKSPEN (wizard /novel-ai): kontrak backend
//   POST /api/v1/akspen-ai/novel
//     { step: "outline", tema, genre, judul }
//     { step: "bab", tema, genre, judul, outline, words }
//   -> { reply | outline | bab, usage?: { remaining } }
// Bentuk balasan dibaca defensif (reply/outline/bab/result/
// content/text, boleh terbungkus data/result) supaya beda nama
// field tidak mengosongkan UI. authFetch membawa cookie sesi +
// CSRF dan refresh sekali saat 401.

import { ApiError, authFetch } from "./api";

// Bab 1.000-3.000 kata bisa makan waktu menit-an di provider
// (Adaption dkk): deadline mutasi bawaan 10 detik dan timeout
// AI biasa 95 detik sama-sama membatalkan request sehat di
// tengah jalan. Khusus Novel AI klien menunggu sampai 300
// detik; UI menampilkan status berjalan + penghitung waktu
// supaya member tahu prosesnya masih hidup.
export const NOVEL_AI_TIMEOUT_MS = 300_000;

export const NOVEL_AI_WORD_OPTIONS = [1000, 2000, 3000] as const;
export const NOVEL_AI_CHAPTER_OPTIONS = [1, 3, 5, 10, 20] as const;
export type NovelAiWordCount = (typeof NOVEL_AI_WORD_OPTIONS)[number];

export interface NovelAiBrief {
  tema: string;
  genre: string;
  judul: string;
}

export interface NovelAiResult {
  text: string;
  remaining: number | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function toRemaining(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.floor(value))
    : null;
}

/** Ambil teks hasil dari balasan apa pun bentuk bungkusnya. */
export function normalizeNovelAiResult(data: unknown): NovelAiResult {
  const root = asRecord(data);
  const nested = asRecord(root?.data) ?? asRecord(root?.result);
  const sources = [root, nested].filter(
    (r): r is Record<string, unknown> => r !== null,
  );
  let text = "";
  for (const source of sources) {
    const found = [
      source.outline,
      source.bab,
      source.reply,
      source.result,
      source.content,
      source.text,
      source.message,
    ].find(
      (v): v is string => typeof v === "string" && v.trim().length > 0,
    );
    if (found) {
      text = found.trim();
      break;
    }
  }
  if (!text) throw new Error("Hasil AI kosong.");
  let remaining: number | null = null;
  for (const source of sources) {
    remaining =
      toRemaining(asRecord(source.usage)?.remaining) ??
      toRemaining(source.remaining);
    if (remaining !== null) break;
  }
  return { text, remaining };
}

async function postNovelAi(body: Record<string, unknown>): Promise<NovelAiResult> {
  const data = await authFetch<unknown>(
    "/api/v1/akspen-ai/novel",
    { method: "POST", body: JSON.stringify(body) },
    NOVEL_AI_TIMEOUT_MS,
  );
  return normalizeNovelAiResult(data);
}

/** Langkah outline otomatis: AI menyusun outline dari brief. */
export function requestNovelAiOutline(
  brief: NovelAiBrief & { chapters?: number },
): Promise<NovelAiResult> {
  return postNovelAi({
    step: "outline",
    tema: brief.tema.trim(),
    genre: brief.genre.trim(),
    judul: brief.judul.trim(),
    chapters: brief.chapters ?? 0,
  });
}

/** Langkah bab: AI menulis satu bab utuh dari outline final. */
export function requestNovelAiBab(
  brief: NovelAiBrief & {
    outline: string;
    jumlahKata: NovelAiWordCount;
    chapterNumber?: number;
    chapters?: number;
    previous?: string;
  },
): Promise<NovelAiResult> {
  return postNovelAi({
    step: "bab",
    tema: brief.tema.trim(),
    genre: brief.genre.trim(),
    judul: brief.judul.trim(),
    outline: brief.outline.trim().slice(0, 12000),
    words: brief.jumlahKata,
    chapter_number: brief.chapterNumber ?? 0,
    chapters: brief.chapters ?? 0,
    previous: (brief.previous ?? "").slice(-10000),
  });
}

/**
 * Terjemahkan error API jadi bahasa manusia. Kode mesin
 * (ai_not_configured, ai_daily_limit_reached, dst) tidak pernah
 * tampil mentah ke member; pesan backend yang sudah berbahasa
 * manusia diteruskan apa adanya.
 */
export function novelAiErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    const code = err.code;
    if (err.status === 401 || code === "unauthorized") {
      return "Sesi kamu berakhir. Masuk lagi, lalu coba buat novelnya.";
    }
    if (
      err.status === 403 &&
      (code.includes("premium") || code === "forbidden")
    ) {
      return "Novel AI adalah fitur Premium AI. Akun kamu belum bisa memakainya, hubungi admin AKSPEN RUSA buat mengaktifkan premium.";
    }
    if (err.status === 429 || code.includes("limit") || code.includes("quota")) {
      return "Kuota AI kamu hari ini sudah habis. Coba lagi besok, ya.";
    }
    if (err.status === 503 && code === "ai_not_configured") {
      return "Novel AI belum dikonfigurasi admin. Coba lagi nanti, atau kabari admin AKSPEN RUSA.";
    }
    if (err.status === 502 || code === "ai_upstream_error") {
      return "Layanan AI sedang bermasalah di sisi penyedia. Tunggu sebentar, lalu coba lagi. Kuota kamu tidak terpotong buat percobaan yang gagal ini.";
    }
    if (code === "timeout") {
      return "Prosesnya kelamaan dan berhenti di tengah jalan. Coba lagi, atau pilih jumlah kata yang lebih pendek.";
    }
    if (err.status === 400) {
      // Pesan backend yang manusiawi diteruskan; kode mesin
      // (invalid_tema dkk) diganti arahan umum.
      if (err.message && err.message !== code && !err.message.includes("_")) {
        return err.message;
      }
      return "Ada isian yang belum pas. Periksa lagi tema, genre, judul, dan outline kamu, lalu coba lagi.";
    }
    if (err.status >= 500) {
      return "Server AKSPEN RUSA sedang bermasalah. Coba lagi sebentar lagi.";
    }
    if (err.message && err.message !== code && !err.message.includes("_")) {
      return err.message;
    }
    return "Permintaan gagal. Coba lagi sebentar lagi.";
  }
  if (err instanceof TypeError) {
    return "Koneksi ke server putus. Periksa internet kamu, lalu coba lagi.";
  }
  if (err instanceof Error && err.message === "Hasil AI kosong.") {
    return "AI mengembalikan hasil kosong. Coba lagi, ya.";
  }
  return "Permintaan gagal. Coba lagi sebentar lagi.";
}
