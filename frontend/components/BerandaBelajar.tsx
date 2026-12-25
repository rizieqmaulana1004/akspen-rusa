"use client";

// Beranda AKSPEN RUSA, arah belajar penuh (pivot 2026-12-25):
// hero belajar, materi terbaru, jalur badge, Tanya AI, dan
// praktik. Tanpa novel, tanpa peringkat, tanpa cover novel.
// Pengumuman + event dari konfigurasi admin tetap tampil lewat
// AkspenHomeExtras (section novelnya sudah dibuang di sana).

import Link from "@/components/LocaleLink";
import { useEffect, useState, type ReactNode } from "react";
import { AkspenHomeExtras } from "@/components/AkspenHomeExtras";
import { MateriCard } from "@/components/MateriCard";
import {
  fetchAkspenMaterials,
  type AkspenMaterial,
} from "@/lib/akspen";
import { fetchBadgePaths, type BadgePath } from "@/lib/akspenUjian";
import { useAuth } from "@/lib/auth";

function Title({
  children,
  href,
  hrefLabel,
}: {
  children: string;
  href?: string;
  hrefLabel?: string;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="aks-section-title">{children}</h2>
        <span aria-hidden="true" className="mt-2 block h-[2px] w-14 rounded-full bg-ice" />
      </div>
      {href && hrefLabel ? (
        <Link href={href} className="aks-btn-ghost">
          {hrefLabel}
        </Link>
      ) : null}
    </div>
  );
}

function HeroBelajar() {
  const { user } = useAuth();
  return (
    <section
      aria-labelledby="beranda-hero-title"
      className="relative overflow-hidden rounded-[28px] bg-ice-calmHover px-5 py-10 text-white sm:px-10 sm:py-14"
    >
      <span aria-hidden="true" className="absolute -right-10 -top-16 h-56 w-56 rounded-full bg-ice/40 blur-3xl" />
      <span aria-hidden="true" className="absolute -bottom-20 left-16 h-44 w-44 rounded-full bg-ice-bright/25 blur-3xl" />
      <div className="relative max-w-3xl">
        <p className="text-[13px] font-bold uppercase tracking-[0.14em] text-ice-bright">
          AKSPEN RUSA · Komunitas Menulis &amp; Bahasa
        </p>
        <h1
          id="beranda-hero-title"
          className="mt-3 font-reader text-[34px] font-bold leading-[1.12] sm:text-[46px]"
        >
          {user
            ? `Lanjut belajar, ${user.displayName.split(/\s+/)[0]}.`
            : "Belajar menulis, selangkah demi selangkah."}
        </h1>
        <p className="mt-3 max-w-2xl text-[15px] leading-7 text-white/85 sm:text-base">
          Materi kepenulisan dan bahasa dari admin, jalur badge buat
          ngukur progres, Tanya AI buat pendamping, dan praktik buat
          ngebuktiin. Mulai dari materi terbaru di bawah.
        </p>
        <div className="mt-6 flex flex-wrap gap-2.5">
          <Link href="/materi" className="aks-btn-primary !bg-white !text-ice-deep hover:!bg-ice-soft">
            Mulai dari Materi
          </Link>
          <Link
            href="/tools"
            className="inline-flex min-h-[44px] items-center rounded-full border border-white/50 px-5 text-sm font-semibold text-white transition hover:bg-white/10"
          >
            Buka Tools Belajar
          </Link>
        </div>
      </div>
    </section>
  );
}

function MateriTerbaru() {
  const [materials, setMaterials] = useState<AkspenMaterial[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchAkspenMaterials()
      .then((data) => {
        if (cancelled) return;
        const terbaru = data.materials
          .filter((m) => m.status === "published")
          .sort((a, b) =>
            (b.published_at ?? b.created_at).localeCompare(
              a.published_at ?? a.created_at,
            ),
          )
          .slice(0, 8);
        setMaterials(terbaru);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  let body: ReactNode;
  if (error) {
    body = (
      <p role="alert" className="mt-4 text-sm text-ink/65 dark:text-white/65">
        Materi terbaru belum bisa dimuat. Coba lagi sebentar, atau
        langsung buka halaman Materi.
      </p>
    );
  } else if (materials === null) {
    body = (
      <div role="status" aria-label="Memuat materi terbaru" className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <span key={i} aria-hidden="true" className="aks-skeleton aspect-[2/3] rounded-2xl" />
        ))}
      </div>
    );
  } else if (materials.length === 0) {
    body = (
      <p className="mt-4 max-w-2xl text-sm leading-6 text-ink/65 dark:text-white/65">
        Materi pertama sedang disiapkan admin. Nanti materi terbaru
        muncul di sini begitu terbit.
      </p>
    );
  } else {
    body = (
      <ul className="aks-stagger mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
        {materials.map((materi) => (
          <li key={materi.id} className="min-w-0">
            <MateriCard materi={materi} />
          </li>
        ))}
      </ul>
    );
  }

  return (
    <section aria-label="Materi Terbaru">
      <Title href="/materi" hrefLabel="Semua Materi">
        Materi Terbaru
      </Title>
      {body}
    </section>
  );
}

