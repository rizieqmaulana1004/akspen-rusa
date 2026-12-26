// Area C AKSPEN batch 2 (2026-12-27): Studio Sastra/Materi,
// Pengaturan/Misi, Tes/Praktik, panel admin, modal/listbox
// bersama. Source-assertion seperti akspenAreaC.test.ts.
// Run: node --test lib/akspenAreaC2.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = new URL("..", import.meta.url).pathname;
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

test("modal membuat latar inert dan drawer trap fokus", () => {
  const modal = read("components/ModalShell.tsx");
  assert.ok(modal.includes("inert"), "latar modal inert");
  const prim = read("components/UiPrimitives.tsx");
  assert.ok(prim.includes("inert"), "drawer latar inert");
});

test("AdminSheet dirty minta konfirmasi buang perubahan", () => {
  const ui = read("components/AdminUi.tsx");
  assert.ok(ui.includes("Buang Perubahan"));
  assert.ok(ui.includes("closeDisabled"));
  assert.ok(ui.includes("aria-activedescendant"), "listbox keyboard");
  assert.ok(ui.includes("useId"), "id opsi aman dari spasi ariaLabel");
});

test("AdminList sublabel + onViewChange + hitungan jujur", () => {
  const list = read("components/AdminList.tsx");
  assert.ok(list.includes("sublabel"));
  assert.ok(list.includes("onViewChange"));
  assert.ok(list.includes("belum diketahui"));
});

test("Studio Sastra: form ringkas, buat langsung menulis, aksi langsung", () => {
  const novels = read("components/StudioNovelsClient.tsx");
  assert.ok(novels.includes("Buat & Mulai Menulis"));
  assert.ok(novels.includes("/studio/write/"), "selesai buat langsung ke editor");
  const writer = read("components/WriterStudio.tsx");
  assert.ok(writer.includes("AdminSelect"), "filter/sort listbox bersama");
  assert.ok(!writer.includes("<select"), "native select filter hilang");
});

test("editor tulis pribadi: tanpa copy publish/700, drawer search", () => {
  const editor = read("components/WriteEditorClient.tsx");
  assert.ok(editor.includes("data-drawer-search"));
  assert.ok(editor.includes("Ekspor karya"));
  assert.ok(!editor.includes("MIN_CHAPTER_WORDS"));
});

test("Studio Materi label simpan eksplisit terbit/jadwal", () => {
  const materi = read("components/StudioMateriClient.tsx");
  assert.ok(materi.includes("Simpan & Terbitkan"));
  assert.ok(materi.includes("Simpan & Jadwalkan"));
  assert.ok(!materi.includes("<select"), "tipe materi pakai AdminSelect");
  const list = read("components/AdminMateriList.tsx");
  assert.ok(list.includes("Simpan & Terbitkan"));
  assert.ok(list.includes("Terakhir dimuat"));
});

test("panel soal: dirty jelas, nilai lulus valid, konfirmasi hapus", () => {
  const ujian = read("components/StudioMateriUjian.tsx");
  assert.ok(ujian.includes("Ada perubahan belum tersimpan"));
  assert.ok(ujian.includes("Nilai lulus harus 1 sampai 100"));
});

test("Pengaturan: social URL divalidasi, dirty warning, avatar preview, hapus akun", () => {
  const p = read("components/PengaturanClient.tsx");
  assert.ok(p.includes("socialError"));
  assert.ok(p.includes("instagram.com"));
  assert.ok(p.includes("beforeunload"));
  assert.ok(p.includes("Simpan Foto Profil"));
  assert.ok(p.includes("scroll-mt-28"), "anchor tidak ketutup header");
  assert.ok(p.includes("hapus-akun"));
  assert.ok(p.includes("HAPUS"));
});

