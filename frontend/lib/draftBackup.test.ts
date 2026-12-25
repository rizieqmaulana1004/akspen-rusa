// Unit tests for lib/draftBackup.ts — run: node --test lib/draftBackup.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  clearDraftBackup,
  decideDraftConflict,
  draftBackupKey,
  loadDraftBackup,
  saveDraftBackup,
  type DraftStorage,
} from "./draftBackup.ts";

function memoryStorage(): DraftStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

const BASE = "2026-12-13T10:00:00.000Z";

test("save/load/clear roundtrip per novel+chapter", () => {
  const storage = memoryStorage();
  const saved = saveDraftBackup(
    { userId: "user-1", novelSlug: "novel-a", chapterKey: 3, title: "Judul", body: "Isi draf", baseUpdatedAt: BASE },
    storage,
    new Date("2026-12-13T11:00:00.000Z"),
  );
  assert.equal(saved?.savedAt, "2026-12-13T11:00:00.000Z");
  assert.equal(saved?.chapterKey, "3");

  const loaded = loadDraftBackup("user-1", "novel-a", 3, storage);
  assert.deepEqual(loaded, saved);
  // Other novel/chapter untouched.
  assert.equal(loadDraftBackup("user-1", "novel-a", 4, storage), null);
  assert.equal(loadDraftBackup("user-1", "novel-b", 3, storage), null);

  clearDraftBackup("user-1", "novel-a", 3, storage);
  assert.equal(loadDraftBackup("user-1", "novel-a", 3, storage), null);
});

test("key is namespaced", () => {
  assert.equal(draftBackupKey("user-1", "slug", "id-1"), "novelovia_draft_backup:user-1:slug:id-1");
});

test("corrupt value loads as null and is cleared", () => {
  const storage = memoryStorage();
  storage.setItem(draftBackupKey("user-1", "s", 1), "{not json");
  assert.equal(loadDraftBackup("user-1", "s", 1, storage), null);
  assert.equal(storage.map.size, 0);
  storage.setItem(draftBackupKey("user-1", "s", 1), JSON.stringify({ body: 42 }));
  assert.equal(loadDraftBackup("user-1", "s", 1, storage), null);
});

test("quota failure and missing storage degrade to null, never throw", () => {
  const full: DraftStorage = {
    getItem: () => null,
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
    removeItem: () => undefined,
  };
  assert.equal(saveDraftBackup({ userId: "user-1", novelSlug: "s", chapterKey: 1, body: "x" }, full), null);
  assert.equal(saveDraftBackup({ userId: "user-1", novelSlug: "s", chapterKey: 1, body: "x" }, null), null);
  assert.equal(loadDraftBackup("user-1", "s", 1, null), null);
  clearDraftBackup("user-1", "s", 1, null); // must not throw
});

const local = (savedAt: string, baseUpdatedAt: string | null = BASE, body = "draf lokal") => ({
  savedAt,
  baseUpdatedAt,
  body,
});

test("conflict: no local backup -> none", () => {
  assert.equal(decideDraftConflict({ local: null, serverUpdatedAt: BASE }), "none");
});

test("conflict: identical bodies -> none even when both timestamps moved", () => {
  assert.equal(
    decideDraftConflict({
      local: local("2026-12-13T12:00:00.000Z"),
      serverUpdatedAt: "2026-12-13T13:00:00.000Z",
      serverBody: "draf lokal",
    }),
    "none",
  );
});

test("conflict: only local changed since base -> restore-local", () => {
  assert.equal(
    decideDraftConflict({
      local: local("2026-12-13T11:00:00.000Z"),
      serverUpdatedAt: BASE,
    }),
    "restore-local",
  );
});

test("conflict: only server changed since base -> server-newer", () => {
  assert.equal(
    decideDraftConflict({
      local: local(BASE), // saved at base: no local edit after it
      serverUpdatedAt: "2026-12-13T11:00:00.000Z",
    }),
    "server-newer",
  );
});

test("conflict: both changed since base -> conflict-both-changed", () => {
  assert.equal(
    decideDraftConflict({
      local: local("2026-12-13T11:00:00.000Z"),
      serverUpdatedAt: "2026-12-13T11:30:00.000Z",
    }),
    "conflict-both-changed",
  );
});

test("conflict: neither changed -> none; sub-tolerance jitter ignored", () => {
  assert.equal(
    decideDraftConflict({ local: local(BASE), serverUpdatedAt: BASE }),
    "none",
  );
  assert.equal(
    decideDraftConflict({
      local: local("2026-12-13T10:00:00.500Z"),
      serverUpdatedAt: "2026-12-13T10:00:00.900Z",
    }),
    "none",
  );
});

test("conflict: no base falls back to clock comparison, ties to server", () => {
  assert.equal(
    decideDraftConflict({
      local: local("2026-12-13T12:00:00.000Z", null),
      serverUpdatedAt: "2026-12-13T11:00:00.000Z",
    }),
    "restore-local",
  );
  assert.equal(
    decideDraftConflict({
      local: local("2026-12-13T11:00:00.000Z", null),
      serverUpdatedAt: "2026-12-13T12:00:00.000Z",
    }),
    "server-newer",
  );
  assert.equal(
    decideDraftConflict({ local: local(BASE, null), serverUpdatedAt: BASE }),
    "server-newer",
  );
});

test("conflict: nothing on server yet -> restore-local", () => {
  assert.equal(
    decideDraftConflict({ local: local("2026-12-13T11:00:00.000Z"), serverUpdatedAt: null }),
    "restore-local",
  );
});

test("backups are per-user: another account cannot see or clear them", () => {
  const storage = memoryStorage();
  saveDraftBackup(
    { userId: "user-1", novelSlug: "novel-a", chapterKey: 3, body: "teks user 1" },
    storage,
  );
  // Same novel+chapter, different account on a shared device.
  assert.equal(loadDraftBackup("user-2", "novel-a", 3, storage), null);
  clearDraftBackup("user-2", "novel-a", 3, storage);
  assert.equal(loadDraftBackup("user-1", "novel-a", 3, storage)?.body, "teks user 1");
  // No signed-in user: nothing is read or written.
  assert.equal(loadDraftBackup(null, "novel-a", 3, storage), null);
  assert.equal(
    saveDraftBackup({ userId: "", novelSlug: "novel-a", chapterKey: 3, body: "x" }, storage),
    null,
  );
});
