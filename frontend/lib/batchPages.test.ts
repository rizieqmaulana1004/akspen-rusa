// Batch halaman lama (Komunitas/Event/Pekerjaan Novelovia):
// permukaannya sudah dihapus di AKSPEN RUSA — Komunitas dan
// Event redirect ke Materi, marketplace/kontrak 404, klien
// koin stub. Test ini mengunci keadaan mati itu supaya pintu
// lama tidak hidup lagi diam-diam.
// Run: node --test lib/batchPages.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("komunitas + event: rute lama redirect ke Materi", () => {
  assert.ok(
    read("app/komunitas/page.tsx").includes('redirect("/materi")'),
    "/komunitas redirect",
  );
  assert.ok(
    read("app/acara/page.tsx").includes('redirect("/materi")'),
    "/acara redirect",
  );
  const shell = read("components/AppShell.tsx");
  assert.ok(!shell.includes('href: "/komunitas"'), "no Komunitas nav");
  assert.ok(!shell.includes('href: "/acara"'), "no Event nav");
});

test("pekerjaan/marketplace: closed in AKSPEN, no doors anywhere", () => {
  const shell = read("components/AppShell.tsx");
  assert.ok(!shell.includes('creatorHrefForHost("/marketplace")'), "no Pekerjaan door");
  assert.ok(!shell.includes('href: "/jobs"'), "no Jobs nav");
  assert.ok(!shell.includes('"/contracts"'), "no Kontrak nav");
  for (const route of [
    "app/marketplace/page.tsx",
    "app/marketplace/new/page.tsx",
    "app/contracts/page.tsx",
  ]) {
    assert.ok(read(route).includes("notFound()"), `${route} closed`);
  }
  for (const stub of [
    "components/MarketplaceClient.tsx",
    "components/ContractDetailClient.tsx",
    "components/CoinsClient.tsx",
  ]) {
    assert.ok(read(stub).includes("export {};"), `${stub} stub kosong`);
  }
});

test("navbar trailing icons: shared tab toolbar tetap utuh", () => {
  const ui = read("components/MarketplaceUi.tsx");
  assert.ok(ui.includes("trailing"), "UnderlineTabs trailing prop");
  assert.ok(ui.includes("TabToolbarIcons"), "shared tab toolbar icons");
  assert.ok(ui.includes("shrink-0"), "icons never squeezed out on phones");
  assert.ok(ui.includes("min-w-0 flex-1"), "tab row shrinks/scrolls instead");
});
