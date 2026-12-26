// Analisis Admin AKSPEN RUSA (member): kontrak backend
//   POST /api/v1/akspen-analysis-requests
//        { kind, mode, title, work_title, chapter_title,
//          text, note, ai_result }
//   GET  /api/v1/akspen-analysis-requests        (milik sendiri)
//   GET  /api/v1/akspen-analysis-requests/:id
//   POST /api/v1/akspen-analysis-requests/:id/reassess
// kind: bab|dialog|narasi, mode: ai|admin|both.
// ai_result = balasan AI mentah (string format AiResultCard)
// atau objek penilaian terstruktur; hasil admin dibaca
// defensif dari beberapa nama field yang masuk akal supaya
// beda nama tidak mengosongkan UI riwayat/perbandingan.
// File ini murni (tanpa api.ts) supaya bisa diuji node --test;
// panggilan API ada di lib/akspenAnalysis.ts.

export type AnalysisKind = "bab" | "dialog" | "narasi";
export type AnalysisMode = "ai" | "admin" | "both";
export type AnalysisStatus = "pending" | "reviewing" | "done" | "rejected";

export const ANALYSIS_KIND_LABEL: Record<AnalysisKind, string> = {
  bab: "Analisis Bab",
  dialog: "Analisis Dialog",
  narasi: "Analisis Narasi",
};

export const ANALYSIS_MODE_LABEL: Record<AnalysisMode, string> = {
  ai: "Dinilai AI",
  admin: "Dinilai Admin",
  both: "AI + Admin",
};

export const ANALYSIS_STATUS_LABEL: Record<AnalysisStatus, string> = {
  pending: "Menunggu",
  reviewing: "Dinilai",
  done: "Selesai",
  rejected: "Ditolak",
};

export interface RubricAspect {
  name: string;
  score: number;
  max: number;
  note: string;
}

export interface SectionComment {
  /** Bagian/kutipan yang dikomentari (boleh kosong). */
  section: string;
  comment: string;
}

export interface Assessment {
  score: number | null;
  summary: string;
  strengths: string[];
  problems: string[];
  suggestions: string[];
  rubric: RubricAspect[];
  sectionComments: SectionComment[];
  reviewer: string;
}

export interface AnalysisRequestItem {
  id: string;
  kind: AnalysisKind;
  mode: AnalysisMode;
  status: AnalysisStatus;
  title: string;
  workTitle: string;
  chapterTitle: string;
  text: string;
  note: string;
  /** Balasan AI mentah bila ai_result berupa string. */
  aiRaw: string;
  /** Penilaian AI terstruktur bila ai_result berupa objek. */
  ai: Assessment | null;
  admin: Assessment | null;
  rejectReason: string;
  reassessCount: number;
  createdAt: string | null;
  updatedAt: string | null;
  reviewedAt: string | null;
}

export interface CreateAnalysisPayload {
  kind: AnalysisKind;
  mode: AnalysisMode;
  title: string;
  workTitle: string;
  chapterTitle: string;
  text: string;
  note: string;
  aiResult: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function str(...values: unknown[]): string {
  for (const v of values) {
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
  }
  return "";
}

function num(...values: unknown[]): number | null {
  for (const v of values) {
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && v.trim() && Number.isFinite(Number(v))) {
      return Number(v);
    }
  }
  return null;
}

/** Daftar poin dari array string/objek atau string per baris. */
function pointList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((v) => {
        if (typeof v === "string") return v.trim();
        const r = asRecord(v);
        return r ? str(r.text, r.point, r.comment, r.note, r.title) : "";
      })
      .filter(Boolean);
  }
  if (typeof value === "string" && value.trim()) {
    return value
      .split("\n")
      .map((line) => line.replace(/^\s*(?:[-•–]|\d+[.)])\s+/, "").trim())
      .filter(Boolean);
  }
  return [];
}

