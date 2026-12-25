"use client";

// Pencapaian di profil: pajangan ringkas saja (badge teratas
// maks 3 + bingkai), daftar lengkap + progres ada di halaman
// Misi (/misi). Pencapaian AKSPEN cuma buat dipajang, tanpa
// keuntungan koin (Rizieq, 2026-12-25).
import Link from "@/components/LocaleLink";
import { useEffect, useState } from "react";
import { AchievementIcon } from "@/components/AchievementBadge";
import { fetchMyAchievements } from "@/lib/api";
import {
  FRAME_LABELS_ID,
  type AchievementSummary,
  type MyAchievements,
} from "@/lib/achievements";

export function AchievementsSection({
  isSelf,
  summary,
}: {
  isSelf: boolean;
  summary?: AchievementSummary | null;
}) {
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

  const effective = mine?.summary ?? summary;
  const badges = (effective?.badges ?? []).slice(0, 3);
  const total = effective?.badges.length ?? 0;
  const frameLabel = FRAME_LABELS_ID[effective?.frameTier ?? 0];

  return (
    <section aria-label="Pencapaian" className="mt-10">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="aks-section-title">Pencapaian</h2>
        <span className="rounded-full bg-ice-soft px-2.5 py-1 text-xs font-bold text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
          {`Bingkai: ${frameLabel}`}
        </span>
        {isSelf && (
          <Link
            href="/misi"
            className="ml-auto text-sm font-bold text-ice-deep transition hover:underline dark:text-ice-bright"
          >
            Lihat Misi →
          </Link>
        )}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {badges.length === 0 ? (
          <p className="text-sm text-ink/55 dark:text-white/55">
            Belum ada gelar.
            {isSelf ? " Selesaikan misi buat dapat badge pertamamu." : ""}
          </p>
        ) : (
          <>
            {badges.map((badge) => (
              <span
                key={badge.code}
                className="inline-flex items-center gap-2 rounded-full border border-ink/10 py-1 pl-1 pr-3 text-sm font-semibold text-ink dark:border-white/10 dark:text-white"
              >
                <AchievementIcon icon={badge.icon} tier={badge.tier} />
                {badge.titleId}
              </span>
            ))}
            {total > badges.length && (
              <span className="text-sm font-semibold text-ink/55 dark:text-white/55">
                {`+${total - badges.length} gelar lain`}
              </span>
            )}
          </>
        )}
      </div>
    </section>
  );
}
