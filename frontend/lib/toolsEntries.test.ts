// Client dataset panel: normalisasi kontrak entries, parse
// kategori/bahasa dari detail, gabung panel+lokal+admin.
// Run: node --test lib/toolsEntries.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  PANEL_SOURCE_ID_ASSUMPTIONS,
  attributionText,
  filterDisplayEntries,
  mergeDisplayEntries,
  normalizeToolsEntriesPage,
  panelToDisplay,
  parseEntryDetail,
  type DisplayEntry,
} from "./toolsEntries.ts";

test("parse detail: kategori + bahasa dicabut, sisa tetap", () => {
  assert.deepEqual(
    parseEntryDetail("kategori: peribahasa; harfiah: tong kosong"),
    { category: "Peribahasa", language: "", rest: "harfiah: tong kosong" },
  );
  assert.deepEqual(parseEntryDetail("bahasa: Jawa; aksara: Hanacaraka"), {
    category: "",
    language: "Jawa",
    rest: "aksara: Hanacaraka",
  });
  assert.deepEqual(parseEntryDetail("Majas"), {
    category: "Majas",
    language: "",
    rest: "",
  });
  assert.deepEqual(parseEntryDetail("sinonim: petang, lembayung"), {
    category: "",
    language: "",
    rest: "sinonim: petang, lembayung",
  });
});

test("normalisasi halaman panel + pagination", () => {
  const page = normalizeToolsEntriesPage(
    {
      ok: true,
      total: 1500,
      count: 2,
      has_more: true,
      next_offset: 50,
      source: "panel",
      results: [
        {
          type: "idiom",
          term: "besar kepala",
          meaning: "sombong",
          example: "Ia besar kepala.",
          detail: "kategori: Idiom",
          source: "Dataset terbuka X",
          license: "CC BY 4.0",
          source_id: "kaikki-sastra",
        },
        { type: "idiom", term: "", meaning: "tanpa istilah" },
      ],
    },
    "idiom",
  );
  assert.equal(page.panel, true);
  assert.equal(page.total, 1500);
  assert.equal(page.hasMore, true);
  assert.equal(page.nextOffset, 50);
  assert.equal(page.results.length, 1);
  assert.equal(page.results[0].category, "Idiom");
  assert.equal(page.results[0].sourceId, "kaikki-sastra");
});

test("local_fallback backend bukan panel aktif", () => {
  const page = normalizeToolsEntriesPage({
    total: 8,
    count: 8,
    has_more: false,
    next_offset: null,
    source: "local_fallback",
    results: [],
  });
  assert.equal(page.panel, false);
  assert.equal(page.hasMore, false);
});

const disp = (
  term: string,
  origin: DisplayEntry["origin"],
  category = "Idiom",
): DisplayEntry => ({
  key: `${origin}-${term}`,
  term,
  category,
  meaning: `makna ${origin}`,
  example: "",
  detail: "",
  source: "",
  license: "",
  origin,
});

test("gabung: admin menimpa lokal dan panel beristilah sama", () => {
  const merged = mergeDisplayEntries([
    [disp("Besar Kepala", "admin")],
    [disp("besar kepala", "lokal"), disp("buah bibir", "lokal")],
    [disp("BESAR KEPALA", "panel"), disp("naik daun", "panel")],
  ]);
  assert.deepEqual(
    merged.map((e) => `${e.term}:${e.origin}`),
    ["Besar Kepala:admin", "buah bibir:lokal", "naik daun:panel"],
  );
});

test("filter lokal + atribusi tanpa URL", () => {
  const list = [disp("buah bibir", "lokal"), disp("tong kosong", "lokal", "Peribahasa")];
  assert.equal(filterDisplayEntries(list, "bibir", "").length, 1);
  assert.equal(filterDisplayEntries(list, "", "Peribahasa").length, 1);
  assert.equal(
    attributionText("Sumber https://contoh.id/data", "CC BY 4.0"),
    "Sumber · CC BY 4.0",
  );
});

test("panel bahasa daerah: bahasa jadi label kategori", () => {
  const entry = panelToDisplay({
    type: "bahasa-daerah",
    term: "mangan",
    meaning: "makan",
    example: "",
    detail: "",
    category: "",
    language: "Jawa",
    source: "Dataset terbuka",
    license: "CC BY-SA 4.0",
    sourceId: "kaikki-bahasa-daerah",
  });
  assert.equal(entry.category, "Jawa");
  assert.equal(entry.origin, "panel");
});

test("source_id panel asli per type (v2.1.0)", () => {
  assert.deepEqual(PANEL_SOURCE_ID_ASSUMPTIONS, {
    idiom: ["kaikki-sastra", "wikipedia-id-ungkapan"],
    kosakata: ["kaikki-sastra", "wikisumber-kosakata-klasik"],
    istilah: ["kaikki-sastra", "wikipedia-id-ungkapan"],
    kolokasi: ["korpus-kolokasi"],
    aksara: ["unicode-aksara", "kaikki-bahasa-daerah"],
    "bahasa-daerah": ["kaikki-bahasa-daerah"],
  });
});
