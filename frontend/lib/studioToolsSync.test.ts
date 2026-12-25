// Unit tests: node --test lib/studioToolsSync.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { createSerializedMirror } from "./serializedMirror.ts";

test("mirror: save lama yang lambat tidak menimpa save baru", async () => {
  const landed: unknown[] = [];
  const mirror = createSerializedMirror(async (_key, payload) => {
    // Save pertama sengaja lambat: tanpa serialisasi ia mendarat
    // terakhir dan menimpa nilai yang lebih baru di server.
    if (payload === "lama") {
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    landed.push(payload);
  });
  mirror("checklist\nch1", "lama");
  mirror("checklist\nch1", "baru");
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.deepEqual(landed, ["lama", "baru"]);
});

test("mirror: kunci beda jalan paralel, kegagalan tidak memutus rantai", async () => {
  const landed: string[] = [];
  const mirror = createSerializedMirror(async (key, payload) => {
    if (payload === "gagal") throw new Error("network");
    landed.push(`${key}:${String(payload)}`);
  });
  mirror("a", "gagal");
  mirror("a", "sesudah-gagal");
  mirror("b", "lain");
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.ok(landed.includes("a:sesudah-gagal"));
  assert.ok(landed.includes("b:lain"));
});
