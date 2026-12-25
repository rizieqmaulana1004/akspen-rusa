// frontend/lib/platformApi.ts — platform-operations API client:
// password recovery, content reports, reader audiobook, public
// profiles, and the admin operations surface. Kept beside lib/api.ts
// (same authFetch / token discipline) so the core client stays
// focused on catalogue + reading + marketplace.
//
// Contracts (backend, 2026-12-14 batch):
//   POST /api/v1/auth/forgot-password {email}
//   POST /api/v1/auth/reset-password {token, new_password}
//   POST /api/v1/reports {target_type, target_id, reason}
//   GET  /api/v1/novels/{slug}/audiobook
//   GET  /api/v1/novels/{slug}/audiobook/{number}/audio (Bearer)
//   GET  /api/v1/users/{id}/profile
//   GET  /api/v1/admin/overview | /admin/reports | /admin/audit-log
//   POST /api/v1/admin/reports/{id}/resolve {action}
//   POST /api/v1/admin/users/{id}/suspend {reason} | /unsuspend
//   POST /api/v1/admin/studio-disputes/{refType}/{id}/resolve {outcome}
//   POST /api/v1/admin/contracts/{id}/dispute-holds/release {outcome}
//   GET  /api/v1/admin/coin-abuse-flags?status=open
//   POST /api/v1/admin/coin-abuse-flags/{id}/resolve {status}
//   POST /api/v1/admin/coins/adjust {user_id, amount, reason,
//        idempotency_key}
//   GET  /api/v1/admin/plagiarism/cases?status=       (staff)
//   GET  /api/v1/admin/plagiarism/cases/{id}          (staff)
//   POST /api/v1/admin/plagiarism/cases/{id}/decide {decision:
//        confirmed|rejected|reviewing, reason, takedown_novel?,
//        original_author_id?}                         (staff)
//   POST /api/v1/admin/plagiarism/cases/{id}/takedown {reason}
//   POST /api/v1/admin/plagiarism/cases/{id}/redirect-earnings
//   POST /api/v1/admin/plagiarism/scan                (staff)
//   GET  /api/v1/admin/plagiarism/stats?days=30       (staff)
//   POST /api/v1/novels/{slug}/plagiarism-claims
//        {original_work_title, original_work_url,
//         original_novel_slug, description, evidence_excerpt}
//   GET  /api/v1/me/plagiarism-claims -> {cases}
//
// Money rule reminder: amounts here are admin corrections only; the
// server validates caps, refuses self-adjustment, and writes the
// ledger + audit rows. The client never decides prices or splits.

import {
  API_URL,
  ApiError,
  authFetch,
  fetchSessionResponse,
  resolveCoverUrl,
  type ProfileStats,
} from "./api";
import {
  plagiarismOpenCount,
  toPlagiarismCase,
  toPlagiarismCaseList,
  toPlagiarismClaim,
  toPlagiarismClaimList,
  toPlagiarismDecisionResult,
  toPlagiarismStats,
  type PlagiarismCase,
  type PlagiarismClaim,
  type PlagiarismDecision,
  type PlagiarismRedirect,
  type PlagiarismStats,
} from "./plagiarism";
import {
  toTalentPackages,
  type ApiTalentPackage,
  type TalentPackage,
} from "./roleWorkflows";
import { toDeviceDetail, type DeviceDetail } from "./abuseFlagExplain.ts";
import { LONG_OPERATION_TIMEOUT_MS } from "./apiRetry";
import {
  toAchievementSummary,
  type AchievementSummary,
} from "./achievements.ts";

export type { TalentPackage };

// ---------------------------------------------------------------------------
// Password recovery (unauthenticated)
// ---------------------------------------------------------------------------

async function publicPost(path: string, body: unknown): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    throw new ApiError(0, { error: "network_error" });
  }
  if (!res.ok) {
    const data: unknown = await res.json().catch(() => ({}));
    throw new ApiError(
      res.status,
      data && typeof data === "object"
        ? (data as Record<string, unknown>)
        : {},
    );
  }
}

/**
 * Always resolves the same way whether or not the email exists —
 * the UI must never reveal which emails are registered.
 */
export async function forgotPassword(email: string): Promise<void> {
  await publicPost("/api/v1/auth/forgot-password", { email });
}

