// frontend/lib/plagiarism.ts — pure, tolerant mappers for the
// anti-plagiarism contract (backend actual, reconciled 2026-12-15
// against backend/internal/app/plagiarism.go):
//   GET  /api/v1/admin/plagiarism/cases?status=open|reviewing|
//        confirmed|rejected|all   -> {cases: [case, ...]}
//        (no status = open+reviewing queue; evidence omitted)
//   GET  /api/v1/admin/plagiarism/cases/{id} -> {case} (evidence in)
//   POST /api/v1/admin/plagiarism/cases/{id}/decide
//        {decision: confirmed|rejected|reviewing, reason,
//         takedown_novel?, original_author_id?}
//        -> {case, redirect?: {earnings_total_coins, moved_coins,
//           redirect_debt_coins}}  (confirm always redirects)
//   POST /api/v1/admin/plagiarism/cases/{id}/takedown {reason}
//   POST /api/v1/admin/plagiarism/cases/{id}/redirect-earnings {}
//   POST /api/v1/admin/plagiarism/scan {}
//   GET  /api/v1/admin/plagiarism/stats?days=30
//   POST /api/v1/novels/{slug}/plagiarism-claims
//        {original_work_title, original_work_url,
//         original_novel_slug, description, evidence_excerpt}
//        -> 201 {case, note}
//   GET  /api/v1/me/plagiarism-claims -> {cases: [case, ...]}
// A case is flat: accused_novel_id/slug/title, accused_author_*,
// source_novel_*, original_author_*, claimant_*, similarity,
// shared_shingles, evidence (auto: overlap_excerpts string[] +
// accused/source chapter numbers; claim: original_work_* +
// description + evidence_excerpt), takedown_applied,
// earnings_total_coins / redirected_coins / redirect_debt_coins.
// Older/nested spellings still degrade to honest empties instead
// of throwing, the same discipline as lib/apiShape.ts. Pure module
// so node --test covers it directly; HTTP lives in
// lib/platformApi.ts.

import {
  asRecord,
  pickNumber,
  pickObject,
  pickRows,
  pickString,
  type ApiRecord,
} from "./apiShape.ts";

export type PlagiarismDecision = "confirmed" | "rejected" | "reviewing";

export interface PlagiarismNovelRef {
  id: string;
  title: string;
  slug: string;
  authorName: string;
  authorId: string;
}

export interface PlagiarismExcerpt {
  accused: string;
  original: string;
}

export interface PlagiarismChapterPair {
  accusedLabel: string;
  originalLabel: string;
  /** 0..1, or null when the API does not say. */
  similarity: number | null;
  sharedShingles: number;
  excerpts: PlagiarismExcerpt[];
}

export interface PlagiarismEvidence {
  description: string;
  url: string;
  pairs: PlagiarismChapterPair[];
  /** Free-text evidence lines (string evidence, notes, summaries). */
  notes: string[];
}

export interface PlagiarismCase {
  id: string;
  /** "auto_publish" | "auto_scan" | "claim" (pass-through). */
  source: string;
  /** "open" | "reviewing" | "confirmed" | "rejected" (pass-through). */
  status: string;
  accused: PlagiarismNovelRef;
  original: PlagiarismNovelRef | null;
  /** 0..1, or null when the API does not say. */
  similarity: number | null;
  sharedShingles: number;
  evidence: PlagiarismEvidence;
  claimantId: string;
  claimantName: string;
  claimantEmail: string;
  /** Verified/presumptive redirect recipient (original_author_*). */
  originalAuthorId: string;
  originalAuthorName: string;
  createdAt: string;
  updatedAt: string;
  decidedAt: string;
  decisionReason: string;
  /** takedown_applied. */
  takedown: boolean | null;
  /** True once any coins were redirected (redirected_coins > 0). */
  redirectEarnings: boolean | null;
  earningsTotalCoins: number;
  redirectedCoins: number;
  redirectDebtCoins: number;
}

