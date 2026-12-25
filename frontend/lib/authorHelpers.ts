// frontend/lib/authorHelpers.ts — pure author-insight helpers for the
// Studio: character last appearance, unresolved plot threads, chapter
// stockpile/buffer.
// No React, no fetching — callers pass data in. Unit tested.

import type { ConflictGraph, GraphNodeType } from "./conflictGraph.ts";

// ---------------------------------------------------------------------------
// Character last appearance
// ---------------------------------------------------------------------------

export interface CharacterRef {
  /** Bible entry id; matches [[bible:ID|Name]] tokens when present. */
  id?: string;
  name: string;
  aliases?: string[];
}

export interface ChapterBodyRef {
  id?: string;
  number: number;
  title?: string;
  body: string;
}

export interface LastAppearance {
  characterId: string | null;
  name: string;
  /** Highest chapter number mentioning the character, null = never. */
  lastChapterNumber: number | null;
  lastChapterId: string | null;
  lastChapterTitle: string | null;
  /** Chapters (not occurrences) that mention the character. */
  mentionChapterCount: number;
  /** latestChapterNumber - lastChapterNumber; null when never seen. */
  chaptersSinceLast: number | null;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function namePattern(name: string): RegExp | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  // Unicode-aware word boundaries so "Raka" does not match "Rakan",
  // while names with spaces/apostrophes still match whole.
  return new RegExp(
    `(?<![\\p{L}\\p{N}_])${escapeRegExp(trimmed)}(?![\\p{L}\\p{N}_])`,
    "iu",
  );
}

const BIBLE_TOKEN_RE = /\[\[bible:([^|\]]+)\|((?:[^\]]|\](?!\]))*)\]\]/g;

/**
 * Scan chapter bodies for each character: a [[bible:ID|Name]] token
 * with a matching id counts, as does a whole-word mention of the name
 * or any alias (case-insensitive). Input order is preserved.
 */
export function characterLastAppearances(
  characters: readonly CharacterRef[],
  chapters: readonly ChapterBodyRef[],
): LastAppearance[] {
  const sorted = [...chapters].sort((a, b) => a.number - b.number);
  const latest = sorted.length > 0 ? sorted[sorted.length - 1].number : null;
  return characters.map((character) => {
    const patterns = [character.name, ...(character.aliases ?? [])]
      .map(namePattern)
      .filter((p): p is RegExp => p !== null);
    let last: ChapterBodyRef | null = null;
    let mentionChapterCount = 0;
    for (const chapter of sorted) {
      let hit = patterns.some((p) => p.test(chapter.body));
      if (!hit && character.id) {
        for (const match of chapter.body.matchAll(BIBLE_TOKEN_RE)) {
          if (match[1] === character.id) {
            hit = true;
            break;
          }
        }
      }
      if (hit) {
        mentionChapterCount += 1;
        last = chapter;
      }
    }
    return {
      characterId: character.id ?? null,
      name: character.name,
      lastChapterNumber: last?.number ?? null,
      lastChapterId: last?.id ?? null,
      lastChapterTitle: last?.title ?? null,
      mentionChapterCount,
      chaptersSinceLast:
        last !== null && latest !== null ? latest - last.number : null,
    };
  });
}

// ---------------------------------------------------------------------------
// Unresolved plot threads (Struktur Konflik graph)
// ---------------------------------------------------------------------------

export interface UnresolvedThread {
  nodeId: string;
  title: string;
  type: Extract<GraphNodeType, "conflict" | "clue">;
  note: string;
  outgoingCount: number;
  reason: "no-outgoing" | "no-revelation-path";
}

export interface UnresolvedOptions {
  /**
   * true (default): a thread is resolved when any directed path from it
   * reaches a revelation node (clue -> event -> revelation counts).
   * false: only a direct outgoing edge to a revelation counts.
   * An outgoing edge labeled "reveals" always counts as resolved.
   */
  transitive?: boolean;
}

