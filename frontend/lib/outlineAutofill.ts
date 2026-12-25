// Outline auto-fill (Maulana, 2026-12-13): before making an outline
// the author is guided to fill the needs first (premis, tokoh,
// struktur konflik, akhir), then the outline AUTO-FILLS from all of
// it — novel metadata, Tokoh entries, the Struktur Konflik graph,
// and wizard answers. Remaining parts are added manually.
//
// Merge rule (re-sync safe): auto-fill only writes into EMPTY fields
// and appends missing character/beat blocks — manual edits are never
// overwritten. Newly filled sections are recorded in
// doc.autoFilled so the UI can mark them "terisi otomatis".

import type { ConflictGraph } from "./conflictGraph.ts";
import {
  emptyOutlineChapterBeat,
  emptyOutlineCharacter,
  emptyOutlineVolume,
  type OutlineCharacter,
  type OutlineDoc,
} from "./documentFormats.ts";

export interface OutlineSources {
  novel?: { title?: string; genre?: string; synopsis?: string };
  /** Tokoh entries (bible characters). */
  characters?: { name: string; summary?: string; details?: string }[];
  /** Frequent terms — vocabulary for the genre promise. */
  terms?: { name: string }[];
  graph?: ConflictGraph | null;
  wizard?: {
    logline?: string;
    premise?: string;
    theme?: string;
    genrePromise?: string;
    ending?: string;
    characters?: OutlineCharacter[];
  };
}

const clean = (v: string | undefined) => (v ?? "").trim();

function nodeText(node: { title: string; note: string }): string {
  const title = node.title.trim();
  const note = node.note.trim();
  return title && note ? `${title} — ${note}` : title || note;
}

/**
 * Merge sources into an outline. Returns a new doc; `autoFilled`
 * lists section keys that auto-fill has populated (accumulates
 * across re-syncs, only for fields it actually filled).
 */
export function autofillOutline(
  doc: OutlineDoc,
  sources: OutlineSources,
): OutlineDoc {
  const next: OutlineDoc = {
    ...doc,
    characters: doc.characters.map((c) => ({ ...c })),
    volumes: doc.volumes.map((v) => ({ ...v })),
    chapterBeats: doc.chapterBeats.map((b) => ({ ...b })),
    autoFilled: [...(doc.autoFilled ?? [])],
  };
  const mark = (key: string) => {
    if (!next.autoFilled!.includes(key)) next.autoFilled!.push(key);
  };
  const fill = (
    key: "logline" | "premise" | "theme" | "genrePromise" | "ending",
    value: string,
  ) => {
    if (!next[key].trim() && value.trim()) {
      next[key] = value.trim();
      mark(key);
    }
  };

  const wizard = sources.wizard ?? {};
  fill("logline", clean(wizard.logline));
  fill("premise", clean(wizard.premise) || clean(sources.novel?.synopsis));
  fill("theme", clean(wizard.theme));
  const termNames = (sources.terms ?? [])
    .map((t) => t.name.trim())
    .filter(Boolean);
  fill(
    "genrePromise",
    clean(wizard.genrePromise) ||
      [clean(sources.novel?.genre), ...termNames].filter(Boolean).join(" · "),
  );
  fill("ending", clean(wizard.ending));

  // Characters: wizard first, then Tokoh entries; append by name,
  // fill empty sub-fields of an existing same-name character.
  const incoming: OutlineCharacter[] = [
    ...(wizard.characters ?? []),
    ...(sources.characters ?? []).map((c) => ({
      name: c.name,
      want: clean(c.summary),
      need: "",
      wound: "",
      arc: clean(c.details),
    })),
  ].filter((c) => c.name.trim());
  let charactersTouched = false;
  for (const candidate of incoming) {
    const existing = next.characters.find(
      (c) => c.name.trim().toLowerCase() === candidate.name.trim().toLowerCase(),
    );
    if (existing) {
      for (const key of ["want", "need", "wound", "arc"] as const) {
        if (!existing[key].trim() && candidate[key].trim()) {
          existing[key] = candidate[key].trim();
          charactersTouched = true;
        }
      }
    } else {
      const blankIndex = next.characters.findIndex(
        (c) =>
          !c.name.trim() && !c.want.trim() && !c.need.trim() &&
          !c.wound.trim() && !c.arc.trim(),
      );
      const entry = { ...candidate, name: candidate.name.trim() };
      if (blankIndex >= 0) next.characters[blankIndex] = entry;
      else next.characters.push(entry);
      charactersTouched = true;
    }
  }
  if (charactersTouched) mark("characters");
  if (next.characters.length === 0) next.characters = [emptyOutlineCharacter()];

  // Struktur Konflik graph -> structure beats (first volume) and
  // chapter beats. Conflicts drive the acts, clues the turning
  // point, revelations the climax.
  const graph = sources.graph;
  if (graph && graph.nodes.length > 0) {
    if (next.volumes.length === 0) next.volumes = [emptyOutlineVolume()];
    const volume = next.volumes[0];
    const byType = (type: string) =>
      graph.nodes.filter((n) => n.type === type && nodeText(n));
    const conflicts = byType("conflict").map(nodeText);
    const clues = byType("clue").map(nodeText);
    const events = byType("event").map(nodeText);
    const revelations = byType("revelation").map(nodeText);
    let structureTouched = false;
    const fillVolume = (
      key:
        | "act1Inciting"
        | "turningPoint1"
        | "act2RaisingStakes"
        | "lowestPoint"
        | "climax"
        | "resolution",
      value: string,
    ) => {
      if (!volume[key].trim() && value.trim()) {
        volume[key] = value.trim();
        structureTouched = true;
      }
    };
    fillVolume("act1Inciting", conflicts[0] ?? events[0] ?? "");
    fillVolume("turningPoint1", clues[0] ?? "");
    fillVolume(
      "act2RaisingStakes",
      [...conflicts.slice(1), ...events.slice(conflicts[0] ? 0 : 1)].join("\n"),
    );
    fillVolume(
      "lowestPoint",
      conflicts.length > 1 ? conflicts[conflicts.length - 1] : "",
    );
    fillVolume("climax", revelations.join("\n"));
    fillVolume("resolution", next.ending);
    if (structureTouched) mark("structure");

    // Chapter nodes -> chapter beats (append missing by title).
    const chapterNodes = graph.nodes.filter(
      (n) => n.type === "chapter" && n.title.trim(),
    );
    let beatsTouched = false;
    for (const node of chapterNodes) {
      const exists = next.chapterBeats.some(
        (b) =>
          b.chapter.trim() === node.title.trim() ||
          b.goal.trim() === nodeText(node),
      );
      if (exists) continue;
      const blankIndex = next.chapterBeats.findIndex(
        (b) =>
          !b.goal.trim() && !b.conflict.trim() && !b.change.trim() &&
          !b.closingHook.trim(),
      );
      const beat = {
        ...emptyOutlineChapterBeat(node.title.trim()),
        goal: node.note.trim(),
      };
      if (blankIndex >= 0) next.chapterBeats[blankIndex] = beat;
      else next.chapterBeats.push(beat);
      beatsTouched = true;
    }
    if (beatsTouched) mark("chapterBeats");
  }
  if (next.volumes.length === 0) next.volumes = [emptyOutlineVolume()];
  if (next.chapterBeats.length === 0)
    next.chapterBeats = [emptyOutlineChapterBeat("1")];
  return next;
}
