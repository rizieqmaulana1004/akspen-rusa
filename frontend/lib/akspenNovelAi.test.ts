// Novel AI premium: wizard /novel-ai, kontrak POST
// /api/v1/akspen-ai/novel step outline/bab, timeout khusus
// 300 detik, error bahasa manusia, kartu entry di Tools.
// Run: node --test lib/akspenNovelAi.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const read = (rel: string) =>
  readFileSync(join(import.meta.dirname, "..", rel), "utf8");

test("client Novel AI: endpoint, step, dan timeout 300 detik", () => {
  const client = read("lib/akspenNovelAi.ts");
  assert.ok(client.includes('"/api/v1/akspen-ai/novel"'));
  assert.ok(client.includes('step: "outline"'));
  assert.ok(client.includes('step: "bab"'));
  assert.ok(client.includes("words: brief.jumlahKata"));
  // Bab bisa menit-an: jangan sampai kena deadline AI biasa.
  assert.ok(client.includes("NOVEL_AI_TIMEOUT_MS = 300_000"));
  assert.ok(client.includes("NOVEL_AI_WORD_OPTIONS = [1000, 2000, 3000]"));
});

test("error Novel AI bahasa manusia, kode mesin tidak tampil", () => {
  const client = read("lib/akspenNovelAi.ts");
  for (const label of [
    "Kuota AI kamu hari ini sudah habis",
    "Novel AI belum dikonfigurasi admin",
    "Layanan AI sedang bermasalah di sisi penyedia",
    "fitur Premium AI",
  ]) {
    assert.ok(client.includes(label), label);
  }
  assert.ok(client.includes('code === "ai_not_configured"'));
  assert.ok(client.includes('code === "ai_upstream_error"'));
  assert.ok(client.includes("err.status === 429"));
});

test("wizard lima langkah + hasil salin/buat lagi + login gate", () => {
  const wizard = read("components/NovelAiWizard.tsx");
  for (const label of [
    "Premium AI",
    "1. Tema ceritamu apa?",
    "2. Pilih genre",
    "3. Judul novelmu",
    "4. Outline bab",
    "Buatkan Otomatis",
    "Tulis Sendiri",
    "Outline dari AI (bisa diedit)",
    "5. Berapa panjang babnya?",
    "Buat Bab",
    "Salin Bab",
    "Buat Lagi",
    "/login?next=/novel-ai",
    "/register?next=/novel-ai",
  ]) {
    assert.ok(wizard.includes(label), label);
  }
  // Loading lama: popup solid + penghitung waktu berjalan.
  assert.ok(wizard.includes("aks-modal-panel"));
  assert.ok(wizard.includes("Berjalan {formatElapsed(elapsed)}"));
  assert.ok(wizard.includes("jangan tutup halaman ini"));
});

test("halaman /novel-ai dan kartu entry di Tools", () => {
  const page = read("app/novel-ai/page.tsx");
  assert.ok(page.includes("NovelAiWizard"));
  assert.ok(page.includes('canonical: "/novel-ai"'));
  const registry = read("components/ToolsRegistry.tsx");
  assert.ok(registry.includes('href="/novel-ai"'));
  assert.ok(registry.includes("Premium AI"));
});
