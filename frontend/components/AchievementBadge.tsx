"use client";

// Badge gelar kecil di samping nama + bingkai avatar 5 tingkat.
// Flat ice blue, SVG vektor per peran, tanpa gradien.
import type { ReactNode } from "react";
import type {
  AchievementBadge as Badge,
  AchievementSummary,
} from "@/lib/achievements";
import { useI18n } from "@/lib/i18n";

const PATHS: Record<string, ReactNode> = {
  crown: <path d="M4 18h16M5 16 3.5 7l5 4L12 5l3.5 6 5-4L19 16z" />,
  star: <path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L3.2 9.4l6.1-.8z" />,
  coins: (
    <>
      <circle cx="9" cy="9" r="5.5" />
      <path d="M14.5 5.2A5.5 5.5 0 1 1 9 14.5M9 6.5v5M7.6 8h2.8" />
    </>
  ),
  book: <path d="M12 6c-1.8-1.4-4-2-7-2v14c3 0 5.2.6 7 2 1.8-1.4 4-2 7-2V4c-3 0-5.2.6-7 2zm0 0v14" />,
  shoe: <path d="M3 16.5c4-.5 7-2 9.5-5l1.8 2.2c1.8.6 3.7 1 5.7 1.1v2.7H3zM7 12l2.5-4M10.5 13l2-3.5" />,
  heart: <path d="M12 20.5C7 16.5 3.5 13.3 3.5 9.6A4.6 4.6 0 0 1 12 6.7a4.6 4.6 0 0 1 8.5 2.9c0 3.7-3.5 6.9-8.5 10.9z" />,
  pen: <path d="m14 4 6 6-8.5 8.5H5.5V12.5zM12 6l6 6M5 21h14" />,
  marker: <path d="m13 4 7 7-8 8H5v-7zM11 6l7 7M4 21h16" />,
  globe: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c2.4 2.3 3.6 5.2 3.6 8.5s-1.2 6.2-3.6 8.5c-2.4-2.3-3.6-5.2-3.6-8.5s1.2-6.2 3.6-8.5z" />
    </>
  ),
  brush: <path d="m15 4 5 5-7.5 7.5c-2 .3-4.5 1.8-5.5 4.5C5.5 18 7.5 14.5 9.5 12.5zM7 21c1.5.5 3.5 0 4.5-1.5" />,
  mic: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" />
    </>
  ),
};

const TIER_RING = [
  "ring-ink/15 text-ink/60 dark:ring-white/20 dark:text-white/60",
  "ring-ice/60 text-ice-deep dark:text-ice-bright",
  "ring-slate-300 text-slate-500 dark:ring-slate-300/70 dark:text-slate-200",
  "ring-amber-400 text-amber-600 dark:text-amber-300",
  "ring-ice-bright text-ice-deep shadow-[0_0_10px_rgba(125,211,252,0.65)] dark:text-ice-bright",
];

export function AchievementIcon({
  icon,
  tier = 1,
  title,
  className = "h-[18px] w-[18px]",
}: {
  icon: string;
  tier?: number;
  title?: string;
  className?: string;
}) {
  const ring = TIER_RING[Math.max(0, Math.min(4, tier >= 5 ? 4 : tier))];
  return (
    <span
      title={title}
      aria-label={title}
      role={title ? "img" : undefined}
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-white/80 ring-1 backdrop-blur dark:bg-graphite-surface/80 ${ring} ${className}`}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="h-[68%] w-[68%]"
      >
        {PATHS[icon] ?? PATHS.star}
      </svg>
    </span>
  );
}

/** Badge kecil di samping nama (maks 3, gelar tertinggi dulu). */
export function NameBadges({
  summary,
  max = 3,
  className = "",
}: {
  summary?: AchievementSummary | null;
  max?: number;
  className?: string;
}) {
  const { lang } = useI18n();
  if (!summary || summary.badges.length === 0) return null;
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 align-middle ${className}`}>
      {summary.badges.slice(0, max).map((badge: Badge) => (
        <AchievementIcon
          key={badge.code}
          icon={badge.icon}
          tier={badge.tier}
          title={lang === "en" ? badge.titleEn : badge.titleId}
        />
      ))}
    </span>
  );
}

const FRAME_CLASS = [
  "ring-1 ring-ink/10 dark:ring-white/15",
  "ring-2 ring-ice/70",
  "ring-2 ring-slate-300 dark:ring-slate-200/80",
  "ring-2 ring-amber-400",
  "ring-2 ring-ice-bright shadow-[0_0_18px_rgba(125,211,252,0.75)]",
];

/** Bingkai avatar 5 tingkat: polos/ice/perak/emas/legenda. */
export function FramedAvatar({
  summary,
  children,
  className = "",
}: {
  summary?: AchievementSummary | null;
  children: ReactNode;
  className?: string;
}) {
  const tier = Math.max(0, Math.min(4, summary?.frameTier ?? 0));
  return (
    <span
      className={`relative inline-flex shrink-0 rounded-full ${FRAME_CLASS[tier]} ${className}`}
    >
      {children}
      {tier === 3 && (
        <span aria-hidden="true" className="absolute -top-2 left-1/2 -translate-x-1/2 text-[10px] leading-none text-amber-400">
          ♛
        </span>
      )}
      {tier === 4 && (
        <span aria-hidden="true" className="absolute -right-1 -top-1 text-[10px] leading-none text-ice-bright">
          ✦
        </span>
      )}
    </span>
  );
}
