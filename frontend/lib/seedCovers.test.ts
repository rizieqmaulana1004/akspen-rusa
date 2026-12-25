// Unit tests for lib/seedCovers.ts — run: node --test lib/seedCovers.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { SEED_COVER_SLUGS, seedCoverUrl } from "./seedCovers.ts";
import { SEED_COVER_DATA } from "./covers.ts";

test("client slug list matches the server art exactly (no drift)", () => {
  assert.deepEqual(
    [...SEED_COVER_SLUGS].sort(),
    Object.keys(SEED_COVER_DATA).sort(),
  );
  for (const uri of Object.values(SEED_COVER_DATA)) {
    assert.ok(uri.startsWith("data:image/jpeg;base64,"));
  }
});

test("seed slugs resolve to the server cover route, never base64", () => {
  assert.equal(SEED_COVER_SLUGS.size, 7);
  for (const slug of SEED_COVER_SLUGS) {
    const url = seedCoverUrl(slug);
    assert.equal(url, `/seed-covers/${slug}`);
    assert.ok(!url?.startsWith("data:"));
  }
});

test("non-seed / missing slugs get no seed cover", () => {
  assert.equal(seedCoverUrl("novel-pengguna"), null);
  assert.equal(seedCoverUrl(""), null);
  assert.equal(seedCoverUrl(null), null);
  assert.equal(seedCoverUrl(undefined), null);
  // No path traversal through the slug.
  assert.equal(seedCoverUrl("../covers"), null);
});
