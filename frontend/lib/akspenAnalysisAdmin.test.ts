// Unit tests for lib/akspenAnalysisAdminCore.ts — run:
// node --test lib/akspenAnalysisAdmin.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildAnalysisPatchBody,
  defaultRubric,
  normalizeAnalysisDetail,
  normalizeAnalysisList,
  normalizeAnalysisRequest,
  textToPoints,
} from "./akspenAnalysisAdminCore.ts";

test("rubrik bawaan per jenis: 5 aspek maks 20, skor kosong", () => {
  for (const kind of ["bab", "dialog", "narasi"]) {
    const rubric = defaultRubric(kind);
    assert.equal(rubric.length, 5);
    assert.equal(rubric.reduce((sum, r) => sum + r.max, 0), 100);
    assert.ok(rubric.every((r) => r.score === null && r.aspect));
  }
  assert.match(defaultRubric("dialog")[0].aspect, /Dialog/);
  assert.match(defaultRubric("narasi")[0].aspect, /POV/);
  // Jenis tak dikenal tetap dapat rubrik umum.
  assert.equal(defaultRubric("puisi").length, 5);
});

test("normalizer: alias field + poin string[]/string + hasil AI objek", () => {
  const item = normalizeAnalysisRequest({
    id: "a1",
    status: "menunggu",
    kind: "dialog",
    user: { display_name: "Sari", username: "sari", email: "s@x.id" },
    title: "Bab 3 — Pasar",
    genre: "Fantasi",
    note: "Dialognya kaku gak?",
    body: "“Pergi,” kata Raka. Ia menoleh.",
    ai_result: {
      score: 72,
      strengths: ["Suara Raka khas"],
      problems: "Beat minim",
      suggestions: ["Tambah aksi"],
    },
    strengths: ["Pembuka hidup", ""],
    problems: "Subteks tipis",
    section_comments: [{ quote: "“Pergi,”", comment: "Terlalu datar." }],
    created_at: "2026-12-27T01:00:00Z",
  });
  assert.equal(item.memberName, "Sari");
  assert.equal(item.workTitle, "Bab 3 — Pasar");
  assert.equal(item.workContext, "Genre: Fantasi");
  assert.equal(item.memberNote, "Dialognya kaku gak?");
  assert.match(item.text, /Raka/);
  assert.match(item.aiResult, /Skor: 72\/100/);
  assert.match(item.aiResult, /Kekuatan:/);
  assert.equal(item.strengths, "Pembuka hidup");
  assert.equal(item.problems, "Subteks tipis");
  assert.deepEqual(item.sectionComments, [
    { quote: "“Pergi,”", comment: "Terlalu datar." },
  ]);
  // Belum ada rubrik tersimpan: bawaan dialog.
  assert.match(item.rubric[0].aspect, /Dialog/);
});

test("normalizer: rubrik tersimpan menang, list/detail terbungkus", () => {
  const detail = normalizeAnalysisDetail({
    request: {
      id: "a2",
      status: "dinilai",
      kind: "bab",
      rubric: [{ aspect: "Struktur & Alur", score: 15, max: 20 }],
      publish: false,
    },
  });
  assert.deepEqual(detail.rubric, [
    { aspect: "Struktur & Alur", score: 15, max: 20 },
  ]);
  assert.equal(detail.published, false);

  const list = normalizeAnalysisList({
    items: [{ id: "a2", status: "dinilai" }, { status: "menunggu" }],
  });
  assert.equal(list.length, 1);
  assert.equal(list[0].id, "a2");
  assert.deepEqual(normalizeAnalysisList(null), []);
});

test("body PATCH sesuai kontrak, poin daftar vs teks", () => {
  const input = {
    status: "selesai",
    rubric: [{ aspect: "Struktur & Alur", score: 15, max: 20 }],
    strengths: "- Pembuka hidup\n\n- Tokoh jelas",
    problems: "",
    suggestions: "Perkuat hook",
    sectionComments: [
      { quote: "  kutipan ", comment: " komentar " },
      { quote: "", comment: "" },
    ],
    publish: true,
  };
  assert.deepEqual(buildAnalysisPatchBody(input, false), {
    status: "selesai",
    rubric: [{ aspect: "Struktur & Alur", score: 15, max: 20 }],
    strengths: ["Pembuka hidup", "Tokoh jelas"],
    problems: [],
    suggestions: ["Perkuat hook"],
    section_comments: [{ quote: "kutipan", comment: "komentar" }],
    publish: true,
  });
  const asText = buildAnalysisPatchBody(input, true);
  assert.equal(asText.strengths, "Pembuka hidup\nTokoh jelas");
  assert.deepEqual(textToPoints("• satu\n* dua"), ["satu", "dua"]);
});
