// Integrasi akhir dampak backend (2026-12-27): quiz tanpa
// correct_count, popup /go tab baru, pending_email + batalkan,
// gerbang must_change_password, label notifikasi AKSPEN, copy
// hapus akun bersih. Run: node --test lib/akspenIntegrasi.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = join(import.meta.dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

test("quiz: tidak ada correct_count / 0 dari N, pakai score_percent", () => {
  const ujian = read("lib/akspenUjian.ts");
  assert.ok(!ujian.includes("correct_count: num"), "correct_count tidak dibaca");
  assert.match(ujian, /score_percent: num\(data\.score_percent\)/);
  const ui = read("components/MateriUjian.tsx");
  assert.ok(!ui.includes("result.correct_count"), "UI tidak menampilkan correct_count");
  assert.ok(!ui.includes("Soal Benar"), "label soal benar hilang");
  assert.match(ui, /label="Total Soal"/);
});

test("popup pengumuman: link /go buka tab baru ke origin API", () => {
  const popup = read("components/PengumumanPopup.tsx");
  assert.match(popup, /akspen-announcements\\\/\[\^\/\]\+\\\/go/);
  assert.match(popup, /const href = lewatGo \? `\$\{API_URL\}\$\{link\}` : link;/);
  assert.match(popup, /target: "_blank", rel: "noopener noreferrer"/);
});

test("Pengaturan: pending_email tampil + batalkan DELETE /me/email/pending", () => {
  const ui = read("components/PengaturanClient.tsx");
  assert.match(ui, /user\.pendingEmail/);
  assert.match(ui, /"\/api\/v1\/me\/email\/pending"/);
  assert.match(ui, /method: "DELETE"/);
  assert.match(ui, /Batalkan Permintaan/);
  // Sukses ganti email tidak lagi mengklaim email utama berganti.
  assert.ok(!ui.includes("Pakai email baru ini untuk masuk berikutnya"));
  const api = read("lib/api.ts");
  assert.match(api, /pendingEmail: api\.pending_email \?\? null/);
  assert.match(api, /mustChangePassword: api\.must_change_password === true/);
});

test("must_change_password: gerbang form saja + login diarahkan", () => {
  const gate = read("components/MustChangePasswordGate.tsx");
  assert.match(gate, /user\?\.mustChangePassword/);
  assert.match(gate, /"\/api\/v1\/me\/change-password"/);
  assert.match(gate, /Keluar/);
  const layout = read("app/layout.tsx");
  assert.match(layout, /<MustChangePasswordGate>[\s\S]*<AppShell>/);
  const form = read("components/AuthForm.tsx");
  assert.match(form, /postLoginDestination\(user\.role, next, user\.mustChangePassword\)/);
});

test("notifikasi AKSPEN: label kind baru + kategori materi/praktik", () => {
  const bell = read("components/NotificationBell.tsx");
  for (const kind of ["material_comment", "material_comment_reply", "practice_submitted", "practice_reviewed"]) {
    assert.ok(bell.includes(kind), kind);
  }
  assert.match(bell, /\["materi", "praktik", "system"\]/);
  const dict = read("lib/dictionaries.ts");
  for (const key of ["notifMaterialComment", "notifPracticeSubmitted", "notifPracticeReviewedPassed"]) {
    assert.ok(dict.includes(key), key);
  }
});

test("copy hapus akun bersih dari novel publik/saldo Novelovia", () => {
  const dict = read("lib/dictionaries.ts");
  const warning = dict.match(/deleteAccountWarning: "([^"]*)"/)?.[1] ?? "";
  assert.ok(warning.length > 0);
  assert.ok(!/novel publik|saldo|transaksi/i.test(warning), warning);
});
