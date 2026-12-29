"use client";

// Halaman Misi: Jalur Badge materi (tes + praktik per jalur)
// di atas, pencapaian lama ringkas di bawahnya. Pencapaian
// cuma pajangan badge/frame di profil, tanpa keuntungan koin
// (Rizieq, 2026-12-25).
import Link from "@/components/LocaleLink";
import { useEffect, useState } from "react";
import { AchievementIcon } from "@/components/AchievementBadge";
import { fetchMyAchievements } from "@/lib/api";
import {
  fetchBadgePaths,
  formatTanggal,
  practiceStatusLabel,
  type BadgePath,
} from "@/lib/akspenUjian";
import {
  fetchAkspenMaterialProgress,
  type AkspenMaterialProgress,
} from "@/lib/akspen";
import { useAuth } from "@/lib/auth";
import { TamuCta } from "@/components/TamuCta";
import {
  FRAME_LABELS_ID,
  type MyAchievements,
} from "@/lib/achievements";
import { formatCount } from "@/lib/i18n";

const CATEGORY_ID: Record<string, string> = {
  novel: "Novel",
  cerpen: "Cerpen",
  puisi: "Puisi",
  bahasa: "Bahasa",
  sastra: "Sastra",
  kepenulisan: "Kepenulisan",
};
const CATEGORIES = ["novel", "cerpen", "puisi", "bahasa", "sastra", "kepenulisan"];

