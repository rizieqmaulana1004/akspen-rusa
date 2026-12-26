// Antrean editor Novelovia dihapus total di AKSPEN RUSA: modul
// stub kosong, tidak ada permukaan yang mengimpornya.
// Run: node --test lib/editorQueue.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = new URL("..", import.meta.url).pathname;
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

test("editorQueue stub kosong, studio editor 404", () => {
  assert.ok(read("lib/editorQueue.ts").includes("export {};"));
  assert.ok(read("app/studio/editor/page.tsx").includes("notFound()"));
});
