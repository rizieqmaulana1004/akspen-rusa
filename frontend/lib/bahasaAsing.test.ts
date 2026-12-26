// Tools Bahasa Asing tahap 1: IPA lokal, konjugasi, skor
// CEFR, koreksi lokal, parse balasan AI.
// Run: node --test lib/bahasaAsing.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  CEFR_QUESTIONS,
  IPA_WORDS,
  KONJUGASI,
  konjugasiLanguage,
  koreksiLokal,
  lookupIpa,
  parseKoreksiAi,
  scoreCefr,
  searchIpa,
  searchKonjugasi,
} from "./bahasaAsing.ts";

test("IPA dataset: kata populer ada, kata asing jujur null", () => {
  assert.ok(IPA_WORDS.length >= 150, `dataset ${IPA_WORDS.length}`);
  assert.equal(lookupIpa("Beautiful")?.ipa, "ˈbjuːtɪfəl");
  assert.equal(lookupIpa(" island. ")?.word, "island");
  assert.equal(lookupIpa("Wednesday")?.ipa, "ˈwenzdeɪ");
  assert.equal(lookupIpa("xyzzyplugh"), null);
  assert.equal(lookupIpa("two words"), null);
  // Tidak ada kata ganda di dataset.
  const words = IPA_WORDS.map((e) => e.word);
  assert.equal(new Set(words).size, words.length);
  assert.ok(searchIpa("beau").some((e) => e.word === "beautiful"));
  assert.ok(searchIpa("perpustakaan").some((e) => e.word === "library"));
});

test("konjugasi: enam bahasa, tabel + penjelasan Indonesia", () => {
  assert.deepEqual(
    KONJUGASI.map((l) => l.code),
    ["en", "es", "fr", "de", "ja", "ar"],
  );
  for (const lang of KONJUGASI) {
    assert.ok(lang.verbs.length >= 5, lang.code);
    assert.ok(lang.intro.length > 40, lang.code);
    for (const verb of lang.verbs) {
      assert.ok(verb.forms.length >= 4, `${lang.code} ${verb.dasar}`);
      assert.ok(verb.catatan.length > 20, `${lang.code} ${verb.dasar}`);
      assert.ok(verb.arti.length > 0);
    }
  }
  const es = konjugasiLanguage("es");
  assert.equal(
    es.verbs.find((v) => v.dasar === "ser")?.forms[0].form,
    "soy",
  );
  assert.ok(searchKonjugasi(es, "berbicara").some((v) => v.dasar === "hablar"));
  assert.equal(konjugasiLanguage("xx").code, "en");
});

test("CEFR: 25 soal 5 per level, skor naik bertahap", () => {
  assert.equal(CEFR_QUESTIONS.length, 25);
  for (const level of ["A1", "A2", "B1", "B2", "C1"]) {
    assert.equal(
      CEFR_QUESTIONS.filter((q) => q.level === level).length, 5, level,
    );
  }
  for (const q of CEFR_QUESTIONS) {
    assert.equal(q.pilihan.length, 4);
    assert.ok(q.jawaban >= 0 && q.jawaban < 4);
    assert.ok(q.penjelasan.length > 20);
  }
  const allRight = CEFR_QUESTIONS.map((q) => q.jawaban);
  const top = scoreCefr(allRight);
  assert.equal(top.level, "C1");
  assert.equal(top.totalBenar, 25);
  const none = scoreCefr(CEFR_QUESTIONS.map(() => null));
  assert.equal(none.level, "Pra-A1");
  assert.equal(none.totalBenar, 0);
  // A1+A2 tuntas, B1 gagal: hasil A2 walau C1 kebetulan benar.
  const mixed = CEFR_QUESTIONS.map((q) =>
    q.level === "A1" || q.level === "A2" || q.level === "C1"
      ? q.jawaban
      : (q.jawaban + 1) % 4);
  assert.equal(scoreCefr(mixed).level, "A2");
  assert.ok(scoreCefr(mixed).rekomendasi.length > 30);
});

test("koreksi lokal Inggris menangkap pola umum", () => {
  const r = koreksiLokal("i goes to school yesterday", "en");
  assert.match(r.hasil, /^I went to school yesterday\.$/);
  assert.ok(r.poin.some((p) => p.includes("penanda waktu lampau")));
  assert.equal(
    koreksiLokal("He go to school.", "en").hasil,
    "He goes to school.",
  );
  assert.equal(
    koreksiLokal("Did you went home?", "en").hasil,
    "Did you go home?",
  );
  assert.equal(
    koreksiLokal("This is more better.", "en").hasil,
    "This is better.",
  );
  assert.equal(
    koreksiLokal("I saw a elephant and two childs.", "en").hasil,
    "I saw an elephant and two children.",
  );
  const clean = koreksiLokal("She reads a book every day.", "en");
  assert.equal(clean.berubah, false);
  assert.ok(clean.poin[0].includes("tidak menemukan"));
});

test("koreksi lokal non-Inggris jujur soal batasnya", () => {
  const r = koreksiLokal("yo hablar español", "es");
  assert.equal(r.hasil, "Yo hablar español.");
  assert.ok(r.poin.some((p) => p.includes("tata bahasa belum diperiksa")));
});

test("parse balasan AI koreksi", () => {
  const parsed = parseKoreksiAi(
    "Hasil: I went to school yesterday.\nPenjelasan:\n- Yesterday memakai lampau went.\n- Goes hanya untuk he/she/it.",
  );
  assert.equal(parsed.hasil, "I went to school yesterday.");
  assert.equal(parsed.poin.length, 2);
  const fallback = parseKoreksiAi("Sudah benar.");
  assert.equal(fallback.hasil, "");
  assert.deepEqual(fallback.poin, ["Sudah benar."]);
});