export async function resetPassword(
  token: string,
  newPassword: string,
): Promise<void> {
  await publicPost("/api/v1/auth/reset-password", {
    token,
    new_password: newPassword,
  });
}

// ---------------------------------------------------------------------------
// Content reports
// ---------------------------------------------------------------------------

export type ReportTargetType = "comment" | "novel" | "chapter" | "user";

export async function submitReport(input: {
  targetType: ReportTargetType;
  targetId: string;
  reason: string;
}): Promise<void> {
  await authFetch("/api/v1/reports", {
    method: "POST",
    body: JSON.stringify({
      target_type: input.targetType,
      target_id: input.targetId,
      reason: input.reason,
    }),
  });
}

// ---------------------------------------------------------------------------
// Reader audiobook
// ---------------------------------------------------------------------------

export interface AudiobookChapter {
  chapterNumber: number;
  title: string;
  durationSeconds: number | null;
  locked: boolean;
  entitled: boolean;
  unlockCostCoins: number;
}

interface ApiAudiobookChapter {
  chapter_number: number;
  title?: string;
  duration_seconds?: number | null;
  locked?: boolean;
  entitled?: boolean;
  unlock_cost_coins?: number;
}

/**
 * Chapter list for the reader player. Returns [] when the novel has
 * no audiobook (404) so the detail page can hide the section
 * entirely instead of showing an empty shell. Locked chapters carry
 * metadata only — never an audio URL.
 */
export async function fetchAudiobookChapters(
  slug: string,
): Promise<AudiobookChapter[]> {
  try {
    const data = await authFetch<{ chapters?: ApiAudiobookChapter[] }>(
      `/api/v1/novels/${encodeURIComponent(slug)}/audiobook`,
    );
    return (data.chapters ?? [])
      .map((c) => ({
        chapterNumber: c.chapter_number,
        title: c.title ?? "",
        durationSeconds: c.duration_seconds ?? null,
        locked: Boolean(c.locked),
        entitled: Boolean(c.entitled),
        unlockCostCoins: c.unlock_cost_coins ?? 0,
      }))
      .sort((a, b) => a.chapterNumber - b.chapterNumber);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return [];
    throw err;
  }
}

/**
 * Fetch one chapter's audio with the session attached and return a
 * blob object URL for <audio src> (same pattern as the watermarked
 * cover preview in lib/studio.ts: the stream endpoint requires the
 * session, so a bare <audio src> cannot carry it). Caller owns the
 * object URL and must revoke it. Entitlement is enforced by the
 * server — a locked chapter returns 403 here, never audio bytes.
 */
export async function fetchAudiobookAudioUrl(
  slug: string,
  chapterNumber: number,
): Promise<string> {
  const url = `${API_URL}/api/v1/novels/${encodeURIComponent(slug)}/audiobook/${chapterNumber}/audio`;
  const res = await fetchSessionResponse(url);
  if (!res.ok) {
    const data: unknown = await res.json().catch(() => ({}));
    throw new ApiError(
      res.status,
      data && typeof data === "object"
        ? (data as Record<string, unknown>)
        : { error: "audiobook_audio_failed" },
    );
  }
  return URL.createObjectURL(await res.blob());
}

// ---------------------------------------------------------------------------
// Public profile (GET /users/{id}/profile — auth required today)
// ---------------------------------------------------------------------------

export interface PublicWorkerSample {
  title: string;
  before: string;
  after: string;
}

export interface PublicWorkerProfile {
  capability: string;
  headline: string;
  specialties: string;
  languages: string;
  rateNote: string;
  acceptingJobs: boolean;
  turnaroundDays: number | null;
  samples: PublicWorkerSample[];
  packages: TalentPackage[];
  availableFrom: string | null;
  weeklyHours: number | null;
}

export interface PublicVoiceProfile {
  languages: string[];
  sampleNote: string;
  bio: string;
  vocalRange: string;
  accent: string;
  equipment: string;
  rateNote: string;
  acceptingJobs: boolean;
  turnaroundDays: number | null;
  hasSample: boolean;
  packages: TalentPackage[];
  availableFrom: string | null;
  weeklyHours: number | null;
}

export interface PublicIllustratorProfile {
  portfolioUrls: string[];
  styles: string[];
  bio: string;
  rateNote: string;
  acceptingJobs: boolean;
  turnaroundDays: number | null;
  packages: TalentPackage[];
  availableFrom: string | null;
  weeklyHours: number | null;
  portfolio: { title: string; imageUrl: string; description: string }[];
  portfolioTotal: number;
}

