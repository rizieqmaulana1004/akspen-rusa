// Unit tests: node --test lib/translatorWork.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  qaIssueCount,
  qaTranslation,
  summarizeQaList,
  translatorChapterQueue,
  translatorProgress,
  decideTranslatorBackup,
} from "./translatorWork.ts";
import type { QueueMilestone } from "./editorQueue.ts";

const milestone = (
  chapterNumber: number,
  status: QueueMilestone["status"],
): QueueMilestone => ({
  id: `m${chapterNumber}`,
  chapterNumber,
  wordCount: 100,
  amountCoins: 10,
  status,
  deliveredAt: null,
  acceptedAt: null,
  rejectReason: status === "rejected" ? "Perbaiki istilah" : "",
  rejectCategory: status === "rejected" ? "terminology" : "",
  rejectedAt: null,
});

test("chapter queue + progress from milestones", () => {
  const milestones = [milestone(1, "accepted"), milestone(2, "rejected")];
  const rows = translatorChapterQueue(4, milestones);
  assert.deepEqual(
    rows.map((r) => r.state),
    ["accepted", "revision", "not-started", "not-started"],
  );
  assert.equal(rows[1].milestone?.rejectReason, "Perbaiki istilah");
  const progress = translatorProgress(4, milestones);
  assert.equal(progress.percent, 25);
  assert.equal(progress.revision, 1);
});

test("chapter queue uses contracted numbers, not 1..count", () => {
  const milestones = [milestone(5, "delivered")];
  const rows = translatorChapterQueue(2, milestones, [5, 6]);
  assert.deepEqual(
    rows.map((r) => [r.number, r.state]),
    [
      [5, "delivered"],
      [6, "not-started"],
    ],
  );
  assert.equal(translatorProgress(2, milestones, [5, 6]).total, 2);
});

test("QA: missing term, numbers, untranslated paragraph", () => {
  const source = "Raka membawa 3 pedang Aether.\n\nIa pergi ke pasar pagi ini.";
  const target = "Raka carried two swords.\n\nIa pergi ke pasar pagi ini.";
  const qa = qaTranslation(source, target, [
    { sourceTerm: "Aether", targetTerm: "Aether" },
  ]);
  assert.equal(qa.missingTerms.length, 1);
  assert.deepEqual(qa.missingNumbers, ["3"]);
  assert.deepEqual(qa.untranslatedParagraphs, [1]);
  assert.equal(qa.sourceWords, 11);
});

test("QA: clean translation passes, ratio warning on truncation", () => {
  const clean = qaTranslation(
    "Raka membawa 3 pedang.",
    "Raka carried 3 swords.",
    [],
  );
  assert.equal(clean.missingNumbers.length, 0);
  assert.equal(clean.ratioWarning, false);
  const truncated = qaTranslation(
    "Satu dua tiga empat lima enam tujuh delapan sembilan sepuluh.",
    "One.",
    [],
  );
  assert.equal(truncated.ratioWarning, true);
});

test("QA summary: lists are capped with honest hidden count", () => {
  const numbers = Array.from({ length: 30 }, (_, i) => String(i + 1));
  const capped = summarizeQaList(numbers);
  assert.equal(capped.shown.length, 8);
  assert.equal(capped.hidden, 22);
  assert.deepEqual(summarizeQaList(["1", "2"]), { shown: ["1", "2"], hidden: 0 });
  const qa = qaTranslation("Ada 1 2 3 pedang.", "Swords.", []);
  assert.equal(qaIssueCount(qa), qa.missingNumbers.length + (qa.ratioWarning ? 1 : 0));
});

test("backup lokal: hanya menang bila server masih di base yang sama", () => {
  const backup = { title: "T", body: "lokal", savedAt: 123, baseBody: "server" };
  assert.equal(decideTranslatorBackup(backup, "server"), "use");
  // Server bergerak (tab/perangkat lain menyimpan lebih baru): basi.
  assert.equal(decideTranslatorBackup(backup, "server lebih baru"), "stale-server-newer");
  assert.equal(decideTranslatorBackup({ ...backup, body: "server" }, "server"), "same-as-server");
  // Backup lama tanpa timestamp/base tidak boleh menimpa server.
  assert.equal(
    decideTranslatorBackup({ title: "T", body: "lokal" }, "server"),
    "stale-server-newer",
  );
  assert.equal(decideTranslatorBackup(null, "server"), "none");
  assert.equal(decideTranslatorBackup({ body: "" }, "server"), "stale-server-newer");
  // Edit judul saja / pengosongan isi tetap backup sah selama
  // base-nya masih body server yang sama.
  assert.equal(
    decideTranslatorBackup({ ...backup, body: "server", title: "Judul baru" }, "server", "Judul lama"),
    "use",
  );
  assert.equal(
    decideTranslatorBackup({ ...backup, body: "server" }, "server", "T"),
    "same-as-server",
  );
  assert.equal(
    decideTranslatorBackup({ ...backup, body: "" }, "server", "T"),
    "use",
  );
});
