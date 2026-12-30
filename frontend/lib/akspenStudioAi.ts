// AI Studio Sastra: panel AI editor berkkonteks karya.
// Kontrak backend POST /api/v1/author/novels/{slug}/studio-ai
// Konteks karya/bab/tokoh/worldbuilding diambil server dari
// DB; klien hanya mengirim aksi + cuplikan draf/seleksi.

import { ApiError, authFetch } from "./api";
import { NOVEL_AI_TIMEOUT_MS } from "./akspenNovelAi";

export const STUDIO_AI_ACTIONS = [
  { id: "lanjut", label: "Lanjutkan", words: true },
  { id: "revisi", label: "Revisi", words: false },
  { id: "dialog", label: "Dialog", words: true },
  { id: "outline", label: "Outline Berikutnya", words: false },
  { id: "bab-berikutnya", label: "Bab Berikutnya", words: true },
] as const;

export type StudioAiAction = (typeof STUDIO_AI_ACTIONS)[number]["id"];

export const STUDIO_AI_WORD_OPTIONS = [300, 500, 1000, 2000, 3000] as const;

export interface StudioAiResult {
  text: string;
  remaining: number | null;
  contextLabel: string;
  createdChapter: { number: number; title: string; words: number } | null;
  saveFailed: boolean;
}

export async function requestStudioAi(
  slug: string,
  body: {
    action: StudioAiAction;
    chapterNumber: number | null;
    selection: string;
    draftExcerpt: string;
    instruction: string;
    words: number;
  },
): Promise<StudioAiResult> {
  const data = await authFetch<{
    reply?: string;
    usage?: { remaining?: number | null };
    created_chapter?: { number?: number; title?: string; words?: number };
    save_failed?: boolean;
    context?: {
      title?: string;
      chapter_title?: string;
      chapters?: number;
      has_bible?: boolean;
      has_documents?: boolean;
    };
  }>(
    `/api/v1/author/novels/${encodeURIComponent(slug)}/studio-ai`,
    {
      method: "POST",
      body: JSON.stringify({
        action: body.action,
        chapter_number: body.chapterNumber ?? 0,
        selection: body.selection.slice(0, 12000),
        draft_excerpt: body.draftExcerpt.slice(-12000),
        instruction: body.instruction.trim().slice(0, 1000),
        words: body.words,
      }),
    },
    NOVEL_AI_TIMEOUT_MS,
  );
  const text = (data.reply ?? "").trim();
  if (!text) throw new Error("Hasil AI kosong.");
  const ctx = data.context;
  const parts = [
    ctx?.title,
    ctx?.chapter_title,
    ctx?.chapters ? `${ctx.chapters} bab` : "",
    ctx?.has_bible ? "tokoh & istilah" : "",
    ctx?.has_documents ? "outline/worldbuilding" : "",
  ].filter(Boolean);
  return {
    text,
    remaining:
      typeof data.usage?.remaining === "number"
        ? data.usage.remaining
        : null,
    contextLabel: parts.join(" · "),
    createdChapter:
      typeof data.created_chapter?.number === "number"
        ? {
            number: data.created_chapter.number,
            title: data.created_chapter.title ?? "Bab Baru",
            words: data.created_chapter.words ?? 0,
          }
        : null,
    saveFailed: data.save_failed === true,
  };
}

export function studioAiErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return "Sesi kamu berakhir. Masuk lagi, lalu coba lagi.";
    if (err.status === 403)
      return "AI Studio hanya buat pemilik karya ini.";
    if (err.status === 404) return "Karya tidak ditemukan.";
    if (err.status === 429)
      return "Kuota AI kamu hari ini sudah habis. Coba lagi besok, ya.";
    if (err.status === 503)
      return "AI belum dikonfigurasi admin. Coba lagi nanti.";
    if (err.status === 502)
      return "Layanan AI sedang bermasalah. Tunggu sebentar, lalu coba lagi. Kuota kamu tidak terpotong buat percobaan yang gagal ini.";
    if (err.code === "timeout")
      return "Prosesnya kelamaan. Coba lagi, atau pilih jumlah kata lebih pendek.";
    if (err.status === 400)
      return "Ada isian yang belum pas. Periksa teks terpilih, arahan, dan jumlah kata.";
  }
  if (err instanceof TypeError)
    return "Koneksi ke server putus. Periksa internet kamu, lalu coba lagi.";
  return "Permintaan gagal. Coba lagi sebentar lagi.";
}