export interface PublicReview {
  raterName: string;
  stars: number;
  comment: string;
  createdAt: string;
}

export interface PublicNovel {
  id: string;
  slug: string;
  title: string;
  synopsis: string;
  coverUrl: string | null;
  genre: string;
  language: string;
  status: string;
  chapterCount: number;
}

export interface PublicProfile {
  id: string;
  displayName: string;
  username: string | null;
  penName: string;
  bio: string;
  avatarUrl: string | null;
  bannerUrl: string | null;
  socialLinks: Record<string, string>;
  stats: ProfileStats;
  isFollowing: boolean;
  role: string;
  roles: string[];
  capabilities: { capability: string; bio: string }[];
  ratingAverage: number;
  ratingCount: number;
  reviews: PublicReview[];
  workerProfiles: PublicWorkerProfile[];
  voiceProfile: PublicVoiceProfile | null;
  illustratorProfile: PublicIllustratorProfile | null;
  novels: PublicNovel[];
  joinedAt: string | null;
  achievements?: AchievementSummary | null;
}

interface ApiPublicProfile {
  id: string;
  display_name: string;
  username?: string | null;
  pen_name?: string;
  bio?: string;
  avatar_url?: string | null;
  banner_url?: string | null;
  social_links?: Record<string, string>;
  stats?: ProfileStats;
  is_following?: boolean;
  role: string;
  roles?: string[];
  capabilities?: { capability: string; bio: string }[];
  rating?: { average?: number; count?: number };
  reviews?: {
    rater_name?: string;
    stars?: number;
    comment?: string;
    created_at?: string;
  }[];
  worker_profiles?: {
    capability: string;
    headline?: string;
    specialties?: string;
    languages?: string;
    rate_note?: string;
    accepting_jobs?: boolean;
    turnaround_days?: number | null;
    samples?: PublicWorkerSample[];
    packages?: ApiTalentPackage[] | null;
    available_from?: string | null;
    weekly_hours?: number | null;
  }[];
  voice_profile?: {
    languages?: string[];
    sample_note?: string;
    bio?: string;
    vocal_range?: string;
    accent?: string;
    equipment?: string;
    rate_note?: string;
    accepting_jobs?: boolean;
    turnaround_days?: number | null;
    has_sample?: boolean;
    packages?: ApiTalentPackage[] | null;
    available_from?: string | null;
    weekly_hours?: number | null;
  } | null;
  illustrator_profile?: {
    portfolio_urls?: string[];
    styles?: string[];
    bio?: string;
    rate_note?: string;
    accepting_jobs?: boolean;
    turnaround_days?: number | null;
    packages?: ApiTalentPackage[] | null;
    available_from?: string | null;
    weekly_hours?: number | null;
    portfolio?: {
      title?: string;
      image_url?: string;
      description?: string;
    }[] | null;
    portfolio_total?: number;
  } | null;
  novels?: {
    id: string;
    slug: string;
    title: string;
    synopsis?: string;
    cover_url?: string | null;
    genre?: string;
    language?: string;
    status?: string;
    chapter_count?: number;
  }[];
  joined_at?: string | null;
  achievements?: unknown;
}

