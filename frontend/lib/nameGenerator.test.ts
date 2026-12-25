// Unit tests for lib/nameGenerator.ts —
// run: node --test lib/nameGenerator.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateName, generateNames, seededRng } from "./nameGenerator.ts";

test("seeded rng is deterministic and in [0,1)", () => {
  const a = seededRng("novel-1");
  const b = seededRng("novel-1");
  const seqA = [a(), a(), a()];
  assert.deepEqual(seqA, [b(), b(), b()]);
  for (const v of seqA) assert.ok(v >= 0 && v < 1);
  assert.notEqual(seededRng(1)(), seededRng(2)());
});

test("generate N unique names, deterministic with seed", () => {
  const opts = { count: 12, origin: "indonesian", gender: "female", genre: "romance", seed: "s1" } as const;
  const first = generateNames(opts);
  assert.equal(first.length, 12);
  assert.equal(new Set(first.map((n) => n.full.toLowerCase())).size, 12);
  assert.deepEqual(generateNames(opts), first);
  for (const n of first) {
    assert.ok(n.full.includes(n.first));
    assert.equal(n.origin, "indonesian");
    assert.equal(n.gender, "female");
    assert.equal(n.genre, "romance");
  }
});

test("injected rng is used", () => {
  let calls = 0;
  const rng = () => {
    calls += 1;
    return (calls % 7) / 7;
  };
  const names = generateNames({ count: 3, rng });
  assert.equal(names.length, 3);
  assert.ok(calls > 0);
});

test("exclude is respected (case-insensitive)", () => {
  const all = generateNames({ count: 5, seed: 42 });
  const excluded = all.map((n) => n.full.toUpperCase());
  const next = generateNames({ count: 5, seed: 42, exclude: excluded });
  for (const n of next) assert.ok(!excluded.includes(n.full.toUpperCase()));
});

test("mixed origin yields many countries over many names", () => {
  const names = generateNames({ count: 80, origin: "mixed", seed: "mix" });
  assert.ok(new Set(names.map((n) => n.origin)).size >= 8);
});

test("era lampau Indonesia memakai ejaan lama / nama lama", () => {
  const names = generateNames({ count: 40, origin: "indonesian", gender: "male", era: "past", seed: "lampau" });
  assert.ok(names.every((n) => n.era === "past"));
  assert.ok(names.some((n) => /Dj|Tj|oe|Soe|Sutrisna|Slamet|Wagi/.test(n.full)));
});

test("unlimited: 1000 nama Indonesia unik, negara lain juga", () => {
  for (const origin of ["indonesian", "japanese", "korean", "american", "fantasy"]) {
    const names = generateNames({ count: 1000, origin, gender: "female", seed: origin });
    assert.equal(new Set(names.map((n) => n.full.toLowerCase())).size, 1000, origin);
  }
});

test("no-surname still unique beyond first-name pool size", () => {
  const names = generateNames({ count: 30, gender: "neutral", genre: "modern", withSurname: false, seed: 7 });
  assert.equal(names.length, 30);
  assert.equal(new Set(names.map((n) => n.full)).size, 30);
  for (const n of names) assert.equal(n.last, "");
});

test("count 0 and generateName convenience", () => {
  assert.deepEqual(generateNames({ count: 0 }), []);
  const one = generateName({ genre: "fantasy", origin: "international", gender: "male", seed: 3 });
  assert.ok(one && one.full.length > 0);
});
