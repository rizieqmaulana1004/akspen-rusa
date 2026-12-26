// Unit tests for lib/akspenAccessCodes.ts — run:
// node --test lib/akspenAccessCodes.test.ts
// Backend kode akses dibuat paralel, jadi normalisasi respons
// fleksibel (items/codes, varian nama field) dikunci di sini.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  akspenAccessCodeStatus,
  akspenAccessCodeTitle,
  isValidNewAkspenAccessCode,
  mergeAkspenAccessCodePatch,
  normalizeAkspenAccessCodeResponse,
  normalizeAkspenAccessCodes,
} from "./akspenAccessCodes.ts";

test("daftar dari {items} ternormalisasi snake_case", () => {
  const codes = normalizeAkspenAccessCodes({
    items: [
      {
        id: "1",
        code: "\u2022\u2022\u2022\u2022AAAA",
        code_hint: "AAAA",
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
  // Daftar termasker: bukan plaintext, tidak bisa disalin.
  assert.equal(codes[0].plaintextCode, "");
  assert.equal(codes[0].maskedCode, "\u2022\u2022\u2022\u2022AAAA");
  assert.equal(codes[0].codeHint, "AAAA");
  assert.equal(codes[0].maxUses, 1);
  assert.equal(codes[0].isActive, true);
  assert.equal(codes[0].expiresAt, "2027-01-31T00:00:00Z");
});

test("daftar dari {codes} dan array polos sama-sama terbaca", () => {
  const raw = [{ id: "2", code: "\u2022\u2022\u2022\u2022BBBB", code_hint: "BBBB", max_uses: null }];
  assert.equal(normalizeAkspenAccessCodes({ codes: raw })[0].maxUses, null);
  assert.equal(normalizeAkspenAccessCodes(raw)[0].codeHint, "BBBB");
  assert.deepEqual(normalizeAkspenAccessCodes({}), []);
  assert.deepEqual(normalizeAkspenAccessCodes(null), []);
});

test("max_uses 0 berarti tanpa batas, status string terbaca", () => {
  const [code] = normalizeAkspenAccessCodes({
    items: [{ id: "3", code: "\u2022\u2022\u2022\u2022XX", code_hint: "XX", max_uses: 0, status: "inactive" }],
  });
  assert.equal(code.maxUses, null);
  assert.equal(code.isActive, false);
});

test("pemakai kode terbaca datar maupun bersarang di user", () => {
  const [code] = normalizeAkspenAccessCodes({
    items: [
      {
        id: "4",
        code: "\u2022\u2022\u2022\u2022CCCC",
        code_hint: "CCCC",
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

test("respons buat kode: plaintext hanya dari POST create", () => {
  const created = normalizeAkspenAccessCodeResponse({
    code: { id: "5", code: "AKSPEN-DDDD1", code_hint: "DDD1" },
  });
  assert.equal(created?.plaintextCode, "AKSPEN-DDDD1");
  assert.equal(created?.maskedCode, "\u2022\u2022\u2022\u2022DDD1");
  assert.equal(created?.codeHint, "DDD1");
  const bare = normalizeAkspenAccessCodeResponse({ code: "AKSPEN-FFFF1" });
  assert.equal(bare?.plaintextCode, "AKSPEN-FFFF1");
  assert.equal(bare?.id, "AKSPEN-FFFF1");
  assert.equal(normalizeAkspenAccessCodeResponse(null), null);
});

test("judul tampil: label + hint termasker, plaintext sesi menang", () => {
  const [lama] = normalizeAkspenAccessCodes([
    { id: "8", code: "\u2022\u2022\u2022\u2022WXYZ", code_hint: "WXYZ", label: "Grup WA" },
  ]);
  assert.equal(akspenAccessCodeTitle(lama), "Grup WA \u00b7 \u2022\u2022\u2022\u2022WXYZ");
  assert.equal(
    akspenAccessCodeTitle(lama, "AKSPEN-BARU1"),
    "Grup WA \u00b7 AKSPEN-BARU1",
  );
});

test("PATCH termasker tidak menimpa plaintext create sesi ini", () => {
  const created = normalizeAkspenAccessCodeResponse({
    code: { id: "9", code: "AKSPEN-GGGG1", code_hint: "GGG1", is_active: true },
  })!;
  const patched = normalizeAkspenAccessCodeResponse({
    code: { id: "9", code: "\u2022\u2022\u2022\u2022GGG1", code_hint: "GGG1", is_active: false },
  });
  const merged = mergeAkspenAccessCodePatch(created, patched, false);
  assert.equal(merged.plaintextCode, "AKSPEN-GGGG1");
  assert.equal(merged.maskedCode, "\u2022\u2022\u2022\u2022GGG1");
  assert.equal(merged.isActive, false);
  // Respons kosong/id lain: hanya status lokal yang berubah.
  assert.equal(mergeAkspenAccessCodePatch(created, null, false).plaintextCode, "AKSPEN-GGGG1");
});

test("kode khusus baru minimal 8 karakter", () => {
  assert.equal(isValidNewAkspenAccessCode("AKSPEN-1"), true);
  assert.equal(isValidNewAkspenAccessCode("PENDEK1"), false);
  assert.equal(isValidNewAkspenAccessCode("-AWALSTRIP"), false);
  assert.equal(isValidNewAkspenAccessCode("ada spasi panjang"), false);
  assert.equal(isValidNewAkspenAccessCode("a".repeat(65)), false);
});

test("status tampil: nonaktif > kedaluwarsa > habis > aktif", () => {
  const now = new Date("2026-12-25T12:00:00Z");
  const base = {
    id: "7",
    plaintextCode: "",
    maskedCode: "\u2022\u2022\u2022\u2022GGGG",
    codeHint: "GGGG",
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