function CekIkon({ selesai, netral = false }: { selesai: boolean; netral?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
        selesai
          ? "bg-ice-calm text-white"
          : netral
            ? "bg-ink/[0.06] text-ink/40 dark:bg-white/[0.08] dark:text-white/40"
            : "border-2 border-ink/15 text-transparent dark:border-white/20"
      }`}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
        <path d="m5 13 4 4L19 7" />
      </svg>
    </span>
  );
}

function JalurBadgeKartu({ path }: { path: BadgePath }) {
  // Label kategori tidak dobel (Cerpen · cerpen): buang yang
  // sama persis tanpa peduli huruf besar/kecil.
  const chips = [path.type_name, path.classification, path.tier]
    .filter(Boolean)
    .filter(
      (chip, i, all) =>
        all.findIndex((c) => c.toLowerCase() === chip.toLowerCase()) === i,
    );
  const praktikLulus = path.practice?.status === "passed";
  // Denominator jujur: langkah yang benar-benar dihitung =
  // materi ber-tes + praktik akhir. Materi tanpa tes tidak
  // menggelembungkan penyebut.
  const langkahTotal =
    path.materials.filter((m) => m.has_quiz).length + (path.practice ? 1 : 0);
  const langkahSelesai =
    path.materials.filter((m) => m.has_quiz && m.quiz_passed).length +
    (praktikLulus ? 1 : 0);
  const tesBelumLulus = path.materials.some((m) => m.has_quiz && !m.quiz_passed);
  const praktikTerkunci = Boolean(path.practice) && tesBelumLulus && !praktikLulus;
  const lanjutMateri = path.materials.find((m) => m.has_quiz && !m.quiz_passed)
    ?? path.materials[0];
  return (
    <article
      className={`flex h-full w-full flex-col rounded-[24px] border p-5 shadow-lift backdrop-blur-xl transition ${
        path.earned
          ? "border-ice/50 bg-ice-soft/60 dark:border-ice/40 dark:bg-ice/[0.08]"
          : "border-ink/10 bg-white/70 dark:border-white/10 dark:bg-graphite-raised/70"
      }`}
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full ${
            path.earned
              ? "bg-ice-calm text-white"
              : "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
          }`}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6">
            <circle cx="12" cy="9" r="6" />
            <path d="m8.5 14-2 7 5.5-3 5.5 3-2-7" />
          </svg>
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="break-words font-reader text-[19px] font-bold leading-tight text-ink dark:text-white">
            {path.name}
          </h3>
          {chips.length > 0 ? (
            <p className="aks-meta mt-0.5">{chips.join(" · ")}</p>
          ) : null}
        </div>
        <span className="shrink-0 text-right text-sm font-bold tabular-nums text-ice-deep dark:text-ice-bright">
          {`${Math.floor(path.progress_percent)}%`}
          {langkahTotal > 0 ? (
            <span className="block text-[12px] font-semibold text-ink/50 dark:text-white/50">
              {`${langkahSelesai} dari ${langkahTotal} langkah`}
            </span>
          ) : null}
        </span>
      </div>

      {path.description ? (
        <p className="mt-3 line-clamp-3 break-words text-sm leading-6 text-ink/65 dark:text-white/65">
          {path.description}
        </p>
      ) : null}

      <div
        className="mt-4 h-2 overflow-hidden rounded-full bg-ink/[0.07] dark:bg-white/[0.08]"
        role="progressbar"
        aria-valuenow={Math.min(100, Math.max(0, Math.floor(path.progress_percent)))}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`Progres jalur ${path.name}`}
      >
        <div
          className="h-full rounded-full bg-ice transition-[width] duration-500 ease-out"
          style={{ width: `${Math.min(100, Math.max(0, path.progress_percent))}%` }}
        />
      </div>

      <ul className="mt-4 flex-1 space-y-1">
        {path.materials.map((m) => (
          <li key={m.id || m.slug}>
            <Link
              href={`/materi/${m.slug}/baca`}
              className="flex min-h-[44px] items-center gap-2.5 rounded-lg px-2 py-1.5 transition hover:bg-ice-soft/70 dark:hover:bg-white/[0.06]"
            >
              <CekIkon selesai={m.quiz_passed} netral={!m.has_quiz} />
              <span title={m.title} className="min-w-0 flex-1 truncate text-sm font-semibold text-ink/85 dark:text-white/85">
                {m.title}
              </span>
              <span className="shrink-0 text-[12px] font-bold text-ink/50 dark:text-white/50">
                {!m.has_quiz ? "Tanpa tes" : m.quiz_passed ? "Tes lulus" : "Tes belum"}
              </span>
            </Link>
          </li>
        ))}
        {path.practice ? (
          <li>
            {praktikTerkunci ? (
              <span
                aria-disabled="true"
                title="Lulus semua Tes Pemahaman di jalur ini dulu"
                className="flex min-h-[44px] cursor-not-allowed items-center gap-2.5 rounded-lg px-2 py-1.5 opacity-60"
              >
                <CekIkon selesai={false} netral />
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink/85 dark:text-white/85">
                  Praktik akhir
                </span>
                <span className="shrink-0 text-[12px] font-bold text-ink/50 dark:text-white/50">
                  Terkunci · lulus tes dulu
                </span>
              </span>
            ) : (
            <Link
              href={
                path.practice.material_slug
                  ? `/materi/${path.practice.material_slug}/baca?praktik=1`
                  : "/materi"
              }
              className="flex min-h-[44px] items-center gap-2.5 rounded-lg px-2 py-1.5 transition hover:bg-ice-soft/70 dark:hover:bg-white/[0.06]"
            >
              <CekIkon selesai={praktikLulus} />
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink/85 dark:text-white/85">
                Praktik akhir
              </span>
              <span className="shrink-0 text-[12px] font-bold text-ink/50 dark:text-white/50">
                {practiceStatusLabel(path.practice.status)}
              </span>
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0 text-ink/35 dark:text-white/35">
                <path d="m9 6 6 6-6 6" />
              </svg>
            </Link>
            )}
          </li>
        ) : null}
      </ul>

      {path.earned ? (
        <p className="mt-4 break-words rounded-lg bg-ice-calm px-4 py-2.5 text-center text-sm font-bold text-white">
          {`Badge didapat${path.earned_at ? ` · ${formatTanggal(path.earned_at)}` : ""}`}
        </p>
      ) : lanjutMateri ? (
        <Link
          href={
            !tesBelumLulus && path.practice?.material_slug
              ? `/materi/${path.practice.material_slug}/baca?praktik=1`
              : `/materi/${lanjutMateri.slug}/baca`
          }
          className="aks-btn-primary mt-4 w-full"
        >
          {!tesBelumLulus && path.practice
            ? "Lanjut ke Praktik Akhir"
            : `Lanjut: ${lanjutMateri.title}`}
        </Link>
      ) : null}
    </article>
  );
}

