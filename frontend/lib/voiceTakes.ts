// Voice-studio recording takes: pure helpers (unit-tested) plus an
// IndexedDB draft store so a recorded-but-unsent take survives a
// refresh. Takes are local drafts only — the server delivery is the
// source of truth once sent; nothing here touches escrow/ledger.

export type ChapterWorkStatus =
  | "none" // belum dikerjakan
  | "draft" // take lokal belum terkirim
  | "submitted" // terkirim, menunggu review
  | "accepted" // diterima penulis
  | "revision"; // penulis minta revisi

export interface DeliveryLike {
  chapterNumber: number;
  status: "submitted" | "accepted" | "revision";
}

export function chapterWorkStatus(
  chapterNumber: number,
  deliveries: DeliveryLike[],
  draftChapters: ReadonlySet<number>,
): ChapterWorkStatus {
  const delivery = deliveries.find((d) => d.chapterNumber === chapterNumber);
  if (delivery) {
    // A fresh local take on a revision chapter is still "revision"
    // until resent — the writer's note stays visible.
    return delivery.status;
  }
  return draftChapters.has(chapterNumber) ? "draft" : "none";
}

/** First chapter still needing work (revision first-class). */
export function nextChapterToRecord(
  chaptersCount: number,
  deliveries: DeliveryLike[],
  draftChapters: ReadonlySet<number>,
): number | null {
  for (let n = 1; n <= chaptersCount; n += 1) {
    const status = chapterWorkStatus(n, deliveries, draftChapters);
    if (status === "revision" || status === "none" || status === "draft") {
      return n;
    }
  }
  return null;
}

export function formatDuration(totalSeconds: number): string {
  // MediaRecorder webm blobs report duration=Infinity until the
  // browser seeks to the end; never render that (or NaN) as a time.
  if (!Number.isFinite(totalSeconds)) return "--:--";
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
  const ss = String(sec).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/**
 * MediaRecorder mime preference: webm/opus (Chrome Android/desktop),
 * then mp4/AAC (Safari iOS, newer Chrome), ogg/opus (Firefox
 * Android), AAC. Every candidate is gated by isTypeSupported, and
 * the backend accepts all of these families by magic bytes.
 */
export const RECORDER_MIME_CANDIDATES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4;codecs=mp4a.40.2",
  "audio/mp4",
  "audio/ogg;codecs=opus",
  "audio/ogg",
  "audio/aac",
] as const;

export function pickRecorderMime(
  isSupported: (mime: string) => boolean,
): string | null {
  for (const mime of RECORDER_MIME_CANDIDATES) {
    if (isSupported(mime)) return mime;
  }
  return null;
}

export function extensionForMime(mime: string): string {
  const m = mime.toLowerCase();
  if (m.includes("webm")) return "webm";
  if (m.includes("mp4") || m.includes("m4a")) return "m4a";
  if (m.includes("ogg") || m.includes("opus")) return "ogg";
  if (m.includes("mpeg") || m.includes("mp3")) return "mp3";
  if (m.includes("wav") || m.includes("wave")) return "wav";
  if (m.includes("aac")) return "aac";
  if (m.includes("amr")) return "amr";
  if (m.includes("3gpp") || m.includes("3gp")) return "3gp";
  // Unknown/empty mime: caller should sniff the bytes instead of
  // lying "webm" (a mislabeled take fails playback AND the backend
  // magic-byte check). Default stays webm only as a last resort.
  return "webm";
}

/**
 * Identify a recorded blob by magic bytes. Some phone browsers
 * report an empty or generic recorder.mimeType; labeling those
 * bytes with the wrong type breaks <audio> playback and the upload
 * filename family. Returns null when unrecognized.
 */
