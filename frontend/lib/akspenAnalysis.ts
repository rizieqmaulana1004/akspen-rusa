// Panggilan API Analisis Admin member (kontrak di
// lib/akspenAnalysisCore.ts). authFetch membawa cookie sesi
// + CSRF. Tipe + normalisasi di-re-export supaya komponen
// cukup impor dari satu tempat.

import { ApiError, authFetch } from "./api";
import {
  normalizeAnalysisList,
  normalizeAnalysisRequest,
  type AnalysisRequestItem,
  type CreateAnalysisPayload,
} from "./akspenAnalysisCore";

export * from "./akspenAnalysisCore";

const BASE = "/api/v1/akspen-analysis-requests";

export async function createAnalysisRequest(
  payload: CreateAnalysisPayload,
): Promise<AnalysisRequestItem | null> {
  const data = await authFetch<unknown>(BASE, {
    method: "POST",
    body: JSON.stringify({
      kind: payload.kind,
      mode: payload.mode,
      title: payload.title,
      work_title: payload.workTitle,
      chapter_title: payload.chapterTitle,
      text: payload.text,
      note: payload.note,
      ai_result: payload.aiResult,
    }),
  });
  return normalizeAnalysisRequest(data);
}

export async function listAnalysisRequests(): Promise<AnalysisRequestItem[]> {
  const data = await authFetch<unknown>(BASE);
  return normalizeAnalysisList(data);
}

export async function getAnalysisRequest(
  id: string,
): Promise<AnalysisRequestItem | null> {
  const data = await authFetch<unknown>(
    `${BASE}/${encodeURIComponent(id)}`,
  );
  return normalizeAnalysisRequest(data);
}

export async function reassessAnalysisRequest(
  id: string,
  note = "",
): Promise<AnalysisRequestItem | null> {
  const data = await authFetch<unknown>(
    `${BASE}/${encodeURIComponent(id)}/reassess`,
    {
      method: "POST",
      body: JSON.stringify(note.trim() ? { note: note.trim() } : {}),
    },
  );
  return normalizeAnalysisRequest(data);
}

/** Pesan error ramah Indonesia buat UI member. */
export function analysisErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return "Sesi berakhir. Masuk lagi, lalu coba kirim ulang.";
    if (err.status === 403) return "Kamu belum punya akses buat fitur ini.";
    if (err.status === 404) return "Permintaan analisis tidak ditemukan.";
    if (err.status === 409) {
      return err.message && !/^HTTP/.test(err.message)
        ? err.message
        : "Masih ada permintaan yang sama di antrean. Tunggu selesai dulu.";
    }
    if (err.status === 429) return "Terlalu sering. Tunggu sebentar, lalu coba lagi.";
    if (err.status === 503) return "Fitur analisis belum aktif. Coba lagi nanti.";
    if (err.message && !/^HTTP \d+$/.test(err.message) &&
      !/^[a-z0-9_]+$/.test(err.message)) {
      return err.message;
    }
  }
  return "Gagal terhubung ke server. Coba lagi.";
}
