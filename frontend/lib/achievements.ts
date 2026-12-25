// Achievement titles/badges/profile frames (server-computed).
export interface AchievementBadge {
  code: string;
  category: string;
  icon: string;
  nameId: string;
  nameEn: string;
  titleId: string;
  titleEn: string;
  tier: number;
  maxTier: number;
  metric: number;
  unlocked: boolean;
}

export interface AchievementSummary {
  frameTier: number; // 0 polos, 1 ice, 2 perak, 3 emas, 4 legenda
  badges: AchievementBadge[];
  topTitleId?: string;
  topTitleEn?: string;
  topIcon?: string;
  topTier?: number;
}

export interface AchievementItem extends AchievementBadge {
  metricId: string;
  metricEn: string;
  nextAt: number | null;
  progressPercent: number;
  rewardId: string;
  rewardEn: string;
  rewardCoins: number;
}

export interface CreatorRateLimit {
  role: string;
  tier: number;
  titleId: string;
  titleEn: string;
  maxCoins: number;
  maxRevenuePercent: number;
}

export interface JobRating {
  average: number;
  count: number;
}

export interface MyAchievements {
  rateLimits: CreatorRateLimit[];
  jobRatings: Record<string, JobRating>;
  summary: AchievementSummary;
  items: AchievementItem[];
  adUnlock: {
    enabled: boolean;
    provider: string;
    available: boolean;
    quotaPercent: number;
    marathonTier: number;
    requiredTier: number;
    used: number;
    limit: number;
    authorPaidBy: string;
    unavailableReason: string;
  };
}

function rec(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
}
function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}
function num(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

export function toAchievementBadge(raw: unknown): AchievementBadge {
  const b = rec(raw);
  return {
    code: str(b.code),
    category: str(b.category),
    icon: str(b.icon),
    nameId: str(b.name_id),
    nameEn: str(b.name_en),
    titleId: str(b.title_id),
    titleEn: str(b.title_en),
    tier: num(b.tier),
    maxTier: num(b.max_tier),
    metric: num(b.metric),
    unlocked: b.unlocked === true,
  };
}

export function toAchievementSummary(raw: unknown): AchievementSummary | null {
  if (!raw || typeof raw !== "object") return null;
  const s = rec(raw);
  const badges = Array.isArray(s.badges)
    ? s.badges.map(toAchievementBadge).filter((b) => b.code && b.tier > 0)
    : [];
  return {
    frameTier: Math.max(0, Math.min(4, num(s.frame_tier))),
    badges,
    topTitleId: str(s.top_title_id) || undefined,
    topTitleEn: str(s.top_title_en) || undefined,
    topIcon: str(s.top_icon) || undefined,
    topTier: num(s.top_tier) || undefined,
  };
}

export function toMyAchievements(raw: unknown): MyAchievements {
  const d = rec(raw);
  const ad = rec(d.ad_unlock);
  const items = Array.isArray(d.items)
    ? d.items.map((rawItem) => {
        const it = rec(rawItem);
        return {
          ...toAchievementBadge(it),
          metricId: str(it.metric_id),
          metricEn: str(it.metric_en),
          nextAt: typeof it.next_at === "number" ? it.next_at : null,
          progressPercent: Math.max(0, Math.min(100, num(it.progress_percent))),
          rewardId: str(it.reward_id),
          rewardEn: str(it.reward_en),
          rewardCoins: num(it.reward_coins),
        };
      })
    : [];
  const rawRatings = rec(d.job_ratings);
  const jobRatings: Record<string, JobRating> = {};
  for (const [role, raw] of Object.entries(rawRatings)) {
    const r = rec(raw);
    jobRatings[role] = { average: num(r.average), count: num(r.count) };
  }
  return {
    jobRatings,
    rateLimits: Array.isArray(d.rate_limits)
      ? d.rate_limits.map((r: any) => ({
          role: str(r?.role),
          tier: num(r?.tier),
          titleId: str(r?.title_id),
          titleEn: str(r?.title_en),
          maxCoins: num(r?.max_coins),
          maxRevenuePercent: num(r?.max_revenue_percent),
        }))
      : [],
    summary: toAchievementSummary(d.summary) ?? { frameTier: 0, badges: [] },
    items,
    adUnlock: {
      enabled: ad.enabled === true,
      provider: str(ad.provider),
      available: ad.available === true,
      quotaPercent: num(ad.quota_percent),
      marathonTier: num(ad.marathon_tier),
      requiredTier: num(ad.required_tier) || 5,
      used: num(ad.used),
      limit: num(ad.limit),
      authorPaidBy: str(ad.author_paid_by),
      unavailableReason: str(ad.unavailable_reason),
    },
  };
}

export const FRAME_LABELS_ID = ["Polos", "Ice Blue", "Perak", "Emas", "Legenda"];
export const FRAME_LABELS_EN = ["Plain", "Ice Blue", "Silver", "Gold", "Legend"];
