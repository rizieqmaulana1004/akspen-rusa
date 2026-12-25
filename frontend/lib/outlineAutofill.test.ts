// Unit tests: node --test lib/outlineAutofill.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { outlineTemplate } from "./documentFormats.ts";
import { autofillOutline } from "./outlineAutofill.ts";
import type { ConflictGraph } from "./conflictGraph.ts";

const graph: ConflictGraph = {
  nodes: [
    { id: "1", type: "conflict", title: "Pembunuhan di pelabuhan", note: "", x: 0, y: 0 },
    { id: "2", type: "clue", title: "Kunci berkarat", note: "di saku korban", x: 0, y: 0 },
    { id: "3", type: "conflict", title: "Saksi hilang", note: "", x: 0, y: 0 },
    { id: "4", type: "revelation", title: "Pelaku adalah kapten", note: "", x: 0, y: 0 },
    { id: "5", type: "chapter", title: "7", note: "Interogasi", x: 0, y: 0 },
  ],
  edges: [],
};

test("auto-fills from novel, tokoh, graph, and wizard; marks sections", () => {
  const doc = autofillOutline(outlineTemplate(), {
    novel: { title: "Pelabuhan", genre: "mystery", synopsis: "Sinopsis novel." },
    characters: [{ name: "Raka", summary: "mau kaya", details: "belajar percaya" }],
    terms: [{ name: "Jurus Bayangan" }],
    graph,
    wizard: { theme: "Kebenaran vs loyalitas", ending: "Kapten ditangkap." },
  });
  assert.equal(doc.premise, "Sinopsis novel.");
  assert.equal(doc.theme, "Kebenaran vs loyalitas");
  assert.equal(doc.genrePromise, "mystery · Jurus Bayangan");
  assert.equal(doc.ending, "Kapten ditangkap.");
  assert.equal(doc.characters[0].name, "Raka");
  assert.equal(doc.characters[0].want, "mau kaya");
  assert.equal(doc.characters[0].arc, "belajar percaya");
  assert.equal(doc.volumes[0].act1Inciting, "Pembunuhan di pelabuhan");
  assert.equal(doc.volumes[0].turningPoint1, "Kunci berkarat — di saku korban");
  assert.match(doc.volumes[0].act2RaisingStakes, /Saksi hilang/);
  assert.equal(doc.volumes[0].climax, "Pelaku adalah kapten");
  assert.equal(doc.volumes[0].resolution, "Kapten ditangkap.");
  assert.equal(doc.chapterBeats[0].chapter, "7");
  assert.equal(doc.chapterBeats[0].goal, "Interogasi");
  for (const key of ["premise", "theme", "characters", "structure", "chapterBeats"]) {
    assert.ok(doc.autoFilled?.includes(key), `marked ${key}`);
  }
});

test("re-sync never overwrites manual edits, appends what's new", () => {
  const manual = outlineTemplate();
  manual.premise = "Premis manual penulis.";
  manual.characters = [
    { name: "Raka", want: "keinginan manual", need: "", wound: "", arc: "" },
  ];
  manual.volumes[0].climax = "Klimaks manual.";
  const merged = autofillOutline(manual, {
    novel: { synopsis: "Sinopsis lain." },
    characters: [
      { name: "Raka", summary: "dari tokoh", details: "arc tokoh" },
      { name: "Sinta", summary: "mau bebas" },
    ],
    graph,
  });
  assert.equal(merged.premise, "Premis manual penulis.");
  assert.equal(merged.characters[0].want, "keinginan manual");
  assert.equal(merged.characters[0].arc, "arc tokoh"); // empty sub-field filled
  assert.equal(merged.characters[1].name, "Sinta"); // appended
  assert.equal(merged.volumes[0].climax, "Klimaks manual.");
  // Idempotent: second sync changes nothing.
  const again = autofillOutline(merged, {
    characters: [{ name: "Sinta", summary: "mau bebas" }],
    graph,
  });
  assert.equal(again.characters.length, 2);
  assert.equal(again.chapterBeats.length, merged.chapterBeats.length);
});