function rubricList(value: unknown): {
  items: RubricAspect[];
  complete: boolean;
} {
  const out: RubricAspect[] = [];
  let complete = true;
  const push = (name: string, raw: unknown) => {
    const r = asRecord(raw);
    const score = r ? num(r.score, r.value, r.nilai, r.skor) : num(raw);
    if (!name.trim()) return;
    if (score === null) {
      complete = false;
      return;
    }
    const max = (r ? num(r.max, r.max_score, r.maks) : null) ?? 100;
    out.push({
      name: name.trim(),
      score: Math.max(0, Math.min(max, score)),
      max: max > 0 ? max : 100,
      note: r ? str(r.note, r.comment, r.catatan) : "",
    });
  };
  if (Array.isArray(value)) {
    for (const entry of value) {
      const r = asRecord(entry);
      if (r) push(str(r.name, r.label, r.aspect, r.aspek, r.title), r);
    }
  } else {
    const map = asRecord(value);
    if (map) for (const [name, raw] of Object.entries(map)) push(name, raw);
  }
  return { items: out, complete: complete && out.length > 0 };
}

function sectionCommentList(value: unknown): SectionComment[] {
  if (!Array.isArray(value)) return [];
  const out: SectionComment[] = [];
  for (const entry of value) {
    if (typeof entry === "string" && entry.trim()) {
      out.push({ section: "", comment: entry.trim() });
      continue;
    }
    const r = asRecord(entry);
    if (!r) continue;
    const comment = str(r.comment, r.note, r.text, r.komentar, r.isi);
    if (!comment) continue;
    out.push({
      section: str(
        r.section, r.part, r.bagian, r.quote, r.excerpt, r.kutipan, r.title,
      ),
      comment,
    });
  }
  return out;
}

/** Normalisasi satu penilaian (AI terstruktur / admin). */
export function normalizeAssessment(value: unknown): Assessment | null {
  const r = asRecord(value);
  if (!r) return null;
  const { items: rubric, complete: rubricComplete } = rubricList(
    r.rubric ?? r.aspects ?? r.aspect_scores ?? r.scores ?? r.rubrik,
  );
  // Rubrik admin 5 aspek x maks 20: totalnya skor keseluruhan
  // bila backend tidak mengirim skor total tersendiri.
  const rubricTotal = rubricComplete
    ? Math.round(
        (rubric.reduce((sum, a) => sum + a.score, 0) /
          rubric.reduce((sum, a) => sum + a.max, 0)) *
          100,
      )
    : null;
  const scoreRaw = num(
    r.score, r.total_score, r.overall_score, r.skor, r.nilai,
  ) ?? rubricTotal;
  const assessment: Assessment = {
    score: scoreRaw === null ? null : Math.max(0, Math.min(100, scoreRaw)),
    summary: str(r.summary, r.ringkasan, r.conclusion, r.kesimpulan, r.overview),
    strengths: pointList(r.strengths ?? r.kekuatan ?? r.kelebihan),
    problems: pointList(
      r.problems ?? r.masalah ?? r.weaknesses ?? r.kelemahan,
    ),
    suggestions: pointList(
      r.suggestions ?? r.saran ?? r.recommendations ?? r.langkah_revisi,
    ),
    rubric,
    sectionComments: sectionCommentList(
      r.section_comments ?? r.comments ?? r.per_section ??
        r.komentar_bagian ?? r.annotations,
    ),
    reviewer: str(
      r.reviewer, r.reviewer_name, r.admin_name, r.dinilai_oleh,
      asRecord(r.reviewer)?.name, asRecord(r.admin)?.name,
    ),
  };
  // Rubrik template skor 0 tanpa isi lain = belum dinilai,
  // bukan hasil sungguhan.
  const rubricTemplateOnly =
    assessment.rubric.length > 0 &&
    assessment.rubric.every((a) => a.score === 0) &&
    !assessment.summary && !assessment.strengths.length &&
    !assessment.problems.length && !assessment.suggestions.length &&
    !assessment.sectionComments.length;
  const empty = rubricTemplateOnly ||
    (assessment.score === null && !assessment.summary &&
      !assessment.strengths.length && !assessment.problems.length &&
      !assessment.suggestions.length && !assessment.rubric.length &&
      !assessment.sectionComments.length);
  return empty ? null : assessment;
}

