// Panel Admin Analisis Admin AKSPEN RUSA: antrean permintaan
// analisis member (Analisis Bab/Dialog/Narasi versi dinilai
// admin manusia). Kontrak backend:
//   GET   /api/v1/admin/akspen-analysis-requests?status=menunggu|dinilai|selesai|ditolak
//   GET   /api/v1/admin/akspen-analysis-requests/:id
//   PATCH /api/v1/admin/akspen-analysis-requests/:id
//         {status, rubric:[{aspect,score,max}], strengths,
//          problems, suggestions,
//          section_comments:[{quote,comment}], publish}
// Izin: analysis_manage (Super User/Admin Utama semua).
//
// Bentuk field GET belum terkunci saat frontend ini ditulis
// (backend dikerjakan paralel), jadi normalizer di bawah
// toleran alias snake_case yang wajar (body/text/content,
// user/member, ai_result/ai_reply, strengths string atau
// string[]). PATCH mengirim strengths/problems/suggestions
// sebagai string[] (satu poin per baris); bila backend
// menolak bentuk itu (400), dicoba sekali lagi sebagai teks
// gabungan baris — dua-duanya bentuk yang sama-sama masuk
// akal untuk kontrak di atas.

export type AnalysisKind = "bab" | "dialog" | "narasi" | string;
export type AnalysisStatus =
  | "menunggu"
  | "dinilai"
  | "selesai"
  | "ditolak"
  | string;

export const ANALYSIS_STATUSES = [
  "menunggu",
  "dinilai",
  "selesai",
  "ditolak",
] as const;

export const ANALYSIS_STATUS_LABEL: Record<string, string> = {
  menunggu: "Menunggu",
  dinilai: "Dinilai (Draf)",
  selesai: "Selesai",
  ditolak: "Ditolak",
};

export const ANALYSIS_KIND_LABEL: Record<string, string> = {
  bab: "Analisis Bab",
  dialog: "Analisis Dialog",
  narasi: "Analisis Narasi",
};

export interface AnalysisRubricItem {
  aspect: string;
  score: number | null;
  max: number;
}

export interface AnalysisSectionComment {
  quote: string;
  comment: string;
}

export interface AdminAnalysisRequest {
  id: string;
  status: AnalysisStatus;
  kind: AnalysisKind;
  memberName: string;
  memberUsername: string;
  memberEmail: string;
  /** Judul karya/bab yang dikirim member, bila ada. */
  workTitle: string;
  /** Konteks karya: genre/target/dll, teks siap tampil. */
  workContext: string;
  /** Catatan member untuk admin. */
  memberNote: string;
  /** Teks yang minta dinilai. */
  text: string;
  wordCount: number | null;
  /** Hasil analisis AI yang menyertai permintaan, bila ada. */
  aiResult: string;
  rubric: AnalysisRubricItem[];
  strengths: string;
  problems: string;
  suggestions: string;
  sectionComments: AnalysisSectionComment[];
  published: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Aspek rubrik bawaan per jenis analisis (5 aspek x maks 20
 *  = total 100). Dipakai bila permintaan belum punya rubrik
 *  tersimpan; skornya yang diisi admin. */
export const DEFAULT_RUBRIC_ASPECTS: Record<string, string[]> = {
  bab: [
    "Struktur & Alur",
    "Hook & Penutup Bab",
    "Tokoh & Motivasi",
    "POV & Suara Narasi",
    "Ritme & Ketegangan",
  ],
  dialog: [
    "Kealamian Dialog",
    "Suara Khas Tokoh",
    "Subteks & Konflik",
    "Penanda Aksi & Beat",
    "Ritme & Porsi Dialog",
  ],
  narasi: [
    "POV & Konsistensi",
    "Deskripsi & Suasana",
    "Ritme Kalimat",
    "Show vs Tell",
    "Diksi & Gaya Bahasa",
  ],
};

export function defaultRubric(kind: string): AnalysisRubricItem[] {
  const aspects =
    DEFAULT_RUBRIC_ASPECTS[kind] ??
    ["Struktur", "Tokoh", "Bahasa", "Ritme", "Dampak Keseluruhan"];
  return aspects.map((aspect) => ({ aspect, score: null, max: 20 }));
}

// --- normalizer toleran -----------------------------------------------------

type Row = Record<string, unknown>;

function asRow(value: unknown): Row {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Row)
    : {};
}

