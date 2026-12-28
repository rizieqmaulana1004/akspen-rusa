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
//   GET  /api/v1/admin/plagiarism/cases?status=       (staff)
//   GET  /api/v1/admin/plagiarism/cases/{id}          (staff)
//   POST /api/v1/admin/plagiarism/cases/{id}/decide {decision:
//        confirmed|rejected|reviewing, reason, takedown_novel?,
//        original_author_id?}                         (staff)
//   POST /api/v1/admin/plagiarism/cases/{id}/takedown {reason}
//   POST /api/v1/admin/plagiarism/scan                (staff)
//   GET  /api/v1/admin/plagiarism/stats?days=30       (staff)
//   POST /api/v1/novels/{slug}/plagiarism-claims
//        {original_work_title, original_work_url,
//         original_novel_slug, description, evidence_excerpt}
//   GET  /api/v1/me/plagiarism-claims -> {cases}

import {
  API_URL,
  ApiError,
  authFetch,
  fetchSessionResponse,
  resolveCoverUrl,
  toProfileStats,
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
  type PlagiarismStats,
} from "./plagiarism";
import { toDeviceDetail, type DeviceDetail } from "./abuseFlagExplain.ts";
import { LONG_OPERATION_TIMEOUT_MS } from "./apiRetry";
import {
  toAchievementSummary,
  type AchievementSummary,
} from "./achievements.ts";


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
// Public profile (GET /users/{id}/profile — auth required today)
// ---------------------------------------------------------------------------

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

/** Badge Jalur Badge materi; hanya bila API profil membawanya. */
export interface ProfileBadge {
  slug: string;
  name: string;
  description: string;
  earnedAt: string | null;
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
  /** Pengikut penulis (follower_count); null bila backend
   *  tidak mengirimnya (stats.followers jadi cadangan). */
  followerCount: number | null;
  role: string;
  roles: string[];
  capabilities: { capability: string; bio: string }[];
  novels: PublicNovel[];
  joinedAt: string | null;
  achievements?: AchievementSummary | null;
  /** Kosong bila API profil tidak membawa field badges. */
  akspenBadges: ProfileBadge[];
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
  stats?: ProfileStats & { follower_count?: number | null };
  is_following?: boolean;
  following_by_me?: boolean;
  follower_count?: number | null;
  role: string;
  roles?: string[];
  capabilities?: { capability: string; bio: string }[];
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
  badges?: unknown;
  akspen_badges?: unknown;
}

/**
 * Badge jalur materi dari payload profil, apa adanya: field
 * badges/akspen_badges berisi {slug,name,...}. Field tidak ada
 * = daftar kosong, tidak dikarang dari pencapaian lama.
 */
function toProfileBadges(raw: unknown): ProfileBadge[] {
  if (!Array.isArray(raw)) return [];
  const out: ProfileBadge[] = [];
  for (const entry of raw) {
    if (typeof entry === "string") {
      if (entry.trim())
        out.push({ slug: entry.trim(), name: entry.trim(), description: "", earnedAt: null });
      continue;
    }
    if (!entry || typeof entry !== "object") continue;
    const e = entry as Record<string, unknown>;
    const name = typeof e.name === "string" ? e.name.trim() : "";
    if (!name) continue;
    out.push({
      slug: typeof e.slug === "string" ? e.slug : name,
      name,
      description: typeof e.description === "string" ? e.description : "",
      earnedAt: typeof e.earned_at === "string" ? e.earned_at : null,
    });
  }
  return out;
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
    bannerUrl: p.banner_url && /novelovia/i.test(p.banner_url) ? null : resolveCoverUrl(p.banner_url),
    socialLinks: p.social_links ?? {},
    stats: toProfileStats(p.stats),
    isFollowing: Boolean(p.following_by_me ?? p.is_following),
    followerCount:
      typeof p.follower_count === "number"
        ? p.follower_count
        : typeof p.stats?.follower_count === "number"
          ? p.stats.follower_count
          : typeof p.stats?.followers === "number"
            ? p.stats.followers
            : null,
    role: p.role,
    roles: p.roles ?? [p.role],
    capabilities: p.capabilities ?? [],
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
    akspenBadges: toProfileBadges(p.akspen_badges ?? p.badges),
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
): Promise<{ released: number }> {
  const data = await authFetch<{ released?: number }>(
    `/api/v1/admin/contracts/${encodeURIComponent(contractId)}/dispute-holds/release`,
    { method: "POST", body: JSON.stringify({ outcome }) },
  );
  return { released: data.released ?? 0 };
}

/**
 * Marketplace contract dispute decision (existing endpoint, staff
 * only): "resume" reactivates the contract, "cancel" cancels it.
 * Dispute holds are released separately via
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
// Anti-plagiarism: staff case queue + original-author claims.
// Confirming records the decision and optional takedown
// server-side; the client only sends the staff decision and its
// reason. Terminal cases never reopen.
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
 * last_detection_at, last_scan, monitor, ...}.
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
 * takedown_novel?, original_author_id?} -> {case}.
 * Reason is mandatory for confirmed/rejected (backend 400
 * moderation_reason_required otherwise); reviewing may omit it.
 * takedown_novel is sent only on confirm, and only when armed.
 */
export async function adminDecidePlagiarismCase(
  id: string,
  input: {
    decision: PlagiarismDecision;
    reason: string;
    takedown?: boolean;
    originalAuthorId?: string;
  },
): Promise<{ item: PlagiarismCase }> {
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
 * POST /admin/plagiarism/scan {} -> {ok, cases_created,
 * flags_created, skipped_locked}. Same pass as
 * the scheduled monitor; skipped_locked when a scan is running.
 */
export async function adminScanPlagiarism(): Promise<{
  casesCreated: number;
  flagsCreated: number;
  skippedLocked: boolean;
}> {
  const data = await authFetch<{
    cases_created?: number;
    flags_created?: number;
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
