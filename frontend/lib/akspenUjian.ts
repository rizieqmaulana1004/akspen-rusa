// AKSPEN RUSA ujian client: Tes Pemahaman (quiz) + Praktik per
// materi, Jalur Badge, dan panel adminnya (antrean praktik +
// CRUD jalur). Kontrak backend snake_case di bawah /api/v1,
// sama seperti lib/akspen.ts. Baca publik/member lewat cookie
// sesi (credentials include); mutasi lewat authFetch (CSRF).
import { API_URL, authFetch } from "./api";

// ---------------------------------------------------------------------------
// Tipe kontrak
// ---------------------------------------------------------------------------

export interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
}

export interface MateriQuiz {
  pass_score: number;
  questions: QuizQuestion[];
}

export interface MyQuiz {
  attempts: number;
  best_score: number;
  passed: boolean;
}

export interface QuizResponse {
  quiz: MateriQuiz | null;
  sessionId: string;
  my: MyQuiz | null;
}

export interface QuizSubmitResult {
  score_percent: number;
  // correct_count sengaja TIDAK dikirim backend (hitungan benar
  // persis = oracle tebakan kunci); jangan diturunkan dari persen.
  total: number;
  passed: boolean;
  pass_score: number;
  new_badges: { slug: string; name: string }[];
}

export interface PracticeRubric {
  label: string;
  max: number;
}

export interface MateriPractice {
  enabled: boolean;
  prompt: string;
  rubric: PracticeRubric[];
  min_words: number;
  max_words: number;
}

export type PracticeStatus = "pending" | "passed" | "failed" | string;

/** Skor per rubrik: array angka sejajar rubrik, atau objek. */
export type PracticeScores =
  | number[]
  | { label?: string; score?: number; max?: number }[]
  | null;

export interface PracticeSubmission {
  id: string;
  status: PracticeStatus;
  body: string;
  word_count: number;
  scores: PracticeScores;
  total_score: number | null;
  max_score: number | null;
  note: string | null;
  created_at: string;
  reviewed_at: string | null;
}

export interface PracticeResponse {
  practice: MateriPractice | null;
  my_submissions: PracticeSubmission[];
  quiz_passed: boolean;
}

export interface BadgePathMaterial {
  id: string;
  slug: string;
  title: string;
  quiz_passed: boolean;
  has_quiz: boolean;
}

export interface BadgePath {
  id: string;
  slug: string;
  name: string;
  description: string;
  type_name: string;
  classification: string;
  tier: string;
  materials: BadgePathMaterial[];
  practice: { material_slug: string; status: PracticeStatus } | null;
  earned: boolean;
  earned_at: string | null;
  progress_percent: number;
}

// Admin ----------------------------------------------------------------------

export interface AdminQuizQuestion {
  question: string;
  options: string[];
  correct_index: number;
}

export interface AdminQuiz {
  pass_score: number;
  questions: AdminQuizQuestion[];
}

export interface AdminPracticeSubmission {
  id: string;
  user: { display_name: string; username: string };
  material: { slug: string; title: string };
  body: string;
  word_count: number;
  status: PracticeStatus;
  rubric: PracticeRubric[];
  scores: PracticeScores;
  total_score: number | null;
  max_score: number | null;
  note: string | null;
  created_at: string;
}

export interface AdminBadgePath {
  id: string;
  slug: string;
  name: string;
  description: string;
  type_id: string;
  type_name: string;
  classification: string;
  tier: string;
  is_active: boolean;
  sort_order: number;
  material_ids: string[];
  final_material_id: string;
}

export interface BadgePathInput {
  name: string;
  slug: string;
  description: string;
  type_id: string | null;
  classification: string;
  tier: string;
  is_active: boolean;
  sort_order: number;
  material_ids: string[];
  final_material_id: string | null;
}

// ---------------------------------------------------------------------------
// Helper
// ---------------------------------------------------------------------------

async function publicGet<T>(path: string): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    cache: "no-store",
    credentials: "include",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

/**
 * GET member: yang sudah login lewat authFetch (refresh sesi +
 * token legacy ikut), tamu lewat fetch biasa supaya tidak
 * memicu refresh yang pasti gagal.
 */