export function sniffAudioMime(bytes: Uint8Array): string | null {
  const ascii = (from: number, to: number) =>
    String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 &&
      bytes[2] === 0xdf && bytes[3] === 0xa3) return "audio/webm";
  if (bytes.length >= 12 && ascii(4, 8) === "ftyp") return "audio/mp4";
  if (bytes.length >= 4 && ascii(0, 4) === "OggS") return "audio/ogg";
  if (bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE")
    return "audio/wav";
  if (bytes.length >= 3 && ascii(0, 3) === "ID3") return "audio/mpeg";
  if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0)
    return "audio/aac";
  if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)
    return "audio/mpeg";
  if (bytes.length >= 5 && ascii(0, 5) === "#!AMR") return "audio/amr";
  return null;
}

export function takeFileName(
  chapterNumber: number,
  takeNumber: number,
  mime: string,
): string {
  return `bab-${chapterNumber}-take-${takeNumber}.${extensionForMime(mime)}`;
}

/** RMS level 0..1 from AnalyserNode time-domain bytes. */
export function levelFromTimeDomain(data: Uint8Array): number {
  if (data.length === 0) return 0;
  let sum = 0;
  for (const v of data) {
    const centered = (v - 128) / 128;
    sum += centered * centered;
  }
  return Math.min(1, Math.sqrt(sum / data.length) * 2.5);
}

export function splitParagraphs(body: string): string[] {
  return body
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
}

/** Paragraph indexes containing the search term (case-insensitive). */
export function searchParagraphs(paragraphs: string[], term: string): number[] {
  const needle = term.trim().toLowerCase();
  if (!needle) return [];
  const hits: number[] = [];
  paragraphs.forEach((p, i) => {
    if (p.toLowerCase().includes(needle)) hits.push(i);
  });
  return hits;
}

export interface VoiceTake {
  id: string;
  /** Pemilik draft: draft IndexedDB terikat user, tidak bocor
   * ke akun lain di perangkat yang sama. Draft lama tanpa
   * userId tidak ditampilkan ke siapa pun. */
  userId: string;
  projectId: string;
  chapterNumber: number;
  name: string;
  mimeType: string;
  durationSeconds: number;
  createdAt: number;
  best: boolean;
  sentAt: number | null;
  blob: Blob;
}

export function sortTakes<T extends { createdAt: number }>(takes: T[]): T[] {
  return [...takes].sort((a, b) => a.createdAt - b.createdAt);
}

/** The take to send: explicitly chosen, else best, else latest unsent. */
export function chosenTake<T extends { id: string; best: boolean; createdAt: number }>(
  takes: T[],
  chosenId: string | null,
): T | null {
  if (takes.length === 0) return null;
  return (
    takes.find((t) => t.id === chosenId) ??
    takes.find((t) => t.best) ??
    sortTakes(takes)[takes.length - 1]
  );
}

// ---------------------------------------------------------------------------
// IndexedDB draft store (browser only; every call no-ops safely
// when IndexedDB is unavailable, e.g. private mode quirks).
// ---------------------------------------------------------------------------

const DB_NAME = "novelovia-voice-takes";
const STORE = "takes";

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    let req: IDBOpenDBRequest;
    try {
      // Some phone browsers / private modes throw synchronously
      // here instead of firing onerror.
      req = indexedDB.open(DB_NAME, 1);
    } catch {
      resolve(null);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: "id" });
        store.createIndex("projectChapter", ["projectId", "chapterNumber"]);
        store.createIndex("project", "projectId");
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

function txDone(tx: IDBTransaction): Promise<boolean> {
  return new Promise((resolve) => {
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => resolve(false);
    tx.onabort = () => resolve(false);
  });
}

export async function saveTake(take: VoiceTake): Promise<boolean> {
  // Never throws: browsers that cannot clone a Blob into IndexedDB
  // (older Safari, quota, private mode) throw DataCloneError
  // synchronously from put(). The caller keeps the take in memory
  // and tells the user to send it now instead of losing it silently.
  try {
    const db = await openDb();
    if (!db) return false;
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(take);
    const ok = await txDone(tx);
    db.close();
    return ok;
  } catch {
    return false;
  }
}