function pick(row: Row, ...keys: string[]): unknown {
  for (const key of keys) {
    if (row[key] !== undefined && row[key] !== null) return row[key];
  }
  return undefined;
}

function pickText(row: Row, ...keys: string[]): string {
  const value = pick(row, ...keys);
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  return "";
}

/** string | string[] | [{text}] -> teks satu poin per baris. */
export function pointsToText(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (typeof item === "string") return item;
        const row = asRow(item);
        return pickText(row, "text", "point", "label", "value");
      })
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

/** Teks form (satu poin per baris) -> daftar poin bersih. */
export function textToPoints(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.replace(/^\s*[-•*]\s*/, "").trim())
    .filter(Boolean);
}

function normalizeRubric(value: unknown, kind: string): AnalysisRubricItem[] {
  if (Array.isArray(value) && value.length > 0) {
    const items = value
      .map((item) => {
        const row = asRow(item);
        const aspect = pickText(row, "aspect", "label", "name", "aspek");
        const maxRaw = pick(row, "max", "max_score", "maks");
        const scoreRaw = pick(row, "score", "skor", "value");
        const max =
          typeof maxRaw === "number" && maxRaw > 0 ? maxRaw : 20;
        const score =
          typeof scoreRaw === "number" && Number.isFinite(scoreRaw)
            ? scoreRaw
            : null;
        return { aspect, score, max };
      })
      .filter((item) => item.aspect);
    if (items.length > 0) return items;
  }
  return defaultRubric(kind);
}

function normalizeSectionComments(
  value: unknown,
): AnalysisSectionComment[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      const row = asRow(item);
      return {
        quote: pickText(row, "quote", "kutipan", "excerpt"),
        comment: pickText(row, "comment", "komentar", "note", "text"),
      };
    })
    .filter((item) => item.quote || item.comment);
}

/** Konteks karya bisa string bebas atau objek field-field
 *  (genre, target pembaca, bab ke-, dll): ratakan jadi baris
 *  "Label: nilai" siap tampil. */
function normalizeWorkContext(row: Row): string {
  const direct = pickText(row, "work_context", "context", "konteks", "konteks_karya");
  if (direct) return direct;
  const parts: [string, string][] = [
    ["Genre", pickText(row, "genre")],
    ["Target pembaca", pickText(row, "target_audience", "target_pembaca")],
    ["Bab", pickText(row, "chapter", "chapter_title", "bab")],
    ["Tujuan analisis", pickText(row, "goal", "tujuan")],
  ];
  return parts
    .filter(([, value]) => value)
    .map(([label, value]) => `${label}: ${value}`)
    .join("\n");
}

/** Hasil AI bisa teks bebas atau objek terstruktur
 *  {score, summary, strengths, problems, suggestions}:
 *  ratakan jadi teks yang bisa dirender AiAnalysisCard. */
function normalizeAiResult(row: Row): string {
  const raw = pick(row, "ai_result", "ai_reply", "ai_analysis", "hasil_ai");
  if (typeof raw === "string") return raw;
  const ai = asRow(raw);
  if (Object.keys(ai).length === 0) return "";
  const lines: string[] = [];
  const score = pick(ai, "score", "skor", "total_score");
  if (typeof score === "number") lines.push(`Skor: ${score}/100`);
  const summary = pickText(ai, "summary", "ringkasan", "text", "reply");
  if (summary) lines.push(summary);
  const sections: [string, unknown][] = [
    ["Kekuatan", pick(ai, "strengths", "kekuatan")],
    ["Masalah", pick(ai, "problems", "masalah")],
    ["Saran", pick(ai, "suggestions", "saran")],
  ];
  for (const [label, value] of sections) {
    const text = pointsToText(value);
    if (text) lines.push(`${label}:\n${text}`);
  }
  return lines.join("\n\n");
}

