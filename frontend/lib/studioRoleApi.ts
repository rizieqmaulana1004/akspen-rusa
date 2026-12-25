// frontend/lib/studioRoleApi.ts — role-studio extras: editor
// queue/notes/stats, translator stats/glossary, illustrator
// portfolio/stats, voice sessions/stats/pronunciation. Kept beside
// lib/api.ts (same authFetch discipline) like lib/platformApi.ts.
//
// Contract (backend, parallel batch — all under /api/v1):
//   GET /me/editor/queue, GET/POST /me/editor/notes,
//   GET /me/editor/stats
//   GET /me/translator/stats, GET/POST/DELETE /me/translator/glossary
//   GET/POST/DELETE /me/illustrator/portfolio,
//   GET /me/illustrator/stats
//   GET/POST /me/voice/sessions, GET /me/voice/stats,
//   GET/POST/DELETE /me/voice/pronunciation
//
// Row shapes for these are not pinned down yet, so reads parse
// tolerantly (several plausible field names) and writes send the
// primary field names plus harmless aliases.

import { authFetch } from "./api";
import {
  numericStats,
  pickNumber,
  pickRows,
  pickString,
  type ApiRecord,
} from "./apiShape";

export type StatPairs = [string, number][];

async function fetchStats(path: string): Promise<StatPairs> {
  return numericStats(await authFetch<unknown>(path));
}

// --- Editor ---------------------------------------------------------------

export interface EditorQueueItem {
  id: string;
  title: string;
  detail: string;
  status: string;
  dueAt: string;
}

export async function fetchEditorQueue(): Promise<EditorQueueItem[]> {
  const data = await authFetch<unknown>("/api/v1/me/editor/queue");
  return pickRows(data, "queue", "items", "chapters", "tasks").map(
    (row: ApiRecord) => ({
      id: pickString(row, "id", "chapter_id", "contract_id"),
      title:
        pickString(row, "novel_title", "title", "chapter_title") ||
        pickString(row, "id"),
      detail: pickString(row, "detail", "description", "chapter_title", "note"),
      status: pickString(row, "status"),
      dueAt: pickString(row, "due_at", "deadline_at", "deadline"),
    }),
  );
}

export interface EditorNote {
  id: string;
  title: string;
  body: string;
  createdAt: string;
}

export async function fetchEditorNotes(): Promise<EditorNote[]> {
  const data = await authFetch<unknown>("/api/v1/me/editor/notes");
  return pickRows(data, "notes", "items").map((row) => ({
    id: pickString(row, "id"),
    title: pickString(row, "title"),
    body: pickString(row, "body", "text", "content"),
    createdAt: pickString(row, "created_at"),
  }));
}

export async function createEditorNote(input: {
  title: string;
  body: string;
}): Promise<void> {
  await authFetch("/api/v1/me/editor/notes", {
    method: "POST",
    body: JSON.stringify({ body: input.title ? `${input.title}\n\n${input.body}` : input.body }),
  });
}

export function fetchEditorStats(): Promise<StatPairs> {
  return fetchStats("/api/v1/me/editor/stats");
}

// --- Translator -------------------------------------------------------------

export function fetchTranslatorStats(): Promise<StatPairs> {
  return fetchStats("/api/v1/me/translator/stats");
}

export interface GlossaryEntry {
  id: string;
  sourceTerm: string;
  targetTerm: string;
  note: string;
}

export async function fetchTranslatorGlossary(): Promise<GlossaryEntry[]> {
  const data = await authFetch<unknown>("/api/v1/me/translator/glossary");
  return pickRows(data, "entries", "glossary", "terms", "items").map((row) => ({
    id: pickString(row, "id"),
    sourceTerm: pickString(row, "source_term", "term", "source"),
    targetTerm: pickString(row, "target_term", "translation", "target"),
    note: pickString(row, "note"),
  }));
}

export async function createGlossaryEntry(input: {
  sourceTerm: string;
  targetTerm: string;
  note: string;
}): Promise<void> {
  await authFetch("/api/v1/me/translator/glossary", {
    method: "POST",
    body: JSON.stringify({
      source: input.sourceTerm,
      target: input.targetTerm,
      note: input.note,
    }),
  });
}

