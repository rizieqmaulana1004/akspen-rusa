// frontend/lib/illustratorStudio.ts — illustrator workroom helpers.
//
// Slim by direction (Clara, 2026-12-14): the illustrator just uploads
// images. Queue + brief, upload draft/final (watermarked preview,
// final hidden until accepted — enforced server-side), revision
// reason, simple portfolio, rate/availability, compact earnings.
// No image editor, no versioning system.
//
// Pure module (no I/O, no React) so node --test can import it.
// Fetchers live in lib/illustratorApi.ts.
//
// i18n: keys are "istudio.*" and are NOT in lib/dictionaries.ts yet
// (coordinator merges them). istudioText checks the dictionary first
// (flat "istudio.queue" key or nested t.istudio.queue), then falls
// back to the ID/EN maps below, which are the merge source.

import type { CoverContract } from "./studio";

export const ISTUDIO_ID = {
  "istudio.navLabel": "Bagian studio ilustrator",
  "istudio.navQueue": "Antrean komisi",
  "istudio.navJobs": "Lowongan cover terbuka",
  "istudio.navPortfolio": "Portofolio & tarif",
  "istudio.navMyJobs": "Lowongan cover saya",
  "istudio.queueTitle": "Antrean komisi",
  "istudio.queueHint":
    "Komisi yang sedang kamu kerjakan dan yang menunggu keputusan penulis, tenggat terdekat di atas.",
  "istudio.queueEmpty": "Belum ada komisi cover.",
  "istudio.queueEmptyHint":
    "Tawar lowongan cover terbuka, atau lengkapi portofolio supaya penulis menemukanmu.",
  "istudio.writerSideTitle": "Komisi untuk novelmu",
  "istudio.writerSideHint":
    "Cover yang kamu pesan dari ilustrator lain. Pratinjau ber-watermark sampai kamu menerima; file final terbuka setelah diterima.",
  "istudio.deadline": "Tenggat",
  "istudio.noDeadline": "Tanpa tenggat",
  "istudio.deadlineOverdue": "Lewat tenggat {days} hari",
  "istudio.deadlineToday": "Tenggat hari ini",
  "istudio.deadlineInDays": "Tenggat {days} hari lagi",
  "istudio.revisions": "Revisi {used} dari {included}",
  "istudio.revisionsExhausted": "Jatah revisi habis",
  "istudio.lastRejectReason": "Alasan revisi terakhir",
  "istudio.brief": "Arahan penulis",
  "istudio.styleNotes": "Catatan gaya",
  "istudio.escrowHeld": "Dana ditahan",
  "istudio.uploadTitle": "Unggah gambar cover",
  "istudio.uploadHint":
    "JPG, PNG, atau WebP, maks 5 MB. Penulis melihat pratinjau kecil ber-watermark; file finalmu tersembunyi sampai cover diterima dan escrow dicairkan.",
  "istudio.uploadChoose": "Pilih gambar",
  "istudio.uploadReplace": "Ganti gambar",
  "istudio.uploadSend": "Kirim ke penulis",
  "istudio.uploadSending": "Mengunggah…",
  "istudio.uploadOrUrl": "atau kirim lewat URL gambar (https)",
  "istudio.uploadUrlWarning":
    "URL eksternal tidak bisa diberi watermark, jadi penulis mungkin tidak bisa melihat pratinjau. Unggah file lebih aman.",
  "istudio.uploadTooLarge": "Gambar lebih dari 5 MB. Kecilkan dulu ya.",
  "istudio.uploadBadType": "Format harus JPG, PNG, atau WebP.",
  "istudio.deliveredWaiting":
    "Terkirim. Menunggu penulis menerima atau meminta revisi.",
  "istudio.earningsTitle": "Penghasilan cover",
  "istudio.earningsTotal": "Sudah dicairkan",
  "istudio.earningsHeld": "Masih ditahan di escrow",
  "istudio.earningsActive": "Komisi berjalan",
  "istudio.portfolioOrderHint":
    "Urutan ini yang dilihat penulis. Pakai tombol naik/turun untuk mengatur.",
  "istudio.moveUp": "Naikkan karya {n}",
  "istudio.moveDown": "Turunkan karya {n}",
  "istudio.jobTerms": "Tenggat {days} hari · {revisions} revisi termasuk",
  "istudio.jobTermsNoDeadline": "Tanpa tenggat · {revisions} revisi termasuk",
} as const;

