// Unit tests: node --test lib/editorQueue.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildQueue,
  guestRoomEntryChapter,
  jobAcceptanceRate,
  sumJobTotals,
  parseWorkingCopy,
  scopedQueueChapters,
  serializeWorkingCopy,
  changedParagraphs,
  countWords,
  findReplaceLiteral,
  splitParagraphs,
  termConsistency,
  unsentChangedParagraphs,
  type QueueBook,
} from "./editorQueue.ts";

function book(partial: Partial<QueueBook>): QueueBook {
  return {
    contractId: "c1",
    role: "editor",
    contractType: "editor",
    status: "active",
    novel: { id: "n1", slug: "novel", title: "Novel", language: "id" },
    sourceNovel: null,
    writer: { id: "w1", displayName: "Penulis" },
    terms: {
      scheme: "revenue_share",
      pricePer1000Words: null,
      revenueSharePercent: 10,
      retainerCoinsPerMonth: 0,
      chaptersCount: 3,
      sourceLanguage: "id",
      targetLanguage: null,
      platformFeePercent: 30,
      escrow: { total: 0, released: 0, refunded: 0, held: 0 },
      startedAt: "",
      endedAt: null,
    },
    chapters: [],
    deadlineAt: null,
    revisionsIncluded: 2,
    revisionsUsed: 0,
    milestones: [],
    editorReviews: [],
    pendingSuggestions: 0,
    stats: { proposed: 0, accepted: 0, rejected: 0, pending: 0, orphaned: 0 },
    earningsCoins: 0,
    ...partial,
  };
}

const chapter = (number: number, pending = 0) => ({
  id: `ch${number}`,
  number,
  title: `Bab ${number}`,
  isPublished: true,
  isLocked: false,
  wordCount: 100,
  pendingSuggestions: pending,
  myPendingSuggestions: 0,
  updatedAt: "",
});

test("queue: revision first, one contract deadline per book", () => {
  const now = new Date("2026-12-14T00:00:00Z");
  const b = book({
    deadlineAt: "2026-12-20T00:00:00Z",
    chapters: [chapter(1), chapter(2, 5), chapter(3)],
    milestones: [
      {
        id: "m3", chapterNumber: 3, wordCount: 90, amountCoins: 10,
        status: "rejected", deliveredAt: null, acceptedAt: null,
        rejectReason: "Istilah salah", rejectCategory: "terminology",
        rejectedAt: null,
      },
    ],
  });
  const items = buildQueue([b], now);
  assert.equal(items[0].chapter.number, 3);
  assert.equal(items[0].state, "revision");
  assert.equal(items[0].deadlineSource, "contract");
  assert.equal(items[1].chapter.number, 2); // pending suggestions before open
  const ch1 = items.find((item) => item.chapter.number === 1);
  assert.equal(ch1?.deadlineSource, "contract");
  assert.equal(ch1?.deadlineAt, "2026-12-20T00:00:00Z");
  assert.equal(ch1?.overdue, false);
});

test("queue: editorReviews drive status, revision first, submitted waits", () => {
  const now = new Date("2026-12-14T00:00:00Z");
  const review = (
    chapterNumber: number,
    status: "submitted" | "accepted" | "revision",
    revisionReason = "",
  ) => ({
    id: `r${chapterNumber}`,
    chapterNumber,
    status,
    note: "",
    revisionReason,
    revisionCount: status === "revision" ? 1 : 0,
    submittedAt: "2026-12-13T00:00:00Z",
    reviewedAt: null,
  });
  const chapters = [chapter(1, 4), chapter(2, 2), chapter(3), chapter(4)];
  const b = book({
    chapters,
    contractChapters: chapters,
    editorReviews: [
      review(1, "submitted"),
      review(2, "revision", "Dialog bab 2 kaku"),
      review(4, "accepted"),
    ],
  });
  const items = buildQueue([b], now);
  assert.deepEqual(
    items.map((item) => [item.chapter.number, item.state]),
    [
      [2, "editor-revision"],
      [3, "open"],
      [1, "submitted"],
      [4, "accepted"],
    ],
  );
  assert.equal(items[0].review?.revisionReason, "Dialog bab 2 kaku");
});

