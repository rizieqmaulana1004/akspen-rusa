// Tanya AI AKSPEN (Tools Belajar): kontrak backend
//   POST /api/v1/akspen-ai/chat    { message } -> { reply, remaining }
//   GET  /api/v1/akspen-ai/history -> riwayat chat member
// History juga membawa `configured` bool: false = belum ada
// provider AI aktif, UI menampilkan "belum aktif". 503
// ai_not_configured dari chat berarti hal yang sama.
// Bentuk riwayat dibaca defensif (array polos atau
// { history | messages | items: [...] }, isi di
// content/message/text) supaya beda nama field tidak
// mengosongkan UI. authFetch membawa cookie sesi + CSRF.

import { authFetch } from "./api";

// Chat/analisis AI bisa lama (provider utama thread baru
// 20-40 detik): deadline mutasi bawaan 10 detik membatalkan
// request sehat di tengah jalan dan abort-nya terbaca UI
// sebagai 503 "belum aktif". Anggaran backend total 85 detik,
// jadi klien menunggu sampai 95 detik.
export const AKSPEN_AI_TIMEOUT_MS = 95_000;

export interface AkspenAiMessage {
  role: "user" | "assistant";
  content: string;
  createdAt: string | null;
}

export interface AkspenAiChatResult {
  reply: string;
  remaining: number | null;
}

export interface AkspenAiHistory {
  messages: AkspenAiMessage[];
  remaining: number | null;
  /** false hanya bila backend eksplisit bilang belum ada
   *  provider aktif; field tidak ada = anggap aktif supaya
   *  respons lama tidak memunculkan "belum aktif" palsu. */
  configured: boolean;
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

function toMessage(raw: unknown): AkspenAiMessage | null {
  const entry = asRecord(raw);
  if (!entry) return null;
  const content = [entry.content, entry.message, entry.text, entry.reply]
    .find((v): v is string => typeof v === "string" && v.trim().length > 0)
    ?.trim();
  if (!content) return null;
  const roleRaw = String(entry.role ?? entry.sender ?? "").toLowerCase();
  const role: AkspenAiMessage["role"] =
    roleRaw === "user" || roleRaw === "member" || roleRaw === "human"
      ? "user"
      : "assistant";
  const created = entry.created_at ?? entry.createdAt;
  return {
    role,
    content,
    createdAt: typeof created === "string" ? created : null,
  };
}

/** Normalisasi respons history apa pun bentuk bungkusnya. */
export function normalizeAkspenAiHistory(data: unknown): AkspenAiHistory {
  const root = asRecord(data);
  const list = Array.isArray(data)
    ? data
    : (root?.history ?? root?.messages ?? root?.items ?? []);
  return {
    messages: (Array.isArray(list) ? list : [])
      .map(toMessage)
      .filter((m): m is AkspenAiMessage => m !== null),
    remaining: toRemaining(asRecord(root?.usage)?.remaining ?? root?.remaining),
    configured: root?.configured !== false,
  };
}

export async function fetchAkspenAiHistory(): Promise<AkspenAiHistory> {
  const data = await authFetch<unknown>("/api/v1/akspen-ai/history");
  return normalizeAkspenAiHistory(data);
}

export async function sendAkspenAiChat(
  message: string,
): Promise<AkspenAiChatResult> {
  const data = await authFetch<unknown>(
    "/api/v1/akspen-ai/chat",
    { method: "POST", body: JSON.stringify({ message }) },
    AKSPEN_AI_TIMEOUT_MS,
  );
  const root = asRecord(data);
  const reply = [root?.reply, root?.message, root?.content, root?.text]
    .find((v): v is string => typeof v === "string" && v.trim().length > 0)
    ?.trim();
  if (!reply) throw new Error("Balasan AI kosong.");
  return { reply, remaining: toRemaining(asRecord(root?.usage)?.remaining ?? root?.remaining) };
}

export type AkspenAiToolKind = "bab" | "dialog" | "narasi" | "prompt";

/** Tools Kepenulisan tahap 1 (diagnosis AI, kuota sama).
 *  Tipe terpisah supaya Exclude<AkspenAiToolKind, "prompt">
 *  di tool Analisis lama tidak ikut melebar. */
export type KepenulisanAiToolKind =
  | "kemiripan" | "konsistensi" | "plothole" | "showtell"
  | "pov" | "blurb" | "outline";

/** Tools AI (analisis bab/dialog/narasi, prompt latihan):
 *  kuota bersama Tanya AI. Error dilempar apa adanya supaya
 *  UI fallback ke analisis lokal. */
export async function runAkspenAiTool(
  kind: AkspenAiToolKind | KepenulisanAiToolKind,
  text = "",
  tema = "",
): Promise<AkspenAiChatResult> {
  const data = await authFetch<unknown>(
    "/api/v1/akspen-ai/analyze",
    { method: "POST", body: JSON.stringify({ kind, text, tema }) },
    AKSPEN_AI_TIMEOUT_MS,
  );
  const root = asRecord(data);
  const reply = [root?.reply, root?.message, root?.content, root?.text]
    .find((v): v is string => typeof v === "string" && v.trim().length > 0)
    ?.trim();
  if (!reply) throw new Error("Balasan AI kosong.");
  const usage = asRecord(root?.usage);
  return { reply, remaining: toRemaining(usage?.remaining) };
}
