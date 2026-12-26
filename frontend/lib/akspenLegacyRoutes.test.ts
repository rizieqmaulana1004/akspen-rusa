// AKSPEN RUSA: konsol admin lama warisan Novelovia + /komunitas
// dimatikan via URL langsung (2026-12-26); panel aktif /admin
// (AdminBankData) + redirect bank-data/home jangan rusak.
// Run: node --test lib/akspenLegacyRoutes.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = new URL("..", import.meta.url).pathname;
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

test("section admin lama 404, panel AKSPEN aktif utuh", () => {
  for (const rel of [
    "app/admin/[section]/page.tsx",
    "app/admin/hero/page.tsx",
    "app/admin/plagiarism/page.tsx",
    "app/admin/users/page.tsx",
    "app/admin/moderation/page.tsx",
    "app/admin/moderation/[slug]/page.tsx",
    "app/admin/moderation/[slug]/chapter/[chapterId]/page.tsx",
    "app/admin/chat/page.tsx",
  ]) {
    assert.ok(read(rel).includes("notFound()"), `${rel} harus 404`);
  }
  assert.ok(
    read("app/admin/operations/page.tsx").includes('redirect("/admin")'),
    "operations legacy ke panel aktif",
  );
  const panel = read("app/admin/page.tsx");
  assert.ok(panel.includes("AdminBankData"), "/admin panel AKSPEN tetap");
  assert.ok(panel.includes("AdminGuard"), "/admin tetap ter-guard");
  assert.ok(
    read("app/admin/bank-data/page.tsx").includes('redirect("/admin")'),
    "bank-data redirect tetap",
  );
  assert.ok(
    read("app/admin/home/page.tsx").includes("/admin#beranda"),
    "home redirect ke section Beranda panel tetap",
  );
});

test("/komunitas redirect Materi, profil tanpa tombol Ikuti", () => {
  assert.ok(
    read("app/komunitas/page.tsx").includes('redirect("/materi")'),
    "/komunitas ke /materi pola /acara",
  );
  const mw = read("middleware.ts");
  assert.ok(mw.includes("komunitas"), "middleware redirect /komunitas");
  assert.ok(
    mw.includes("notFoundRewrite") && mw.includes("bank-data|home"),
    "middleware 404 section admin lama, bank-data/home lolos",
  );
  const profile = read("components/PublicProfileClient.tsx");
  assert.ok(!profile.includes("setFollowing"), "tidak ada follow action");
  assert.ok(!profile.includes('"Ikuti"'), "tidak ada label tombol Ikuti");
});