function memberGet<T>(path: string, loggedIn: boolean): Promise<T> {
  return loggedIn ? authFetch<T>(path) : publicGet<T>(path);
}

function num(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
}

function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

export function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

export const PRACTICE_STATUS_LABEL: Record<string, string> = {
  pending: "Menunggu dinilai",
  submitted: "Menunggu dinilai",
  in_review: "Sedang dinilai",
  reviewed: "Sudah dinilai",
  passed: "Lulus",
  failed: "Belum lulus",
  not_started: "Belum mulai",
  in_progress: "Sedang dikerjakan",
  none: "Belum dikirim",
  "": "Belum dikirim",
};

export function practiceStatusLabel(status: string): string {
  const label = PRACTICE_STATUS_LABEL[status];
  if (label) return label;
  // Status mentah backend (snake_case) tidak pernah tampil apa
  // adanya ke member: rapikan jadi kata biasa.
  const kata = status.replace(/[_-]+/g, " ").trim();
  return kata ? kata.charAt(0).toUpperCase() + kata.slice(1) : "Belum dikirim";
}

/** Rincian skor per rubrik untuk ditampilkan, apa pun bentuknya. */
export function scoreRows(
  rubric: PracticeRubric[],
  scores: PracticeScores,
): { label: string; score: number; max: number }[] {
  if (!Array.isArray(scores) || scores.length === 0) return [];
  return scores.map((s, i) => {
    if (typeof s === "number") {
      return {
        label: rubric[i]?.label ?? `Rubrik ${i + 1}`,
        score: s,
        max: rubric[i]?.max ?? 0,
      };
    }
    const o = obj(s);
    return {
      label: str(o.label) || rubric[i]?.label || `Rubrik ${i + 1}`,
      score: num(o.score),
      max: num(o.max, rubric[i]?.max ?? 0),
    };
  });
}

export function formatTanggal(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(d);
}

// ---------------------------------------------------------------------------
// Member: quiz + praktik per materi
// ---------------------------------------------------------------------------

const materiPath = (slug: string) =>
  `/api/v1/akspen-materials/${encodeURIComponent(slug)}`;

export async function fetchMateriQuiz(
  slug: string,
  loggedIn: boolean,
): Promise<QuizResponse> {
  const data = await memberGet<Record<string, unknown>>(
    `${materiPath(slug)}/quiz`,
    loggedIn,
  );
  const quiz = data.quiz ? obj(data.quiz) : null;
  const my = data.my ? obj(data.my) : null;
  return {
    sessionId: str(data.session_id),
    quiz: quiz
      ? {
          pass_score: num(quiz.pass_score),
          questions: arr(quiz.questions).map((q) => {
            const o = obj(q);
            return {
              id: str(o.id),
              question: str(o.question),
              options: arr(o.options).map((x) => str(x)),
            };
          }),
        }
      : null,
    my: my
      ? {
          attempts: num(my.attempts),
          best_score: num(my.best_score),
          passed: my.passed === true,
        }
      : null,
  };
}

export async function submitMateriQuiz(
  slug: string,
  answers: number[],
  sessionId: string,
): Promise<QuizSubmitResult> {
  const data = await authFetch<Record<string, unknown>>(
    `${materiPath(slug)}/quiz/submit`,
    { method: "POST", body: JSON.stringify({ answers, session_id: sessionId }) },
  );
  return {
    score_percent: num(data.score_percent),
    total: num(data.total),
    passed: data.passed === true,
    pass_score: num(data.pass_score),
    new_badges: arr(data.new_badges).map((b) => {
      const o = obj(b);
      return { slug: str(o.slug), name: str(o.name) };
    }),
  };
}

function toSubmission(raw: unknown): PracticeSubmission {
  const o = obj(raw);
  return {
    id: str(o.id),
    status: str(o.status),
    body: str(o.body),
    word_count: num(o.word_count),
    scores: (o.scores as PracticeScores) ?? null,
    total_score: typeof o.total_score === "number" ? o.total_score : null,
    max_score: typeof o.max_score === "number" ? o.max_score : null,
    note: typeof o.note === "string" ? o.note : null,
    created_at: str(o.created_at),
    reviewed_at: typeof o.reviewed_at === "string" ? o.reviewed_at : null,
  };
}

