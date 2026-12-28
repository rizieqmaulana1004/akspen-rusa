// Unit tests: node --test lib/documentFormats.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  outlineTemplate,
  parseStructuredDoc,
  serializeStructuredDoc,
  structureTemplate,
  structuredWordCount,
  STRUCTURE_BEATS,
  worldbuildingTemplate,
  type OutlineDoc,
  type WorldbuildingDoc,
  type StructureDoc,
} from "./documentFormats.ts";

test("outline template has every international section", () => {
  const doc = outlineTemplate();
  assert.equal(doc.format, "outline-v1");
  for (const key of ["logline", "premise", "theme", "genrePromise", "ending"] as const) {
    assert.equal(doc[key], "");
  }
  assert.deepEqual(Object.keys(doc.characters[0]).sort(), [
    "arc",
    "name",
    "need",
    "want",
    "wound",
  ]);
  assert.deepEqual(Object.keys(doc.volumes[0]).sort(), [
    "act1Inciting",
    "act2RaisingStakes",
    "climax",
    "lowestPoint",
    "resolution",
    "title",
    "turningPoint1",
  ]);
  assert.deepEqual(Object.keys(doc.chapterBeats[0]).sort(), [
    "change",
    "chapter",
    "closingHook",
    "conflict",
    "goal",
  ]);
});

test("structure template is an empty conflict graph", () => {
  const doc = structureTemplate();
  assert.equal(doc.format, "structure-v1");
  assert.deepEqual(doc.graph, { nodes: [], edges: [] });
  assert.equal(STRUCTURE_BEATS.length, 15); // legacy conversion keys
});

test("outline round-trips through JSON with repeatable blocks", () => {
  const doc = outlineTemplate();
  doc.logline = "Seorang pencuri ingatan…";
  doc.characters.push({
    name: "Raka",
    want: "kaya",
    need: "memaafkan",
    wound: "ditinggal ibu",
    arc: "belajar percaya",
  });
  doc.volumes.push({ ...doc.volumes[0], title: "Volume 2" });
  doc.chapterBeats.push({
    chapter: "2",
    goal: "g",
    conflict: "c",
    change: "ch",
    closingHook: "h",
  });
  const parsed = parseStructuredDoc("outline", serializeStructuredDoc(doc)) as OutlineDoc;
  assert.deepEqual(parsed, doc);
  assert.ok(structuredWordCount(parsed) > 5);
});

test("structure graph round-trips; legacy beats become a node chain", () => {
  const doc = structureTemplate();
  doc.graph = {
    nodes: [
      { id: "a", type: "clue", title: "Kunci", note: "", x: 0, y: 0 },
      { id: "b", type: "revelation", title: "Pelaku", note: "", x: 300, y: 0 },
    ],
    edges: [{ id: "e", from: "a", to: "b", label: "reveals" }],
  };
  const parsed = parseStructuredDoc(
    "structure",
    serializeStructuredDoc(doc),
  ) as StructureDoc;
  assert.deepEqual(parsed, doc);

  const legacy = parseStructuredDoc(
    "structure",
    JSON.stringify({
      format: "structure-v1",
      beats: { catalyst: "Surat tiba.", finale: "Konfrontasi." },
    }),
  ) as StructureDoc;
  assert.equal(legacy.graph.nodes.length, 2);
  assert.equal(legacy.graph.nodes[0].note, "Surat tiba.");
  assert.equal(legacy.graph.edges.length, 1);
  assert.equal(legacy.graph.edges[0].label, "leads");
});

test("empty/malformed/free-text bodies fall back without data loss", () => {
  assert.deepEqual(parseStructuredDoc("outline", ""), outlineTemplate());
  const free = parseStructuredDoc("outline", "catatan lama penulis") as OutlineDoc;
  assert.equal(free.premise, "catatan lama penulis");
  const freeStruct = parseStructuredDoc("structure", "teks bebas") as StructureDoc;
  assert.equal(freeStruct.graph.nodes[0].note, "teks bebas");
  const wrong = parseStructuredDoc(
    "outline",
    JSON.stringify({ format: "structure-v1", beats: {} }),
  ) as OutlineDoc;
  assert.equal(wrong.format, "outline-v1");
  // Empty repeatable lists get one blank block back.
  const emptied = parseStructuredDoc(
    "outline",
    JSON.stringify({
      format: "outline-v1",
      characters: [],
      volumes: [],
      chapterBeats: [],
    }),
  ) as OutlineDoc;
  assert.equal(emptied.characters.length, 1);
  assert.equal(emptied.volumes.length, 1);
  assert.equal(emptied.chapterBeats.length, 1);
});

test("worldbuilding: lima tab round-trip JSON, teks lama tidak hilang", () => {
  const doc = worldbuildingTemplate();
  assert.equal(doc.format, "worldbuilding-v1");
  doc.characters.push({
    id: "w1", name: "Sari", when: "", note: "Penjaga mercusuar", link: "",
  });
  doc.timeline.push({
    id: "w2", name: "Perang Besar", when: "Tahun 1024", note: "", link: "",
  });
  doc.maps.push({
    id: "w3", name: "Peta Pesisir", when: "", note: "", link: "https://x/peta.png",
  });
  const parsed = parseStructuredDoc(
    "worldbuilding",
    serializeStructuredDoc(doc),
  ) as WorldbuildingDoc;
  assert.equal(parsed.characters[0].name, "Sari");
  assert.equal(parsed.timeline[0].when, "Tahun 1024");
  assert.equal(parsed.maps[0].link, "https://x/peta.png");
  assert.deepEqual(parsed.places, []);
  assert.deepEqual(parsed.glossary, []);
  assert.ok(structuredWordCount(parsed) > 0);
  const free = parseStructuredDoc(
    "worldbuilding",
    "catatan dunia lama",
  ) as WorldbuildingDoc;
  assert.equal(free.characters[0].note, "catatan dunia lama");
  assert.deepEqual(
    parseStructuredDoc("worldbuilding", ""),
    worldbuildingTemplate(),
  );
});
