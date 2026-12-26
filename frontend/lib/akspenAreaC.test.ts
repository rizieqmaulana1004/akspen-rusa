// Area C AKSPEN (2026-12-26): tombol Isi admin bawa ?materi=id,
// rubrik "Lainnya" bisa dipilih, member admin >200 jujur
// (pencarian server + muat bertahap), error load tidak tampil
// kosong, form Studio Materi/Konfigurasi AI tidak simpan sebelum
// load, popup Tes ada jalan keluar saat submit gagal.
// Run: node --test lib/akspenAreaC.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = new URL("..", import.meta.url).pathname;
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

test("tombol Isi materi admin membawa ?materi=id", () => {
  const list = read("components/AdminMateriList.tsx");
  assert.ok(
    list.includes("`/studio/materi?materi=${encodeURIComponent(m.id)}`"),
    "Isi harus membuka editor materi itu, bukan daftar",
  );
  assert.ok(!list.includes('href="/studio/materi"'), "href polos lama hilang");
});

test("error load daftar materi admin tidak tampil kosong", () => {
  const list = read("components/AdminMateriList.tsx");
  assert.ok(list.includes('"loading" | "ready" | "error"'));
  assert.ok(list.includes("Daftar materi belum termuat"));
  assert.ok(list.includes("Jumlah materi belum diketahui"));
  assert.ok(list.includes("Muat Ulang"));
});

test("rubrik Lainnya bisa dipilih dan membuka input sendiri", () => {
  const ujian = read("components/StudioMateriUjian.tsx");
  assert.ok(ujian.includes("const [lain, setLain]"));
  assert.ok(ujian.includes('value={lain ? "lain" : String(max)}'));
  assert.ok(ujian.includes('if (v === "lain") setLain(true)'));
  assert.ok(
    !ujian.includes('value={preset.includes(max) ? String(max) : "lain"}'),
    "value turunan preset lama (Lainnya tidak pernah kepilih) hilang",
  );
});

test("panel Tes/Praktik studio tidak membuka form kosong saat load gagal", () => {
  const ujian = read("components/StudioMateriUjian.tsx");
  assert.ok(!ujian.includes("setQuiz({ pass_score: 70, questions: [] })"));
  assert.ok(
    !ujian.includes('setPractice({ enabled: false, prompt: "", rubric: []'),
  );
  assert.ok(ujian.includes("Muat Ulang Tes"));
  assert.ok(ujian.includes("Muat Ulang Praktik"));
  assert.ok(ujian.includes("tidak tertimpa"));
});

test("popup Tes ada jalan keluar saat submit gagal", () => {
  const tes = read("components/MateriUjian.tsx");
  assert.ok(tes.includes("submitFailed"));
  assert.ok(tes.includes('const canClose = phase !== "jalan" || submitFailed'));
  assert.ok(tes.includes("setSubmitFailed(true)"));
  assert.ok(tes.includes("Keluar"));
  assert.ok(tes.includes("jawabanmu belum tersimpan"));
});

test("Konfigurasi AI tidak simpan sebelum load, error bukan terlarang", () => {
  const ai = read("components/AdminToolsAi.tsx");
  assert.ok(ai.includes("if (busy || !loaded) return"));
  assert.ok(ai.includes("disabled={busy || !loaded}"));
  assert.ok(ai.includes("err.status === 401 || err.status === 403"));
  assert.ok(ai.includes("setLoadError(true)"));
  assert.ok(ai.includes("Memuat konfigurasi AI"));
});

test("Studio Materi: load gagal bukan kosong, ?materi tidak dihapus, baru terkunci", () => {
  const studio = read("components/StudioMateriClient.tsx");
  assert.ok(studio.includes('"loading" | "ready" | "error"'));
  assert.ok(studio.includes("restoreFromUrl"));
  assert.ok(studio.includes("if (!list || restoredRef.current) return"));
  assert.ok(studio.includes('disabled={listState !== "ready"}'));
  assert.ok(studio.includes('if (!m && listState !== "ready") return'));
  assert.ok(studio.includes("Jumlah materi belum diketahui"));
});

