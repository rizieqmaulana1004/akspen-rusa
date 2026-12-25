import assert from "node:assert/strict";
import test from "node:test";
import {
  chapterWorkStatus,
  chosenTake,
  extensionForMime,
  formatDuration,
  levelFromTimeDomain,
  nextChapterToRecord,
  pickRecorderMime,
  sniffAudioMime,
  searchParagraphs,
  splitParagraphs,
  takeFileName,
} from "./voiceTakes.ts";

test("chapter status: delivery wins, draft next, else none", () => {
  const deliveries = [
    { chapterNumber: 1, status: "accepted" as const },
    { chapterNumber: 2, status: "revision" as const },
    { chapterNumber: 3, status: "submitted" as const },
  ];
  const drafts = new Set([2, 4]);
  assert.equal(chapterWorkStatus(1, deliveries, drafts), "accepted");
  assert.equal(chapterWorkStatus(2, deliveries, drafts), "revision");
  assert.equal(chapterWorkStatus(3, deliveries, drafts), "submitted");
  assert.equal(chapterWorkStatus(4, deliveries, drafts), "draft");
  assert.equal(chapterWorkStatus(5, deliveries, drafts), "none");
});

test("next chapter skips accepted/submitted, stops at revision", () => {
  const deliveries = [
    { chapterNumber: 1, status: "accepted" as const },
    { chapterNumber: 2, status: "submitted" as const },
  ];
  assert.equal(nextChapterToRecord(4, deliveries, new Set()), 3);
  assert.equal(
    nextChapterToRecord(2, deliveries, new Set()),
    null,
  );
});

test("duration formatting", () => {
  assert.equal(formatDuration(0), "0:00");
  assert.equal(formatDuration(65), "1:05");
  assert.equal(formatDuration(3661), "1:01:01");
  // Webm MediaRecorder blobs report Infinity until seeked.
  assert.equal(formatDuration(Number.POSITIVE_INFINITY), "--:--");
  assert.equal(formatDuration(Number.NaN), "--:--");
});

test("recorder mime prefers webm/opus, falls back mp4", () => {
  assert.equal(
    pickRecorderMime((m) => m === "audio/mp4"),
    "audio/mp4",
  );
  assert.equal(
    pickRecorderMime(() => true),
    "audio/webm;codecs=opus",
  );
  assert.equal(pickRecorderMime(() => false), null);
  assert.equal(extensionForMime("audio/webm;codecs=opus"), "webm");
  assert.equal(extensionForMime("audio/mp4"), "m4a");
  assert.equal(takeFileName(3, 2, "audio/webm;codecs=opus"), "bab-3-take-2.webm");
});

test("level meter RMS", () => {
  assert.equal(levelFromTimeDomain(new Uint8Array([128, 128, 128])), 0);
  assert.ok(levelFromTimeDomain(new Uint8Array([255, 0, 255, 0])) > 0.9);
  assert.equal(levelFromTimeDomain(new Uint8Array()), 0);
});

test("paragraph split + search", () => {
  const ps = splitParagraphs("Satu.\n\nDua kata.\n\n\nTiga.");
  assert.deepEqual(ps, ["Satu.", "Dua kata.", "Tiga."]);
  assert.deepEqual(searchParagraphs(ps, "KATA"), [1]);
  assert.deepEqual(searchParagraphs(ps, "  "), []);
});

test("chosen take: explicit > best > latest", () => {
  const takes = [
    { id: "a", best: false, createdAt: 1 },
    { id: "b", best: true, createdAt: 2 },
    { id: "c", best: false, createdAt: 3 },
  ];
  assert.equal(chosenTake(takes, "a")?.id, "a");
  assert.equal(chosenTake(takes, null)?.id, "b");
  assert.equal(
    chosenTake(takes.map((t) => ({ ...t, best: false })), null)?.id,
    "c",
  );
  assert.equal(chosenTake([], null), null);
});

test("recorder mime: safari mp4 and firefox ogg fallbacks", () => {
  assert.equal(
    pickRecorderMime((m) => m.startsWith("audio/mp4")),
    "audio/mp4;codecs=mp4a.40.2",
  );
  assert.equal(
    pickRecorderMime((m) => m.startsWith("audio/ogg")),
    "audio/ogg;codecs=opus",
  );
  assert.equal(extensionForMime("audio/mp4;codecs=mp4a.40.2"), "m4a");
  assert.equal(extensionForMime("audio/aac"), "aac");
  assert.equal(extensionForMime("audio/3gpp"), "3gp");
  assert.equal(takeFileName(1, 1, "audio/mp4"), "bab-1-take-1.m4a");
});

test("sniffAudioMime identifies phone recorder bytes", () => {
  const bytes = (...parts: (number[] | string)[]) =>
    new Uint8Array(parts.flatMap((x) =>
      typeof x === "string" ? [...x].map((c) => c.charCodeAt(0)) : x));
  assert.equal(sniffAudioMime(bytes([0x1a, 0x45, 0xdf, 0xa3], "webm")), "audio/webm");
  assert.equal(sniffAudioMime(bytes([0, 0, 0, 24], "ftypM4A ")), "audio/mp4");
  assert.equal(sniffAudioMime(bytes("OggS", [0, 1, 2])), "audio/ogg");
  assert.equal(sniffAudioMime(bytes("RIFF", [0, 0, 0, 0], "WAVE")), "audio/wav");
  assert.equal(sniffAudioMime(bytes([0xff, 0xf1, 0x50])), "audio/aac");
  assert.equal(sniffAudioMime(bytes("ID3", [3, 0])), "audio/mpeg");
  assert.equal(sniffAudioMime(bytes("#!AMR\n")), "audio/amr");
  assert.equal(sniffAudioMime(bytes("not audio")), null);
  assert.equal(sniffAudioMime(new Uint8Array()), null);
});