test("queue: completed books excluded, contract deadline per book", () => {
  const now = new Date("2026-12-14T00:00:00Z");
  const done = book({ status: "completed", chapters: [chapter(1)] });
  const open = book({ contractId: "c2", deadlineAt: "2026-12-10T00:00:00Z", chapters: [chapter(1)] });
  const items = buildQueue([done, open], now);
  assert.equal(items.length, 1);
  assert.equal(items[0].deadlineSource, "contract");
  assert.equal(items[0].overdue, true);
});

test("changedParagraphs: aligned diff only", () => {
  const original = "Satu.\n\nDua.\n\nTiga.";
  assert.deepEqual(changedParagraphs(original, "Satu.\n\nDua!\n\nTiga."), {
    aligned: true,
    changed: [{ paragraphIndex: 1, original: "Dua.", replacement: "Dua!" }],
  });
  assert.equal(changedParagraphs(original, "Satu.\n\nDua. Tiga.").aligned, false);
  assert.deepEqual(splitParagraphs(" a \n\n b "), ["a", "b"]);
  assert.equal(countWords(" satu  dua\ntiga "), 3);
});

test("findReplaceLiteral: literal, whole word, case", () => {
  assert.deepEqual(findReplaceLiteral("a.b a.b axb", "a.b", "X"), {
    result: "X X axb",
    count: 2,
  });
  assert.equal(
    findReplaceLiteral("Raka rakasa RAKA", "raka", "Raka", { wholeWord: true }).count,
    2,
  );
  assert.equal(
    findReplaceLiteral("Raka RAKA", "Raka", "X", { caseSensitive: true }).count,
    1,
  );
  assert.deepEqual(findReplaceLiteral("teks", "", "X"), { result: "teks", count: 0 });
});

test("termConsistency: avoided form + case variants flagged", () => {
  const issues = termConsistency(
    [
      { number: 1, body: "Pedang Aether bersinar. aether lagi." },
      { number: 2, body: "Ether kuno dan Aether." },
    ],
    [{ sourceTerm: "Ether", targetTerm: "Aether" }],
  );
  const ether = issues.find((i) => i.found === "Ether");
  const lower = issues.find((i) => i.found === "aether");
  assert.equal(ether?.preferred, "Aether");
  assert.deepEqual(ether?.chapterNumbers, [2]);
  assert.equal(lower?.count, 1);
});

test("queue scope: 1-chapter editor contract queues only chapter 1", () => {
  const b = book({
    terms: { ...book({}).terms, chaptersCount: 1 },
    chapters: [chapter(1), { ...chapter(2), isLocked: true }, chapter(3)],
  });
  assert.deepEqual(scopedQueueChapters(b).map((c) => c.number), [1]);
  assert.equal(buildQueue([b], new Date()).length, 1);
});

test("queue scope: translator queues contracted chapters before delivery", () => {
  const b = book({
    role: "translator",
    contractType: "translation",
    terms: { ...book({}).terms, chaptersCount: 2 },
    chapters: [], // translated novel still empty
    milestones: [
      {
        id: "m1", chapterNumber: 1, wordCount: 900, amountCoins: 10,
        status: "delivered", deliveredAt: null, acceptedAt: null,
        rejectReason: "", rejectCategory: "", rejectedAt: null,
      },
    ],
  });
  const items = buildQueue([b], new Date());
  assert.equal(items.length, 2);
  assert.equal(items.find((i) => i.chapter.number === 1)?.state, "delivered");
  assert.equal(items.find((i) => i.chapter.number === 2)?.state, "open");
});

test("queue scope: backend contract_chapters wins over fallback", () => {
  const b = book({
    chapters: [chapter(1), chapter(2), chapter(3)],
    contractChapters: [chapter(2)],
  });
  assert.deepEqual(scopedQueueChapters(b).map((c) => c.number), [2]);
});

test("working copy: round-trip, base change, corrupt/unchanged", () => {
  const raw = serializeWorkingCopy("Suntingan editor.", "Teks penulis.", "2026-12-16T00:00:00Z");
  const same = parseWorkingCopy(raw, "Teks penulis.");
  assert.equal(same?.draft.working, "Suntingan editor.");
  assert.equal(same?.baseChanged, false);
  assert.equal(parseWorkingCopy(raw, "Teks penulis berubah.")?.baseChanged, true);
  assert.equal(parseWorkingCopy("{rusak", "Teks penulis."), null);
  assert.equal(parseWorkingCopy(null, "Teks penulis."), null);
  const unchanged = serializeWorkingCopy("Teks penulis.", "Teks penulis.", "2026-12-16T00:00:00Z");
  assert.equal(parseWorkingCopy(unchanged, "Teks penulis."), null);
});

