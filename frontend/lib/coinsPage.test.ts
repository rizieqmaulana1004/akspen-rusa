// Koin/payout dihapus total di AKSPEN RUSA: rute 404, klien
// stub kosong. Run: node --test lib/coinsPage.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (p: string) =>
  readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("koin mati: /coins 404, CoinsClient + PayoutPanel stub", () => {
  assert.ok(read("app/coins/page.tsx").includes("notFound()"));
  assert.ok(read("components/CoinsClient.tsx").includes("export {};"));
  assert.ok(read("components/PayoutPanel.tsx").includes("export {};"));
});
