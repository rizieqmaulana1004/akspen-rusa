// Structured document formats (Maulana, 2026-12-13): choosing
// Outline or Struktur Novel in the new-page popup creates a page with
// a special structured format — not blank text. The structure is
// stored as JSON in novel_documents.body with a format marker;
// labels are bilingual in the UI (lib/i18n.tsx), stored keys are
// language-neutral. Catatan stays free text; Bab is a normal chapter.
//
// Outline (international format): logline, premise, theme, genre
// promise, ending, main characters (want/need/wound/arc), per-volume
// structure (Act 1 inciting incident, turning point 1, Act 2 raising
// stakes, lowest point, climax, resolution), and repeatable
// per-chapter beats (goal/conflict/change/closing hook).
//
// Struktur Konflik: visual node graph (lib/conflictGraph.ts) —
// conflicts/clues/events/characters/revelations/chapters connected
// by labeled edges. Legacy Save-the-Cat beat documents convert into
// a node chain on parse.

import {
  graphId,
  graphWordCount,
  normalizeGraph,
  type StructureGraphDoc,
} from "./conflictGraph.ts";

export interface OutlineCharacter {
  name: string;
  want: string;
  need: string;
  wound: string;
  arc: string;
}

export interface OutlineVolume {
  title: string;
  act1Inciting: string;
  turningPoint1: string;
  act2RaisingStakes: string;
  lowestPoint: string;
  climax: string;
  resolution: string;
}

export interface OutlineChapterBeat {
  chapter: string;
  goal: string;
  conflict: string;
  change: string;
  closingHook: string;
}

export interface OutlineDoc {
  format: "outline-v1";
  logline: string;
  premise: string;
  theme: string;
  genrePromise: string;
  ending: string;
  characters: OutlineCharacter[];
  volumes: OutlineVolume[];
  chapterBeats: OutlineChapterBeat[];
  /** Section keys populated by auto-fill (marked in the UI). */
  autoFilled?: string[];
}

export const STRUCTURE_BEATS = [
  "openingImage",
  "themeStated",
  "setup",
  "catalyst",
  "debate",
  "breakIntoTwo",
  "bStory",
  "funAndGames",
  "midpoint",
  "badGuysCloseIn",
  "allIsLost",
  "darkNightOfTheSoul",
  "breakIntoThree",
  "finale",
  "finalImage",
] as const;

export type StructureBeatKey = (typeof STRUCTURE_BEATS)[number];

export type { StructureGraphDoc as StructureDoc } from "./conflictGraph.ts";

/* ---------- Worldbuilding (Rizieq, 2026-12-29) ----------
   Halaman privat per karya, doc kind "worldbuilding" lewat
   API dokumen privat yang sama. Isi disimpan JSON di body
   dengan penanda format, sama seperti Kerangka/Struktur.
   Lima tab: Tokoh, Tempat, Timeline, Glosarium, Peta; tiap
   tab daftar item sederhana (nama + catatan, timeline +
   waktu, peta + tautan/keterangan gambar). */

export type WorldbuildingTab =
  | "characters"
  | "places"
  | "timeline"
  | "glossary"
  | "maps";

export const WORLDBUILDING_TABS: WorldbuildingTab[] = [
  "characters",
  "places",
  "timeline",
  "glossary",
  "maps",
];

export interface WorldbuildingItem {
  id: string;
  /** Nama tokoh/tempat/istilah/peta, atau judul peristiwa. */
  name: string;
  /** Waktu/periode, hanya tab Timeline. */
  when: string;
  /** Catatan bebas; tab Glosarium = arti istilah. */
  note: string;
  /** Tautan/keterangan gambar peta, hanya tab Peta. */
  link: string;
}

export interface WorldbuildingDoc {
  format: "worldbuilding-v1";
  characters: WorldbuildingItem[];
  places: WorldbuildingItem[];
  timeline: WorldbuildingItem[];
  glossary: WorldbuildingItem[];
  maps: WorldbuildingItem[];
}