export async function fetchPublicProfile(id: string): Promise<PublicProfile> {
  const data = await authFetch<{ profile: ApiPublicProfile }>(
    `/api/v1/users/${encodeURIComponent(id)}/profile`,
  );
  const p = data.profile;
  return {
    id: p.id,
    displayName: p.display_name,
    username: p.username ?? null,
    penName: p.pen_name ?? "",
    bio: p.bio ?? "",
    avatarUrl: resolveCoverUrl(p.avatar_url),
    bannerUrl: resolveCoverUrl(p.banner_url),
    socialLinks: p.social_links ?? {},
    stats: p.stats ?? { followers: 0, following: 0, likes: 0, novels: 0 },
    isFollowing: Boolean(p.is_following),
    role: p.role,
    roles: p.roles ?? [p.role],
    capabilities: p.capabilities ?? [],
    ratingAverage: p.rating?.average ?? 0,
    ratingCount: p.rating?.count ?? 0,
    reviews: (p.reviews ?? []).map((review) => ({
      raterName: review.rater_name ?? "",
      stars: review.stars ?? 0,
      comment: review.comment ?? "",
      createdAt: review.created_at ?? "",
    })),
    workerProfiles: (p.worker_profiles ?? []).map((w) => ({
      capability: w.capability,
      headline: w.headline ?? "",
      specialties: w.specialties ?? "",
      languages: w.languages ?? "",
      rateNote: w.rate_note ?? "",
      acceptingJobs: Boolean(w.accepting_jobs),
      turnaroundDays: w.turnaround_days ?? null,
      samples: w.samples ?? [],
      packages: toTalentPackages(w.packages),
      availableFrom: w.available_from ?? null,
      weeklyHours: w.weekly_hours ?? null,
    })),
    voiceProfile: p.voice_profile
      ? {
          languages: p.voice_profile.languages ?? [],
          sampleNote: p.voice_profile.sample_note ?? "",
          bio: p.voice_profile.bio ?? "",
          vocalRange: p.voice_profile.vocal_range ?? "",
          accent: p.voice_profile.accent ?? "",
          equipment: p.voice_profile.equipment ?? "",
          rateNote: p.voice_profile.rate_note ?? "",
          acceptingJobs: Boolean(p.voice_profile.accepting_jobs),
          turnaroundDays: p.voice_profile.turnaround_days ?? null,
          hasSample: Boolean(p.voice_profile.has_sample),
          packages: toTalentPackages(p.voice_profile.packages),
          availableFrom: p.voice_profile.available_from ?? null,
          weeklyHours: p.voice_profile.weekly_hours ?? null,
        }
      : null,
    illustratorProfile: p.illustrator_profile
      ? {
          portfolioUrls: p.illustrator_profile.portfolio_urls ?? [],
          styles: p.illustrator_profile.styles ?? [],
          bio: p.illustrator_profile.bio ?? "",
          rateNote: p.illustrator_profile.rate_note ?? "",
          acceptingJobs: Boolean(p.illustrator_profile.accepting_jobs),
          turnaroundDays: p.illustrator_profile.turnaround_days ?? null,
          packages: toTalentPackages(p.illustrator_profile.packages),
          availableFrom: p.illustrator_profile.available_from ?? null,
          weeklyHours: p.illustrator_profile.weekly_hours ?? null,
          portfolio: (p.illustrator_profile.portfolio ?? []).map((piece) => ({
            title: piece.title ?? "",
            imageUrl: resolveCoverUrl(piece.image_url ?? null) ?? "",
            description: piece.description ?? "",
          })),
          portfolioTotal:
            p.illustrator_profile.portfolio_total ??
            (p.illustrator_profile.portfolio ?? []).length,
        }
      : null,
    novels: (p.novels ?? []).map((novel) => ({
      id: novel.id,
      slug: novel.slug,
      title: novel.title,
      synopsis: novel.synopsis ?? "",
      coverUrl: resolveCoverUrl(novel.cover_url ?? null),
      genre: novel.genre ?? "",
      language: novel.language ?? "",
      status: novel.status ?? "",
      chapterCount: novel.chapter_count ?? 0,
    })),
    joinedAt: p.joined_at ?? null,
    achievements: toAchievementSummary(p.achievements),
  };
}

export async function setFollowing(
  userId: string,
  following: boolean,
): Promise<{ following: boolean; stats: ProfileStats }> {
  return authFetch(`/api/v1/users/${encodeURIComponent(userId)}/follow`, {
    method: following ? "POST" : "DELETE",
  });
}

/** Halaman lanjutan galeri publik Ilustrator (profil membawa
 * 24 pertama + total). */
export async function fetchPublicPortfolio(
  userId: string,
  offset: number,
): Promise<{
  pieces: { title: string; imageUrl: string; description: string }[];
  total: number;
}> {
  const data = await authFetch<{
    entries?: { title?: string; image_url?: string; description?: string }[];
    total?: number;
  }>(
    `/api/v1/users/${encodeURIComponent(userId)}/portfolio?limit=24&offset=${offset}`,
  );
  const pieces = (data.entries ?? []).map((piece) => ({
    title: piece.title ?? "",
    imageUrl: resolveCoverUrl(piece.image_url ?? null) ?? "",
    description: piece.description ?? "",
  }));
  return { pieces, total: data.total ?? pieces.length };
}

/** Public voice-sample portfolio audio (served openly by user id). */
export function voiceSampleUrl(userId: string): string {
  return `${API_URL}/api/v1/voice-samples/${encodeURIComponent(userId)}`;
}

