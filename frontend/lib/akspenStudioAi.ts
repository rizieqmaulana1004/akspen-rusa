// AI Studio Sastra: panel agen nulis (Nara Agent) + aksi cepat
// di editor, berkkonteks karya. Kontrak backend
// POST /api/v1/author/novels/{slug}/studio-ai
// Konteks karya/bab/tokoh/worldbuilding diambil server dari
// DB; klien hanya mengirim instruksi + cuplikan draf/seleksi.
//
// Mode agent: {mode:"agent", instruction, chapters, words,
// operation, chapter_number, selection, draft_excerpt} ->
// {reply, plan, files_read, tool_events, changes,
// created_chapters, usage:{remaining}, context}.
// Undo: {action:"undo", undo:{created:[numbers],
// edited:{chapter_number, before}}} -> {reply, undone:true}.

import { ApiError, authFetch } from "./api";
import { NOVEL_AI_TIMEOUT_MS } from "./akspenNovelAi";

// Agen bisa menulis beberapa bab sekaligus, jadi waktunya
// lebih longgar dari aksi cepat satu hasil.
const STUDIO_AGENT_TIMEOUT_MS = 600_000;
const STUDIO_AGENT_UNDO_TIMEOUT_MS = 60_000;

// ---------- Aksi cepat (mode lama) ----------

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

interface StudioAiContext {
  title?: string;
  chapter_title?: string;
  chapters?: number;
  has_bible?: boolean;
  has_documents?: boolean;
}

function contextLabelFrom(ctx: StudioAiContext | undefined): string {
  const parts = [
    ctx?.title,
    ctx?.chapter_title,
    ctx?.chapters ? `${ctx.chapters} bab` : "",
    ctx?.has_bible ? "tokoh & istilah" : "",
    ctx?.has_documents ? "outline/worldbuilding" : "",
  ].filter(Boolean);
  return parts.join(" · ");
}

