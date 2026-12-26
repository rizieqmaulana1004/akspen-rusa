// Area C lama (penawaran Editor/Ilustrator/Voice Over,
// mergeOfferPage/upsertOffer) permukaannya sudah dihapus di
// AKSPEN RUSA: studio role lain 404, lib creatorStudio stub.
// Yang masih hidup dari file ini: bookmark Pengaturan.
// Run: node --test lib/areaC.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (file: string) =>
  readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

test("studio role creator lain 404, creatorStudio stub kosong", () => {
  for (const route of [
    "app/studio/editor/page.tsx",
    "app/studio/translator/page.tsx",
    "app/studio/illustrator/page.tsx",
    "app/studio/voice/page.tsx",
  ]) {
    assert.ok(src(route).includes("notFound()"), `${route} 404`);
  }
  assert.ok(src("lib/creatorStudio.ts").includes("export {};"));
});

test("bookmark section=profile mendarat di Profil; Profil Kreator sudah tidak ada", () => {
  const settings = src("components/PengaturanClient.tsx");
  assert.match(settings, /section === "profile"/);
  assert.doesNotMatch(settings, /id="profil-kreator"/);
  assert.doesNotMatch(settings, /RoleProfileSettings/);
});