/** Redirect sweep outcome from decide / redirect-earnings. */
export interface PlagiarismRedirect {
  earningsTotalCoins: number;
  movedCoins: number;
  redirectDebtCoins: number;
}

export interface PlagiarismClaim {
  id: string;
  status: string;
  novel: PlagiarismNovelRef;
  originalTitle: string;
  evidenceUrl: string;
  originalNovelSlug: string;
  /** Resolved source novel ID for /novel/<id> links ("" if none). */
  originalNovelId: string;
  evidenceExcerpt: string;
  description: string;
  createdAt: string;
  decisionReason: string;
}

/**
 * Similarity as a 0..1 fraction. The contract says 0..1; a value
 * above 1 is read as a percent (87 -> 0.87) rather than clamped to
 * a misleading 100%. Absent/non-numeric stays null ("not stated"),
 * never a fabricated 0%.
 */
export function normalizeSimilarity(value: unknown): number | null {
  const raw =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : NaN;
  if (!Number.isFinite(raw) || raw < 0) return null;
  const fraction = raw > 1 ? raw / 100 : raw;
  return Math.min(1, fraction);
}

function similarityOf(row: ApiRecord): number | null {
  for (const key of ["similarity", "similarity_score", "score"]) {
    if (row[key] !== undefined) return normalizeSimilarity(row[key]);
  }
  return null;
}

function novelRef(
  row: ApiRecord,
  nestedKeys: string[],
  flatPrefix: string,
): PlagiarismNovelRef {
  const nested = pickObject(row, ...nestedKeys);
  const hasNested = nested !== row;
  const author = asRecord(nested.author);
  const ref: PlagiarismNovelRef = {
    id: hasNested
      ? pickString(nested, "id", "novel_id")
      : pickString(row, `${flatPrefix}_id`, `${flatPrefix}_novel_id`),
    title: hasNested
      ? pickString(nested, "title", "name")
      : pickString(row, `${flatPrefix}_title`, `${flatPrefix}_novel_title`),
    slug: hasNested
      ? pickString(nested, "slug")
      : pickString(row, `${flatPrefix}_slug`, `${flatPrefix}_novel_slug`),
    authorName:
      (hasNested
        ? pickString(nested, "author_name", "author_display_name") ||
          pickString(author, "display_name", "name")
        : "") ||
      pickString(
        row,
        `${flatPrefix}_author_name`,
        `${flatPrefix}_author_display_name`,
        `${flatPrefix}_novel_author_name`,
      ),
    authorId:
      (hasNested
        ? pickString(nested, "author_id") || pickString(author, "id")
        : "") || pickString(row, `${flatPrefix}_author_id`),
  };
  return ref;
}

function isEmptyRef(ref: PlagiarismNovelRef): boolean {
  return !ref.id && !ref.title && !ref.slug && !ref.authorName;
}

function chapterLabel(row: ApiRecord, side: "accused" | "original"): string {
  const nested = pickObject(
    row,
    `${side}_chapter`,
    side === "accused" ? "chapter_a" : "chapter_b",
    side === "accused" ? "source_chapter" : "matched_chapter",
  );
  if (nested !== row) {
    const number = pickNumber(nested, "number", "chapter_number");
    const title = pickString(nested, "title", "name");
    const label = pickString(nested, "label", "chapter_label");
    const head = [label, number > 0 ? String(number) : ""]
      .filter(Boolean)
      .join(" ");
    return [head, title].filter(Boolean).join(head && title ? " — " : "");
  }
  const number = pickNumber(
    row,
    `${side}_chapter_number`,
    side === "accused" ? "chapter_a_number" : "chapter_b_number",
    // Backend actual: the original side is source_chapter_number
    // on the case, accused_chapter / source_chapter (bare numbers)
    // inside auto-detection evidence.
    side === "accused" ? "accused_chapter" : "source_chapter_number",
    side === "original" ? "source_chapter" : "accused_chapter_number",
  );
  const title = pickString(
    row,
    `${side}_chapter_title`,
    side === "original" ? "source_chapter_title" : "accused_chapter_title",
  );
  const head = number > 0 ? String(number) : "";
  return [head, title].filter(Boolean).join(head && title ? " — " : "");
}

