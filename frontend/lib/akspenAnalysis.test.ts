// Analisis Admin member: normalisasi respons API defensif.
// Run: node --test lib/akspenAnalysis.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  normalizeAnalysisList,
  normalizeAnalysisRequest,
  normalizeAssessment,
} from "./akspenAnalysisCore.ts";

const root = join(import.meta.dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

test("item both: ai string + admin terstruktur + rubrik + komentar bagian", () => {
  const item = normalizeAnalysisRequest({
    id: "req-1",
    kind: "bab",
    mode: "both",
    status: "done",
    title: "Bab pembuka",
    work_title: "Senja Terakhir",
    chapter_title: "Bab 1 - Pulang",
    text: "isi bab",
    note: "fokus hook",
    ai_result: "Skor: 72\nRingkasan: Hook kuat.\nKekuatan\n- Pembuka tajam",
    admin_result: {
      score: 80,
      summary: "Ritme enak.",
      strengths: ["Dialog hidup"],
      problems: "POV goyang\n- Info dump di tengah",
      suggestions: [{ text: "Potong paragraf 3" }],
      rubric: [
        { name: "Struktur", score: 85, max: 100, note: "Rapi" },
        { aspect: "Dialog", score: 4, max: 5 },
      ],
      section_comments: [
        { quote: "Ia pulang.", comment: "Pembuka efektif." },
        "Penutup menggantung bagus.",
      ],
      reviewer_name: "Admin R",
    },
    created_at: "2026-12-27T01:00:00Z",
    reviewed_at: "2026-12-27T05:00:00Z",
  });
  assert.ok(item);
  assert.equal(item.status, "done");
  assert.equal(item.workTitle, "Senja Terakhir");
  assert.match(item.aiRaw, /Skor: 72/);
  assert.equal(item.ai, null);
  assert.equal(item.admin?.score, 80);
  assert.deepEqual(item.admin?.problems, [
    "POV goyang",
    "Info dump di tengah",
  ]);
  assert.deepEqual(item.admin?.suggestions, ["Potong paragraf 3"]);
  assert.equal(item.admin?.rubric[1].max, 5);
  assert.equal(item.admin?.sectionComments[0].section, "Ia pulang.");
  assert.equal(item.admin?.reviewer, "Admin R");
});

test("status alias + bungkus daftar + rubrik bentuk map", () => {
  const list = normalizeAnalysisList({
    items: [
      { id: "a", kind: "dialog", mode: "admin", status: "queued" },
      { id: "b", kind: "narasi", mode: "both", status: "in_review" },
      {
        id: "c",
        kind: "bab",
        mode: "admin",
        status: "rejected",
        reject_reason: "Teks terlalu pendek.",
      },
      { kind: "bab", mode: "ai", status: "done" },
    ],
  });
  assert.deepEqual(
    list.map((i) => i.status),
    ["pending", "reviewing", "rejected"],
  );
  assert.equal(list[2].rejectReason, "Teks terlalu pendek.");

  const assessment = normalizeAssessment({
    total_score: 120,
    scores: { Struktur: 90, Ritme: { score: 70, note: "Padat" } },
  });
  assert.equal(assessment?.score, 100);
  assert.deepEqual(
    assessment?.rubric.map((r) => r.name),
    ["Struktur", "Ritme"],
  );
  assert.equal(normalizeAssessment({}), null);
  assert.equal(normalizeAssessment("teks"), null);
});

test("permukaan member: mode, riwayat, pintu studio, tanpa Admin*.tsx", () => {
  const tools = read("components/AiAnalysisTools.tsx");
  assert.match(tools, /AnalysisModePicker/);
  assert.match(tools, /submitAnalysis/);
  assert.match(tools, /Catatan buat penilai/);
  assert.match(tools, /akspen-analisis-draf/);

  const history = read("components/AnalysisHistory.tsx");
  assert.match(history, /Penilaian Ulang/);
  assert.match(history, /AnalysisCompare/);
  assert.match(history, /reassessAnalysisRequest/);

  const registry = read("components/ToolsRegistry.tsx");
  assert.match(registry, /"riwayat-analisis": \(\) => <RiwayatAnalisisSection \/>/);

  const editor = read("components/WriteEditorClient.tsx");
  assert.match(editor, /Kirim Analisis Admin/);
  assert.match(editor, /StudioAnalysisModal/);

  const modal = read("components/StudioAnalysisModal.tsx");
  assert.match(modal, /Teks Terpilih/);
  assert.match(modal, /naskah di editor tidak/i);
});

test("hasil admin bentuk datar panel admin + gerbang publish + total rubrik", () => {
  const base = {
    id: "flat-1",
    kind: "dialog",
    mode: "both",
    title: "Adegan pasar",
    ai_result: "Skor: 65",
    rubric: [
      { aspect: "Kealamian Dialog", score: 16, max: 20 },
      { aspect: "Suara Khas Tokoh", score: 14, max: 20 },
      { aspect: "Subteks & Konflik", score: 15, max: 20 },
      { aspect: "Penanda Aksi & Beat", score: 17, max: 20 },
      { aspect: "Ritme & Porsi Dialog", score: 13, max: 20 },
    ],
    strengths: ["Suara tokoh beda"],
    problems: "Tag dialog berulang",
    suggestions: ["Variasikan beat"],
    section_comments: [{ quote: "Pergi sana!", comment: "Tajam." }],
  };
  const draft = normalizeAnalysisRequest({
    ...base, status: "dinilai", publish: false,
  });
  assert.equal(draft?.status, "reviewing");
  assert.equal(draft?.admin, null);

  const done = normalizeAnalysisRequest({
    ...base, status: "selesai", publish: true,
  });
  assert.equal(done?.status, "done");
  assert.equal(done?.admin?.score, 75);
  assert.equal(done?.admin?.rubric.length, 5);
  assert.deepEqual(done?.admin?.problems, ["Tag dialog berulang"]);
  assert.equal(done?.admin?.sectionComments[0].section, "Pergi sana!");

  const waiting = normalizeAnalysisRequest({
    id: "flat-2", kind: "bab", mode: "admin", status: "menunggu",
  });
  assert.equal(waiting?.status, "pending");
  assert.equal(waiting?.admin, null);
});