export function normalizeAnalysisRequest(
  raw: unknown,
): AdminAnalysisRequest {
  const row = asRow(raw);
  const user = asRow(pick(row, "user", "member", "requester", "author"));
  const kind = pickText(row, "kind", "type", "jenis") || "bab";
  const text = pickText(row, "text", "body", "content", "teks", "naskah");
  const wordCountRaw = pick(row, "word_count", "jumlah_kata");
  return {
    id: pickText(row, "id"),
    status: pickText(row, "status") || "menunggu",
    kind,
    memberName:
      pickText(user, "display_name", "full_name", "name", "nama") ||
      pickText(row, "member_name", "user_name", "display_name", "nama_member"),
    memberUsername:
      pickText(user, "username") || pickText(row, "member_username", "username"),
    memberEmail: pickText(user, "email") || pickText(row, "member_email", "email"),
    workTitle: pickText(
      row,
      "work_title",
      "title",
      "judul_karya",
      "judul",
      "novel_title",
    ),
    workContext: normalizeWorkContext(row),
    memberNote: pickText(row, "member_note", "note", "catatan", "catatan_member"),
    text,
    wordCount:
      typeof wordCountRaw === "number"
        ? wordCountRaw
        : text.trim()
          ? text.trim().split(/\s+/).length
          : null,
    aiResult: normalizeAiResult(row),
    rubric: normalizeRubric(pick(row, "rubric", "rubrik"), kind),
    strengths: pointsToText(pick(row, "strengths", "kekuatan")),
    problems: pointsToText(pick(row, "problems", "masalah")),
    suggestions: pointsToText(pick(row, "suggestions", "saran")),
    sectionComments: normalizeSectionComments(
      pick(row, "section_comments", "komentar_bagian", "comments"),
    ),
    published: Boolean(pick(row, "publish", "published", "is_published")),
    createdAt: pickText(row, "created_at", "dibuat_pada"),
    updatedAt: pickText(row, "updated_at", "reviewed_at", "published_at"),
  };
}

/** Daftar dari respons list: array langsung atau terbungkus
 *  {items|requests|data: [...]}. */
export function normalizeAnalysisList(raw: unknown): AdminAnalysisRequest[] {
  const rows = Array.isArray(raw)
    ? raw
    : (() => {
        const row = asRow(raw);
        for (const key of ["items", "requests", "data", "analysis_requests"]) {
          if (Array.isArray(row[key])) return row[key] as unknown[];
        }
        return [];
      })();
  return rows
    .map(normalizeAnalysisRequest)
    .filter((item) => item.id);
}

/** Detail dari respons GET /:id: objek langsung atau
 *  terbungkus {item|request|data: {...}}. */
export function normalizeAnalysisDetail(raw: unknown): AdminAnalysisRequest {
  const row = asRow(raw);
  for (const key of ["item", "request", "data", "analysis_request"]) {
    const inner = row[key];
    if (inner && typeof inner === "object" && !Array.isArray(inner)) {
      return normalizeAnalysisRequest(inner);
    }
  }
  return normalizeAnalysisRequest(raw);
}

export interface AnalysisReviewInput {
  status: AnalysisStatus;
  rubric: AnalysisRubricItem[];
  strengths: string;
  problems: string;
  suggestions: string;
  sectionComments: AnalysisSectionComment[];
  publish: boolean;
}

/** Body PATCH sesuai kontrak; strengths/problems/suggestions
 *  sebagai daftar poin atau teks gabungan (lihat catatan di
 *  kepala file). */
export function buildAnalysisPatchBody(
  input: AnalysisReviewInput,
  asText: boolean,
): Record<string, unknown> {
  const points = (text: string) =>
    asText ? textToPoints(text).join("\n") : textToPoints(text);
  return {
    status: input.status,
    rubric: input.rubric.map((item) => ({
      aspect: item.aspect,
      score: item.score ?? 0,
      max: item.max,
    })),
    strengths: points(input.strengths),
    problems: points(input.problems),
    suggestions: points(input.suggestions),
    section_comments: input.sectionComments
      .map((item) => ({
        quote: item.quote.trim(),
        comment: item.comment.trim(),
      }))
      .filter((item) => item.quote || item.comment),
    publish: input.publish,
  };
}
