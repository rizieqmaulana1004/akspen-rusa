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
  assert.equal(canAccessAdminPanel(biasa, "admin", "kode-akses"), false);
  assert.equal(canAccessAdminPanel([], "admin", "member"), false);
  // Admin Utama (null) + data belum tersedia (undefined): tampil.
  assert.equal(canAccessAdminPanel(null, "admin", "email"), true);
  assert.equal(canAccessAdminPanel(undefined, "admin", "email"), true);
  // AI hanya Super User.
  assert.equal(canAccessAdminPanel(null, "admin", "ai"), false);
  assert.equal(canAccessAdminPanel(null, "super_admin", "ai"), true);
});