function excerptsOf(row: ApiRecord): PlagiarismExcerpt[] {
  const rows = pickRows(row, "excerpts", "snippets", "quotes", "samples");
  const excerpts = rows
    .map((excerpt) => ({
      accused: pickString(
        excerpt,
        "accused",
        "accused_text",
        "accused_excerpt",
        "text_a",
        "source_text",
        "text",
      ),
      original: pickString(
        excerpt,
        "original",
        "original_text",
        "original_excerpt",
        "text_b",
        "matched_text",
      ),
    }))
    .filter((excerpt) => excerpt.accused || excerpt.original);
  if (excerpts.length > 0) return excerpts;
  // Single inline excerpt pair on the chapter-pair row itself.
  const accused = pickString(row, "accused_excerpt", "accused_text", "text_a");
  const original = pickString(
    row,
    "original_excerpt",
    "original_text",
    "text_b",
  );
  return accused || original ? [{ accused, original }] : [];
}

function chapterPair(row: ApiRecord): PlagiarismChapterPair {
  return {
    accusedLabel: chapterLabel(row, "accused"),
    originalLabel: chapterLabel(row, "original"),
    similarity: similarityOf(row),
    sharedShingles: pickNumber(row, "shared_shingles", "shingles"),
    excerpts: excerptsOf(row),
  };
}

function evidenceOf(row: ApiRecord): PlagiarismEvidence {
  const raw = row.evidence;
  const base: PlagiarismEvidence = {
    description: pickString(row, "description", "claim_description"),
    url: pickString(row, "evidence_url", "evidence_link"),
    pairs: [],
    notes: [],
  };
  if (typeof raw === "string" && raw.trim()) {
    base.notes.push(raw.trim());
  } else if (Array.isArray(raw)) {
    // Bare array: chapter pairs, or plain note strings.
    for (const item of raw) {
      if (typeof item === "string" && item.trim()) {
        base.notes.push(item.trim());
      } else if (item && typeof item === "object") {
        base.pairs.push(chapterPair(asRecord(item)));
      }
    }
  } else if (raw && typeof raw === "object") {
    const evidence = asRecord(raw);
    base.description =
      base.description ||
      pickString(evidence, "description", "summary", "note", "text");
    base.url =
      base.url ||
      pickString(
        evidence,
        "url",
        "evidence_url",
        "link",
        // Claim evidence (backend actual).
        "original_work_url",
      );
    base.pairs = pickRows(
      evidence,
      "chapter_pairs",
      "pairs",
      "matches",
      "chapters",
    ).map(chapterPair);
    const note = pickString(evidence, "notes", "detail", "details");
    if (note && note !== base.description) base.notes.push(note);
    // Claim evidence excerpt: the claimant's quoted original text.
    const excerpt = pickString(evidence, "evidence_excerpt");
    if (excerpt && excerpt !== base.description) base.notes.push(excerpt);
    if (base.pairs.length === 0) {
      // Auto-detection evidence (backend actual): overlap_excerpts
      // is a string[] of verbatim runs from the accused chapter;
      // there is no separate original-side text. Chapter numbers
      // sit on the evidence (accused_chapter / source_chapter) and
      // on the case row (accused/source_chapter_number).
      const overlaps = Array.isArray(evidence.overlap_excerpts)
        ? evidence.overlap_excerpts.filter(
            (item): item is string =>
              typeof item === "string" && item.trim() !== "",
          )
        : [];
      const excerpts =
        overlaps.length > 0
          ? overlaps.map((text) => ({ accused: text, original: "" }))
          : excerptsOf(evidence);
      if (excerpts.length > 0) {
        base.pairs = [
          {
            accusedLabel:
              chapterLabel(evidence, "accused") ||
              chapterLabel(row, "accused"),
            originalLabel:
              chapterLabel(evidence, "original") ||
              chapterLabel(row, "original"),
            similarity: similarityOf(evidence) ?? similarityOf(row),
            sharedShingles:
              pickNumber(evidence, "shared_shingles") ||
              pickNumber(row, "shared_shingles"),
            excerpts,
          },
        ];
      }
    }
  }
  if (base.pairs.length === 0) {
    // Chapter pairs may also sit at the top level of the case.
    base.pairs = pickRows(row, "chapter_pairs", "pairs", "matches").map(
      chapterPair,
    );
  }
  return base;
}

