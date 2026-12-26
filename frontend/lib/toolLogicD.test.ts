// Test logika hasil cepat tools slug (wilayah D): POV abaikan
// dialog, konsistensi tokoh/umur, koreksi kalimat, pacing anti
// sinyal palsu, konkordansi batas kata, nama tokoh wajar.
// Jalankan: node --test lib/toolLogicD.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { characterConsistency, povCheck } from "./kepenulisanCore.ts";
import { koreksiLokal } from "./bahasaAsing.ts";
import { analyzePacing } from "./areaH.ts";
import { concordance } from "./areaG.ts";
import { generateNames } from "./nameGenerator.ts";

test("cek-pov: dialog 'aku' tidak mengubah POV narasi orang ketiga", () => {
  const text =
    "Dia membuka pintu perlahan. Ia menatap ruangan yang kosong, " +
    "lalu dia melangkah masuk. \"Aku tidak akan pergi, aku janji, " +
    "aku akan menunggu di sini,\" katanya. Dia tersenyum tipis.";
  const r = povCheck(text);
  assert.equal(r.dominant, "Orang ketiga (dia/ia)");
  assert.equal(r.firstPerson, 0);
  assert.equal(r.dominantPct, 100);
});

test("konsistensi: nama awal kalimat terdeteksi, umur lompat ditandai", () => {
  const text =
    "Rani membuka pintu. Rani berumur 17 tahun saat itu. " +
    "Bimo menunggu di teras. Bimo tersenyum melihat Rani. " +
    "Tiga tahun kemudian, Rani yang berumur 25 tahun pulang. " +
    "Bimo menyambut Rani di gerbang.";
  const r = characterConsistency(text);
  const names = r.characters.map((c) => c.name);
  assert.ok(names.includes("Rani"), names.join(","));
  assert.ok(names.includes("Bimo"), names.join(","));
  assert.ok(
    r.findings.some((f) => f.includes("Umur Rani tidak klop")),
    r.findings.join(" | "),
  );
  // Bimo tidak ikut kena umur Rani.
  assert.ok(!r.findings.some((f) => f.includes("Umur Bimo")));
  // Kata "pagi" polos bukan penanda timeline/nama.
  const pagi = characterConsistency(
    "Pagi datang perlahan. Pagi itu Rani bangun. Rani tersenyum.",
  );
  assert.ok(!pagi.characters.some((c) => c.name === "Pagi"));
});

test("koreksi: yesterday memaksa lampau, he don't dibenahi", () => {
  const r = koreksiLokal(
    "I goes to school yesterday and he don't know.",
    "en",
  );
  assert.equal(r.hasil, "I went to school yesterday and he didn't know.");
  assert.ok(r.poin.length > 0);
});

test("pacing: teks tenang tanpa sinyal cliffhanger palsu", () => {
  const text =
    "Ia pulang sore itu dan membuka pintu rumahnya. Surat dari " +
    "ibunya ada di meja. Ia membaca surat itu pelan-pelan, lalu " +
    "menyiapkan makan malam. Besok ia akan pergi ke pasar. " +
    "Malam itu ia tidur dengan tenang.";
  const r = analyzePacing(text);
  assert.equal(r.cliffScore, 0);
  assert.deepEqual(r.cliffSignals, []);
});

test("konkordansi: 'hati' tidak cocok di dalam 'perhatian'", () => {
  const hits = concordance("hati", "", "karya");
  assert.ok(hits.length > 0);
  for (const hit of hits) {
    assert.equal(hit.match.toLowerCase(), "hati");
  }
});

test("nama tokoh Indonesia netral wajar, bukan kata alam", () => {
  const names = generateNames({
    count: 24, origin: "indonesian", gender: "neutral",
    era: "modern", seed: 7,
  });
  const banned = ["Hujan", "Kilat", "Malam", "Rahasia", "Senja", "Lie"];
  for (const n of names) {
    for (const word of banned) {
      assert.ok(
        !n.full.split(/\s+/).includes(word),
        `${n.full} mengandung ${word}`,
      );
    }
  }
});
