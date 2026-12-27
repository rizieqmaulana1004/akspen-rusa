// Jalankan: node --test lib/pwaLocal.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { parseMateriHistory, pushMateriHistory } from "./pwaLocal.ts";

test("riwayat materi: parse aman + dedupe + batas", () => {
  assert.deepEqual(parseMateriHistory(null), []);
  assert.deepEqual(parseMateriHistory("bukan json"), []);
  assert.deepEqual(parseMateriHistory("{}"), []);
  const parsed = parseMateriHistory(JSON.stringify([
    { slug: "dasar-menulis", title: "Dasar Menulis", openedAt: 2 },
    { slug: "dasar-menulis", title: "Duplikat", openedAt: 1 },
    { slug: "../jahat", title: "X", openedAt: 3 },
    { slug: "tanpa-judul", title: "  ", openedAt: 4 },
    { slug: "puisi", title: "Puisi" },
  ]));
  assert.deepEqual(parsed.map((e) => e.slug), ["dasar-menulis", "puisi"]);
  assert.equal(parsed[1].openedAt, 0);
});

test("riwayat materi: yang baru dibuka naik ke atas, maks 20", () => {
  const start = [{ slug: "a", title: "A", openedAt: 1 },
    { slug: "b", title: "B", openedAt: 2 }];
  const next = pushMateriHistory(start, { slug: "a", title: "A2", openedAt: 3 });
  assert.deepEqual(next.map((e) => e.slug), ["a", "b"]);
  assert.equal(next[0].title, "A2");
  let many = start;
  for (let i = 0; i < 30; i += 1) {
    many = pushMateriHistory(many, { slug: `m-${i}`, title: `M${i}`, openedAt: i });
  }
  assert.equal(many.length, 20);
  assert.equal(pushMateriHistory(start, { slug: "BAD SLUG", title: "X", openedAt: 1 }), start);
});
