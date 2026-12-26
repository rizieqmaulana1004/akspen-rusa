// API antrean Analisis Admin (kontrak + normalizer di
// akspenAnalysisAdminCore.ts yang murni/teruji node --test;
// file ini hanya lapisan authFetch-nya).

import { authFetch } from "./api";
import {
  ANALYSIS_STATUSES,
  buildAnalysisPatchBody,
  normalizeAnalysisDetail,
  normalizeAnalysisList,
  type AdminAnalysisRequest,
  type AnalysisReviewInput,
} from "./akspenAnalysisAdminCore";

export * from "./akspenAnalysisAdminCore";

// --- API ---------------------------------------------------------------------

const BASE = "/api/v1/admin/akspen-analysis-requests";

/** Semua status dimuat (filter status di AdminList), satu
 *  permintaan per status sesuai kontrak. Status yang gagal
 *  dimuat dilaporkan terpisah supaya antrean lain tetap
 *  tampil, bukan kosong diam-diam. */
export async function adminListAnalysisRequests(): Promise<{
  items: AdminAnalysisRequest[];
  failedStatuses: string[];
}> {
  const results = await Promise.allSettled(
    ANALYSIS_STATUSES.map(async (status) => {
      const data = await authFetch<unknown>(
        `${BASE}?status=${encodeURIComponent(status)}`,
      );
      return normalizeAnalysisList(data);
    }),
  );
  const byId = new Map<string, AdminAnalysisRequest>();
  const failedStatuses: string[] = [];
  results.forEach((result, index) => {
    if (result.status === "fulfilled") {
      for (const item of result.value) byId.set(item.id, item);
    } else {
      failedStatuses.push(ANALYSIS_STATUSES[index]);
    }
  });
  // Menunggu paling atas (paling lama dulu), lalu dinilai,
  // selesai, ditolak; di dalam status yang sama terbaru dulu
  // kecuali menunggu yang antre FIFO.
  const rank = (status: string) => {
    const index = (ANALYSIS_STATUSES as readonly string[]).indexOf(status);
    return index === -1 ? ANALYSIS_STATUSES.length : index;
  };
  const items = [...byId.values()].sort((a, b) => {
    const byStatus = rank(a.status) - rank(b.status);
    if (byStatus !== 0) return byStatus;
    const timeA = Date.parse(a.createdAt) || 0;
    const timeB = Date.parse(b.createdAt) || 0;
    return a.status === "menunggu" ? timeA - timeB : timeB - timeA;
  });
  return { items, failedStatuses };
}

export async function adminGetAnalysisRequest(
  id: string,
): Promise<AdminAnalysisRequest> {
  const data = await authFetch<unknown>(`${BASE}/${encodeURIComponent(id)}`);
  return normalizeAnalysisDetail(data);
}

export async function adminPatchAnalysisRequest(
  id: string,
  input: AnalysisReviewInput,
): Promise<AdminAnalysisRequest | null> {
  const url = `${BASE}/${encodeURIComponent(id)}`;
  try {
    const data = await authFetch<unknown>(url, {
      method: "PATCH",
      body: JSON.stringify(buildAnalysisPatchBody(input, false)),
    });
    const parsed = normalizeAnalysisDetail(data);
    return parsed.id ? parsed : null;
  } catch (error) {
    // Bentuk poin ditolak validasi (400): coba sekali bentuk
    // teks. Error lain (403/404/500) diteruskan apa adanya.
    const status = (error as { status?: unknown })?.status;
    if (status !== 400) throw error;
    const data = await authFetch<unknown>(url, {
      method: "PATCH",
      body: JSON.stringify(buildAnalysisPatchBody(input, true)),
    });
    const parsed = normalizeAnalysisDetail(data);
    return parsed.id ? parsed : null;
  }
}