function remainingFrom(
  usage: { remaining?: number | null } | undefined,
): number | null {
  return typeof usage?.remaining === "number" ? usage.remaining : null;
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
    context?: StudioAiContext;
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
  return {
    text,
    remaining: remainingFrom(data.usage),
    contextLabel: contextLabelFrom(data.context),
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

// ---------- Nara Agent (mode agent) ----------

export const STUDIO_AGENT_OPERATIONS = [
  { id: "auto", label: "Auto" },
  { id: "buat-bab", label: "Buat Bab" },
  { id: "edit-bab", label: "Edit Bab" },
  { id: "lanjut-bab", label: "Lanjut" },
] as const;

export type StudioAgentOperation =
  (typeof STUDIO_AGENT_OPERATIONS)[number]["id"];

export const STUDIO_AGENT_CHAPTER_OPTIONS = [1, 2, 3, 5] as const;

export interface StudioAgentPlanStep {
  title: string;
  status: string;
  detail: string;
}

export interface StudioAgentFileRead {
  kind: string;
  label: string;
}

export interface StudioAgentToolEvent {
  tool: string;
  label: string;
  status: string;
  detail: string;
}

export interface StudioAgentChange {
  type: "created" | "edited";
  chapterNumber: number;
  title: string;
  words: number;
  before: string;
  after: string;
  diff: {
    added: number;
    removed: number;
    beforeExcerpt: string;
    afterExcerpt: string;
  };
}

export interface StudioAgentResult {
  reply: string;
  plan: StudioAgentPlanStep[];
  filesRead: StudioAgentFileRead[];
  toolEvents: StudioAgentToolEvent[];
  changes: StudioAgentChange[];
  createdChapters: number[];
  remaining: number | null;
  contextLabel: string;
  contextTitle: string;
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function num(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export async function requestStudioAgent(
  slug: string,
  body: {
    instruction: string;
    chapters: number;
    words: number;
    operation: StudioAgentOperation;
    chapterNumber: number | null;
    selection: string;
    draftExcerpt: string;
  },
): Promise<StudioAgentResult> {
  const data = await authFetch<{
    reply?: string;
    plan?: unknown;
    files_read?: unknown;
    tool_events?: unknown;
    changes?: unknown;
    created_chapters?: unknown;
    usage?: { remaining?: number | null };
    context?: StudioAiContext;
  }>(
    `/api/v1/author/novels/${encodeURIComponent(slug)}/studio-ai`,
    {
      method: "POST",
      body: JSON.stringify({
        mode: "agent",
        instruction: body.instruction.trim().slice(0, 1000),
        chapters: Math.min(5, Math.max(1, Math.round(body.chapters))),
        words: body.words,
        operation: body.operation,
        chapter_number: body.chapterNumber ?? 0,
        selection: body.selection.slice(0, 12000),
        draft_excerpt: body.draftExcerpt.slice(-12000),
      }),
    },
    STUDIO_AGENT_TIMEOUT_MS,
  );

  const plan: StudioAgentPlanStep[] = Array.isArray(data.plan)
    ? data.plan.filter(isRecord).map((step) => ({
        title: str(step.title),
        status: str(step.status),
        detail: str(step.detail),
      })).filter((step) => step.title)
    : [];

  const filesRead: StudioAgentFileRead[] = Array.isArray(data.files_read)
    ? data.files_read.filter(isRecord).map((file) => ({
        kind: str(file.kind),
        label: str(file.label),
      })).filter((file) => file.label)
    : [];

  const toolEvents: StudioAgentToolEvent[] = Array.isArray(data.tool_events)
    ? data.tool_events.filter(isRecord).map((event) => ({
        tool: str(event.tool),
        label: str(event.label),
        status: str(event.status),
        detail: str(event.detail),
      })).filter((event) => event.label || event.tool)
    : [];

  const changes: StudioAgentChange[] = Array.isArray(data.changes)
    ? data.changes.filter(isRecord).map((change) => {
        const diff = isRecord(change.diff) ? change.diff : {};
        return {
          type: change.type === "edited" ? "edited" : "created",
          chapterNumber: num(change.chapter_number),
          title: str(change.title) || "Bab Baru",
          words: num(change.words),
          before: str(change.before),
          after: str(change.after),
          diff: {
            added: num(diff.added),
            removed: num(diff.removed),
            beforeExcerpt: str(diff.before_excerpt),
            afterExcerpt: str(diff.after_excerpt),
          },
        } satisfies StudioAgentChange;
      }).filter((change) => change.chapterNumber > 0)
    : [];

  // created_chapters bisa berupa daftar nomor atau daftar objek;
  // terima dua-duanya, sisanya diturunkan dari changes.
  const createdChapters: number[] = Array.isArray(data.created_chapters)
    ? data.created_chapters
        .map((entry) =>
          typeof entry === "number"
            ? entry
            : isRecord(entry)
              ? num(entry.chapter_number) || num(entry.number)
              : 0,
        )
        .filter((n) => n > 0)
    : [];
  for (const change of changes) {
    if (
      change.type === "created" &&
      !createdChapters.includes(change.chapterNumber)
    ) {
      createdChapters.push(change.chapterNumber);
    }
  }

  const reply = str(data.reply).trim();
  if (!reply && changes.length === 0 && plan.length === 0) {
    throw new Error("Hasil agen kosong.");
  }

  return {
    reply,
    plan,
    filesRead,
    toolEvents,
    changes,
    createdChapters,
    remaining: remainingFrom(data.usage),
    contextLabel: contextLabelFrom(data.context),
    contextTitle: str(data.context?.title),
  };
}

export interface StudioAgentUndoResult {
  reply: string;
  undone: boolean;
}

export async function requestStudioAgentUndo(
  slug: string,
  changes: StudioAgentChange[],
): Promise<StudioAgentUndoResult> {
  const created = changes
    .filter((change) => change.type === "created")
    .map((change) => change.chapterNumber);
  const edited = changes.filter((change) => change.type === "edited");
  const data = await authFetch<{ reply?: string; undone?: boolean }>(
    `/api/v1/author/novels/${encodeURIComponent(slug)}/studio-ai`,
    {
      method: "POST",
      body: JSON.stringify({
        action: "undo",
        undo: {
          created,
          edited: edited[0]
            ? {
                chapter_number: edited[0].chapterNumber,
                before: edited[0].before,
              }
            : null,
          // Kontrak edited tunggal; kalau agen mengedit lebih
          // dari satu bab, sisanya dikirim di sini supaya
          // backend yang mendukungnya bisa memulihkan semua.
          ...(edited.length > 1
            ? {
                edited_extra: edited.slice(1).map((change) => ({
                  chapter_number: change.chapterNumber,
                  before: change.before,
                })),
              }
            : {}),
        },
      }),
    },
    STUDIO_AGENT_UNDO_TIMEOUT_MS,
  );
  return { reply: str(data.reply).trim(), undone: data.undone === true };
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
