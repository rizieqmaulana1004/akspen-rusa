// frontend/lib/draftBackup.ts — localStorage safety net for the chapter
// editor. While writing, the editor periodically saves the in-progress
// draft here; on reopen, decideDraftConflict() compares the backup
// against the server chapter so unsaved work is offered back instead of
// silently lost — and a chapter changed elsewhere (another tab/device,
// a contracted editor) is never silently overwritten either.
//
// Storage is injectable for tests; the default is window.localStorage,
// guarded for SSR and quota/private-mode failures (all helpers degrade
// to null/false instead of throwing).

export interface DraftBackup {
  /** Owner account. Backups are never shared across accounts on a
   *  shared device: a different user must neither see nor restore
   *  (nor overwrite/delete) another user's unsaved text. */
  userId: string;
  novelSlug: string;
  /** Chapter id when known, else its number as a string. */
  chapterKey: string;
  title: string;
  body: string;
  /** ISO timestamp of when this backup was written locally. */
  savedAt: string;
  /** Server chapter updated_at the editor started from (null = new
   *  chapter or unknown). The anchor for conflict detection. */
  baseUpdatedAt: string | null;
}

export interface DraftStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const KEY_PREFIX = "novelovia_draft_backup:";

export function draftBackupKey(
  userId: string,
  novelSlug: string,
  chapterKey: string | number,
): string {
  return `${KEY_PREFIX}${userId}:${novelSlug}:${chapterKey}`;
}

function defaultStorage(): DraftStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null; // localStorage access itself can throw (privacy mode)
  }
}

export interface SaveDraftInput {
  userId: string;
  novelSlug: string;
  chapterKey: string | number;
  title?: string;
  body: string;
  baseUpdatedAt?: string | null;
}

/**
 * Persist a backup; returns it, or null when storage is unavailable or
 * full. `now` is injectable for tests.
 */
export function saveDraftBackup(
  input: SaveDraftInput,
  storage: DraftStorage | null = defaultStorage(),
  now: Date = new Date(),
): DraftBackup | null {
  if (!storage || !input.userId || !input.novelSlug) return null;
  const backup: DraftBackup = {
    userId: input.userId,
    novelSlug: input.novelSlug,
    chapterKey: String(input.chapterKey),
    title: input.title ?? "",
    body: input.body ?? "",
    savedAt: now.toISOString(),
    baseUpdatedAt: input.baseUpdatedAt ?? null,
  };
  try {
    storage.setItem(draftBackupKey(backup.userId, backup.novelSlug, backup.chapterKey), JSON.stringify(backup));
    return backup;
  } catch {
    return null; // quota exceeded — editing must go on regardless
  }
}

/** Load a backup; corrupt/foreign values read as null (and are cleared). */
export function loadDraftBackup(
  userId: string | null | undefined,
  novelSlug: string,
  chapterKey: string | number,
  storage: DraftStorage | null = defaultStorage(),
): DraftBackup | null {
  if (!storage || !userId) return null;
  const key = draftBackupKey(userId, novelSlug, chapterKey);
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<DraftBackup>;
    if (
      (parsed.userId !== undefined && parsed.userId !== userId) ||
      typeof parsed.body !== "string" ||
      typeof parsed.savedAt !== "string" ||
      Number.isNaN(Date.parse(parsed.savedAt))
    ) {
      throw new Error("invalid backup");
    }
    return {
      userId,
      novelSlug,
      chapterKey: String(chapterKey),
      title: typeof parsed.title === "string" ? parsed.title : "",
      body: parsed.body,
      savedAt: parsed.savedAt,
      baseUpdatedAt:
        typeof parsed.baseUpdatedAt === "string" ? parsed.baseUpdatedAt : null,
    };
  } catch {
    try {
      storage.removeItem(key);
    } catch {
      /* ignore */
    }
    return null;
  }
}

/** Drop a backup (after a successful server save or a restore decision). */
export function clearDraftBackup(
  userId: string | null | undefined,
  novelSlug: string,
  chapterKey: string | number,
  storage: DraftStorage | null = defaultStorage(),
): void {
  if (!userId) return;
  try {
    storage?.removeItem(draftBackupKey(userId, novelSlug, chapterKey));
  } catch {
    /* ignore */
  }
}

export type DraftConflictDecision =
  /** Nothing to do: no backup, or backup matches the server. */
  | "none"
  /** Only the local draft moved — safe to offer/apply the restore. */
  | "restore-local"
  /** Only the server moved — local backup is stale, discard it. */
  | "server-newer"
  /** Both moved since the shared base — the author must choose. */
  | "conflict-both-changed";

export interface DraftConflictInput {
  /** The local backup, or null when none exists. */
  local: Pick<DraftBackup, "savedAt" | "baseUpdatedAt" | "body"> | null;
  /** Current server chapter updated_at (null = chapter not on server). */
  serverUpdatedAt: string | null;
  /** Current server body, when loaded — identical bodies never conflict. */
  serverBody?: string | null;
  /** Clock/truncation slack in ms (server timestamps may be coarser). */
  toleranceMs?: number;
}

function parseTime(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
}

/**
 * Decide what to do with a local backup on editor open.
 *
 * With a base (the server updated_at the draft started from):
 *   server unchanged + local saved after base -> restore-local
 *   server changed   + local not after base   -> server-newer
 *   both changed                              -> conflict-both-changed
 * Without a base we can only compare clocks: the newer side wins, and
 * ties go to the server (it is the shared truth).
 */
export function decideDraftConflict(input: DraftConflictInput): DraftConflictDecision {
  const { local } = input;
  if (!local) return "none";
  if (input.serverBody != null && input.serverBody === local.body) return "none";

  const savedAt = parseTime(local.savedAt);
  if (savedAt === null) return "none";
  const serverAt = parseTime(input.serverUpdatedAt);
  if (serverAt === null) return "restore-local"; // nothing on the server yet

  const tolerance = Math.max(0, input.toleranceMs ?? 1000);
  const baseAt = parseTime(local.baseUpdatedAt);

  if (baseAt === null) {
    return savedAt > serverAt + tolerance ? "restore-local" : "server-newer";
  }

  const serverChanged = serverAt > baseAt + tolerance;
  const localChanged = savedAt > baseAt + tolerance;
  if (serverChanged && localChanged) return "conflict-both-changed";
  if (localChanged) return "restore-local";
  if (serverChanged) return "server-newer";
  return "none";
}
