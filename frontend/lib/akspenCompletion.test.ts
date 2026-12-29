// Selesai dipelajari materi: OTOMATIS dari Tes Pemahaman lulus
// (backend menurunkan completed_by_me), tanpa tombol tandai
// manual. Kontrak: badge kartu/detail + progres Misi tetap,
// reader hanya teks petunjuk kecil.
// Run: node --test lib/akspenCompletion.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (rel: string) =>
  readFileSync(new URL(rel, import.meta.url), "utf8");

test("lib: completed_by_me baca-saja + progres /completions, tanpa setter manual", () => {
  const lib = read("./akspen.ts");
  assert.match(lib, /completed_by_me\?: boolean/);
  assert.match(lib, /export interface AkspenMaterialProgress/);
  assert.match(lib, /export async function fetchAkspenMaterialProgress/);
  assert.match(lib, /"\/api\/v1\/akspen-materials\/completions"/);
  // Tidak ada lagi tandai manual dari frontend.
  assert.doesNotMatch(lib, /setAkspenMaterialCompleted/);
  assert.doesNotMatch(lib, /\/complete`/);
  // Field baca-saja tidak ikut terkirim ke decoder strict admin.
  assert.match(lib, /\| "completed_by_me"/);
});

test("reader: tanpa tombol manual, petunjuk kecil bila login + belum selesai + ada tes", () => {
  const reader = read("../components/MateriReaderClient.tsx");
  assert.doesNotMatch(reader, /Tandai Selesai Dibaca/);
  assert.doesNotMatch(reader, /Batalkan/);
  assert.doesNotMatch(reader, /setAkspenMaterialCompleted/);
  assert.doesNotMatch(reader, /toggleCompleted/);
  // completed murni dari server.
  assert.match(reader, /const completed = materi\?\.completed_by_me \?\? false;/);
  // Petunjuk hanya member login yang belum selesai dan
  // materinya punya Tes Pemahaman; sudah lulus = tanda kecil.
  assert.match(
    reader,
    /Selesaikan Tes Pemahaman untuk menandai materi ini selesai\s+dipelajari/,
  );
  assert.match(reader, /\{user && completed \? \(/);
  assert.match(reader, /✓ Sudah Dipelajari/);
  assert.match(reader, /user && hasQuiz \? \(/);
  // Petunjuk sebelum kartu Tes & Praktik.
  assert.ok(
    reader.indexOf("Selesaikan Tes Pemahaman") <
      reader.indexOf('id="tes-praktik"'),
  );
});

test("kartu + detail: badge selesai hanya bila completed_by_me", () => {
  const card = read("../components/MateriCard.tsx");
  assert.match(card, /materi\.completed_by_me \? \(/);
  assert.match(card, />\s*Selesai\s*</);
  assert.match(card, /"sudah selesai dipelajari"/);
  const detail = read("../components/MateriDetailClient.tsx");
  assert.match(detail, /materi\.completed_by_me \? \(/);
  assert.match(detail, /✓ Sudah Dipelajari/);
});

test("misi: progres X dari Y + progress bar member login tetap dari /completions", () => {
  const misi = read("../components/MisiClient.tsx");
  assert.match(misi, /fetchAkspenMaterialProgress\(\)/);
  assert.match(misi, /Materi selesai \$\{materiProgress\.completed\} dari \$\{materiProgress\.total\}/);
  assert.match(misi, /aria-label="Progres materi selesai dipelajari"/);
});