function normalizeStatus(value: unknown): AnalysisStatus {
  const s = String(value ?? "").toLowerCase().trim();
  if (["reviewing", "in_review", "in_progress", "processing", "claimed",
    "dinilai", "sedang_dinilai"].includes(s)) return "reviewing";
  if (["done", "completed", "complete", "finished", "selesai",
    "approved"].includes(s)) return "done";
  if (["rejected", "declined", "ditolak"].includes(s)) return "rejected";
  // "menunggu"/"pending"/"queued" dan nilai tak dikenal = antre.
  return "pending";
}

function normalizeKind(value: unknown): AnalysisKind {
  const s = String(value ?? "").toLowerCase().trim();
  return s === "dialog" || s === "narasi" ? s : "bab";
}

function normalizeMode(value: unknown): AnalysisMode {
  const s = String(value ?? "").toLowerCase().trim();
  return s === "admin" || s === "both" ? s : "ai";
}

/** Normalisasi satu permintaan analisis dari respons API. */
export function normalizeAnalysisRequest(
  value: unknown,
): AnalysisRequestItem | null {
  const root = asRecord(value);
  const r = asRecord(root?.request) ?? asRecord(root?.item) ??
    asRecord(root?.data) ?? root;
  if (!r) return null;
  const id = str(r.id, r.request_id);
  if (!id) return null;

  const aiRawValue =
    r.ai_result ?? r.aiResult ?? r.ai_assessment ?? r.ai_reply ??
    r.ai_analysis ?? r.hasil_ai;
  const adminValue =
    r.admin_result ?? r.adminResult ?? r.admin_assessment ?? r.review ??
    r.assessment ?? asRecord(r.result)?.admin;
  const status = normalizeStatus(r.status);
  // Bentuk datar kontrak panel admin: rubric/strengths/problems/
  // suggestions/section_comments langsung di item. Draf yang
  // belum diterbitkan (publish=false, belum selesai) tidak
  // ditampilkan ke member.
  const publishedRaw = r.publish ?? r.published ?? r.is_published;
  const flatAdmin =
    publishedRaw === false && status !== "done"
      ? null
      : normalizeAssessment({
          score: r.admin_score ?? r.total_score,
          summary: r.admin_summary ?? r.summary ?? r.conclusion,
          rubric: r.rubric ?? r.rubrik,
          strengths: r.strengths ?? r.kekuatan,
          problems: r.problems ?? r.masalah,
          suggestions: r.suggestions ?? r.saran,
          section_comments:
            r.section_comments ?? r.komentar_bagian ?? r.comments,
          reviewer: r.reviewer_name ?? r.admin_name,
        });

  return {
    id,
    kind: normalizeKind(r.kind),
    mode: normalizeMode(r.mode),
    status,
    title: str(r.title, r.judul),
    workTitle: str(r.work_title, r.workTitle, r.judul_karya),
    chapterTitle: str(r.chapter_title, r.chapterTitle, r.judul_bab),
    text: typeof r.text === "string" ? r.text : str(r.body, r.content, r.teks, r.isi),
    note: str(r.note, r.member_note, r.catatan),
    aiRaw: typeof aiRawValue === "string" ? aiRawValue.trim() : "",
    ai: normalizeAssessment(aiRawValue),
    admin: normalizeAssessment(adminValue) ?? flatAdmin,
    rejectReason: str(
      r.reject_reason, r.rejection_reason, r.alasan_ditolak,
      status === "rejected" ? r.admin_note : "",
    ),
    reassessCount: Math.max(
      0,
      Math.floor(num(r.reassess_count, r.reassessment_count) ?? 0),
    ),
    createdAt: str(r.created_at, r.createdAt) || null,
    updatedAt: str(r.updated_at, r.updatedAt) || null,
    reviewedAt: str(r.reviewed_at, r.reviewedAt, r.completed_at) || null,
  };
}

/** Normalisasi daftar riwayat (array polos atau terbungkus). */
export function normalizeAnalysisList(data: unknown): AnalysisRequestItem[] {
  const root = asRecord(data);
  const list = Array.isArray(data)
    ? data
    : (root?.items ?? root?.requests ?? root?.data ?? root?.history ??
      root?.analysis_requests ?? []);
  return (Array.isArray(list) ? list : [])
    .map(normalizeAnalysisRequest)
    .filter((i): i is AnalysisRequestItem => i !== null);
}

export function formatAnalysisDate(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("id-ID", {
    day: "numeric", month: "short", year: "numeric",
  });
}
