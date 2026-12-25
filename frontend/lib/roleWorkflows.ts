// Role workflow completion (000055): talent packages/availability,
// editor chapter handover, cover sketch stage, studio-deal extras
// (messages / deadline extensions / document / history), and bid
// withdrawal. Pure mapping helpers stay unit-testable.

// Lazy import keeps the pure mapping helpers unit-testable under
// plain node --test (same pattern as lib/editorQueue.ts).
async function authFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const api = await import("./api");
  return api.authFetch<T>(path, init);
}

export type TalentPackageUnit =
  | "per_chapter"
  | "per_1000_words"
  | "per_month"
  | "per_cover"
  | "per_project"
  | "flat";

export interface TalentPackage {
  name: string;
  description: string;
  priceCoins: number;
  unit: TalentPackageUnit;
}

export interface ApiTalentPackage {
  name?: string | null;
  description?: string | null;
  price_coins?: number | null;
  unit?: string | null;
}

const UNITS: TalentPackageUnit[] = [
  "per_chapter",
  "per_1000_words",
  "per_month",
  "per_cover",
  "per_project",
  "flat",
];

export function toTalentPackages(
  api: ApiTalentPackage[] | null | undefined,
): TalentPackage[] {
  return (api ?? [])
    .filter((p) => (p.name ?? "").trim() !== "")
    .map((p) => ({
      name: p.name ?? "",
      description: p.description ?? "",
      priceCoins: p.price_coins ?? 0,
      unit: UNITS.includes(p.unit as TalentPackageUnit)
        ? (p.unit as TalentPackageUnit)
        : "flat",
    }));
}

export function talentPackagesToApi(packages: TalentPackage[]) {
  return packages
    .filter((p) => p.name.trim() !== "" && p.priceCoins > 0)
    .slice(0, 5)
    .map((p) => ({
      name: p.name.trim(),
      description: p.description.trim(),
      price_coins: Math.round(p.priceCoins),
      unit: p.unit,
    }));
}

export function packageUnitLabel(
  unit: TalentPackageUnit,
  lang: string,
): string {
  const labels: Record<TalentPackageUnit, [string, string]> = {
    per_chapter: ["per bab", "per chapter"],
    per_1000_words: ["per 1.000 kata", "per 1,000 words"],
    per_month: ["per bulan", "per month"],
    per_cover: ["per cover", "per cover"],
    per_project: ["per proyek", "per project"],
    flat: ["sekali bayar", "one-time"],
  };
  const pair = labels[unit] ?? labels.flat;
  return lang === "id" ? pair[0] : pair[1];
}

// --- Editor chapter handover --------------------------------------------------

export interface EditorChapterReview {
  id: string;
  chapterNumber: number;
  status: "submitted" | "accepted" | "revision";
  note: string;
  revisionReason: string;
  revisionCount: number;
  submittedAt: string;
  reviewedAt: string | null;
}

export interface ApiEditorChapterReview {
  id: string;
  chapter_number: number;
  status: string;
  note?: string | null;
  revision_reason?: string | null;
  revision_count?: number | null;
  submitted_at: string;
  reviewed_at?: string | null;
}

export function toEditorChapterReview(
  api: ApiEditorChapterReview,
): EditorChapterReview {
  return {
    id: api.id,
    chapterNumber: api.chapter_number,
    status:
      api.status === "accepted" || api.status === "revision"
        ? api.status
        : "submitted",
    note: api.note ?? "",
    revisionReason: api.revision_reason ?? "",
    revisionCount: api.revision_count ?? 0,
    submittedAt: api.submitted_at,
    reviewedAt: api.reviewed_at ?? null,
  };
}

export async function submitEditorReview(
  contractId: string,
  chapterNumber: number,
  note = "",
): Promise<EditorChapterReview> {
  const data = await authFetch<{ review: ApiEditorChapterReview }>(
    `/api/v1/marketplace/contracts/${encodeURIComponent(contractId)}/editor-reviews`,
    {
      method: "POST",
      body: JSON.stringify({ chapter_number: chapterNumber, note: note.trim() }),
    },
  );
  return toEditorChapterReview(data.review);
}

export async function reviewEditorChapter(
  contractId: string,
  reviewId: string,
  decision: "accept" | "revision",
  reason = "",
): Promise<EditorChapterReview> {
  const data = await authFetch<{ review: ApiEditorChapterReview }>(
    `/api/v1/marketplace/contracts/${encodeURIComponent(contractId)}/editor-reviews/${encodeURIComponent(reviewId)}/review`,
    { method: "POST", body: JSON.stringify({ decision, reason: reason.trim() }) },
  );
  return toEditorChapterReview(data.review);
}

// --- Cover sketch ---------------------------------------------------------------

export interface CoverSketch {
  status: "submitted" | "approved" | "revision";
  revisionReason: string;
  revisionCount: number;
  releasedCoins: number;
  submittedAt: string;
  reviewedAt: string | null;
  coverUrl: string | null;
  previewUrl: string | null;
}

export interface ApiCoverSketch {
  status: string;
  revision_reason?: string | null;
  revision_count?: number | null;
  released_coins?: number | null;
  submitted_at: string;
  reviewed_at?: string | null;
  cover_url?: string | null;
  preview_url?: string | null;
}

export function toCoverSketch(
  api: ApiCoverSketch | null | undefined,
): CoverSketch | null {
  if (!api) return null;
  return {
    status:
      api.status === "approved" || api.status === "revision"
        ? api.status
        : "submitted",
    revisionReason: api.revision_reason ?? "",
    revisionCount: api.revision_count ?? 0,
    releasedCoins: api.released_coins ?? 0,
    submittedAt: api.submitted_at,
    reviewedAt: api.reviewed_at ?? null,
    coverUrl: api.cover_url ?? null,
    previewUrl: api.preview_url ?? null,
  };
}

