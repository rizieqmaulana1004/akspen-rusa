// Permukaan Novelovia di balik lib/adaptations.ts sudah dihapus di
// AKSPEN RUSA: modulnya stub kosong dan tidak diimpor rute/
// komponen mana pun. Test lama modul itu diganti pin keadaan
// mati ini. Run: node --test lib/adaptations.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("lib/adaptations stub kosong (fitur dihapus)", () => {
  const src = readFileSync(new URL("./adaptations.ts", import.meta.url), "utf8");
  assert.ok(src.includes("export {};"));
});
