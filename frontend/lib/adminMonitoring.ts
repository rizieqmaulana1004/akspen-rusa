// frontend/lib/adminMonitoring.ts — unified admin monitoring
// aggregation (Maulana, 2026-12-15): every anti-abuse signal (bot /
// scraper, coin farming, like-rating manipulation, referral,
// reading, multi-account) plus plagiarism in one summary — per
// category, daily trend, and one action queue.
//
// There is no combined stats endpoint, so this aggregates in the
// frontend from what exists: GET /admin/abuse/queue (all flags),
// GET /admin/abuse/stats (daily trend), GET
// /admin/plagiarism/stats, and the plagiarism case list. Pure
// module so node --test covers the classification and merging;
// fetching lives in components/AdminMonitoringSection.

import type {
  PlagiarismCase,
  PlagiarismStats,
} from "./plagiarism.ts";
import { explainAbuseFlag, flagDisplayName } from "./abuseFlagExplain.ts";

export type MonitoringCategoryKey =
  | "bot_scraper"
  | "coin_farming"
  | "engagement"
  | "referral"
  | "reading"
  | "multi_account"
  | "plagiarism"
  | "other";

export const MONITORING_CATEGORIES: MonitoringCategoryKey[] = [
  "bot_scraper",
  "coin_farming",
  "engagement",
  "referral",
  "reading",
  "multi_account",
  "plagiarism",
  "other",
];

/** Structural subset of adminConsoleApi's AbuseFlag. */
export interface AbuseFlagLike {
  id: string;
  displayName: string;
  email: string;
  userId: string;
  reason: string;
  riskScore: number;
  status: string;
  createdAt: string;
  evidence?: string;
  relatedAccounts?: { id: string; displayName: string; email: string }[];
  signals?: {
    type: string;
    sharedUsers?: number;
    country?: string;
    vpnSuspected?: boolean;
    adblockSuspected?: boolean;
  }[];
}

/**
 * Classify an abuse flag into a monitoring category from its reason
 * code (free text passes through the same keyword rules), falling
 * back to its signal types. Order matters: "reading_farming" is a
 * reading signal, not coin farming; "referral_farming" is referral.
 */
export function classifyAbuseFlag(flag: AbuseFlagLike): MonitoringCategoryKey {
  // The reason code is the verdict; signals only classify when the
  // reason is unrecognized (a scraper flag sharing an IP is still
  // a scraper case, not multi-account).
  const byReason = classifyText(flag.reason.trim().toLowerCase());
  if (byReason !== "other") return byReason;
  return classifyText(
    (flag.signals ?? [])
      .map((signal) => signal.type.trim().toLowerCase())
      .join(" "),
  );
}

function classifyText(text: string): MonitoringCategoryKey {
  if (/plagiar|copyright|dmca/.test(text)) return "plagiarism";
  if (/referral|invite|invitee|inviter/.test(text)) return "referral";
  if (/reading|read_|heartbeat|chapter_farm|progress|tuba|reciprocal|tukar_baca|mutual_reading/.test(text)) {
    return "reading";
  }
  if (/like|rating|vote|engagement|follow/.test(text)) return "engagement";
  if (/coin|nuyul|farm|check_?in|reward|streak|event_abuse/.test(text)) {
    return "coin_farming";
  }
  if (
    /multi|shared|device|same_ip|shared_ip|account|vpn|proxy/.test(text)
  ) {
    return "multi_account";
  }
  if (/bot|scraper|scraping|crawler|spider|headless|automation/.test(text)) {
    return "bot_scraper";
  }
  return "other";
}

export function isOpenAbuseFlag(flag: AbuseFlagLike): boolean {
  const status = flag.status.trim().toLowerCase();
  return status === "" || status === "open" || status === "pending" || status === "reviewing";
}

export interface MonitoringCategorySummary {
  key: MonitoringCategoryKey;
  /** Still-actionable items (open flags / open+reviewing cases). */
  open: number;
  total: number;
  /** Open items at high severity (risk >= 80 / similarity >= 0.8). */
  high: number;
}

export interface MonitoringTrendPoint {
  date: string;
  abuse: number;
  plagiarism: number;
  total: number;
}