function toPractice(raw: unknown): MateriPractice | null {
  if (!raw || typeof raw !== "object") return null;
  const o = obj(raw);
  return {
    enabled: o.enabled === true,
    prompt: str(o.prompt),
    rubric: arr(o.rubric).map((r) => {
      const x = obj(r);
      return { label: str(x.label), max: num(x.max) };
    }),
    min_words: num(o.min_words),
    max_words: num(o.max_words),
  };
}

export async function fetchMateriPractice(
  slug: string,
  loggedIn: boolean,
): Promise<PracticeResponse> {
  const data = await memberGet<Record<string, unknown>>(
    `${materiPath(slug)}/practice`,
    loggedIn,
  );
  return {
    practice: toPractice(data.practice),
    my_submissions: arr(data.my_submissions).map(toSubmission),
    quiz_passed: data.quiz_passed === true,
  };
}

export async function submitMateriPractice(
  slug: string,
  body: string,
): Promise<PracticeSubmission> {
  const data = await authFetch<Record<string, unknown>>(
    `${materiPath(slug)}/practice/submit`,
    { method: "POST", body: JSON.stringify({ body }) },
  );
  return toSubmission(data.submission ?? data);
}

// ---------------------------------------------------------------------------
// Member: jalur badge
// ---------------------------------------------------------------------------

export async function fetchBadgePaths(): Promise<BadgePath[]> {
  const data = await authFetch<Record<string, unknown>>(
    "/api/v1/akspen-badge-paths",
  );
  return arr(data.paths).map((p) => {
    const o = obj(p);
    const practice = o.practice ? obj(o.practice) : null;
    return {
      id: str(o.id),
      slug: str(o.slug),
      name: str(o.name),
      description: str(o.description),
      type_name: str(o.type_name),
      classification: str(o.classification),
      tier: str(o.tier),
      materials: arr(o.materials).map((m) => {
        const x = obj(m);
        return {
          id: str(x.id),
          slug: str(x.slug),
          title: str(x.title),
          quiz_passed: x.quiz_passed === true,
          has_quiz: x.has_quiz === true,
        };
      }),
      practice: practice
        ? {
            material_slug: str(practice.material_slug),
            status: str(practice.status),
          }
        : null,
      earned: o.earned === true,
      earned_at: typeof o.earned_at === "string" ? o.earned_at : null,
      progress_percent: Math.min(100, Math.max(0, num(o.progress_percent))),
    };
  });
}


// ---------------------------------------------------------------------------
// Member: kumpulan Ujian Praktik (/praktik)
// ---------------------------------------------------------------------------

export interface PracticeListItem {
  material_slug: string;
  title: string;
  summary: string;
  image_url: string;
  level: string;
  type_name: string;
  prompt: string;
  min_words: number;
  max_words: number;
  status: PracticeStatus;
  total_score: number | null;
  max_score: number | null;
  submitted_at: string | null;
  quiz_passed: boolean;
}

export async function fetchPractices(): Promise<PracticeListItem[]> {
  const data = await authFetch<Record<string, unknown>>(
    "/api/v1/akspen-practices",
  );
  return arr(data.practices).map((raw) => {
    const o = obj(raw);
    return {
      material_slug: str(o.material_slug),
      title: str(o.title),
      summary: str(o.summary),
      image_url: str(o.image_url),
      level: str(o.level),
      type_name: str(o.type_name),
      prompt: str(o.prompt),
      min_words: num(o.min_words),
      max_words: num(o.max_words),
      status: str(o.status) || "not_started",
      total_score: typeof o.total_score === "number" ? o.total_score : null,
      max_score: typeof o.max_score === "number" ? o.max_score : null,
      submitted_at:
        typeof o.submitted_at === "string" ? o.submitted_at : null,
      quiz_passed: o.quiz_passed === true,
    };
  });
}

// ---------------------------------------------------------------------------
// Admin berizin materi: quiz + praktik per materi (Studio Materi)
// ---------------------------------------------------------------------------

const adminMateriPath = (id: string) =>
  `/api/v1/admin/akspen-materials/${encodeURIComponent(id)}`;