export async function submitCoverSketch(
  contractId: string,
  coverUrl: string,
): Promise<void> {
  await authFetch(
    `/api/v1/cover-contracts/${encodeURIComponent(contractId)}/sketch`,
    { method: "POST", body: JSON.stringify({ cover_url: coverUrl }) },
  );
}

export async function reviewCoverSketch(
  contractId: string,
  decision: "approve" | "revision",
  reason = "",
): Promise<number> {
  const data = await authFetch<{ released_coins?: number }>(
    `/api/v1/cover-contracts/${encodeURIComponent(contractId)}/sketch/review`,
    { method: "POST", body: JSON.stringify({ decision, reason: reason.trim() }) },
  );
  return data.released_coins ?? 0;
}

// --- Studio deals (cover / audiobook) ------------------------------------------

export type StudioDealRefType = "cover_contract" | "audiobook_project";

export interface StudioDealMessage {
  id: string;
  senderId: string;
  senderName: string;
  body: string;
  createdAt: string;
}

export interface StudioExtension {
  id: string;
  requestedBy: string;
  days: number;
  reason: string;
  status: "pending" | "approved" | "rejected";
  createdAt: string;
  decidedAt: string | null;
}

function dealPath(refType: StudioDealRefType, id: string): string {
  return `/api/v1/studio-deals/${refType}/${encodeURIComponent(id)}`;
}

export async function fetchStudioDealMessages(
  refType: StudioDealRefType,
  id: string,
): Promise<StudioDealMessage[]> {
  const data = await authFetch<{
    messages: {
      id: string;
      sender_id: string;
      sender_name: string;
      body: string;
      created_at: string;
    }[];
  }>(`${dealPath(refType, id)}/messages`);
  return (data.messages ?? []).map((m) => ({
    id: m.id,
    senderId: m.sender_id,
    senderName: m.sender_name,
    body: m.body,
    createdAt: m.created_at,
  }));
}

export async function sendStudioDealMessage(
  refType: StudioDealRefType,
  id: string,
  body: string,
): Promise<void> {
  await authFetch(`${dealPath(refType, id)}/messages`, {
    method: "POST",
    body: JSON.stringify({ body: body.trim() }),
  });
}

export async function fetchStudioExtensions(
  refType: StudioDealRefType,
  id: string,
): Promise<{ extensions: StudioExtension[]; deadlineAt: string | null }> {
  const data = await authFetch<{
    extensions: {
      id: string;
      requested_by: string;
      days: number;
      reason: string;
      status: string;
      created_at: string;
      decided_at?: string | null;
    }[];
    deadline_at?: string | null;
  }>(`${dealPath(refType, id)}/deadline-extensions`);
  return {
    deadlineAt: data.deadline_at ?? null,
    extensions: (data.extensions ?? []).map((e) => ({
      id: e.id,
      requestedBy: e.requested_by,
      days: e.days,
      reason: e.reason,
      status:
        e.status === "approved" || e.status === "rejected"
          ? e.status
          : "pending",
      createdAt: e.created_at,
      decidedAt: e.decided_at ?? null,
    })),
  };
}

export async function requestStudioExtension(
  refType: StudioDealRefType,
  id: string,
  days: number,
  reason: string,
): Promise<void> {
  await authFetch(`${dealPath(refType, id)}/deadline-extension`, {
    method: "POST",
    body: JSON.stringify({ days, reason: reason.trim() }),
  });
}

export async function decideStudioExtension(
  refType: StudioDealRefType,
  id: string,
  extensionId: string,
  approve: boolean,
): Promise<void> {
  await authFetch(
    `${dealPath(refType, id)}/deadline-extension/${encodeURIComponent(extensionId)}/${approve ? "approve" : "reject"}`,
    { method: "POST", body: JSON.stringify({}) },
  );
}

/** Downloads the official contract document (auth required). */
export async function downloadStudioDealDocument(
  refType: StudioDealRefType,
  id: string,
): Promise<void> {
  const { authFetchBlob } = await import("./api");
  const { blob, filename } = await authFetchBlob(
    `${dealPath(refType, id)}/document`,
  );
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename ?? `kontrak-novelovia-${id.slice(0, 8)}.html`;
  a.click();
  URL.revokeObjectURL(url);
}

// --- Bid / application withdrawal ----------------------------------------------

export async function withdrawJobBid(
  jobId: string,
  bidId: string,
): Promise<void> {
  await authFetch(
    `/api/v1/marketplace/jobs/${encodeURIComponent(jobId)}/bids/${encodeURIComponent(bidId)}/withdraw`,
    { method: "POST", body: JSON.stringify({}) },
  );
}

export async function withdrawCoverBid(
  jobId: string,
  bidId: string,
): Promise<void> {
  await authFetch(
    `/api/v1/cover-jobs/${encodeURIComponent(jobId)}/bids/${encodeURIComponent(bidId)}/withdraw`,
    { method: "POST", body: JSON.stringify({}) },
  );
}

export async function withdrawAudiobookApplication(
  jobId: string,
  applicationId: string,
): Promise<void> {
  await authFetch(
    `/api/v1/audiobook/jobs/${encodeURIComponent(jobId)}/applications/${encodeURIComponent(applicationId)}/withdraw`,
    { method: "POST", body: JSON.stringify({}) },
  );
}
