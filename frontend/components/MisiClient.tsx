"use client";

// Halaman Misi: daftar lengkap pencapaian + progresnya.
// Pencapaian cuma pajangan badge/frame di profil, tanpa
// keuntungan koin (Rizieq, 2026-12-25).
import Link from "@/components/LocaleLink";
import { useEffect, useState } from "react";
import { AchievementIcon } from "@/components/AchievementBadge";
import { fetchMyAchievements } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  FRAME_LABELS_ID,
  type MyAchievements,
} from "@/lib/achievements";
import { formatCount } from "@/lib/i18n";

const CATEGORY_ID: Record<string, string> = {
  umum: "Umum",
  pembaca: "Pembaca",
  penulis: "Penulis",
};
const CATEGORIES = ["umum", "pembaca", "penulis"];

export function MisiClient() {
  const { user, loading: authLoading } = useAuth();
  const [mine, setMine] = useState<MyAchievements | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    fetchMyAchievements()
      .then((data) => {
        if (!cancelled) setMine(data);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  if (authLoading) {
    return (
      <p className="py-16 text-center text-sm font-semibold text-ink/60 dark:text-white/60">
        Memuat misi…
      </p>
    );
  }

  if (!user) {
    return (
      <div className="aks-empty mx-auto my-16 max-w-lg">
        <h1 className="aks-page-title">Misi</h1>
        <p className="aks-page-sub">
          Masuk dulu buat lihat misi dan pencapaianmu.
        </p>
        <Link href="/login?next=/misi" className="aks-btn-primary mt-7">
          Masuk
        </Link>
      </div>
    );
  }

  const items = (mine?.items ?? []).filter((item) =>
    CATEGORIES.includes(item.category),
  );
  const unlocked = items.filter((item) => item.unlocked).length;

  return (
    <div className="w-full py-6 sm:py-10">
      <header>
        <p className="aks-kicker">AKSPEN RUSA · Misi</p>
        <h1 className="aks-section-title mt-1.5 text-[32px] sm:text-[38px]">
          Misi &amp; Pencapaian
        </h1>
        <span aria-hidden="true" className="mt-2.5 block h-[2px] w-14 rounded-full bg-ice" />
        <p className="mt-3 max-w-2xl text-sm leading-6 text-ink/65 dark:text-white/65">
          Selesaikan misi buat dapat gelar, badge, dan bingkai profil.
          Pencapaian di sini buat dipajang di profilmu.
        </p>
        {mine && (
          <div className="mt-4 flex flex-wrap gap-2">
            <span className="rounded-full bg-ice-soft px-3 py-1.5 text-[13px] font-bold text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
              {`${unlocked} dari ${items.length} misi tercapai`}
            </span>
            <span className="rounded-full bg-ink/[0.06] px-3 py-1.5 text-[13px] font-bold text-ink/75 dark:bg-white/[0.08] dark:text-white/75">
              {`Bingkai: ${FRAME_LABELS_ID[mine.summary.frameTier]}`}
            </span>
          </div>
        )}
      </header>

      {error && (
        <p role="alert" className="mt-8 text-sm font-semibold text-danger">
          Misi belum bisa dimuat. Coba lagi sebentar lagi.
        </p>
      )}
      {!mine && !error && (
        <p className="mt-8 text-sm font-semibold text-ink/60 dark:text-white/60">
          Memuat misi…
        </p>
      )}

      {CATEGORIES.map((category) => {
        const group = items.filter((item) => item.category === category);
        if (group.length === 0) return null;
        return (
          <section key={category} aria-label={CATEGORY_ID[category]} className="mt-10">
            <h2 className="aks-section-title">{CATEGORY_ID[category]}</h2>
            <div className="aks-stagger mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {group.map((item) => (
                <article
                  key={item.code}
                  className={`rounded-2xl border p-4 transition ${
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
                        {item.titleId}
                      </h3>
                      <p className="aks-meta">{item.metricId}</p>
                    </div>
                    <span className="ml-auto shrink-0 text-sm font-bold tabular-nums text-ink dark:text-white">
                      {formatCount(item.metric, "id")}
                      {item.nextAt !== null && (
                        <span className="font-medium text-ink/50 dark:text-white/50">
                          {` / ${formatCount(item.nextAt, "id")}`}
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
                    aria-label={`Progres ${item.titleId}`}
                  >
                    <div
                      className="h-full rounded-full bg-ice transition-[width] duration-500"
                      style={{ width: `${item.progressPercent}%` }}
                    />
                  </div>
                  <p className="mt-2 text-[13px] leading-5 text-ink/65 dark:text-white/65">
                    {item.unlocked
                      ? `Terpajang di profil: ${item.rewardId}`
                      : `Pajangannya: ${item.rewardId}`}
                  </p>
                </article>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