/** Conflict/clue nodes that never lead to a revelation. */
export function unresolvedPlotThreads(
  graph: ConflictGraph,
  options: UnresolvedOptions = {},
): UnresolvedThread[] {
  const transitive = options.transitive ?? true;
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const outgoing = new Map<string, typeof graph.edges>();
  for (const edge of graph.edges) {
    const list = outgoing.get(edge.from) ?? [];
    list.push(edge);
    outgoing.set(edge.from, list);
  }
  const reachesRevelation = (startId: string): boolean => {
    const visited = new Set<string>([startId]);
    let frontier = [startId];
    while (frontier.length > 0) {
      const next: string[] = [];
      for (const id of frontier) {
        for (const edge of outgoing.get(id) ?? []) {
          if (edge.label === "reveals") return true;
          const target = byId.get(edge.to);
          if (!target) continue;
          if (target.type === "revelation") return true;
          if (transitive && !visited.has(edge.to)) {
            visited.add(edge.to);
            next.push(edge.to);
          }
        }
      }
      frontier = next;
    }
    return false;
  };
  const out: UnresolvedThread[] = [];
  for (const node of graph.nodes) {
    if (node.type !== "conflict" && node.type !== "clue") continue;
    const edges = outgoing.get(node.id) ?? [];
    if (reachesRevelation(node.id)) continue;
    out.push({
      nodeId: node.id,
      title: node.title,
      type: node.type,
      note: node.note,
      outgoingCount: edges.length,
      reason: edges.length === 0 ? "no-outgoing" : "no-revelation-path",
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Chapter stockpile (scheduled buffer)
// ---------------------------------------------------------------------------

export interface StockpileChapterRef {
  scheduledAt: string | null;
  isPublished?: boolean;
}

export interface ChapterStockpile {
  /** Unpublished chapters scheduled in the future. */
  scheduledCount: number;
  /** Days between releases implied by the cadence. */
  intervalDays: number;
  /** scheduledCount * intervalDays — how long the buffer lasts. */
  bufferDays: number;
  nextScheduledAt: string | null;
  lastScheduledAt: string | null;
  /** When the buffer runs out (last release + one interval), ISO. */
  coverageUntil: string | null;
  /** Days from `now` until coverageUntil; null when nothing scheduled. */
  daysUntilEmpty: number | null;
  status: "empty" | "low" | "healthy";
}

export interface StockpileOptions {
  /** Releases per week (e.g. 3). Wins over intervalDays. Default 7/… see below. */
  cadencePerWeek?: number;
  /** Days between releases. Default 7 / cadencePerWeek, else 3.5 (2×/week). */
  intervalDays?: number;
  now?: Date;
  /** bufferDays below this = "low". Default 7. */
  lowThresholdDays?: number;
}

export function chapterStockpile(
  chapters: readonly StockpileChapterRef[],
  options: StockpileOptions = {},
): ChapterStockpile {
  const now = options.now ?? new Date();
  const intervalDays =
    options.cadencePerWeek && options.cadencePerWeek > 0
      ? 7 / options.cadencePerWeek
      : options.intervalDays && options.intervalDays > 0
        ? options.intervalDays
        : 3.5;
  const future = chapters
    .filter((c) => !c.isPublished && c.scheduledAt)
    .map((c) => new Date(c.scheduledAt as string))
    .filter((d) => !Number.isNaN(d.getTime()) && d.getTime() > now.getTime())
    .sort((a, b) => a.getTime() - b.getTime());
  const scheduledCount = future.length;
  const bufferDays = scheduledCount * intervalDays;
  const last = future[future.length - 1] ?? null;
  const coverageUntil = last
    ? new Date(last.getTime() + intervalDays * 86_400_000)
    : null;
  const lowThreshold = options.lowThresholdDays ?? 7;
  return {
    scheduledCount,
    intervalDays,
    bufferDays,
    nextScheduledAt: future[0]?.toISOString() ?? null,
    lastScheduledAt: last?.toISOString() ?? null,
    coverageUntil: coverageUntil?.toISOString() ?? null,
    daysUntilEmpty: coverageUntil
      ? Math.max(0, (coverageUntil.getTime() - now.getTime()) / 86_400_000)
      : null,
    status:
      scheduledCount === 0 ? "empty" : bufferDays < lowThreshold ? "low" : "healthy",
  };
}