export type IstudioKey = keyof typeof ISTUDIO_ID;

export const ISTUDIO_EN: Record<IstudioKey, string> = {
  "istudio.navLabel": "Illustrator studio sections",
  "istudio.navQueue": "Commission queue",
  "istudio.navJobs": "Open cover jobs",
  "istudio.navPortfolio": "Portfolio & rates",
  "istudio.navMyJobs": "My cover jobs",
  "istudio.queueTitle": "Commission queue",
  "istudio.queueHint":
    "Commissions you are working on and those awaiting the writer's decision, nearest deadline first.",
  "istudio.queueEmpty": "No cover commissions yet.",
  "istudio.queueEmptyHint":
    "Bid on an open cover job, or complete your portfolio so writers can find you.",
  "istudio.writerSideTitle": "Commissions for your novels",
  "istudio.writerSideHint":
    "Covers you ordered from other illustrators. The preview is watermarked until you accept; the final file unlocks after acceptance.",
  "istudio.deadline": "Deadline",
  "istudio.noDeadline": "No deadline",
  "istudio.deadlineOverdue": "{days} days past deadline",
  "istudio.deadlineToday": "Deadline today",
  "istudio.deadlineInDays": "Deadline in {days} days",
  "istudio.revisions": "Revisions {used} of {included}",
  "istudio.revisionsExhausted": "Revision allowance used up",
  "istudio.lastRejectReason": "Latest revision reason",
  "istudio.brief": "Writer's brief",
  "istudio.styleNotes": "Style notes",
  "istudio.escrowHeld": "Held in escrow",
  "istudio.uploadTitle": "Upload cover image",
  "istudio.uploadHint":
    "JPG, PNG, or WebP, up to 5 MB. The writer sees a small watermarked preview; your final file stays hidden until the cover is accepted and escrow is released.",
  "istudio.uploadChoose": "Choose image",
  "istudio.uploadReplace": "Replace image",
  "istudio.uploadSend": "Send to writer",
  "istudio.uploadSending": "Uploading…",
  "istudio.uploadOrUrl": "or send via image URL (https)",
  "istudio.uploadUrlWarning":
    "External URLs cannot be watermarked, so the writer may not be able to preview. Uploading the file is safer.",
  "istudio.uploadTooLarge": "Image is over 5 MB. Please shrink it first.",
  "istudio.uploadBadType": "Format must be JPG, PNG, or WebP.",
  "istudio.deliveredWaiting":
    "Sent. Waiting for the writer to accept or request a revision.",
  "istudio.earningsTitle": "Cover earnings",
  "istudio.earningsTotal": "Released so far",
  "istudio.earningsHeld": "Still held in escrow",
  "istudio.earningsActive": "Active commissions",
  "istudio.portfolioOrderHint":
    "This is the order writers see. Use the up/down buttons to arrange it.",
  "istudio.moveUp": "Move piece {n} up",
  "istudio.moveDown": "Move piece {n} down",
  "istudio.jobTerms": "{days}-day deadline · {revisions} revisions included",
  "istudio.jobTermsNoDeadline": "No deadline · {revisions} revisions included",
};

/**
 * Resolve one istudio string. Dictionary wins when the coordinator
 * has merged the keys (flat "istudio.queueTitle" or nested
 * t.istudio.queueTitle); otherwise the maps above.
 */
export function istudioText(
  dict: Record<string, unknown>,
  lang: string,
  key: IstudioKey,
  vars?: Record<string, string | number>,
): string {
  const flat = dict[key];
  const nested = dict.istudio;
  const nestedValue =
    nested && typeof nested === "object"
      ? (nested as Record<string, unknown>)[key.slice("istudio.".length)]
      : undefined;
  const raw =
    typeof flat === "string"
      ? flat
      : typeof nestedValue === "string"
        ? nestedValue
        : lang === "en"
          ? ISTUDIO_EN[key]
          : ISTUDIO_ID[key];
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}