function nullableBool(row: ApiRecord, ...keys: string[]): boolean | null {
  for (const key of keys) {
    if (typeof row[key] === "boolean") return row[key] as boolean;
  }
  return null;
}

export function toPlagiarismCase(value: unknown): PlagiarismCase {
  const row = pickObject(value, "case", "plagiarism_case", "item");
  const accused = novelRef(
    row,
    ["accused_novel", "accused", "novel"],
    "accused",
  );
  if (isEmptyRef(accused)) {
    // Flat claim-style rows name the novel without a prefix.
    accused.id = pickString(row, "novel_id");
    accused.title = pickString(row, "novel_title", "title");
    accused.slug = pickString(row, "novel_slug", "slug");
    accused.authorName = pickString(row, "author_name");
  }
  // Backend actual: the original work is source_novel_* with the
  // recipient in original_author_*; claim evidence carries the
  // off-platform original's title/slug instead.
  const evidenceRecord = asRecord(row.evidence);
  let original = novelRef(row, ["original_novel", "original", "matched_novel"], "source");
  if (isEmptyRef(original)) {
    original = novelRef(row, ["source_novel"], "original");
  }
  if (!original.title) {
    original.title =
      pickString(row, "original_title", "matched_title") ||
      pickString(evidenceRecord, "original_work_title");
  }
  if (!original.slug) {
    original.slug = pickString(evidenceRecord, "original_novel_slug");
  }
  if (!original.authorName) {
    original.authorName = pickString(row, "original_author_name");
  }
  if (!original.authorId) {
    original.authorId = pickString(row, "original_author_id");
  }
  const claimant = asRecord(row.claimant);
  const redirectedCoins = pickNumber(row, "redirected_coins");
  return {
    id: pickString(row, "id", "case_id"),
    source: pickString(row, "source", "kind", "origin", "type").toLowerCase(),
    status: pickString(row, "status", "state").toLowerCase() || "open",
    accused,
    original: isEmptyRef(original) ? null : original,
    similarity: similarityOf(row),
    sharedShingles: pickNumber(row, "shared_shingles", "shingle_count"),
    evidence: evidenceOf(row),
    claimantId:
      pickString(row, "claimant_id") || pickString(claimant, "id"),
    claimantName:
      pickString(row, "claimant_name", "claimant_display_name") ||
      pickString(claimant, "display_name", "name"),
    claimantEmail:
      pickString(row, "claimant_email") || pickString(claimant, "email"),
    originalAuthorId: pickString(row, "original_author_id"),
    originalAuthorName: pickString(row, "original_author_name"),
    createdAt: pickString(row, "created_at"),
    updatedAt: pickString(row, "updated_at"),
    decidedAt: pickString(row, "decided_at", "reviewed_at", "resolved_at"),
    decisionReason: pickString(
      row,
      "decision_reason",
      "reason",
      "review_reason",
    ),
    takedown: nullableBool(
      row,
      "takedown_applied",
      "takedown",
      "taken_down",
      "novel_taken_down",
    ),
    redirectEarnings:
      nullableBool(row, "redirect_earnings", "earnings_redirected") ??
      (redirectedCoins > 0
        ? true
        : pickString(row, "status").toLowerCase() === "confirmed"
          ? false
          : null),
    earningsTotalCoins: pickNumber(row, "earnings_total_coins"),
    redirectedCoins,
    redirectDebtCoins: pickNumber(row, "redirect_debt_coins"),
  };
}