// ---------------------------------------------------------------------------
// Admin operations
// ---------------------------------------------------------------------------

/** Overview is a flat bag of counters/queues; render tolerantly. */
export type AdminOverview = Record<string, unknown>;

export async function adminOverview(): Promise<AdminOverview> {
  const data = await authFetch<Record<string, unknown>>(
    "/api/v1/admin/overview",
  );
  const inner = data.overview;
  return inner && typeof inner === "object"
    ? (inner as Record<string, unknown>)
    : data;
}

/** POST /me/referral/redeem — enter an invite code after signup. */
export async function redeemReferralCode(code: string): Promise<void> {
  await authFetch("/api/v1/me/referral/redeem", {
    method: "POST",
    body: JSON.stringify({ code }),
  });
}

/** DELETE /me/account — soft-delete + anonymize, sessions die. */
export async function deleteMyAccount(input: {
  password: string;
  confirm: string;
}): Promise<void> {
  await authFetch("/api/v1/me/account", {
    method: "DELETE",
    body: JSON.stringify(input),
  });
}

export interface AdminReport {
  id: string;
  targetType: string;
  targetId: string;
  reason: string;
  status: string;
  reporterName: string;
  context: string;
  createdAt: string;
}

interface ApiAdminReport {
  id: string;
  target_type?: string;
  target_id?: string;
  reason?: string;
  status?: string;
  reporter_name?: string;
  reporter?: { display_name?: string } | string;
  context?: string;
  target_title?: string;
  comment_body?: string;
  created_at?: string;
}

export async function adminListReports(
  status = "open",
): Promise<AdminReport[]> {
  const query = status ? `?status=${encodeURIComponent(status)}` : "";
  const data = await authFetch<{ reports?: ApiAdminReport[] }>(
    `/api/v1/admin/reports${query}`,
  );
  return (data.reports ?? []).map((r) => ({
    id: r.id,
    targetType: r.target_type ?? "",
    targetId: r.target_id ?? "",
    reason: r.reason ?? "",
    status: r.status ?? "open",
    reporterName:
      r.reporter_name ??
      (typeof r.reporter === "object"
        ? (r.reporter?.display_name ?? "")
        : (r.reporter ?? "")),
    context: r.context ?? r.target_title ?? r.comment_body ?? "",
    createdAt: r.created_at ?? "",
  }));
}

export type ReportAction = "dismiss" | "hide_comment" | "takedown_novel";

export async function adminResolveReport(
  id: string,
  action: ReportAction,
): Promise<void> {
  await authFetch(`/api/v1/admin/reports/${encodeURIComponent(id)}/resolve`, {
    method: "POST",
    body: JSON.stringify({ action }),
  });
}