async function readAllTakes(
  query: (store: IDBObjectStore) => IDBRequest,
): Promise<VoiceTake[]> {
  // Never throws (see saveTake): a broken draft store must not
  // crash the recording room or hide a just-recorded take.
  try {
    const db = await openDb();
    if (!db) return [];
    const rows = await new Promise<VoiceTake[]>((resolve) => {
      let req: IDBRequest;
      try {
        req = query(db.transaction(STORE, "readonly").objectStore(STORE));
      } catch {
        resolve([]);
        return;
      }
      req.onsuccess = () => resolve((req.result as VoiceTake[]) ?? []);
      req.onerror = () => resolve([]);
    });
    db.close();
    // Some Safari versions return stored Blobs empty after reload;
    // a zero-byte take cannot play or upload, so do not list it as
    // if it were a usable draft.
    return rows.filter((t) => t.blob && t.blob.size > 0);
  } catch {
    return [];
  }
}

export async function listTakes(
  projectId: string,
  chapterNumber: number,
  userId: string,
): Promise<VoiceTake[]> {
  const rows = await readAllTakes((store) =>
    store.index("projectChapter").getAll([projectId, chapterNumber]),
  );
  return sortTakes(rows.filter((t) => t.userId === userId));
}

/** Chapters of a project that hold an unsent local draft take. */
export async function draftChapters(
  projectId: string,
  userId: string,
): Promise<Set<number>> {
  const rows = await readAllTakes((store) =>
    store.index("project").getAll(projectId),
  );
  return new Set(
    rows
      .filter((t) => t.userId === userId && !t.sentAt)
      .map((t) => t.chapterNumber),
  );
}

export async function countUnsentTakes(userId: string): Promise<number> {
  const rows = await readAllTakes((store) => store.getAll());
  return rows.filter((t) => t.userId === userId && !t.sentAt).length;
}

/** True bila take benar-benar terhapus (atau store tidak ada,
 * jadi hanya salinan memori yang perlu dibuang pemanggil).
 * False = penghapusan gagal; pemanggil jangan pura-pura hilang,
 * nanti bangkit lagi sesudah reload. */
export async function deleteTake(id: string): Promise<boolean> {
  try {
    const db = await openDb();
    if (!db) return true;
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(id);
    const ok = await txDone(tx);
    db.close();
    return ok;
  } catch {
    return false;
  }
}

async function existingTakeIds(): Promise<Set<string> | null> {
  try {
    const db = await openDb();
    if (!db) return null;
    const keys = await new Promise<IDBValidKey[]>((resolve) => {
      let req: IDBRequest;
      try {
        req = db.transaction(STORE, "readonly").objectStore(STORE).getAllKeys();
      } catch {
        resolve([]);
        return;
      }
      req.onsuccess = () => resolve(req.result ?? []);
      req.onerror = () => resolve([]);
    });
    db.close();
    return new Set(keys.map(String));
  } catch {
    return null;
  }
}

/** Mark one take best (exclusive within its chapter). Hanya take
 * yang masih ada di store yang ditulis ulang — daftar basi tidak
 * membangkitkan take yang sudah dihapus. */
export async function markBestTake(takes: VoiceTake[], bestId: string): Promise<VoiceTake[]> {
  const next = takes.map((t) => ({ ...t, best: t.id === bestId }));
  const existing = await existingTakeIds();
  for (const take of next) {
    if (existing && !existing.has(take.id)) continue;
    await saveTake(take);
  }
  return existing ? next.filter((t) => existing.has(t.id)) : next;
}

export async function markTakeSent(take: VoiceTake): Promise<VoiceTake> {
  const next = { ...take, sentAt: Date.now() };
  const existing = await existingTakeIds();
  // Take yang sudah dihapus tidak ditulis lagi (bangkit).
  if (!existing || existing.has(take.id)) await saveTake(next);
  return next;
}