function JalurBadge() {
  const { user, loading: authLoading } = useAuth();
  const [paths, setPaths] = useState<BadgePath[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (authLoading || !user) return;
    let cancelled = false;
    fetchBadgePaths()
      .then((data) => {
        if (!cancelled) setPaths(data.slice(0, 4));
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user?.id]);

  let body: ReactNode;
  if (!authLoading && !user) {
    body = (
      <div className="aks-card aks-card-pad mt-4 flex flex-wrap items-center justify-between gap-4">
        <p className="max-w-xl text-sm leading-6 text-ink/75 dark:text-white/75">
          Jalur badge ngerangkai materi jadi urutan belajar: baca
          materinya, lulus tesnya, kerjakan praktik akhirnya, badge
          jadi milikmu dan tampil di profil. Masuk buat lihat
          progresmu.
        </p>
        <Link href="/login?next=/misi" className="aks-btn-primary shrink-0">
          Masuk
        </Link>
      </div>
    );
  } else if (error) {
    body = (
      <p role="alert" className="mt-4 text-sm text-ink/65 dark:text-white/65">
        Jalur badge belum bisa dimuat. Coba lagi sebentar lagi.
      </p>
    );
  } else if (paths === null) {
    body = (
      <p role="status" className="mt-4 text-sm font-semibold text-ink/60 dark:text-white/60">
        Memuat jalur badge…
      </p>
    );
  } else if (paths.length === 0) {
    body = (
      <p className="mt-4 max-w-2xl text-sm leading-6 text-ink/65 dark:text-white/65">
        Jalur badge belum dibuka. Nanti jalur belajar per tipe materi
        muncul di sini, lengkap dengan tes dan praktiknya.
      </p>
    );
  } else {
    body = (
      <ul className="aks-stagger mt-4 grid gap-4 md:grid-cols-2">
        {paths.map((path) => (
          <li key={path.id || path.slug}>
            <Link
              href="/misi"
              className={`block rounded-[24px] border p-5 shadow-lift backdrop-blur-xl transition hover:border-ice/60 ${
                path.earned
                  ? "border-ice/50 bg-ice-soft/60 dark:border-ice/40 dark:bg-ice/[0.08]"
                  : "border-ink/10 bg-white/75 dark:border-white/10 dark:bg-graphite-raised/80"
              }`}
            >
              <span className="flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="block break-words font-reader text-[19px] font-bold leading-tight text-ink dark:text-white">
                    {path.name}
                  </span>
                  {[path.type_name, path.classification, path.tier].filter(Boolean).length > 0 ? (
                    <span className="aks-meta mt-0.5 block">
                      {[path.type_name, path.classification, path.tier]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  ) : null}
                </span>
                <span className="shrink-0 text-sm font-bold tabular-nums text-ice-deep dark:text-ice-bright">
                  {path.earned ? "Badge didapat" : `${Math.floor(path.progress_percent)}%`}
                </span>
              </span>
              <span
                className="mt-4 block h-2 overflow-hidden rounded-full bg-ink/[0.07] dark:bg-white/[0.08]"
                role="progressbar"
                aria-valuenow={Math.floor(path.progress_percent)}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`Progres jalur ${path.name}`}
              >
                <span
                  className="block h-full rounded-full bg-ice"
                  style={{ width: `${Math.min(100, Math.max(0, path.progress_percent))}%` }}
                />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <section aria-label="Jalur Badge">
      <Title href="/misi" hrefLabel="Semua Jalur">
        Jalur Badge
      </Title>
      {body}
    </section>
  );
}

function TanyaAiDanPraktik() {
  return (
    <section aria-label="Tanya AI dan Praktik">
      <Title>Tanya AI &amp; Praktik</Title>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div className="aks-card aks-card-pad flex flex-col">
          <h3 className="font-reader text-[20px] font-bold text-ink dark:text-white">
            Tanya AI
          </h3>
          <p className="mt-1.5 flex-1 text-sm leading-6 text-ink/70 dark:text-white/70">
            Stuck di dialog tag, POV ruangan, atau kata baku? Tanya
            pendamping AI, plus cek kata berulang dan hitung kata
            draf latihanmu di Tools Belajar.
          </p>
          <Link href="/tools#tanya-ai" className="aks-btn-primary mt-4 self-start">
            Tanya Sekarang
          </Link>
        </div>
        <div className="aks-card aks-card-pad flex flex-col">
          <h3 className="font-reader text-[20px] font-bold text-ink dark:text-white">
            Praktik
          </h3>
          <p className="mt-1.5 flex-1 text-sm leading-6 text-ink/70 dark:text-white/70">
            Belajar tanpa praktik cuma numpuk teori. Ambil prompt
            latihan acak buat pemanasan, lalu kerjakan praktik akhir
            jalur badge dan kumpulkan di portofolio belajarmu.
          </p>
          <span className="mt-4 flex flex-wrap gap-2">
            <Link href="/tools" className="aks-btn-secondary">
              Prompt Latihan
            </Link>
            <Link href="/misi" className="aks-btn-ghost">
              Praktik Jalur Badge
            </Link>
          </span>
        </div>
      </div>
    </section>
  );
}

export function BerandaBelajar() {
  return (
    <div className="w-full space-y-12 py-6 sm:py-10">
      <HeroBelajar />
      <MateriTerbaru />
      <JalurBadge />
      <TanyaAiDanPraktik />
      <AkspenHomeExtras />
    </div>
  );
}