/** {case, redirect?} from decide / takedown / redirect-earnings. */
export function toPlagiarismDecisionResult(value: unknown): {
  item: PlagiarismCase;
  redirect: PlagiarismRedirect | null;
} {
  const record = asRecord(value);
  const raw = record.redirect;
  return {
    item: toPlagiarismCase(value),
    redirect:
      raw && typeof raw === "object"
        ? {
            earningsTotalCoins: pickNumber(
              asRecord(raw),
              "earnings_total_coins",
            ),
            movedCoins: pickNumber(asRecord(raw), "moved_coins"),
            redirectDebtCoins: pickNumber(
              asRecord(raw),
              "redirect_debt_coins",
            ),
          }
        : null,
  };
}

export interface PlagiarismCaseList {
  cases: PlagiarismCase[];
  /** Server-stated open count when present, else null (count locally). */
  openCount: number | null;
}

export function toPlagiarismCaseList(value: unknown): PlagiarismCaseList {
  const record = asRecord(value);
  const openRaw = record.open_count ?? record.open_cases;
  return {
    cases: pickRows(value, "cases", "items", "plagiarism_cases").map(
      toPlagiarismCase,
    ),
    openCount:
      typeof openRaw === "number" && Number.isFinite(openRaw)
        ? openRaw
        : null,
  };
}

/** Open-case badge count: trust the server count, else count rows. */
export function plagiarismOpenCount(list: PlagiarismCaseList): number {
  if (list.openCount !== null) return list.openCount;
  return list.cases.filter((item) => item.status === "open").length;
}

export function toPlagiarismClaim(value: unknown): PlagiarismClaim {
  // Backend actual: a claim IS a case ({case} on create, rows of
  // {cases} on GET /me/plagiarism-claims); the claimant's fields
  // live inside evidence.
  const row = pickObject(value, "case", "claim", "item");
  const evidence = asRecord(row.evidence);
  const asCase = toPlagiarismCase(row);
  return {
    id: asCase.id,
    status: asCase.status,
    novel: asCase.accused,
    originalTitle:
      pickString(row, "original_title", "original_work_title") ||
      pickString(evidence, "original_work_title") ||
      (asCase.original?.title ?? ""),
    evidenceUrl:
      pickString(row, "evidence_url", "original_work_url") ||
      pickString(evidence, "original_work_url") ||
      asCase.evidence.url,
    originalNovelSlug:
      pickString(row, "original_novel_slug") ||
      pickString(evidence, "original_novel_slug"),
    originalNovelId: asCase.original?.id ?? "",
    evidenceExcerpt:
      pickString(row, "evidence_excerpt") ||
      pickString(evidence, "evidence_excerpt"),
    description:
      pickString(row, "description") || asCase.evidence.description,
    createdAt: asCase.createdAt,
    decisionReason: asCase.decisionReason,
  };
}

export function toPlagiarismClaimList(value: unknown): PlagiarismClaim[] {
  return pickRows(value, "cases", "claims", "items", "plagiarism_claims").map(
    toPlagiarismClaim,
  );
}


// --- Monitoring summary -----------------------------------------------------
// GET /api/v1/admin/plagiarism/stats?days=30 (backend actual):
//   {period_days, by_status: {open, reviewing, confirmed,
//     rejected}, by_status_period, by_source: {auto_publish,
//     auto_scan, claim}, daily_trend: [{date, opened, confirmed,
//     rejected}], top_flagged_novels: [...], last_detection_at,
//     last_claim_at, last_scan: {source, cases_created,
//     flags_created, redirects_swept, started_at, finished_at} |
//     null, avg_similarity, redirect: {earnings_total_coins,
//     redirected_coins, debt_coins}, monitor: {enabled,
//     interval_seconds, ...}, thresholds: {...}}
// There is no total / new_today / last-detection object: total is
// the by_status sum, newToday is the last daily_trend opened
// count (the series ends today), and the last detection's title
// is gap-filled from the case list. Every field stays optional in
// the mapper so monitoring never blanks out.