export async function deleteGlossaryEntry(id: string): Promise<void> {
  await authFetch(`/api/v1/me/translator/glossary/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

// --- Illustrator ------------------------------------------------------------

/** Visibilitas galeri Ruang Kerja Ilustrator (000087): public
 * tampil di profil publik, commission untuk pesanan dan private
 * hanya pemilik — keduanya tidak masuk profil publik. */
export type PortfolioVisibility = "public" | "commission" | "private";
/** What the server actually said; anything unrecognized is
 * "unknown", never silently relabelled public. */
export type PortfolioVisibilityValue = PortfolioVisibility | "unknown";

export interface PortfolioItem {
  id: string;
  title: string;
  imageUrl: string;
  description: string;
  visibility: PortfolioVisibilityValue;
}

function parseVisibility(value: string): PortfolioVisibilityValue {
  return value === "public" || value === "commission" || value === "private"
    ? value
    : "unknown";
}

export interface PortfolioPage {
  items: PortfolioItem[];
  total: number;
}

export async function fetchIllustratorPortfolio(
  offset = 0,
): Promise<PortfolioPage> {
  const data = await authFetch<unknown>(
    `/api/v1/me/illustrator/portfolio?limit=200&offset=${offset}`,
  );
  const items = pickRows(data, "entries", "items", "portfolio", "works").map(
    (row) => ({
      id: pickString(row, "id"),
      title: pickString(row, "title"),
      imageUrl: pickString(row, "image_url", "url", "cover_url"),
      description: pickString(row, "description", "caption"),
      visibility: parseVisibility(pickString(row, "visibility")),
    }),
  );
  const total =
    data && typeof data === "object" && "total" in data
      ? Number((data as { total?: unknown }).total) || items.length
      : items.length;
  return { items, total };
}

/** Unggah gambar galeri sendiri; balikan path /uploads/portfolio/…
 * untuk dilampirkan ke item (visibilitas item yang mengatur
 * siapa bisa membuka file-nya). */
export async function uploadPortfolioImage(file: File): Promise<string> {
  const form = new FormData();
  form.append("image", file);
  const data = await authFetch<{ image_url: string }>(
    "/api/v1/me/illustrator/portfolio/image",
    { method: "POST", body: form },
  );
  return data.image_url;
}

export async function createPortfolioItem(input: {
  title: string;
  imageUrl: string;
  description: string;
  visibility: PortfolioVisibility;
}): Promise<void> {
  await authFetch("/api/v1/me/illustrator/portfolio", {
    method: "POST",
    body: JSON.stringify({
      title: input.title,
      image_url: input.imageUrl,
      description: input.description,
      visibility: input.visibility,
    }),
  });
}

export async function updatePortfolioVisibility(
  id: string,
  visibility: PortfolioVisibility,
): Promise<void> {
  await authFetch(`/api/v1/me/illustrator/portfolio/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify({ visibility }),
  });
}

export async function deletePortfolioItem(id: string): Promise<void> {
  await authFetch(
    `/api/v1/me/illustrator/portfolio/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
}

export function fetchIllustratorStats(): Promise<StatPairs> {
  return fetchStats("/api/v1/me/illustrator/stats");
}

// --- Voice ------------------------------------------------------------------

export interface VoiceSession {
  id: string;
  kind: string; // warmup|practice|recording
  title: string;
  minutes: number;
  note: string;
  createdAt: string;
}

export interface VoiceWarmup {
  id: string;
  titleId: string;
  titleEn: string;
  instructionsId: string;
  instructionsEn: string;
  minutes: number;
}

export interface VoiceSessionsPage {
  sessions: VoiceSession[];
  warmups: VoiceWarmup[];
}

export async function fetchVoiceSessions(): Promise<VoiceSessionsPage> {
  const data = await authFetch<unknown>("/api/v1/me/voice/sessions");
  const sessions = pickRows(data, "sessions", "items", "logs").map((row) => ({
    id: pickString(row, "id"),
    kind: pickString(row, "kind") || "recording",
    title: pickString(row, "title", "novel_title", "project_title"),
    minutes: pickNumber(row, "duration_minutes", "minutes"),
    // Backend menulis "notes"; "note" alias lama.
    note: pickString(row, "notes", "note"),
    createdAt: pickString(row, "created_at", "started_at", "date"),
  }));
  const warmups = pickRows(data, "warmups").map((row) => ({
    id: pickString(row, "id"),
    titleId: pickString(row, "title_id"),
    titleEn: pickString(row, "title_en"),
    instructionsId: pickString(row, "instructions_id"),
    instructionsEn: pickString(row, "instructions_en"),
    minutes: pickNumber(row, "minutes"),
  }));
  return { sessions, warmups };
}

export async function createVoiceSession(input: {
  minutes: number;
  note: string;
  kind?: "warmup" | "practice" | "recording";
}): Promise<void> {
  await authFetch("/api/v1/me/voice/sessions", {
    method: "POST",
    body: JSON.stringify({
      minutes: input.minutes,
      notes: input.note,
      kind: input.kind ?? "recording",
    }),
  });
}

export function fetchVoiceStats(): Promise<StatPairs> {
  return fetchStats("/api/v1/me/voice/stats");
}

export interface PronunciationEntry {
  id: string;
  word: string;
  pronunciation: string;
  note: string;
}

export async function fetchPronunciation(): Promise<PronunciationEntry[]> {
  const data = await authFetch<unknown>("/api/v1/me/voice/pronunciation");
  return pickRows(data, "entries", "pronunciation", "items", "words").map(
    (row) => ({
      id: pickString(row, "id"),
      word: pickString(row, "word", "term"),
      pronunciation: pickString(row, "pronunciation", "phonetic", "reading"),
      note: pickString(row, "note"),
    }),
  );
}

export async function createPronunciationEntry(input: {
  word: string;
  pronunciation: string;
  note: string;
}): Promise<void> {
  await authFetch("/api/v1/me/voice/pronunciation", {
    method: "POST",
    body: JSON.stringify({
      word: input.word,
      reading: input.pronunciation,
      note: input.note,
    }),
  });
}

export async function deletePronunciationEntry(id: string): Promise<void> {
  await authFetch(
    `/api/v1/me/voice/pronunciation/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
}
