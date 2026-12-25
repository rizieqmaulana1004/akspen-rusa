// Feed variation: seeded jitter, freshness, no duplicates,
// stable within one seed. Run: node --test lib/feedRank.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { seededUnit, varyNovelOrder } from "./feedRank.ts";
import type { Novel } from "./mock.ts";

const NOW = Date.parse("2026-12-20T00:00:00Z");
function novel(id: string, reads: number, ageDays: number): Novel {
  const iso = new Date(NOW - ageDays * 86_400_000).toISOString();
  return {
    id,
    readsCount: reads,
    likesCount: Math.floor(reads / 10),
    createdAt: iso,
    updatedAt: iso,
  } as Novel;
}

test("same seed is stable, different seeds vary order", () => {
  const pool = Array.from({ length: 12 }, (_, i) =>
    novel(`n${i}`, 1000 - i * 40, 5),
  );
  const a = varyNovelOrder(pool, "seed-a", NOW).map((n) => n.id);
  const a2 = varyNovelOrder(pool, "seed-a", NOW).map((n) => n.id);
  assert.deepEqual(a, a2);
  const orders = new Set(
    ["s1", "s2", "s3", "s4", "s5"].map((seed) =>
      varyNovelOrder(pool, seed, NOW)
        .map((n) => n.id)
        .join(","),
    ),
  );
  assert.ok(orders.size > 1, "refresh harus memberi variasi urutan");
  assert.equal(new Set(a).size, pool.length, "tidak ada duplikat");
});

test("fresh novel rises above stale similar novel", () => {
  const fresh = novel("fresh", 100, 0);
  const stale = novel("stale", 120, 30);
  for (const seed of ["a", "b", "c", "d", "e", "f"]) {
    const order = varyNovelOrder([stale, fresh], seed, NOW);
    assert.equal(order[0].id, "fresh", `seed ${seed}`);
  }
});

test("seededUnit is deterministic in [0,1)", () => {
  assert.equal(seededUnit("x", "n1"), seededUnit("x", "n1"));
  const v = seededUnit("x", "n2");
  assert.ok(v >= 0 && v < 1);
});