test("member admin: indikator total, pencarian server, muat bertahap", () => {
  const bank = read("components/AdminBankData.tsx");
  assert.ok(bank.includes("memberTotal"));
  assert.ok(bank.includes("dari ${memberTotal} member termuat"));
  assert.ok(bank.includes("offset: String(offset)"));
  assert.ok(bank.includes('params.set("q", query)'));
  assert.ok(bank.includes("Muat ${MEMBER_PAGE} Berikutnya"));
  assert.ok(
    bank.includes(
      'onSearchChange={seksi.id === "member" ? onSearchMember : undefined}',
    ),
  );
  assert.ok(
    !bank.includes('"/api/v1/admin/users?limit=200"'),
    "fetch 200 polos tanpa indikator hilang",
  );
  const list = read("components/AdminList.tsx");
  assert.ok(list.includes("onSearchChange"));
  assert.ok(list.includes("countText"));
  assert.ok(list.includes("belowList"));
});

test("audit: antrean/jalur error bukan kosong, jalur baru terkunci", () => {
  const ujian = read("components/AdminUjian.tsx");
  assert.ok(ujian.includes("Antrean belum termuat"));
  assert.ok(ujian.includes("Jalur badge belum termuat"));
  assert.ok(ujian.includes("disabled={!paths || loadFailed}"));
  assert.ok(ujian.includes("Jumlah kiriman belum diketahui"));
});

test("audit: akses studio gagal bukan vonis tidak berizin", () => {
  const studio = read("components/StudioMateriClient.tsx");
  assert.ok(studio.includes("accessError"));
  assert.ok(studio.includes("Akses Studio Materi belum bisa dicek"));
});

test("audit: cap 500 materi jujur, quiz gagal muat tampil", () => {
  const lib = read("lib/akspen.ts");
  assert.ok(lib.includes("adminListAkspenMaterialsPage"));
  assert.ok(read("components/AdminMateriList.tsx").includes("dibatasi 500 pertama"));
  assert.ok(read("components/StudioMateriClient.tsx").includes("dibatasi 500 pertama"));
  const tes = read("components/MateriUjian.tsx");
  assert.ok(tes.includes("Ujian materi belum bisa dimuat"));
  assert.ok(tes.includes("Muat Ulang Ujian"));
});

test("audit: validasi UI ujian sama dengan backend", () => {
  const ujian = read("components/StudioMateriUjian.tsx");
  assert.ok(ujian.includes("Nilai lulus harus 1 sampai 100"));
  assert.ok(ujian.includes("Pilihan jawaban tidak boleh sama persis"));
  assert.ok(ujian.includes("Label rubrik tidak boleh sama persis"));
  assert.ok(ujian.includes("Praktik aktif butuh maks. kata"));
  assert.ok(ujian.includes("Hapus Tes?"));
});

test("audit: member banned tampil, pencarian @ dan cap, AI model wajib", () => {
  const admin = readFileSync(
    join(root, "../backend/internal/app/admin.go"),
    "utf8",
  );
  assert.ok(admin.includes("u.suspended_at"));
  assert.ok(admin.includes('json:"suspended_at,omitempty"'));
  const bank = read("components/AdminBankData.tsx");
  assert.ok(bank.includes('replace(/^@+/, "")'));
  assert.ok(bank.includes("Nama lengkap wajib diisi"));
  assert.ok(read("components/AdminToolsAi.tsx").includes("Model utama wajib diisi"));
});

test("backend listAdminUsers: offset, total, cari username", () => {
  const admin = readFileSync(
    join(root, "../backend/internal/app/admin.go"),
    "utf8",
  );
  assert.ok(admin.includes('q.Get("offset")'));
  assert.ok(admin.includes('"has_more"'));
  assert.ok(admin.includes("u.username::text ILIKE"));
  assert.ok(admin.includes("SELECT count(*)"));
});
