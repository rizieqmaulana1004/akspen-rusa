// Tanya AI + Konfigurasi AI admin: kontrak configured di
// history dan daftar provider bebas urutan di panel admin.
// Run: node --test lib/akspenAi.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const read = (rel: string) =>
  readFileSync(join(import.meta.dirname, "..", rel), "utf8");

test("normalize history membawa configured, default true", () => {
  const ai = read("lib/akspenAi.ts");
  assert.ok(ai.includes("configured: boolean"));
  // Hanya false eksplisit yang berarti belum aktif; field
  // tidak ada tidak boleh memunculkan "belum aktif" palsu.
  assert.ok(ai.includes("configured: root?.configured !== false"));
});

test("TanyaAi menampilkan belum aktif hanya saat configured false", () => {
  const client = read("components/ToolsBelajarClient.tsx");
  assert.ok(client.includes("history.configured === false"));
  assert.ok(client.includes('{ kind: "inactive" }'));
});

test("panel AI admin: daftar provider bebas urutan, bukan slot tetap", () => {
  const panel = read("components/AdminToolsAi.tsx");
  // Kontrak baru: array providers, urutan array = urutan coba.
  assert.ok(panel.includes("providers: providers.map"));
  assert.ok(panel.includes("api_key: p.api_key.trim()"));
  assert.ok(panel.includes("enabled: p.enabled"));
  // Slot lama utama/cadangan/cadangan2 sudah tidak ada.
  assert.ok(!panel.includes("fallback_provider"));
  assert.ok(!panel.includes("fallback2_"));
  assert.ok(!panel.includes("clear_fallback"));
  // Aksi daftar + popup edit + satu tombol simpan.
  for (const label of [
    "Tambah Provider",
    "Jadikan Utama",
    "Simpan konfigurasi AI",
    "Cadangan ${enabledSeen}",
    "Nonaktif",
    "Ada perubahan belum tersimpan.",
  ]) {
    assert.ok(panel.includes(label), label);
  }
  // Preset cepat hanya mengisi form.
  for (const preset of [
    "https://ai.sumopod.com/v1",
    "https://api.groq.com/openai/v1",
    "https://api.zephrouter.com/v1",
    "https://api.dunianaskah.my.id/v1",
    "muse-chat",
    "glm-5.3-flash",
    "openai/gpt-oss-20b",
    "glm-4.7-flash",
  ]) {
    assert.ok(panel.includes(preset), preset);
  }
  // Guard: tidak simpan sebelum config termuat, maks 12.
  assert.ok(panel.includes("if (busy || !loaded) return;"));
  assert.ok(panel.includes("AI_PROVIDER_MAX = 12"));
});