export interface PlagiarismDailyPoint {
  date: string;
  count: number;
}

export interface PlagiarismStats {
  open: number | null;
  reviewing: number | null;
  confirmed: number | null;
  rejected: number | null;
  total: number | null;
  newToday: number | null;
  daily: PlagiarismDailyPoint[];
  lastDetectionAt: string;
  lastDetectionTitle: string;
  lastDetectionSlug: string;
  lastDetectionNovelId: string;
  lastDetectionSimilarity: number | null;
  periodDays: number | null;
  lastScanAt: string;
  lastScanSource: string;
  redirectedCoins: number | null;
  redirectDebtCoins: number | null;
  monitorEnabled: boolean | null;
  monitorIntervalSeconds: number | null;
}

function nullableCount(row: ApiRecord, ...keys: string[]): number | null {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() !== "") {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

export function toPlagiarismStats(value: unknown): PlagiarismStats {
  const record = asRecord(value);
  const nested = pickObject(value, "stats", "summary", "totals");
  // Nested bag wins, top level fills (e.g. counts under `totals`
  // with the daily series beside it).
  const row: ApiRecord = nested === record ? record : { ...record, ...nested };
  const byStatus = asRecord(row.by_status ?? row.status_counts);
  const count = (status: string, ...keys: string[]) =>
    nullableCount(row, ...keys) ?? nullableCount(byStatus, status);
  const last = asRecord(row.last_detection ?? row.latest_detection);
  const lastNovel = asRecord(last.accused_novel ?? last.novel);
  const daily = pickRows(
    row,
    "daily_trend",
    "daily",
    "series",
    "trend",
    "daily_counts",
  )
    .map((point) => ({
      date: pickString(point, "date", "day"),
      // Backend actual: opened (by created_at); verdicts are
      // separate confirmed/rejected fields on the same point.
      count: pickNumber(point, "opened", "count", "total", "created", "cases"),
    }))
    .filter((point) => point.date !== "");
  const open = count("open", "open", "open_count", "open_cases");
  const reviewing = count("reviewing", "reviewing", "reviewing_count");
  const confirmed = count("confirmed", "confirmed", "confirmed_count");
  const rejected = count("rejected", "rejected", "rejected_count");
  const statusSum = [open, reviewing, confirmed, rejected];
  const lastScan = asRecord(row.last_scan);
  const redirect = asRecord(row.redirect);
  const monitor = asRecord(row.monitor);
  return {
    open,
    reviewing,
    confirmed,
    rejected,
    total:
      nullableCount(row, "total", "total_cases", "cases_total") ??
      (statusSum.every((value) => value !== null)
        ? statusSum.reduce((sum, value) => sum + (value ?? 0), 0)
        : null),
    newToday:
      nullableCount(row, "new_today", "today", "created_today") ??
      (daily.length > 0 ? daily[daily.length - 1].count : null),
    daily,
    lastDetectionAt:
      pickString(row, "last_detection_at", "latest_detection_at") ||
      pickString(last, "created_at", "detected_at", "at"),
    lastDetectionTitle:
      pickString(last, "accused_title", "title") ||
      pickString(lastNovel, "title"),
    lastDetectionSlug:
      pickString(last, "accused_slug", "slug") ||
      pickString(lastNovel, "slug"),
    lastDetectionNovelId:
      pickString(last, "accused_novel_id", "novel_id") ||
      pickString(lastNovel, "id"),
    lastDetectionSimilarity: similarityOf(last),
    periodDays: nullableCount(row, "period_days", "days"),
    lastScanAt: pickString(lastScan, "finished_at", "started_at"),
    lastScanSource: pickString(lastScan, "source"),
    redirectedCoins: nullableCount(redirect, "redirected_coins"),
    redirectDebtCoins: nullableCount(redirect, "debt_coins"),
    monitorEnabled:
      typeof monitor.enabled === "boolean" ? monitor.enabled : null,
    monitorIntervalSeconds: nullableCount(monitor, "interval_seconds"),
  };
}

/**
 * The same monitoring summary derived from the loaded case list —
 * fallback when /stats is unavailable, and gap-filler for fields
 * the stats payload omits. Daily trend covers the last 14 days
 * (by created_at date, UTC) ending at the newest case.
 */
export function derivePlagiarismStats(
  cases: PlagiarismCase[],
): PlagiarismStats {
  const count = (status: string) =>
    cases.filter((item) => item.status === status).length;
  const detections = cases
    .filter(
      (item) =>
        (item.source.startsWith("auto") || item.source === "detection") &&
        item.createdAt,
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const last = detections[0];

  const byDay = new Map<string, number>();
  for (const item of cases) {
    const day = item.createdAt.slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      byDay.set(day, (byDay.get(day) ?? 0) + 1);
    }
  }
  const days = [...byDay.keys()].sort();
  const daily: PlagiarismDailyPoint[] = [];
  if (days.length > 0) {
    const end = new Date(`${days[days.length - 1]}T00:00:00Z`);
    for (let offset = 13; offset >= 0; offset -= 1) {
      const date = new Date(end.getTime() - offset * 86_400_000)
        .toISOString()
        .slice(0, 10);
      daily.push({ date, count: byDay.get(date) ?? 0 });
    }
  }

  return {
    open: count("open"),
    reviewing: count("reviewing"),
    confirmed: count("confirmed"),
    rejected: count("rejected"),
    total: cases.length,
    newToday: null,
    daily,
    lastDetectionAt: last?.createdAt ?? "",
    lastDetectionTitle: last?.accused.title ?? "",
    lastDetectionSlug: last?.accused.slug ?? "",
    lastDetectionNovelId: last?.accused.id ?? "",
    lastDetectionSimilarity: last?.similarity ?? null,
    periodDays: null,
    lastScanAt: "",
    lastScanSource: "",
    redirectedCoins: null,
    redirectDebtCoins: null,
    monitorEnabled: null,
    monitorIntervalSeconds: null,
  };
}

/** Stats endpoint values win; derived values fill the gaps. */
export function mergePlagiarismStats(
  stats: PlagiarismStats | null,
  derived: PlagiarismStats,
): PlagiarismStats {
  if (!stats) return derived;
  return {
    open: stats.open ?? derived.open,
    reviewing: stats.reviewing ?? derived.reviewing,
    confirmed: stats.confirmed ?? derived.confirmed,
    rejected: stats.rejected ?? derived.rejected,
    total: stats.total ?? derived.total,
    newToday: stats.newToday,
    daily: stats.daily.length > 0 ? stats.daily : derived.daily,
    lastDetectionAt: stats.lastDetectionAt || derived.lastDetectionAt,
    lastDetectionTitle: stats.lastDetectionTitle || derived.lastDetectionTitle,
    lastDetectionSlug: stats.lastDetectionSlug || derived.lastDetectionSlug,
    lastDetectionNovelId:
      stats.lastDetectionNovelId || derived.lastDetectionNovelId,
    lastDetectionSimilarity:
      stats.lastDetectionSimilarity ?? derived.lastDetectionSimilarity,
    periodDays: stats.periodDays ?? derived.periodDays,
    lastScanAt: stats.lastScanAt || derived.lastScanAt,
    lastScanSource: stats.lastScanSource || derived.lastScanSource,
    redirectedCoins: stats.redirectedCoins ?? derived.redirectedCoins,
    redirectDebtCoins: stats.redirectDebtCoins ?? derived.redirectDebtCoins,
    monitorEnabled: stats.monitorEnabled ?? derived.monitorEnabled,
    monitorIntervalSeconds:
      stats.monitorIntervalSeconds ?? derived.monitorIntervalSeconds,
  };
}
