"use client";

// Halaman/seksi Pencapaian di profil: gelar dimiliki, progres ke
// berikutnya, reward. Profil sendiri = data penuh /me/achievements;
// profil orang lain = badge teratas dari summary publik.
import { useEffect, useState } from "react";
import { AchievementIcon } from "@/components/AchievementBadge";
import { fetchMyAchievements } from "@/lib/api";
import {
  FRAME_LABELS_EN,
  FRAME_LABELS_ID,
  type AchievementSummary,
  type MyAchievements,
} from "@/lib/achievements";
import { formatCount, useI18n } from "@/lib/i18n";

const CATEGORY_ID: Record<string, string> = {
  umum: "Umum",
  pembaca: "Pembaca",
  penulis: "Penulis",
  editor: "Editor",
  translator: "Translator",
  ilustrator: "Ilustrator",
  voice: "Voice Over",
};
const CATEGORY_EN: Record<string, string> = {
  umum: "General",
  pembaca: "Reader",
  penulis: "Author",
  editor: "Editor",
  translator: "Translator",
  ilustrator: "Illustrator",
  voice: "Voice Over",
};

export function AchievementsSection({
  isSelf,
  summary,
}: {
  isSelf: boolean;
  summary?: AchievementSummary | null;
}) {
  const { lang } = useI18n();
  const [mine, setMine] = useState<MyAchievements | null>(null);

  useEffect(() => {
    if (!isSelf) return;
    let cancelled = false;
    fetchMyAchievements()
      .then((data) => {
        if (!cancelled) setMine(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isSelf]);

  const frameTier = mine?.summary.frameTier ?? summary?.frameTier ?? 0;
  const frameLabel =
    lang === "en" ? FRAME_LABELS_EN[frameTier] : FRAME_LABELS_ID[frameTier];

  return (
    <section aria-label={lang === "en" ? "Achievements" : "Pencapaian"} className="mt-12">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-xl font-extrabold text-ink dark:text-white">
          {lang === "en" ? "Achievements" : "Pencapaian"}
        </h2>
        <span className="rounded-full bg-ice-soft px-2.5 py-1 text-xs font-bold text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
          {lang === "en" ? "Frame" : "Bingkai"}: {frameLabel}
        </span>
      </div>

      {!isSelf && (
        <div className="mt-4 flex flex-wrap gap-2">
          {(summary?.badges ?? []).length === 0 ? (
            <p className="text-sm text-ink/55 dark:text-white/55">
              {lang === "en" ? "No titles yet." : "Belum ada gelar."}
            </p>
          ) : (
            summary!.badges.map((badge) => (
              <span
                key={badge.code}
                className="inline-flex items-center gap-2 rounded-full border border-ink/10 py-1 pl-1 pr-3 text-sm font-semibold text-ink dark:border-white/10 dark:text-white"
              >
                <AchievementIcon icon={badge.icon} tier={badge.tier} />
                {lang === "en" ? badge.titleEn : badge.titleId}
              </span>
            ))
          )}
        </div>
      )}

      {isSelf && mine && (
        <>
          {mine.adUnlock.marathonTier >= mine.adUnlock.requiredTier && (
            <p className="mt-3 rounded-2xl bg-ice-soft px-4 py-3 text-sm text-ice-deep dark:bg-ice/10 dark:text-ice-bright">
              {mine.adUnlock.available
                ? lang === "en"
                  ? `Marathon Pro: ad-unlock quota ${mine.adUnlock.quotaPercent}% (${mine.adUnlock.used}/${mine.adUnlock.limit}). Authors are still paid by the platform.`
                  : `Marathon Pro: kuota buka bab via iklan ${mine.adUnlock.quotaPercent}% (${mine.adUnlock.used}/${mine.adUnlock.limit}). Penulis tetap dibayar platform.`
                : lang === "en"
                  ? "Marathon Pro reached. Ad unlock is not live yet (no ad provider connected)."
                  : "Marathon Pro tercapai. Buka bab via iklan belum aktif (provider iklan belum terhubung)."}
            </p>
          )}
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {mine.items.map((item) => (
              <article
                key={item.code}
                className={`rounded-2xl border p-4 ${
                  item.unlocked
                    ? "border-ice/40 bg-ice-soft/50 dark:bg-ice/[0.07]"
                    : "border-ink/10 dark:border-white/10"
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <AchievementIcon
                    icon={item.icon}
                    tier={Math.max(1, item.tier)}
                    className="h-9 w-9"
                  />
                  <div className="min-w-0">
                    <h3 className="truncate font-bold text-ink dark:text-white">
                      {lang === "en" ? item.titleEn : item.titleId}
                    </h3>
                    <p className="aks-meta">
                      {(lang === "en" ? CATEGORY_EN : CATEGORY_ID)[item.category] ??
                        item.category}
                      {" · "}
                      {lang === "en" ? item.metricEn : item.metricId}
                    </p>
                  </div>
                  <span className="ml-auto shrink-0 text-sm font-bold tabular-nums text-ink dark:text-white">
                    {formatCount(item.metric, lang)}
                    {item.nextAt !== null && (
                      <span className="font-medium text-ink/50 dark:text-white/50">
                        {" / "}
                        {formatCount(item.nextAt, lang)}
                      </span>
                    )}
                  </span>
                </div>
                <div
                  className="mt-3 h-2 overflow-hidden rounded-full bg-ink/[0.07] dark:bg-white/[0.08]"
                  role="progressbar"
                  aria-valuenow={item.progressPercent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className="h-full rounded-full bg-ice transition-[width] duration-500"
                    style={{ width: `${item.progressPercent}%` }}
                  />
                </div>
                <p className="mt-2 text-[13px] leading-5 text-ink/65 dark:text-white/65">
                  {lang === "en" ? item.rewardEn : item.rewardId}
                  {item.rewardCoins > 0 &&
                    ` · +${item.rewardCoins} ${lang === "en" ? "coins" : "koin"}`}
                </p>
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