test("Misi retry, denominator langkah, CTA lanjut, praktik terkunci", () => {
  const m = read("components/MisiClient.tsx");
  assert.ok(m.includes("reloadKey"));
  assert.ok(m.includes("Muat Ulang"));
  assert.ok(m.includes("langkah"));
  assert.ok(m.includes("Lanjut:"));
  assert.ok(m.includes("Terkunci"));
  assert.ok(m.includes("aria-disabled"));
});

test("Tes radiogroup keyboard + progress terjawab", () => {
  const t = read("components/MateriUjian.tsx");
  assert.ok(t.includes('role="radiogroup"'));
  assert.ok(t.includes("ArrowDown"));
  assert.ok(t.includes("soal terjawab"));
  assert.ok(t.includes("akspen-praktik-draf"), "draf praktik autosave lokal");
  assert.ok(t.includes("Buka Lagi Praktik"));
});

test("Praktik daftar search/filter/error retry/empty CTA", () => {
  const p = read("components/PraktikClient.tsx");
  assert.ok(p.includes("AdminSelect"));
  assert.ok(p.includes("Muat Ulang"));
  assert.ok(p.includes("Lihat Materi"));
});

test("Ringkasan admin jujur belum termuat + copas search/filter/sort", () => {
  const r = read("components/AdminRingkasan.tsx");
  assert.ok(r.includes("Belum termuat"));
  assert.ok(r.includes("Cari deteksi copas"));
  assert.ok(r.includes("Percobaan terbanyak"));
  assert.ok(r.includes("Terakhir dimuat"));
});

test("Bank data: pengajuan kontekstual, pratinjau pengumuman, arsip lampiran", () => {
  const b = read("components/AdminBankData.tsx");
  assert.ok(b.includes("Setujui"));
  assert.ok(b.includes("Kembalikan ke Menunggu"));
  assert.ok(b.includes("Pratinjau Popup"));
  assert.ok(b.includes("image_url"));
  assert.ok(b.includes("link_url"));
});

test("antrean praktik draf lokal + konfirmasi + catatan wajib belum lulus", () => {
  const u = read("components/AdminUjian.tsx");
  assert.ok(u.includes("akspen-antrean-draf"));
  assert.ok(u.includes("Catatan wajib diisi bila belum lulus"));
  assert.ok(u.includes("Nyatakan Lulus?"));
  assert.ok(u.includes("Cari materi syarat"), "checklist badge search");
});

test("kamus error-load jujur + rename atomik UI", () => {
  const k = read("components/AdminToolsAi.tsx");
  assert.ok(k.includes("Selesaikan Ganti Nama"));
  assert.ok(k.includes("renamePending"));
  assert.ok(k.includes("Jumlah entri kustom belum diketahui"));
  assert.ok(k.includes("reorderAman"), "reorder tools aman saat filter");
  assert.ok(k.includes("onViewChange"));
});

test("email tab keyboard + inbox ringkas sublabel", () => {
  const e = read("components/AdminEmail.tsx");
  assert.ok(e.includes("email-tab-"));
  assert.ok(e.includes("ArrowRight"));
  assert.ok(e.includes("tabpanel"));
  assert.ok(e.includes("sublabel"));
});

test("kode akses sublabel status/pemakaian", () => {
  const a = read("components/AdminAccessCodes.tsx");
  assert.ok(a.includes("sublabel"));
  assert.ok(a.includes("Dipakai"));
});

test("buat akun ringkasan salin + konfirmasi role admin", () => {
  const c = read("components/AdminCreateAccount.tsx");
  assert.ok(c.includes("Salin Ringkasan"));
  assert.ok(c.includes("Konfirmasi Role Admin?"));
  assert.ok(c.includes("closeDisabled"));
});

test("glossary error-load retry + sheet dirty", () => {
  const g = read("components/AdminGlossary.tsx");
  assert.ok(g.includes("loadFailed"));
  assert.ok(g.includes("Muat Ulang"));
  assert.ok(g.includes("Jumlah istilah belum diketahui"));
});
