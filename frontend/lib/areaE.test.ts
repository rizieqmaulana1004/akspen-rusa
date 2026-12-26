// Test Area E: registry sumber terbuka bahasa + kepenulisan/sastra.
// Jalankan: node --test lib/areaE.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  SOURCE_CATEGORIES,
  SOURCE_REGISTRY,
  filterSources,
  memberAttribution,
} from "./sourceRegistry.ts";

test("registry: id unik, field wajib, URL https audit admin", () => {
  assert.equal(SOURCE_REGISTRY.length, 37);
  const ids = new Set(SOURCE_REGISTRY.map((s) => s.id));
  assert.equal(ids.size, SOURCE_REGISTRY.length);
  for (const s of SOURCE_REGISTRY) {
    assert.match(s.id, /^[a-z0-9-]+$/);
    assert.ok(s.name && s.license && s.attribution && s.risk, s.id);
    assert.ok(s.url.startsWith("https://"), s.id);
    assert.ok(SOURCE_CATEGORIES.includes(s.category), s.id);
    assert.ok(s.verifiedAt, s.id);
  }
});

test("registry: scope bahasa + sastra saja, tanpa kategori lama", () => {
  assert.deepEqual(SOURCE_CATEGORIES, [
    "Kamus & Leksikon",
    "Korpus & Contoh Kalimat",
    "Audio & Pengucapan",
    "Konjugasi & Morfologi",
    "Sastra Domain Publik",
    "Bahasa Daerah & Aksara",
  ]);
  for (const cat of SOURCE_CATEGORIES) {
    assert.ok(
      SOURCE_REGISTRY.some((s) => s.category === cat),
      `kategori kosong: ${cat}`,
    );
  }
  // Sumber adat/museum/manuskrip di luar scope sudah dibuang.
  for (const id of [
    "unesco-ich",
    "dapobud",
    "satu-data-indonesia",
    "khastara-perpusnas",
    "dreamsea-hmml",
    "british-library-eap",
    "met-open-access",
    "smithsonian-open-access",
    "cleveland-museum",
    "artic",
    "rijksmuseum",
    "europeana",
    "openverse",
  ]) {
    assert.ok(!SOURCE_REGISTRY.some((s) => s.id === id), id);
  }
  // Yang relevan bahasa dipertahankan dengan kategori bahasa:
  // Wikidata = leksem/bahasa/aksara, Commons = audio pengucapan.
  assert.equal(
    SOURCE_REGISTRY.find((s) => s.id === "wikidata")?.category,
    "Kamus & Leksikon",
  );
  assert.equal(
    SOURCE_REGISTRY.find((s) => s.id === "wikimedia-commons")?.category,
    "Audio & Pengucapan",
  );
});

test("registry: filter jalan + status kunci", () => {
  assert.equal(filterSources("tatoeba", "", "")[0]?.id, "tatoeba");
  assert.ok(filterSources("", "", "cache-panel").length >= 1);
  assert.ok(filterSources("", "Bahasa Daerah & Aksara", "").length >= 5);
  assert.ok(filterSources("", "Sastra Domain Publik", "").length >= 4);
  const kbbi = SOURCE_REGISTRY.find((s) => s.id === "kbbi-lokal");
  assert.equal(kbbi?.status, "izin-perlu");
  assert.match(kbbi?.risk ?? "", /Keputusan Rizieq/);
  assert.match(kbbi?.risk ?? "", /jangan dihapus sepihak/);
  // Audit Mel1/Mel2: Leipzig jangan ingest, NC dihindari.
  const leipzig = SOURCE_REGISTRY.find((s) => s.id === "leipzig-corpora");
  assert.equal(leipzig?.status, "jangan-pakai");
  assert.match(leipzig?.accessNote ?? "", /JANGAN INGEST/);
  for (const id of ["etymdb", "wordfreq", "google-books-ngram",
    "sastrawi", "cefr-j", "octanove",
    // Dataset panel v2.1.0 ter-ingest (source_id asli).
    "kaikki-sastra", "wikipedia-id-ungkapan",
    "kaikki-bahasa-daerah", "unicode-aksara", "korpus-kolokasi",
    "wikisumber-kosakata-klasik"]) {
    assert.ok(SOURCE_REGISTRY.some((s) => s.id === id), id);
  }
  assert.match(
    SOURCE_REGISTRY.find((s) => s.id === "sastrawi")?.accessNote ?? "",
    /Kateglo \(NC\) JANGAN/);
  assert.match(
    SOURCE_REGISTRY.find((s) => s.id === "universal-dependencies")
      ?.license ?? "", /GUM.*DILARANG/);
});

test("atribusi member tidak pernah berisi URL", () => {
  for (const s of SOURCE_REGISTRY) {
    assert.ok(!/https?:\/\//.test(s.attribution), s.id);
    assert.ok(!/https?:\/\//.test(memberAttribution(s.id)), s.id);
  }
});