export async function adminGetMateriQuiz(id: string): Promise<AdminQuiz> {
  const data = await authFetch<Record<string, unknown>>(
    `${adminMateriPath(id)}/quiz`,
  );
  const quiz = obj(data.quiz ?? data);
  return {
    pass_score: num(quiz.pass_score, 70),
    questions: arr(quiz.questions).map((q) => {
      const o = obj(q);
      return {
        question: str(o.question),
        options: arr(o.options).map((x) => str(x)),
        correct_index: num(o.correct_index),
      };
    }),
  };
}

export async function adminPutMateriQuiz(
  id: string,
  quiz: AdminQuiz,
): Promise<void> {
  await authFetch(`${adminMateriPath(id)}/quiz`, {
    method: "PUT",
    body: JSON.stringify(quiz),
  });
}

export async function adminGetMateriPractice(
  id: string,
): Promise<MateriPractice> {
  const data = await authFetch<Record<string, unknown>>(
    `${adminMateriPath(id)}/practice`,
  );
  return (
    toPractice(data.practice ?? data) ?? {
      enabled: false,
      prompt: "",
      rubric: [],
      min_words: 0,
      max_words: 0,
    }
  );
}

export async function adminPutMateriPractice(
  id: string,
  practice: MateriPractice,
): Promise<void> {
  await authFetch(`${adminMateriPath(id)}/practice`, {
    method: "PUT",
    body: JSON.stringify(practice),
  });
}

// ---------------------------------------------------------------------------
// Admin: antrean praktik + jalur badge
// ---------------------------------------------------------------------------

export async function adminListPracticeSubmissions(): Promise<
  AdminPracticeSubmission[]
> {
  const data = await authFetch<Record<string, unknown>>(
    "/api/v1/admin/akspen-practice-submissions?status=pending",
  );
  return arr(data.submissions).map((s) => {
    const o = obj(s);
    const user = obj(o.user);
    const material = obj(o.material);
    const base = toSubmission(o);
    return {
      ...base,
      user: {
        display_name: str(user.display_name),
        username: str(user.username),
      },
      material: { slug: str(material.slug), title: str(material.title) },
      rubric: arr(o.rubric).map((r) => {
        const x = obj(r);
        return { label: str(x.label), max: num(x.max) };
      }),
    };
  });
}

export async function adminReviewPracticeSubmission(
  id: string,
  input: { scores: number[]; note: string; passed: boolean },
): Promise<void> {
  await authFetch(
    `/api/v1/admin/akspen-practice-submissions/${encodeURIComponent(id)}/review`,
    { method: "POST", body: JSON.stringify(input) },
  );
}

function toAdminBadgePath(raw: unknown): AdminBadgePath {
  const o = obj(raw);
  const materials = arr(o.materials).map((m) => obj(m));
  const practice = o.practice ? obj(o.practice) : null;
  const finalSlug = practice ? str(practice.material_slug) : "";
  return {
    id: str(o.id),
    slug: str(o.slug),
    name: str(o.name),
    description: str(o.description),
    type_id: str(o.type_id),
    type_name: str(o.type_name),
    classification: str(o.classification),
    tier: str(o.tier),
    is_active: o.is_active !== false,
    sort_order: num(o.sort_order),
    material_ids:
      arr(o.material_ids).length > 0
        ? arr(o.material_ids).map((x) => str(x)).filter(Boolean)
        : materials.map((m) => str(m.id)).filter(Boolean),
    final_material_id:
      str(o.final_material_id) ||
      str(materials.find((m) => str(m.slug) === finalSlug)?.id),
  };
}

export async function adminListBadgePaths(): Promise<AdminBadgePath[]> {
  const data = await authFetch<Record<string, unknown>>(
    "/api/v1/admin/akspen-badge-paths",
  );
  return arr(data.paths ?? data).map(toAdminBadgePath);
}

export async function adminCreateBadgePath(
  input: BadgePathInput,
): Promise<void> {
  await authFetch("/api/v1/admin/akspen-badge-paths", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function adminPatchBadgePath(
  id: string,
  input: BadgePathInput,
): Promise<void> {
  await authFetch(`/api/v1/admin/akspen-badge-paths/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function adminDeleteBadgePath(id: string): Promise<void> {
  await authFetch(`/api/v1/admin/akspen-badge-paths/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}
