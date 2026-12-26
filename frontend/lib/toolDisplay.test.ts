// Test tampilan tools slug (wilayah D): format angka seragam
// tanpa koma ribuan + floor, saringan data kotor, nama aksara
// Inggris diindonesiakan, kategori kamus istilah.
// Jalankan: node --test lib/toolDisplay.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  formatToolCount,
  formatToolDecimal,
  formatToolPercent,
  indonesianizeUnicodeName,
  isCleanCollocation,
  isCleanTerm,
  isPersonNamePhrase,
  isRawUnicodeJunk,
  isWritingCategory,
} from "./toolDisplay.ts";

test("angka: count utuh tanpa pemisah ribuan, floor", () => {
  assert.equal(formatToolCount(54824), "54824");
  assert.equal(formatToolCount(1078), "1078");
  assert.equal(formatToolCount(99.9), "99");
  assert.equal(formatToolCount(0), "0");
});

test("angka: desimal koma Indonesia, persen floor bulat", () => {
  assert.equal(formatToolDecimal(8.5), "8,5");
  assert.equal(formatToolDecimal(7.94), "7,9");
  assert.equal(formatToolDecimal(12), "12,0");
  assert.equal(formatToolPercent(59.9), "59%");
  assert.equal(formatToolPercent(100), "100%");
});

test("isCleanTerm membuang afiks lepas dan sampah", () => {
  assert.equal(isCleanTerm("-el-"), false);
  assert.equal(isCleanTerm("-em-"), false);
  assert.equal(isCleanTerm("-tah"), false);
  assert.equal(isCleanTerm("à"), false);
  assert.equal(isCleanTerm("ab"), true);
  assert.equal(isCleanTerm("klimaks"), true);
  assert.equal(isCleanTerm("sudut pandang"), true);
  assert.equal(isCleanTerm("123"), false);
});

test("kolokasi nama orang disaring", () => {
  assert.equal(isPersonNamePhrase("abdul rahman"), true);
  assert.equal(isPersonNamePhrase("abu bakar"), true);
  assert.equal(isCleanCollocation("abu bakar"), false);
  assert.equal(isCleanCollocation("hati yang"), true);
  assert.equal(isCleanCollocation("-el-"), false);
});

test("nama aksara Unicode Inggris diindonesiakan", () => {
  assert.equal(
    indonesianizeUnicodeName("Balinese Capital Letter A"),
    "Huruf kapital Bali A",
  );
  assert.equal(
    indonesianizeUnicodeName("Latin Small Letter E With Acute"),
    "Huruf kecil Latin E dengan aksen akut",
  );
});

test("isRawUnicodeJunk membuang combining/simbol musik", () => {
  assert.equal(isRawUnicodeJunk("Combining Grave Accent"), true);
  assert.equal(isRawUnicodeJunk("Musical Symbol G Clef"), true);
  assert.equal(isRawUnicodeJunk("Balinese Letter A"), false);
});

test("kategori kamus istilah hanya kepenulisan/sastra", () => {
  assert.equal(isWritingCategory("Kepenulisan"), true);
  assert.equal(isWritingCategory("Sastra"), true);
  // "Umum" lolos fungsi (istilah admin), entri panel berkategori
  // Umum dibuang terpisah di GlossaryTools.
  assert.equal(isWritingCategory("Umum"), true);
  assert.equal(isWritingCategory("Botani"), false);
});