export interface MonitoringQueueItem {
  kind: "abuse" | "plagiarism";
  id: string;
  category: MonitoringCategoryKey;
  title: string;
  meta: string;
  status: string;
  /** Normalized 0..1 severity for cross-kind sorting. */
  severity: number;
  createdAt: string;
  href: string;
  /** Evidence shown before any action choice (decision UI). */
  evidence: string;
  /** Account an action would target ("" when unknown). */
  userId: string;
  /** Content an action would target ("" when unknown). */
  novelSlug: string;
}

export interface AdminMonitoringSummary {
  categories: MonitoringCategorySummary[];
  totalOpen: number;
  totalHigh: number;
  trend: MonitoringTrendPoint[];
  queue: MonitoringQueueItem[];
}

function dayOf(iso: string): string {
  const day = iso.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : "";
}

export interface AbuseTrendPoint {
  date: string;
  total: number;
  byReason: Record<string, number>;
}

export function aggregateAdminMonitoring(input: {
  abuseFlags: AbuseFlagLike[];
  /** GET /admin/abuse/stats trend; null derives trend from flags. */
  abuseTrend?: AbuseTrendPoint[] | null;
  plagiarismCases: PlagiarismCase[];
  plagiarismStats: PlagiarismStats | null;
  queueLimit?: number;
}): AdminMonitoringSummary {
  const { abuseFlags, abuseTrend, plagiarismCases, plagiarismStats } = input;
  const byCategory = new Map<MonitoringCategoryKey, MonitoringCategorySummary>(
    MONITORING_CATEGORIES.map((key) => [
      key,
      { key, open: 0, total: 0, high: 0 },
    ]),
  );

  for (const flag of abuseFlags) {
    const summary = byCategory.get(classifyAbuseFlag(flag))!;
    summary.total += 1;
    if (isOpenAbuseFlag(flag)) {
      summary.open += 1;
      if (flag.riskScore >= 80) summary.high += 1;
    }
  }

  // Plagiarism: stats counts win over the (possibly paginated)
  // case list; the list still supplies severity + queue rows.
  const plag = byCategory.get("plagiarism")!;
  const caseOpen = plagiarismCases.filter(
    (item) => item.status === "open" || item.status === "reviewing",
  );
  plag.open =
    plagiarismStats && (plagiarismStats.open !== null || plagiarismStats.reviewing !== null)
      ? (plagiarismStats.open ?? 0) + (plagiarismStats.reviewing ?? 0)
      : caseOpen.length;
  plag.total =
    plagiarismStats?.total ??
    (plagiarismStats
      ? (plagiarismStats.open ?? 0) +
        (plagiarismStats.reviewing ?? 0) +
        (plagiarismStats.confirmed ?? 0) +
        (plagiarismStats.rejected ?? 0)
      : plagiarismCases.length);
  plag.high = caseOpen.filter(
    (item) => (item.similarity ?? 0) >= 0.8,
  ).length;

  // Daily trend, last 14 days ending at the newest data point.
  // The abuse-stats trend wins over counting the (capped) flag
  // list; its plagiarism-reason flags are subtracted because the
  // plagiarism series already counts those cases — otherwise one
  // detection would chart twice.
  const abuseByDay = new Map<string, number>();
  if (abuseTrend && abuseTrend.length > 0) {
    for (const point of abuseTrend) {
      const day = dayOf(point.date);
      if (!day) continue;
      const plagiarismFlags = point.byReason.plagiarism ?? 0;
      abuseByDay.set(day, Math.max(0, point.total - plagiarismFlags));
    }
  } else {
    for (const flag of abuseFlags) {
      if (classifyAbuseFlag(flag) === "plagiarism") continue;
      const day = dayOf(flag.createdAt);
      if (day) abuseByDay.set(day, (abuseByDay.get(day) ?? 0) + 1);
    }
  }
  const plagByDay = new Map<string, number>();
  if (plagiarismStats && plagiarismStats.daily.length > 0) {
    for (const point of plagiarismStats.daily) {
      const day = dayOf(point.date);
      if (day) plagByDay.set(day, (plagByDay.get(day) ?? 0) + point.count);
    }
  } else {
    for (const item of plagiarismCases) {
      const day = dayOf(item.createdAt);
      if (day) plagByDay.set(day, (plagByDay.get(day) ?? 0) + 1);
    }
  }
  const allDays = [...abuseByDay.keys(), ...plagByDay.keys()].sort();
  const trend: MonitoringTrendPoint[] = [];
  if (allDays.length > 0) {
    const end = new Date(`${allDays[allDays.length - 1]}T00:00:00Z`);
    for (let offset = 13; offset >= 0; offset -= 1) {
      const date = new Date(end.getTime() - offset * 86_400_000)
        .toISOString()
        .slice(0, 10);
      const abuse = abuseByDay.get(date) ?? 0;
      const plagiarism = plagByDay.get(date) ?? 0;
      trend.push({ date, abuse, plagiarism, total: abuse + plagiarism });
    }
  }

  // One action queue: open abuse flags + open/reviewing plagiarism
  // cases, highest severity first, newest first within severity.
  // A plagiarism detection creates BOTH a case and an abuse flag
  // (evidence.case_id). The case is the actionable record, so its
  // flag twin stays out of the queue instead of double-listing
  // one detection with two different action ladders.
  const caseIds = new Set(plagiarismCases.map((item) => item.id));
  const flagCaseId = (flag: AbuseFlagLike): string => {
    try {
      const parsed = JSON.parse(flag.evidence ?? "") as {
        case_id?: unknown;
      };
      return typeof parsed.case_id === "string" ? parsed.case_id : "";
    } catch {
      return "";
    }
  };
  const queue: MonitoringQueueItem[] = [
    ...abuseFlags
      .filter(
        (flag) => isOpenAbuseFlag(flag) && !caseIds.has(flagCaseId(flag)),
      )
      .map((flag) => ({
      kind: "abuse" as const,
      id: flag.id,
      category: classifyAbuseFlag(flag),
      title: flagDisplayName(flag.displayName, flag.email, "id"),
      meta: explainAbuseFlag(flag.reason, flag.evidence ?? "", flag.riskScore, "id").label,
      status: flag.status || "open",
      severity: Math.min(1, Math.max(0, flag.riskScore / 100)),
      createdAt: flag.createdAt,
      href: "/admin/anti-abuse",
      evidence: (() => {
        const ex = explainAbuseFlag(flag.reason, flag.evidence ?? "", flag.riskScore, "id");
        const related = (flag.relatedAccounts ?? [])
          .map((a) => a.displayName || a.email)
          .filter(Boolean);
        return [
          `${ex.label} · Keparahan ${ex.severityLabel} (risiko ${flag.riskScore})`,
          ...ex.lines,
          ...(related.length ? [`Akun terkait: ${related.join(", ")}`] : []),
          ex.recommendation,
        ].join("\n");
      })(),
        userId: flag.userId,
        novelSlug: "",
      })),
    ...caseOpen.map((item) => ({
      kind: "plagiarism" as const,
      id: item.id,
      category: "plagiarism" as const,
      title: item.accused.title || item.id,
      meta: item.original?.title ?? "",
      status: item.status,
      severity: item.similarity ?? 0,
      createdAt: item.createdAt,
      href: "/admin/plagiarism",
      evidence: [
        item.evidence.description,
        ...item.evidence.notes,
        item.sharedShingles > 0 ? `${item.sharedShingles} shingles` : "",
        ...item.evidence.pairs.flatMap((pair) =>
          pair.excerpts.map((excerpt) =>
            [excerpt.accused, excerpt.original].filter(Boolean).join(" ↔ "),
          ),
        ),
        item.evidence.url,
      ]
        .filter(Boolean)
        .join("\n"),
      userId: item.accused.authorId,
      novelSlug: item.accused.slug,
    })),
  ]
    .sort(
      (a, b) =>
        b.severity - a.severity ||
        b.createdAt.localeCompare(a.createdAt),
    )
    .slice(0, input.queueLimit ?? 8);

  const categories = MONITORING_CATEGORIES.map(
    (key) => byCategory.get(key)!,
  );
  return {
    categories,
    totalOpen: categories.reduce((sum, item) => sum + item.open, 0),
    totalHigh: categories.reduce((sum, item) => sum + item.high, 0),
    trend,
    queue,
  };
}
