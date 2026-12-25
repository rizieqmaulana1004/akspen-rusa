// Unit tests for lib/chatHelpers.ts — run: node --test lib/chatHelpers.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  appendInboxPage,
  chatErrorKey,
  chatReportStatusKey,
  daySeparatorKind,
  isNearBottom,
  isReadByPeer,
  isValidReportReason,
  mergeInboxPage,
  normalizePeopleQuery,
  startsNewDay,
} from "./chatHelpers.ts";
import { dictionaries } from "./dictionaries.ts";

test("chat backend codes map to friendly messages", () => {
  assert.equal(chatErrorKey({ code: "chat_blocked" }), "chat.errBlocked");
  assert.equal(chatErrorKey({ code: "chat_closed" }), "chat.errClosed");
  assert.equal(chatErrorKey({ code: "chat_rate_limited" }), "chat.errRate");
  assert.equal(
    chatErrorKey({ code: "chat_creator_required" }),
    "chat.errCreator",
  );
  assert.equal(chatErrorKey({ code: "chat_not_found" }), "chat.errNotFound");
  assert.equal(
    chatErrorKey({ code: "chat_unavailable", status: 403 }),
    "chat.errUnavailable",
  );
  assert.equal(chatErrorKey({ code: "invalid_body" }), "chat.errInvalid");
  assert.equal(
    chatErrorKey({ data: { error: "chat_blocked" } }),
    "chat.errBlocked",
  );
  assert.equal(chatErrorKey({ status: 429 }), "chat.errRate");
  assert.equal(chatErrorKey(new Error("boom")), "chat.errGeneric");
  assert.equal(chatErrorKey(null), "chat.errGeneric");
});

test("every chat error key exists in ID and EN", () => {
  const keys = [
    "chat.errBlocked",
    "chat.errClosed",
    "chat.errRate",
    "chat.errCreator",
    "chat.errNotFound",
    "chat.errUnavailable",
    "chat.errInvalid",
    "chat.errGeneric",
  ] as const;
  for (const key of keys) {
    assert.ok(dictionaries.id[key].length > 0, `id ${key}`);
    assert.ok(dictionaries.en[key].length > 0, `en ${key}`);
    assert.notEqual(dictionaries.id[key], dictionaries.en[key], key);
  }
});

test("date separators: today / yesterday / older / invalid", () => {
  const now = new Date(2026, 11, 17, 10, 0, 0);
  assert.equal(
    daySeparatorKind(new Date(2026, 11, 17, 1, 0).toISOString(), now),
    "today",
  );
  assert.equal(
    daySeparatorKind(new Date(2026, 11, 16, 23, 59).toISOString(), now),
    "yesterday",
  );
  assert.equal(
    daySeparatorKind(new Date(2026, 11, 10, 12, 0).toISOString(), now),
    "date",
  );
  assert.equal(daySeparatorKind("bukan-tanggal", now), null);
});

test("startsNewDay flips only across local midnight", () => {
  const a = new Date(2026, 11, 16, 23, 59).toISOString();
  const b = new Date(2026, 11, 17, 0, 1).toISOString();
  const c = new Date(2026, 11, 17, 9, 0).toISOString();
  assert.equal(startsNewDay(null, a), true);
  assert.equal(startsNewDay(a, b), true);
  assert.equal(startsNewDay(b, c), false);
  assert.equal(startsNewDay(a, "rusak"), false);
});

test("read receipt needs peer_last_read_at at/after the message", () => {
  const sent = "2026-12-17T03:00:00.000Z";
  assert.equal(isReadByPeer(sent, "2026-12-17T03:00:00.000Z"), true);
  assert.equal(isReadByPeer(sent, "2026-12-17T03:05:00.000Z"), true);
  assert.equal(isReadByPeer(sent, "2026-12-17T02:59:00.000Z"), false);
  assert.equal(isReadByPeer(sent, null), false);
  assert.equal(isReadByPeer(sent, undefined), false);
  assert.equal(isReadByPeer("rusak", sent), false);
});

test("report reason needs 3+ real characters", () => {
  assert.equal(isValidReportReason("ab"), false);
  assert.equal(isValidReportReason("  ab  "), false);
  assert.equal(isValidReportReason("spam"), true);
});

test("username search accepts a leading @", () => {
  assert.equal(normalizePeopleQuery("@maulana"), "maulana");
  assert.equal(normalizePeopleQuery("  @maulana "), "maulana");
  assert.equal(normalizePeopleQuery("maulana"), "maulana");
  assert.equal(normalizePeopleQuery("@"), "");
});

test("near-bottom threshold gates auto-scroll", () => {
  const base = { clientHeight: 600, scrollHeight: 2000 };
  assert.equal(isNearBottom({ ...base, scrollTop: 1400 }), true);
  assert.equal(isNearBottom({ ...base, scrollTop: 1300 }), true);
  assert.equal(isNearBottom({ ...base, scrollTop: 500 }), false);
  // Content shorter than the viewport is always "at bottom".
  assert.equal(
    isNearBottom({ scrollTop: 0, clientHeight: 600, scrollHeight: 400 }),
    true,
  );
});

test("inbox merge keeps paginated extras, append dedupes", () => {
  const a = { id: "a" };
  const b = { id: "b" };
  const c = { id: "c" };
  const bFresh = { id: "b" };
  assert.deepEqual(mergeInboxPage([a, b, c], [bFresh]), [bFresh, a, c]);
  assert.deepEqual(appendInboxPage([a, b], [b, c]), [a, b, c]);
});

test("report statuses get localized labels, unknown stays raw", () => {
  assert.equal(chatReportStatusKey("open"), "chat.reportOpen");
  assert.equal(chatReportStatusKey("actioned"), "chat.reportActioned");
  assert.equal(chatReportStatusKey("dismissed"), "chat.reportDismissed");
  assert.equal(chatReportStatusKey("aneh"), null);
});