export async function adminSuspendUser(
  id: string,
  reason: string,
): Promise<void> {
  await authFetch(`/api/v1/admin/users/${encodeURIComponent(id)}/suspend`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export async function adminUnsuspendUser(id: string): Promise<void> {
  await authFetch(`/api/v1/admin/users/${encodeURIComponent(id)}/unsuspend`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export interface AdminAuditEntry {
  id: string;
  actorId: string;
  actorName: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt: string;
}

interface ApiAuditEntry {
  id?: string | number;
  actor_id?: string;
  actor_name?: string;
  action?: string;
  target_type?: string;
  target_id?: string;
  details?: unknown;
  created_at?: string;
}

export async function adminAuditLog(): Promise<AdminAuditEntry[]> {
  const data = await authFetch<{
    entries?: ApiAuditEntry[];
    logs?: ApiAuditEntry[];
    audit_log?: ApiAuditEntry[];
  }>("/api/v1/admin/audit-log");
  const rows = data.entries ?? data.logs ?? data.audit_log ?? [];
  return rows.map((e, i) => ({
    id: String(e.id ?? i),
    actorId: e.actor_id ?? "",
    actorName: e.actor_name ?? "",
    action: e.action ?? "",
    targetType: e.target_type ?? "",
    targetId: e.target_id ?? "",
    details:
      typeof e.details === "string"
        ? e.details
        : e.details
          ? JSON.stringify(e.details)
          : "",
    createdAt: e.created_at ?? "",
  }));
}

export type DisputeOutcome = "worker" | "writer";
export type StudioDisputeRefType = "cover_contract" | "audiobook_project";

export async function adminResolveStudioDispute(
  refType: StudioDisputeRefType,
  id: string,
  outcome: DisputeOutcome,
): Promise<void> {
  await authFetch(
    `/api/v1/admin/studio-disputes/${refType}/${encodeURIComponent(id)}/resolve`,
    { method: "POST", body: JSON.stringify({ outcome }) },
  );
}

export async function adminReleaseDisputeHolds(
  contractId: string,
  outcome: DisputeOutcome,
): Promise<{ released: number; totalCoins: number }> {
  const data = await authFetch<{ released?: number; total_coins?: number }>(
    `/api/v1/admin/contracts/${encodeURIComponent(contractId)}/dispute-holds/release`,
    { method: "POST", body: JSON.stringify({ outcome }) },
  );
  return { released: data.released ?? 0, totalCoins: data.total_coins ?? 0 };
}

export interface CoinAbuseFlag {
  id: string;
  userId: string;
  displayName: string;
  email: string;
  reason: string;
  riskScore: number;
  evidence: string;
  status: string;
  createdAt: string;
  relatedAccounts: { id: string; displayName: string; email: string }[];
  deviceDetail: DeviceDetail | null;
}

export async function adminListAbuseFlags(): Promise<CoinAbuseFlag[]> {
  const data = await authFetch<{
    flags?: {
      id: string;
      user_id: string;
      display_name: string;
      email?: string;
      reason: string;
      risk_score?: number;
      evidence?: string;
      status: string;
      created_at?: string;
      related_accounts?: { id: string; display_name: string; email: string }[];
      device_detail?: unknown;
    }[];
  }>("/api/v1/admin/coin-abuse-flags?status=open");
  return (data.flags ?? []).map((f) => ({
    id: f.id,
    userId: f.user_id,
    displayName: f.display_name,
    email: f.email ?? "",
    reason: f.reason,
    riskScore: f.risk_score ?? 0,
    evidence: f.evidence ?? "",
    status: f.status,
    createdAt: f.created_at ?? "",
    relatedAccounts: (f.related_accounts ?? []).map((a) => ({
      id: a.id, displayName: a.display_name, email: a.email,
    })),
    deviceDetail: toDeviceDetail(f.device_detail),
  }));
}

export async function adminResolveAbuseFlag(
  id: string,
  status: "reviewed" | "dismissed" | "confirmed",
): Promise<void> {
  await authFetch(
    `/api/v1/admin/coin-abuse-flags/${encodeURIComponent(id)}/resolve`,
    { method: "POST", body: JSON.stringify({ status }) },
  );
}

/**
 * Manual coin correction. The idempotency key is generated per
 * deliberate submit so a double-click / retry replays instead of
 * double-granting; the server additionally binds it to actor+target.
 */
export async function adminAdjustCoins(input: {
  userId: string;
  amount: number;
  reason: string;
  idempotencyKey: string;
}): Promise<{ balance: number; granted: boolean }> {
  const data = await authFetch<{ balance: number; granted?: boolean }>(
    "/api/v1/admin/coins/adjust",
    {
      method: "POST",
      body: JSON.stringify({
        user_id: input.userId,
        amount: input.amount,
        reason: input.reason,
        idempotency_key: input.idempotencyKey,
      }),
    },
  );
  return { balance: data.balance, granted: Boolean(data.granted) };
}

/**
 * Marketplace contract dispute decision (existing endpoint, staff
 * only): "resume" reactivates the contract, "cancel" cancels it.
 * Held revenue-share coins are then released separately via
 * adminReleaseDisputeHolds with the matching outcome.
 */
export async function adminResolveContractDispute(
  contractId: string,
  action: "resume" | "cancel",
): Promise<void> {
  await authFetch(
    `/api/v1/marketplace/contracts/${encodeURIComponent(contractId)}/resolve`,
    { method: "POST", body: JSON.stringify({ action }) },
  );
}

// ---------------------------------------------------------------------------
// Anti-plagiarism (reconciled 2026-12-15 against plagiarism.go):
// staff case queue + original-author claims. Money/access effects
// (takedown, earnings redirect) are decided and executed
// server-side — the client only sends the staff decision and its
// reason. Confirming ALWAYS redirects the plagiarist's writer
// share to the original author/claimant; takedown is the explicit
// opt-in (takedown_novel). Terminal cases never reopen.
// ---------------------------------------------------------------------------

export type {
  PlagiarismCase,
  PlagiarismChapterPair,
  PlagiarismClaim,
  PlagiarismDecision,
  PlagiarismEvidence,
  PlagiarismDailyPoint,
  PlagiarismExcerpt,
  PlagiarismNovelRef,
  PlagiarismRedirect,
  PlagiarismStats,
} from "./plagiarism";

export type PlagiarismCaseStatusFilter =
  | "open"
  | "reviewing"
  | "confirmed"
  | "rejected"
  | "all";

/**
 * GET /admin/plagiarism/cases?status= — no status on the backend
 * means the open+reviewing queue only, so the default here is
 * "all" (the admin queue filters client-side and counts every
 * status). Evidence is detail-only; list rows omit it.
 */
export async function adminListPlagiarismCases(
  status: PlagiarismCaseStatusFilter = "all",
): Promise<PlagiarismCase[]> {
  const data = await authFetch<unknown>(
    `/api/v1/admin/plagiarism/cases?status=${encodeURIComponent(status)}`,
  );
  return toPlagiarismCaseList(data).cases;
}

/**
 * Monitoring summary: GET /admin/plagiarism/stats?days=30 ->
 * {by_status, daily_trend: [{date, opened, ...}],
 * last_detection_at, last_scan, redirect, monitor, ...}.
 * Callers gap-fill from the case list (mergePlagiarismStats).
 */
export async function adminPlagiarismStats(
  days = 30,
): Promise<PlagiarismStats> {
  const data = await authFetch<unknown>(
    `/api/v1/admin/plagiarism/stats?days=${encodeURIComponent(String(days))}`,
  );
  return toPlagiarismStats(data);
}

/**
 * Sidebar/rail badge: still-open cases. Prefers the stats
 * endpoint (by_status.open), falls back to counting open rows in
 * the full case list — never an invented number.
 */
export async function adminPlagiarismOpenCount(): Promise<number> {
  try {
    const stats = await adminPlagiarismStats();
    if (stats.open !== null) return stats.open;
  } catch {
    // Stats unavailable — count the list below.
  }
  const data = await authFetch<unknown>(
    "/api/v1/admin/plagiarism/cases?status=open",
  );
  return plagiarismOpenCount(toPlagiarismCaseList(data));
}

/** GET /admin/plagiarism/cases/{id} -> {case} with evidence. */
export async function adminGetPlagiarismCase(
  id: string,
): Promise<PlagiarismCase> {
  const data = await authFetch<unknown>(
    `/api/v1/admin/plagiarism/cases/${encodeURIComponent(id)}`,
  );
  return toPlagiarismCase(data);
}

/**
 * POST /admin/plagiarism/cases/{id}/decide {decision, reason,
 * takedown_novel?, original_author_id?} -> {case, redirect?}.
 * Reason is mandatory for confirmed/rejected (backend 400
 * moderation_reason_required otherwise); reviewing may omit it.
 * takedown_novel is sent only on confirm, and only when armed —
 * the strict decoder rejects unknown fields, so no
 * redirect_earnings flag exists to send.
 */
export async function adminDecidePlagiarismCase(
  id: string,
  input: {
    decision: PlagiarismDecision;
    reason: string;
    takedown?: boolean;
    originalAuthorId?: string;
  },
): Promise<{ item: PlagiarismCase; redirect: PlagiarismRedirect | null }> {
  const data = await authFetch<unknown>(
    `/api/v1/admin/plagiarism/cases/${encodeURIComponent(id)}/decide`,
    {
      method: "POST",
      body: JSON.stringify({
        decision: input.decision,
        reason: input.reason.trim(),
        ...(input.decision === "confirmed" && input.takedown
          ? { takedown_novel: true }
          : {}),
        ...(input.decision === "confirmed" && input.originalAuthorId
          ? { original_author_id: input.originalAuthorId }
          : {}),
      }),
    },
  );
  return toPlagiarismDecisionResult(data);
}

/**
 * POST /admin/plagiarism/cases/{id}/takedown {reason} -> {case}.
 * Precautionary or post-confirmation takedown without deciding
 * the case; a rejected case cannot take down (409 invalid_state).
 */
export async function adminTakedownPlagiarismCase(
  id: string,
  reason: string,
): Promise<PlagiarismCase> {
  const data = await authFetch<unknown>(
    `/api/v1/admin/plagiarism/cases/${encodeURIComponent(id)}/takedown`,
    { method: "POST", body: JSON.stringify({ reason: reason.trim() }) },
  );
  return toPlagiarismCase(data);
}

/**
 * POST /admin/plagiarism/cases/{id}/redirect-earnings {} ->
 * {case, redirect}. Manual sweep of a confirmed case's redirect
 * debt / future earnings; the scheduled monitor sweeps too.
 */
export async function adminRedirectPlagiarismEarnings(
  id: string,
): Promise<{ item: PlagiarismCase; redirect: PlagiarismRedirect | null }> {
  const data = await authFetch<unknown>(
    `/api/v1/admin/plagiarism/cases/${encodeURIComponent(id)}/redirect-earnings`,
    { method: "POST", body: JSON.stringify({}) },
  );
  return toPlagiarismDecisionResult(data);
}

/**
 * POST /admin/plagiarism/scan {} -> {ok, cases_created,
 * flags_created, redirects_swept, skipped_locked}. Same pass as
 * the scheduled monitor; skipped_locked when a scan is running.
 */
export async function adminScanPlagiarism(): Promise<{
  casesCreated: number;
  flagsCreated: number;
  redirectsSwept: number;
  skippedLocked: boolean;
}> {
  const data = await authFetch<{
    cases_created?: number;
    flags_created?: number;
    redirects_swept?: number;
    skipped_locked?: boolean;
  }>(
    "/api/v1/admin/plagiarism/scan",
    { method: "POST", body: JSON.stringify({}) },
    // Same long-scan discipline as the anti-abuse scan: the 10s
    // mutation deadline aborted healthy scans mid-flight.
    LONG_OPERATION_TIMEOUT_MS,
  );
  return {
    casesCreated: data.cases_created ?? 0,
    flagsCreated: data.flags_created ?? 0,
    redirectsSwept: data.redirects_swept ?? 0,
    skippedLocked: Boolean(data.skipped_locked),
  };
}

/**
 * Original-author claim: POST /novels/{slug}/plagiarism-claims
 * {original_work_title, original_work_url, original_novel_slug,
 * description, evidence_excerpt} -> 201 {case, note}. Backend
 * rules: description 20..5000 chars, and at least one of
 * original_work_url (https only), original_novel_slug, or
 * evidence_excerpt must be present.
 */
export async function submitPlagiarismClaim(input: {
  slug: string;
  originalTitle: string;
  evidenceUrl: string;
  originalNovelSlug?: string;
  evidenceExcerpt?: string;
  description: string;
}): Promise<{ claim: PlagiarismClaim; note: string }> {
  const data = await authFetch<{ note?: string }>(
    `/api/v1/novels/${encodeURIComponent(input.slug)}/plagiarism-claims`,
    {
      method: "POST",
      body: JSON.stringify({
        original_work_title: input.originalTitle.trim(),
        original_work_url: input.evidenceUrl.trim(),
        original_novel_slug: (input.originalNovelSlug ?? "").trim(),
        description: input.description.trim(),
        evidence_excerpt: (input.evidenceExcerpt ?? "").trim(),
      }),
    },
  );
  return { claim: toPlagiarismClaim(data), note: data.note ?? "" };
}

/** GET /me/plagiarism-claims -> {cases: [...]} (own claims only). */
export async function fetchMyPlagiarismClaims(): Promise<PlagiarismClaim[]> {
  const data = await authFetch<unknown>("/api/v1/me/plagiarism-claims");
  return toPlagiarismClaimList(data);
}

/**
 * Warning step in the monitoring decision ladder (Abaikan ->
 * Peringatan -> Tahan Reward -> Throttle -> Suspensi -> Banned):
 * POST /admin/abuse/flags/{id}/action {action: "warn", reason}.
 * The flag stays "reviewed" (a warning alone never holds
 * rewards) and the user gets an abuse_warning notification.
 * There is no auto-ban anywhere in this flow: every action is a
 * deliberate staff decision with a recorded reason.
 */
export async function adminWarnAbuseFlag(
  id: string,
  reason: string,
): Promise<void> {
  await authFetch(`/api/v1/admin/abuse/flags/${encodeURIComponent(id)}/action`, {
    method: "POST",
    body: JSON.stringify({ action: "warn", reason: reason.trim() }),
  });
}
