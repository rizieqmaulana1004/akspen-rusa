// Tolerant API-shape readers (coins/admin/studio-role batch).
// Run: node --test lib/apiShape.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  asRecord,
  formatIdr,
  humanizeKey,
  numericStats,
  pickBool,
  pickNumber,
  pickObject,
  pickRows,
  pickString,
} from "./apiShape.ts";

test("pickString takes the first present key and stringifies numeric ids", () => {
  assert.equal(pickString({ id: 42, slug: "x" }, "id", "slug"), "42");
  assert.equal(pickString({ title_id: "", title: "Halo" }, "title_id", "title"), "Halo");
  assert.equal(pickString({}, "missing"), "");
  assert.equal(pickString(asRecord(null), "id"), "");
});

test("pickNumber accepts numbers and numeric strings, else 0", () => {
  assert.equal(pickNumber({ coins: "1500" }, "coins"), 1500);
  assert.equal(pickNumber({ price_idr: 49000 }, "price_idr"), 49000);
  assert.equal(pickNumber({ coins: "banyak" }, "coins"), 0);
  assert.equal(pickNumber({}, "coins"), 0);
});

test("pickBool only trusts real booleans", () => {
  assert.equal(pickBool({ active: true }, "active"), true);
  assert.equal(pickBool({ active: "yes" }, "active"), false);
  assert.equal(pickBool({ is_active: false, active: true }, "is_active", "active"), false);
});

test("pickRows accepts bare arrays and keyed envelopes", () => {
  assert.deepEqual(pickRows([{ id: 1 }], "orders"), [{ id: 1 }]);
  assert.deepEqual(pickRows({ orders: [{ id: 2 }] }, "orders", "items"), [{ id: 2 }]);
  assert.deepEqual(pickRows({ items: [{ id: 3 }] }, "orders", "items"), [{ id: 3 }]);
  assert.deepEqual(pickRows(null, "orders"), []);
  assert.deepEqual(pickRows({ orders: "nope" }, "orders"), []);
});

test("pickObject unwraps stats/totals envelopes", () => {
  assert.deepEqual(pickObject({ stats: { a: 1 } }, "stats"), { a: 1 });
  assert.deepEqual(pickObject({ a: 1 }, "stats"), { a: 1 });
});

test("numericStats keeps only finite numbers", () => {
  assert.deepEqual(
    numericStats({ stats: { invited: 3, label: "x", nested: { y: 1 }, earned: 50 } }),
    [
      ["invited", 3],
      ["earned", 50],
    ],
  );
  assert.deepEqual(numericStats(null), []);
});

test("humanizeKey and formatIdr", () => {
  assert.equal(humanizeKey("coins_earned"), "Koin diperoleh"); // default Indonesia
  assert.equal(humanizeKey("coins_earned", "id"), "Koin diperoleh");
  // Raw API stat keys must not leak English into the ID UI.
  assert.equal(humanizeKey("warmup_minutes", "id"), "Pemanasan menit");
  assert.equal(humanizeKey("warmup_minutes", "en"), "Warmup minutes");
  // Melfisa audit #4: editor stat keys must not leak English in ID.
  assert.equal(humanizeKey("suggestions_created", "id"), "Saran dibuat");
  assert.equal(humanizeKey("suggestions_orphaned", "id"), "Saran terlepas");
  assert.equal(
    humanizeKey("acceptance_rate_percent", "id"),
    "Tingkat penerimaan persen",
  );
  assert.equal(humanizeKey("termbase_entries", "id"), "Glosarium istilah entri");
  assert.equal(humanizeKey("total_recorded_minutes", "id"), "Total terekam menit");
  // Audit-log actions are dotted codes; ID UI must not show English.
  assert.equal(humanizeKey("taxonomy.facet_create", "id"), "Kategori faset buat");
  assert.equal(humanizeKey("user.role_change", "id"), "Pengguna peran ubah");
  assert.equal(humanizeKey("coin_ledger.read", "id"), "Koin buku besar baca");
  assert.equal(humanizeKey("taxonomy.facet_create", "en"), "Taxonomy facet create");
  assert.equal(formatIdr(49000, "id"), "Rp49.000");
  assert.equal(formatIdr(49000, "en"), "IDR 49,000");
});