export type StructuredDoc = OutlineDoc | StructureGraphDoc | WorldbuildingDoc;

let worldItemSeq = 0;
export function emptyWorldbuildingItem(): WorldbuildingItem {
  worldItemSeq += 1;
  return {
    id: `w${Date.now().toString(36)}${worldItemSeq.toString(36)}`,
    name: "",
    when: "",
    note: "",
    link: "",
  };
}

export function worldbuildingTemplate(): WorldbuildingDoc {
  return {
    format: "worldbuilding-v1",
    characters: [],
    places: [],
    timeline: [],
    glossary: [],
    maps: [],
  };
}

export function emptyOutlineCharacter(): OutlineCharacter {
  return { name: "", want: "", need: "", wound: "", arc: "" };
}

export function emptyOutlineVolume(): OutlineVolume {
  return {
    title: "",
    act1Inciting: "",
    turningPoint1: "",
    act2RaisingStakes: "",
    lowestPoint: "",
    climax: "",
    resolution: "",
  };
}

export function emptyOutlineChapterBeat(chapter = ""): OutlineChapterBeat {
  return { chapter, goal: "", conflict: "", change: "", closingHook: "" };
}

export function outlineTemplate(): OutlineDoc {
  return {
    format: "outline-v1",
    logline: "",
    premise: "",
    theme: "",
    genrePromise: "",
    ending: "",
    characters: [emptyOutlineCharacter()],
    volumes: [emptyOutlineVolume()],
    chapterBeats: [emptyOutlineChapterBeat("1")],
    autoFilled: [],
  };
}

export function structureTemplate(): StructureGraphDoc {
  return { format: "structure-v1", graph: { nodes: [], edges: [] } };
}

export function templateForKind(
  kind: "outline" | "structure" | "worldbuilding",
): StructuredDoc {
  return kind === "outline"
    ? outlineTemplate()
    : kind === "worldbuilding"
      ? worldbuildingTemplate()
      : structureTemplate();
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}

function list<T>(v: unknown, map: (item: Record<string, unknown>) => T): T[] {
  if (!Array.isArray(v)) return [];
  return v.map((item) => map(obj(item)));
}

/**
 * Parse a document body into its structured form. Anything missing,
 * malformed, or from an older/free-text body falls back to the
 * template (with the old text preserved in the first field, so
 * nothing the author wrote is silently dropped).
 */
