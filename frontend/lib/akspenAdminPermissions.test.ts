// Unit tests for lib/akspenAdminPermissions.ts — run:
// node --test lib/akspenAdminPermissions.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canAccessAdminPanel,
  normalizeAkspenRole,
  resolveAdminPermissions,
} from "./akspenAdminPermissions.ts";

test("peran dari akspen_role server, fallback stored+custom", () => {
  assert.equal(normalizeAkspenRole({ akspen_role: "admin" }), "admin");
  assert.equal(
    normalizeAkspenRole({ akspen_role: "admin_utama" }),
    "admin_utama",
  );
  assert.equal(normalizeAkspenRole({ akspen_role: "member" }), "member");
  assert.equal(
    normalizeAkspenRole({ stored_role: "admin", permissions_custom: true }),
    "admin",
  );
  assert.equal(
    normalizeAkspenRole({ stored_role: "admin", permissions_custom: false }),
    "admin_utama",
  );
  assert.equal(normalizeAkspenRole({ role: "creator" }), "member");
  assert.equal(normalizeAkspenRole({ role: "super_admin" }), "super_admin");
});

test("izin: super/utama semua, biasa set kustom, kosong terbedakan", () => {
  assert.equal(resolveAdminPermissions({ role: "super_admin" }), null);
  // Admin Utama: permissions absen + can_write true.
  assert.equal(
    resolveAdminPermissions({ role: "admin", canWriteMaterials: true }),
    null,
  );
  // Admin biasa kosong: permissions absen (omitempty) + false.
  assert.deepEqual(
    resolveAdminPermissions({ role: "admin", canWriteMaterials: false }),
    [],
  );
  assert.deepEqual(
    resolveAdminPermissions({
      role: "admin",
      permissions: ["email_manage"],
      canWriteMaterials: false,
    }),
    ["email_manage"],
  );
  // Data akses tidak terbaca: tidak tahu, jangan sembunyikan.
  assert.equal(resolveAdminPermissions({ role: "admin" }), undefined);
  assert.deepEqual(resolveAdminPermissions({ role: "reader" }), []);
});

test("section sensitif sembunyi untuk Admin biasa tanpa izin", () => {
  const biasa = ["can_write_materials"];
  assert.equal(canAccessAdminPanel(biasa, "admin", "materi"), true);
  assert.equal(canAccessAdminPanel(biasa, "admin", "email"), false);
  assert.equal(canAccessAdminPanel(biasa, "admin", "pengumuman"), false);
  assert.equal(canAccessAdminPanel(biasa, "admin", "ringkasan"), false);
  assert.equal(canAccessAdminPanel(biasa, "admin", "antrean-praktik"), false);
  // Antrean Analisis: hanya analysis_manage (Super/Utama semua).
  assert.equal(canAccessAdminPanel(biasa, "admin", "antrean-analisis"), false);
  assert.equal(
    canAccessAdminPanel(["analysis_manage"], "admin", "antrean-analisis"),
    true,
  );
  assert.equal(canAccessAdminPanel(null, "admin", "antrean-analisis"), true);
  assert.equal(
    canAccessAdminPanel([], "super_admin", "antrean-analisis"),
    true,
  );
  assert.equal(canAccessAdminPanel(biasa, "admin", "jalur-badge"), false);
  assert.equal(canAccessAdminPanel([], "admin", "member"), false);
  // Admin Utama (null) + data belum tersedia (undefined): tampil.
  assert.equal(canAccessAdminPanel(null, "admin", "email"), true);
  assert.equal(canAccessAdminPanel(undefined, "admin", "email"), true);
  // AI hanya Super User.
  assert.equal(canAccessAdminPanel(null, "admin", "ai"), false);
  assert.equal(canAccessAdminPanel(null, "super_admin", "ai"), true);
});

import {
  AKSPEN_ADMIN_BIDANG,
  bidangChecked,
  hasAnyAdminPermission,
  matchAdminPreset,
  permissionsForBidang,
  toggleBidang,
} from "./akspenAdminPermissions.ts";

test("bidang terpisah: materi tidak membuka kamus/tools/dataset", () => {
  const materiSaja = ["can_write_materials"];
  assert.equal(canAccessAdminPanel(materiSaja, "admin", "materi"), true);
  assert.equal(canAccessAdminPanel(materiSaja, "admin", "kamus"), false);
  assert.equal(canAccessAdminPanel(materiSaja, "admin", "tools"), false);
  assert.equal(canAccessAdminPanel(["kamus_manage"], "admin", "kamus"), true);
  assert.equal(canAccessAdminPanel(["dataset_manage"], "admin", "kamus"), true);
  assert.equal(canAccessAdminPanel(["dataset_manage"], "admin", "tools"), true);
  assert.equal(canAccessAdminPanel(["editor_cover_manage"], "admin", "materi"), true);
  assert.equal(canAccessAdminPanel(["announcements_manage"], "admin", "pengumuman"), true);
  assert.equal(canAccessAdminPanel(["announcements_manage"], "admin", "pengajuan"), false);
  assert.equal(canAccessAdminPanel(["bank_manage"], "admin", "pengumuman"), false);
  assert.equal(canAccessAdminPanel([], "admin", "beranda"), false);
  assert.equal(canAccessAdminPanel(["hero_manage"], "admin", "beranda"), true);
  assert.equal(hasAnyAdminPermission([], ["users_manage"]), false);
  assert.equal(hasAnyAdminPermission(null, ["users_manage"]), true);
});

test("permissions_custom membedakan utama vs biasa kosong", () => {
  assert.equal(
    resolveAdminPermissions({ role: "admin", permissionsCustom: false }),
    null,
  );
  assert.deepEqual(
    resolveAdminPermissions({ role: "admin", permissionsCustom: true }),
    [],
  );
  assert.deepEqual(
    resolveAdminPermissions({
      role: "admin",
      permissionsCustom: true,
      permissions: ["kamus_manage"],
    }),
    ["kamus_manage"],
  );
});

test("preset + centang bidang", () => {
  assert.equal(matchAdminPreset([]), "tanpa-izin");
  assert.equal(
    matchAdminPreset(permissionsForBidang(["materi", "editor-cover"])),
    "penulis-materi",
  );
  assert.equal(matchAdminPreset(["kamus_manage"]), null);
  const keamanan = AKSPEN_ADMIN_BIDANG.find((b) => b.id === "keamanan")!;
  let perms = toggleBidang(["overview"], keamanan, true);
  assert.equal(bidangChecked(perms, keamanan), true);
  assert.ok(perms.includes("suspend_user"));
  perms = toggleBidang(perms, keamanan, false);
  assert.deepEqual(perms, ["overview"]);
  const ai = AKSPEN_ADMIN_BIDANG.find((b) => b.id === "ai")!;
  assert.deepEqual(ai.keys, []);
});

test("moderasi novel hanya izin content_moderation", () => {
  assert.equal(
    canAccessAdminPanel(["content_moderation"], "admin", "novel"),
    true,
  );
  // Izin laporan lama tidak lagi membuka moderasi novel.
  assert.equal(
    canAccessAdminPanel(["reports_read", "reports_resolve"], "admin", "novel"),
    false,
  );
  assert.equal(canAccessAdminPanel([], "admin", "novel"), false);
  assert.equal(canAccessAdminPanel(null, "admin", "novel"), true);
  assert.equal(canAccessAdminPanel([], "super_admin", "novel"), true);
  const bidang = AKSPEN_ADMIN_BIDANG.find((b) => b.id === "moderasi-novel")!;
  assert.deepEqual(bidang.keys, ["content_moderation"]);
});