test("unsent diff: submitted snapshot does not flip back to unsent", () => {
  const body = "Satu.\n\nDua.\n\nTiga.";
  const working = "Satu sunting.\n\nDua.\n\nTiga sunting.";
  // Nothing submitted yet: both changes are unsent.
  assert.equal(unsentChangedParagraphs(body, working, null).changed.length, 2);
  // Fully submitted: nothing unsent, no duplicate resubmit.
  assert.equal(unsentChangedParagraphs(body, working, working).changed.length, 0);
  // Partial submit (first paragraph landed): only the rest is unsent.
  const partial = "Satu sunting.\n\nDua.\n\nTiga.";
  const rest = unsentChangedParagraphs(body, working, partial);
  assert.deepEqual(rest.changed.map((r) => r.paragraphIndex), [2]);
  // Edited again after submitting: that paragraph is unsent again.
  const reEdited = "Satu sunting lagi.\n\nDua.\n\nTiga sunting.";
  assert.deepEqual(
    unsentChangedParagraphs(body, reEdited, working).changed.map((r) => r.paragraphIndex),
    [0],
  );
  // Reverted to author text: not unsent.
  assert.equal(unsentChangedParagraphs(body, body, working).changed.length, 0);
});

test("statistik tawaran job: tingkat penerimaan + total per peran", () => {
  assert.equal(jobAcceptanceRate({ accepted: 3, rejected: 1 }), 75);
  assert.equal(jobAcceptanceRate({ accepted: 0, rejected: 0 }), null);
  const totals = [
    { role: "editor" as const, offers: 4, pending: 1, accepted: 2, rejected: 1, withdrawn: 0, contractsActive: 1, contractsCompleted: 1, contractsCancelled: 0 },
    { role: "translator" as const, offers: 2, pending: 0, accepted: 1, rejected: 1, withdrawn: 0, contractsActive: 0, contractsCompleted: 1, contractsCancelled: 0 },
  ];
  // Studio Editor counts editor jobs only, never translator/reader.
  assert.equal(sumJobTotals(totals, "editor").offers, 4);
  assert.equal(sumJobTotals(totals, "editor").contractsCompleted, 1);
  assert.equal(sumJobTotals(totals, "all").offers, 6);
  assert.equal(sumJobTotals([], "editor").accepted, 0);
});

test("queue: chapters stay in number order within one book deadline", () => {
  const now = new Date("2026-12-14T00:00:00Z");
  const b = book({
    deadlineAt: "2026-12-20T00:00:00Z",
    chapters: [chapter(3), chapter(1), chapter(2)],
    contractChapters: [chapter(3), chapter(1), chapter(2)],
  });
  assert.deepEqual(
    buildQueue([b], now).map((item) => item.chapter.number),
    [1, 2, 3],
  );
});

test("guestRoomEntryChapter: antrean teratas, fallback bab pertama", () => {
  const now = new Date("2026-12-21T00:00:00Z");
  // Bab 2 revisi (milestone rejected) menang atas bab 1.
  const active = book({
    chapters: [chapter(1), chapter(2), chapter(3)],
    milestones: [
      {
        id: "m2", chapterNumber: 2, wordCount: 90, amountCoins: 10,
        status: "rejected", deliveredAt: null, acceptedAt: null,
        rejectReason: "x", rejectCategory: "terminology", rejectedAt: null,
      },
    ],
  });
  assert.equal(guestRoomEntryChapter(active, now)?.number, 2);
  // Kontrak selesai: antrean kosong, tetap masuk bab kontrak pertama.
  const done = book({
    status: "completed",
    chapters: [chapter(3), chapter(1), chapter(2)],
  });
  assert.equal(guestRoomEntryChapter(done, now)?.number, 1);
  // Tanpa bab: null (kartu jatuh ke workspace).
  assert.equal(guestRoomEntryChapter(book({ chapters: [] }), now), null);
});