export function parseStructuredDoc(
  kind: "outline" | "structure" | "worldbuilding",
  body: string,
): StructuredDoc {
  const fallback = templateForKind(kind);
  const text = body.trim();
  if (!text) return fallback;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    if (fallback.format === "outline-v1") fallback.premise = body;
    else if (fallback.format === "worldbuilding-v1") {
      // Teks bebas lama tidak hilang: masuk catatan Tokoh.
      fallback.characters = [{ ...emptyWorldbuildingItem(), note: body }];
    } else
      fallback.graph.nodes = [
        { id: graphId("n"), type: "event", title: "", note: body, x: 40, y: 40 },
      ];
    return fallback;
  }
  const root = obj(parsed);
  if (kind === "worldbuilding") {
    if (root.format !== "worldbuilding-v1") return fallback;
    const items = (value: unknown): WorldbuildingItem[] =>
      list(value, (item) => ({
        id: str(item.id) || emptyWorldbuildingItem().id,
        name: str(item.name) || str(item.title),
        when: str(item.when) || str(item.time),
        note: str(item.note) || str(item.description) || str(item.meaning),
        link: str(item.link) || str(item.url),
      })).filter(
        (item) => item.name || item.when || item.note || item.link,
      );
    return {
      format: "worldbuilding-v1",
      characters: items(root.characters),
      places: items(root.places),
      timeline: items(root.timeline),
      glossary: items(root.glossary),
      maps: items(root.maps),
    };
  }
  if (kind === "outline") {
    if (root.format !== "outline-v1") return fallback;
    const doc: OutlineDoc = {
      format: "outline-v1",
      logline: str(root.logline),
      premise: str(root.premise),
      theme: str(root.theme),
      genrePromise: str(root.genrePromise),
      ending: str(root.ending),
      characters: list(root.characters, (c) => ({
        name: str(c.name),
        want: str(c.want),
        need: str(c.need),
        wound: str(c.wound),
        arc: str(c.arc),
      })),
      volumes: list(root.volumes, (v) => ({
        title: str(v.title),
        act1Inciting: str(v.act1Inciting),
        turningPoint1: str(v.turningPoint1),
        act2RaisingStakes: str(v.act2RaisingStakes),
        lowestPoint: str(v.lowestPoint),
        climax: str(v.climax),
        resolution: str(v.resolution),
      })),
      autoFilled: Array.isArray(root.autoFilled)
        ? root.autoFilled.filter(
            (v): v is string => typeof v === "string",
          )
        : [],
      chapterBeats: list(root.chapterBeats, (b) => ({
        chapter: str(b.chapter),
        goal: str(b.goal),
        conflict: str(b.conflict),
        change: str(b.change),
        closingHook: str(b.closingHook),
      })),
    };
    if (doc.characters.length === 0) doc.characters = [emptyOutlineCharacter()];
    if (doc.volumes.length === 0) doc.volumes = [emptyOutlineVolume()];
    if (doc.chapterBeats.length === 0)
      doc.chapterBeats = [emptyOutlineChapterBeat("1")];
    return doc;
  }
  if (root.format !== "structure-v1") return fallback;
  if (root.graph) {
    return { format: "structure-v1", graph: normalizeGraph(root.graph) };
  }
  // Legacy Save-the-Cat beats -> chain of event nodes, text preserved.
  const rawBeats = obj(root.beats);
  const nodes = STRUCTURE_BEATS.filter(
    (key) => str(rawBeats[key]).trim().length > 0,
  ).map((key, i) => ({
    id: graphId("n"),
    type: "event" as const,
    title: key,
    note: str(rawBeats[key]),
    x: 40 + i * 266,
    y: 160,
  }));
  const edges = nodes.slice(1).map((node, i) => ({
    id: graphId("e"),
    from: nodes[i].id,
    to: node.id,
    label: "leads" as const,
  }));
  return { format: "structure-v1", graph: { nodes, edges } };
}

export function serializeStructuredDoc(doc: StructuredDoc): string {
  return JSON.stringify(doc);
}

/** Word count across every field (top-bar stats for structured docs). */
export function structuredWordCount(doc: StructuredDoc): number {
  const count = (text: string) =>
    text.trim() ? text.trim().split(/\s+/).length : 0;
  if (doc.format === "structure-v1") {
    return graphWordCount(doc.graph);
  }
  if (doc.format === "worldbuilding-v1") {
    let total = 0;
    for (const tab of WORLDBUILDING_TABS) {
      for (const item of doc[tab]) {
        total += count(item.name) + count(item.when) + count(item.note);
      }
    }
    return total;
  }
  let total =
    count(doc.logline) +
    count(doc.premise) +
    count(doc.theme) +
    count(doc.genrePromise) +
    count(doc.ending);
  for (const c of doc.characters)
    total += count(c.name) + count(c.want) + count(c.need) + count(c.wound) + count(c.arc);
  for (const v of doc.volumes)
    total +=
      count(v.title) +
      count(v.act1Inciting) +
      count(v.turningPoint1) +
      count(v.act2RaisingStakes) +
      count(v.lowestPoint) +
      count(v.climax) +
      count(v.resolution);
  for (const b of doc.chapterBeats)
    total += count(b.goal) + count(b.conflict) + count(b.change) + count(b.closingHook);
  return total;
}