export function MisiClient() {
  const { user, loading: authLoading } = useAuth();
  const [mine, setMine] = useState<MyAchievements | null>(null);
  const [error, setError] = useState(false);
  const [paths, setPaths] = useState<BadgePath[] | null>(null);
  const [pathsError, setPathsError] = useState(false);
  const [materiProgress, setMateriProgress] =
    useState<AkspenMaterialProgress | null>(null);
  const [materiProgressError, setMateriProgressError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    setError(false);
    setPathsError(false);
    setMateriProgressError(false);
    fetchAkspenMaterialProgress()
      .then((data) => {
        if (!cancelled) setMateriProgress(data);
      })
      .catch(() => {
        if (!cancelled) setMateriProgressError(true);
      });
    fetchMyAchievements()
      .then((data) => {
        if (!cancelled) setMine(data);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    fetchBadgePaths()
      .then((data) => {
        if (!cancelled) setPaths(data);
      })
      .catch(() => {
        if (!cancelled) setPathsError(true);
      });
    return () => {
      cancelled = true;
    };
    // user?.id saja: refresh profil akun sama tidak refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, reloadKey]);

  if (authLoading) {
    return (
      <p className="py-16 text-center text-sm font-semibold text-ink/60 dark:text-white/60">
        Memuat misi…
      </p>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto my-10 w-full max-w-3xl sm:my-14">
        <h1 className="aks-page-title text-center">Misi &amp; Pencapaian</h1>
        <div className="mt-6">
          <TamuCta
            next="/misi"
            judul="Misi dan badge untuk member"
            teks="Masuk atau daftar dulu untuk melihat misi, jalur badge, dan pencapaianmu. Sesudahnya kamu kembali ke halaman ini."
            pratinjau={[
              "Ikuti jalur badge per bidang",
              "Lulus tes dan praktik tiap materi",
              "Badge tertinggi tampil di profilmu",
            ]}
          />
        </div>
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
          Baca materi, lulus tes, kerjakan praktik, dapat badge.
        </p>
        {mine && (
          <div className="mt-4 flex flex-wrap gap-2">
            <span className="rounded-full bg-ice-soft px-3 py-1.5 text-[13px] font-bold text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
              {`${unlocked} dari ${items.length} misi tercapai${mine.items.length !== items.length ? ` (dari ${mine.items.length} total)` : ""}`}
            </span>
            <span className="rounded-full bg-ink/[0.06] px-3 py-1.5 text-[13px] font-bold text-ink/75 dark:bg-white/[0.08] dark:text-white/75">
              {`Bingkai: ${FRAME_LABELS_ID[mine.summary.frameTier]}`}
            </span>
          </div>
        )}
      </header>

      <section aria-labelledby="progres-materi" className="mt-10">
        <h2 id="progres-materi" className="aks-section-title">Progres Materi</h2>
        {materiProgressError ? (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <p role="alert" className="text-sm font-semibold text-danger">
              Progres materi belum bisa dimuat.
            </p>
            <button type="button" className="aks-btn-secondary aks-btn-sm" onClick={() => setReloadKey((k) => k + 1)}>
              Muat Ulang
            </button>
          </div>
        ) : !materiProgress ? (
          <p className="mt-4 text-sm font-semibold text-ink/60 dark:text-white/60">
            Memuat progres materi…
          </p>
        ) : (
          <div className="mt-4 max-w-2xl rounded-[24px] border border-ink/10 bg-white/70 p-5 shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite-raised/70">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-sm font-bold tabular-nums text-ink dark:text-white">
                {`Materi selesai ${materiProgress.completed} dari ${materiProgress.total}`}
              </p>
              <p className="text-sm font-bold tabular-nums text-ice-deep dark:text-ice-bright">
                {`${materiProgress.total > 0 ? Math.floor((materiProgress.completed / materiProgress.total) * 100) : 0}%`}
              </p>
            </div>
            <div
              className="mt-3 h-2 overflow-hidden rounded-full bg-ink/[0.07] dark:bg-white/[0.08]"
              role="progressbar"
              aria-valuenow={
                materiProgress.total > 0
                  ? Math.min(100, Math.max(0, Math.floor((materiProgress.completed / materiProgress.total) * 100)))
                  : 0
              }
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Progres materi selesai dipelajari"
            >
              <div
                className="h-full rounded-full bg-ice transition-[width] duration-500 ease-out"
                style={{
                  width: `${materiProgress.total > 0 ? Math.min(100, (materiProgress.completed / materiProgress.total) * 100) : 0}%`,
                }}
              />
            </div>
            <Link href="/materi" className="aks-btn-secondary aks-btn-sm mt-4">
              Lanjut Belajar
            </Link>
          </div>
        )}
      </section>

      <section aria-labelledby="jalur-badge" className="mt-10">
        <h2 id="jalur-badge" className="aks-section-title">Jalur Badge</h2>
        {pathsError ? (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <p role="alert" className="text-sm font-semibold text-danger">
              Jalur badge belum bisa dimuat. Jumlah jalur belum diketahui.
            </p>
            <button type="button" className="aks-btn-secondary aks-btn-sm" onClick={() => setReloadKey((k) => k + 1)}>
              Muat Ulang
            </button>
          </div>
        ) : !paths ? (
          <p className="mt-4 text-sm font-semibold text-ink/60 dark:text-white/60">
            Memuat jalur badge…
          </p>
        ) : paths.length === 0 ? (
          <p className="mt-4 max-w-2xl text-sm leading-6 text-ink/65 dark:text-white/65">
            Jalur badge belum dibuka. Nanti jalur belajar per tipe materi
            muncul di sini, lengkap dengan tes dan praktiknya.
          </p>
        ) : (
          <div className="aks-stagger mt-4 grid items-stretch gap-4 md:grid-cols-2">
            {paths.map((path) => (
              <JalurBadgeKartu key={path.id || path.slug} path={path} />
            ))}
          </div>
        )}
      </section>

      {error && (
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm font-semibold text-danger">
            Misi belum bisa dimuat. Jumlah misi belum diketahui.
          </p>
          <button type="button" className="aks-btn-secondary aks-btn-sm" onClick={() => setReloadKey((k) => k + 1)}>
            Muat Ulang
          </button>
        </div>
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
            <div className="aks-stagger mt-4 grid items-stretch gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {group.map((item) => (
                <article
                  key={item.code}
                  className={`flex h-full w-full flex-col rounded-2xl border p-4 transition ${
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
                      <h3 className="line-clamp-2 break-words font-bold leading-snug text-ink dark:text-white">
                        {item.titleId}
                      </h3>
                      <p className="aks-meta break-words">{item.metricId}</p>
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
                    aria-valuenow={Math.min(100, Math.max(0, item.progressPercent))}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={`Progres ${item.titleId}`}
                  >
                    <div
                      className="h-full rounded-full bg-ice transition-[width] duration-500"
                      style={{ width: `${Math.min(100, Math.max(0, item.progressPercent))}%` }}
                    />
                  </div>
                  <p className="mt-2 line-clamp-3 break-words text-[13px] leading-5 text-ink/65 dark:text-white/65">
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