/** Cover contract plus the brief/terms the workroom shows. */
export interface IllustratorContract extends CoverContract {
  brief: string;
  styleNotes: string;
  deadlineAt: string | null;
  revisionsIncluded: number;
  revisionCount: number;
  rejectReason: string;
  platformFeePercent: number;
}

export type DeadlineState =
  | { kind: "none" }
  | { kind: "overdue"; days: number }
  | { kind: "today" }
  | { kind: "soon"; days: number }
  | { kind: "later"; days: number };

const DAY_MS = 86_400_000;

/** Whole local days from `now` to the deadline (negative = overdue). */
export function deadlineState(
  deadlineAt: string | null,
  now: Date,
): DeadlineState {
  if (!deadlineAt) return { kind: "none" };
  const deadline = new Date(deadlineAt);
  if (Number.isNaN(deadline.getTime())) return { kind: "none" };
  const startOf = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(deadline) - startOf(now)) / DAY_MS);
  if (days < 0) return { kind: "overdue", days: -days };
  if (days === 0) return { kind: "today" };
  if (days <= 3) return { kind: "soon", days };
  return { kind: "later", days };
}

const FINAL_STATUSES = new Set(["completed", "cancelled"]);

/**
 * Queue order: work needing the illustrator first (active, incl.
 * revision requests), then delivered awaiting the writer, then
 * disputed, then finished. Inside a group: nearest deadline first,
 * no-deadline last, newest as tiebreak.
 */
export function sortCommissionQueue<T extends IllustratorContract>(
  contracts: T[],
): T[] {
  const rank = (c: T): number => {
    if (c.status === "active") return 0;
    if (c.status === "delivered") return 1;
    if (c.status === "disputed") return 2;
    if (FINAL_STATUSES.has(c.status)) return 3;
    return 2;
  };
  return [...contracts].sort((a, b) => {
    const byRank = rank(a) - rank(b);
    if (byRank !== 0) return byRank;
    const da = a.deadlineAt ? new Date(a.deadlineAt).getTime() : Infinity;
    const db = b.deadlineAt ? new Date(b.deadlineAt).getTime() : Infinity;
    if (da !== db) return da - db;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
}

export interface IllustratorEarningsSummary {
  /** Coins already released to the illustrator (after platform fee
   *  the ledger figure comes from the earnings breakdown; this is
   *  the contract-side released total before fee). */
  releasedCoins: number;
  heldCoins: number;
  activeCount: number;
  completedCount: number;
}

export function summarizeIllustratorEarnings(
  contracts: IllustratorContract[],
  illustratorId: string,
): IllustratorEarningsSummary {
  const mine = contracts.filter((c) => c.illustrator.id === illustratorId);
  return {
    releasedCoins: mine.reduce((sum, c) => sum + c.escrow.released, 0),
    heldCoins: mine
      .filter((c) => !FINAL_STATUSES.has(c.status))
      .reduce((sum, c) => sum + c.escrow.held, 0),
    activeCount: mine.filter((c) => !FINAL_STATUSES.has(c.status)).length,
    completedCount: mine.filter((c) => c.status === "completed").length,
  };
}

/** Move one portfolio entry up/down; out-of-range moves are no-ops. */
export function movePortfolioItem<T>(
  items: T[],
  index: number,
  direction: -1 | 1,
): T[] {
  const target = index + direction;
  if (index < 0 || index >= items.length || target < 0 || target >= items.length) {
    return items;
  }
  const next = [...items];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export const MAX_COVER_UPLOAD_BYTES = 5 * 1024 * 1024;
export const COVER_UPLOAD_TYPES = ["image/jpeg", "image/png", "image/webp"];

/** Client-side mirror of the server upload rules (5MB, jpg/png/webp). */
export function coverUploadProblem(file: {
  size: number;
  type: string;
}): "too_large" | "bad_type" | null {
  if (file.size > MAX_COVER_UPLOAD_BYTES) return "too_large";
  if (!COVER_UPLOAD_TYPES.includes(file.type)) return "bad_type";
  return null;
}
