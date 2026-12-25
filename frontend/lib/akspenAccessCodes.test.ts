// Unit tests for lib/akspenAccessCodes.ts — run:
// node --test lib/akspenAccessCodes.test.ts
// Backend kode akses dibuat paralel, jadi normalisasi respons
// fleksibel (items/codes, varian nama field) dikunci di sini.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  akspenAccessCodeStatus,
  normalizeAkspenAccessCodeResponse,
  normalizeAkspenAccessCodes,
} from "./akspenAccessCodes.ts";

test("daftar dari {items} ternormalisasi snake_case", () => {
  const codes = normalizeAkspenAccessCodes({
    items: [
      {
        id: "1",
        code: "AKSPEN-AAAA",
        label: "Grup WA Januari",
        max_uses: 1,
        used_count: 0,
        is_active: true,
        expires_at: "2027-01-31T00:00:00Z",
        created_at: "2026-12-25T00:00:00Z",
        uses: [],
      },
    ],
  });
  assert.equal(codes.length, 1);
  assert.equal(codes[0].code, "AKSPEN-AAAA");
  assert.equal(codes[0].maxUses, 1);
  assert.equal(codes[0].isActive, true);
  assert.equal(codes[0].expiresAt, "2027-01-31T00:00:00Z");
});

test("daftar dari {codes} dan array polos sama-sama terbaca", () => {
  const raw = [{ id: "2", code: "AKSPEN-BBBB", max_uses: null }];
  assert.equal(normalizeAkspenAccessCodes({ codes: raw })[0].maxUses, null);
  assert.equal(normalizeAkspenAccessCodes(raw)[0].code, "AKSPEN-BBBB");
  assert.deepEqual(normalizeAkspenAccessCodes({}), []);
  assert.deepEqual(normalizeAkspenAccessCodes(null), []);
});

test("max_uses 0 berarti tanpa batas, status string terbaca", () => {
  const [code] = normalizeAkspenAccessCodes({
    items: [{ id: "3", code: "X", max_uses: 0, status: "inactive" }],
  });
  assert.equal(code.maxUses, null);
  assert.equal(code.isActive, false);
});

test("pemakai kode terbaca datar maupun bersarang di user", () => {
  const [code] = normalizeAkspenAccessCodes({
    items: [
      {
        id: "4",
        code: "AKSPEN-CCCC",
        max_uses: 5,
        used_by: [
          {
            user: { id: "u1", display_name: "Sari", username: "sari" },
            used_at: "2026-12-25T10:00:00Z",
          },
          { username: "bima", email: "bima@example.com" },
        ],
      },
    ],
  });
  assert.equal(code.usedCount, 2);
  assert.equal(code.uses[0].name, "Sari");
  assert.equal(code.uses[0].usedAt, "2026-12-25T10:00:00Z");
  assert.equal(code.uses[1].name, "@bima");
});

test("respons buat kode: {item}, {code:{...}}, {code:'...'}", () => {
  assert.equal(
    normalizeAkspenAccessCodeResponse({
      item: { id: "5", code: "AKSPEN-DDDD" },
    })?.code,
    "AKSPEN-DDDD",
  );
  assert.equal(
    normalizeAkspenAccessCodeResponse({
      code: { id: "6", code: "AKSPEN-EEEE" },
    })?.id,
    "6",
  );
  const bare = normalizeAkspenAccessCodeResponse({ code: "AKSPEN-FFFF" });
  assert.equal(bare?.code, "AKSPEN-FFFF");
  assert.equal(bare?.id, "AKSPEN-FFFF");
  assert.equal(normalizeAkspenAccessCodeResponse(null), null);
});

test("status tampil: nonaktif > kedaluwarsa > habis > aktif", () => {
  const now = new Date("2026-12-25T12:00:00Z");
  const base = {
    id: "7",
    code: "AKSPEN-GGGG",
    label: "",
    maxUses: 2,
    usedCount: 0,
    isActive: true,
    expiresAt: null,
    createdAt: "",
    createdByName: "",
    uses: [],
  };
  assert.equal(akspenAccessCodeStatus(base, now), "aktif");
  assert.equal(
    akspenAccessCodeStatus({ ...base, usedCount: 2 }, now),
    "habis",
  );
  assert.equal(
    akspenAccessCodeStatus(
      { ...base, expiresAt: "2026-12-24T00:00:00Z", usedCount: 2 },
      now,
    ),
    "kedaluwarsa",
  );
  assert.equal(
    akspenAccessCodeStatus({ ...base, isActive: false }, now),
    "nonaktif",
  );
});
