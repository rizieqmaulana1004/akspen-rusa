// Permukaan Novelovia di balik lib/coinBalance.ts sudah dihapus di
// AKSPEN RUSA: modulnya stub kosong dan tidak diimpor rute/
// komponen mana pun. Test lama modul itu diganti pin keadaan
// mati ini. Run: node --test lib/coinBalance.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("lib/coinBalance stub kosong (fitur dihapus)", () => {
  const src = readFileSync(new URL("./coinBalance.ts", import.meta.url), "utf8");
  assert.ok(src.includes("export {};"));
});
