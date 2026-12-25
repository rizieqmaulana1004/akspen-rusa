// Watermark encode/decode roundtrip + copy attribution.
// Run: node --test lib/watermark.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  copyAttribution,
  decodeWatermark,
  encodeWatermark,
  splitPhraseChunks,
} from "./watermark.ts";

test("encode/decode roundtrips a token inside copied text", () => {
  const token = "0123456789abcdef";
  const encoded = encodeWatermark(token);
  assert.ok(encoded.length > 0);
  // Invisible: only zero-width / word-joiner characters.
  assert.match(encoded, /^[\u200B\u200C\u2060]+$/);
  const copied = `Paragraf pertama.\n${encoded}\nParagraf kedua.`;
  assert.equal(decodeWatermark(copied), token);
});

test("invalid tokens encode to nothing, plain text decodes to null", () => {
  assert.equal(encodeWatermark("nope"), "");
  assert.equal(encodeWatermark(""), "");
  assert.equal(decodeWatermark("teks biasa tanpa penanda"), null);
});

test("copy attribution names AKSPEN RUSA and carries the token", () => {
  const text = copyAttribution({
    novelTitle: "Judulnya apa, ya?",
    novelId: "judulnya-apa-ya",
    watermark: "aaaaaaaaaaaaaaaa",
  });
  assert.match(text, /AKSPEN RUSA/);
  assert.doesNotMatch(text, /Novelovia/);
  assert.equal(decodeWatermark(text), "aaaaaaaaaaaaaaaa");
});

test("phrase chunks reassemble exactly and stay small", () => {
  const text =
    "Aku rela jadi TKW Arab, Mas! Genre romance comedy political satire psychological damage.";
  const chunks = splitPhraseChunks(text);
  assert.equal(chunks.join(""), text);
  assert.ok(chunks.length >= 3);
  for (const chunk of chunks) {
    assert.ok(chunk.trim().split(/\s+/).length <= 4, chunk);
  }
  // Deterministic: SSR and hydration split identically.
  assert.deepEqual(splitPhraseChunks(text), chunks);
});
