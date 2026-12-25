// Reader access gate (final rule, Maulana 2026-12-16): reading
// requires login — guests get the honest login gate with a
// button back to the chapter, locked chapters fail closed
// (AKSPEN tanpa paywall koin), staff keep their console card.
// Throttle: deduped/debounced
// chapter requests, no aggressive 429 retry, honest wait
// message with countdown.
// Run: node --test lib/readerLoginGate.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = new URL("..", import.meta.url).pathname;
const reader = readFileSync(join(root, "components/ReaderClient.tsx"), "utf8");
const api = readFileSync(join(root, "lib/api.ts"), "utf8");

test("guests never fetch chapter content; login gate renders instead", () => {
  assert.match(reader, /if \(!authLoading && userId\) void loadInitial\(\)/);
  assert.match(reader, /if \(!user \|\| initial\.kind === "login"\)/);
});

test("401 becomes the login state, initial and infinite-scroll alike", () => {
  assert.match(reader, /setInitial\(\{ kind: "login" \}\)/);
  assert.match(reader, /setTail\(\{ kind: "login", number: target \}\)/);
  assert.match(reader, /classifyChapterError\(err\.status, err\.code\)/);
});

test("no silent redirect to /login from the reader", () => {
  assert.doesNotMatch(reader, /router\.replace\(`\/login/);
});

test("login prompt button returns to the chapter after login", () => {
  assert.match(reader, /href=\{`\/login\?next=\$\{encodeURIComponent\(next\)\}`\}/);
  assert.match(reader, /const next = withLocale\(`\/novel\/\$\{slug\}\/chapter\/\$\{chapterNumber\}`, lang\)/);
  assert.match(reader, /t\.loginRequiredBody/);
});

test("locked chapter fails closed without a coin paywall (AKSPEN)", () => {
  // Koin dicabut: bab terkunci tidak lagi menawarkan Buka Bab /
  // Bayar sekian koin. Klasifikasi locked tetap dikenali, lalu
  // gagal tertutup ke state error — konten tidak pernah dirender
  // tanpa izin akses eksplisit dari server.
  assert.match(reader, /if \(kind === "locked"\) return \{ kind: "error" \};/);
  assert.match(reader, /mayRenderChapterContent\(content\.chapter\)/);
  assert.doesNotMatch(reader, /Buka Bab Ini\?/);
  assert.doesNotMatch(reader, /Bayar \$\{priceText\}/);
  assert.doesNotMatch(reader, /unlockChapter|GiftButton/);
});

test("comments and reading session stay account-only; no coin heartbeat", () => {
  assert.match(reader, /if \(segment\.mock \|\| !userId\) return;/);
  // Sesi/progres baca hanya untuk akun pada bab asli, bukan mock.
  assert.match(reader, /if \(!current\.mock && userId\) \{/);
  // Heartbeat koin Novelovia tidak lagi dikirim dari reader.
  assert.doesNotMatch(reader, /sendHeartbeat/);
});

// Audit Melfisa #1: staff accounts are console-only, so the
// server answers chapter content with 403 staff_console_only —
// the reader must show the staff card, never a generic error.
test("staff_console_only becomes the staff card, never the generic error", () => {
  assert.match(reader, /setInitial\(\{ kind: "staff" \}\)/);
  assert.match(reader, /setTail\(\{ kind: "staff", number: target \}\)/);
  assert.match(reader, /href="\/admin"/);
});

test("404 and 429 are honest states, not the generic load error", () => {
  assert.match(reader, /setInitial\(\{\s*kind: "ratelimited",/);
  assert.match(reader, /retryAfterSeconds: err\.retryAfterSeconds/);
  assert.match(reader, /setInitial\(\{ kind: "notfound" \}\)/);
});

test("throttle: deduped + debounced requests, cooldown retry", () => {
  // One in-flight chapter request per identity+chapter.
  assert.match(reader, /segmentInFlightRef/);
  assert.match(reader, /commentsInFlightRef/);
  // Prefetch must sit in range 400ms before firing.
  assert.match(reader, /\}, 400\);/);
  // 429 retry disabled during cooldown, honest wait copy.
  assert.match(reader, /throttleCooldownSeconds\(retryAfter\)/);
  assert.match(reader, /disabled=\{throttleWait > 0\}/);
  assert.match(reader, /Coba lagi dalam \$\{throttleWait\} dtk/);
  // Retry-After is read from the response, not guessed.
  assert.match(api, /res\.headers\.get\("Retry-After"\)/);
});
