"use client";

// Beranda AKSPEN RUSA, arah belajar penuh (pivot 2026-12-25):
// hero belajar, materi terbaru, jalur badge, Tanya AI, dan
// praktik. Tanpa novel, tanpa peringkat, tanpa cover novel.
// Section (termasuk Pengumuman) dirender sesuai konfigurasi
// admin satu panel Beranda: isi, urutan, tampil/sembunyi.

import Link from "@/components/LocaleLink";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { MateriCard } from "@/components/MateriCard";
import { MateriCover } from "@/components/MateriCover";
import { LOGO_DATA_URI } from "@/lib/logoImage";
import {
  akspenImageUrl,
  fetchAkspenHome,
  fetchAkspenMaterials,
  type AkspenMaterial,
} from "@/lib/akspen";
import { TOOL_OPTIONS } from "@/lib/toolsList";
import { fetchBadgePaths, type BadgePath } from "@/lib/akspenUjian";
import { useAuth } from "@/lib/auth";
import { fetchHomeSections, type HomeSectionConfig } from "@/lib/api";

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
  // Pool cover carousel: materi yang ada (terbaru dulu), 5 cover
  // tampil muter 3D di kanan, isinya ganti-ganti otomatis dari
  // pool (satu slot diganti tiap 3,2 detik, fade halus).
  const [pool, setPool] = useState<AkspenMaterial[]>([]);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetchAkspenMaterials()
      .then((data) => {
        if (cancelled) return;
        const terbaru = [...data.materials]
          .sort((a, b) =>
            (b.published_at ?? b.created_at).localeCompare(
              a.published_at ?? a.created_at,
            ),
          )
          .slice(0, 12);
        setPool(terbaru);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (pool.length <= 1) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 3200);
    return () => window.clearInterval(id);
  }, [pool.length]);

  // Slot i awalnya pool[i]; tiap tick satu slot bergiliran diganti
  // materi berikutnya dari pool, jadi cover selalu berganti tanpa
  // semuanya berkedip bersamaan.
  const slots = Array.from({ length: 5 }, (_, i) => {
    if (pool.length === 0) return null;
    const raw = i + 5 * Math.max(0, Math.ceil((tick - i) / 5));
    return { materi: pool[raw % pool.length], raw };
  });

  return (
    <section
      aria-labelledby="beranda-hero-title"
      className="relative overflow-hidden rounded-[28px] bg-ice-calmHover px-5 py-7 text-white sm:px-10 sm:py-14"
    >
      {/* Emblem samar di tengah, berdenyut pelan. Siluet putih
          (brightness-0 invert) supaya kebaca samar di navy. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={LOGO_DATA_URI}
        alt=""
        aria-hidden="true"
        draggable={false}
        className="aks-hero-emblem pointer-events-none absolute left-1/2 top-1/2 h-[230px] w-auto select-none brightness-0 invert sm:h-[340px]"
      />
      <div className="relative flex items-center gap-3 sm:gap-8">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ice-bright sm:text-[13px]">
            AKSPEN RUSA<span className="hidden sm:inline"> · Komunitas Menulis &amp; Bahasa</span>
          </p>
          <h1
            id="beranda-hero-title"
            className="mt-3 break-words font-reader text-[28px] font-bold leading-[1.12] sm:text-[46px]"
          >
            {user
              ? `Lanjut belajar, ${user.displayName.split(/\s+/)[0]}.`
              : "Belajar menulis, selangkah demi selangkah."}
          </h1>
          <p className="mt-3 max-w-2xl text-[15px] leading-7 text-white/85 sm:text-base">
            Materi, jalur badge, dan praktik buat belajar menulis.
          </p>
        </div>
        {/* Carousel 5 cover materi muter 3D, rapat di kanan.
            Dekoratif: link materi ada di section Materi Terbaru. */}
        <div aria-hidden="true" className="aks-hero-stage shrink-0">
          <div className="aks-hero-orbit">
            {slots.map((slot, i) => (
              <span
                key={i}
                className="aks-hero-cover"
                style={{ "--aks-ry": `${i * 72}deg` } as CSSProperties}
              >
                {slot ? (
                  <span key={slot.raw} className="aks-hero-cover-swap block h-full w-full">
                    {slot.materi.image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={akspenImageUrl(slot.materi.image_url)}
                        alt=""
                        draggable={false}
                        loading="eager"
                        className="h-full w-full rounded-r-md rounded-l-[3px] bg-navy object-cover shadow-lift ring-1 ring-black/10"
                      />
                    ) : (
                      <MateriCover
                        materi={slot.materi}
                        alt=""
                        className="h-full w-full shadow-lift"
                      />
                    )}
                  </span>
                ) : (
                  <span className="block h-full w-full rounded-r-md rounded-l-[3px] bg-navy ring-1 ring-white/20" />
                )}
              </span>
            ))}
          </div>
        </div>
      </div>
      <div className="relative mt-6 grid grid-cols-2 gap-2.5 sm:flex sm:flex-wrap">
        <Link href="/materi" className="aks-btn-primary !bg-white px-3 !text-ice-deep hover:!bg-ice-soft sm:px-5">
          Mulai dari Materi
        </Link>
        <Link href="/studio/writer" className="aks-btn-primary px-3 shadow-lift sm:px-5">
          Studio Sastra
        </Link>
        <Link
          href="/tools"
          className="aks-btn-secondary col-span-2 !border-white/50 !bg-transparent text-white hover:!bg-white/10 sm:col-span-1"
        >
          Buka Tools Belajar
        </Link>
      </div>
    </section>
  );
}

function MateriTerbaru({ title = "Materi Terbaru", limit = 8, slugs = [] }: { title?: string; limit?: number; slugs?: string[] }) {
  const [materials, setMaterials] = useState<AkspenMaterial[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchAkspenMaterials()
      .then((data) => {
        if (cancelled) return;
        const terbit = data.materials;
        const terbaru = slugs.length > 0
          ? slugs
              .map((slug) => terbit.find((m) => m.slug === slug))
              .filter((m): m is AkspenMaterial => Boolean(m))
              .slice(0, limit)
          : terbit
              .sort((a, b) =>
                (b.published_at ?? b.created_at).localeCompare(
                  a.published_at ?? a.created_at,
                ),
              )
              .slice(0, limit);
        setMaterials(terbaru);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [limit, slugs.join(",")]);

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
        Materi pertama sedang disiapkan admin.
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
      <Title href="/materi" hrefLabel="Semua Materi">{title}</Title>
      {body}
    </section>
  );
}

function JalurBadge({ title = "Jalur Badge", limit = 4 }: { title?: string; limit?: number }) {
  const { user, loading: authLoading } = useAuth();
  const [paths, setPaths] = useState<BadgePath[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (authLoading || !user) return;
    let cancelled = false;
    fetchBadgePaths()
      .then((data) => {
        if (!cancelled) setPaths(data.slice(0, limit));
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
          Baca materi, lulus tes, kerjakan praktik, dapat badge.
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
        Jalur badge belum dibuka.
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
                aria-valuenow={Math.min(100, Math.max(0, Math.floor(path.progress_percent)))}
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
      <Title href="/misi" hrefLabel="Semua Jalur">{title}</Title>
      {body}
    </section>
  );
}

function TanyaAi({ title = "Tanya AI" }: { title?: string }) {
  return (
    <section aria-label={title}>
      <Title>{title}</Title>
      <div className="aks-card aks-card-pad mt-4 flex flex-wrap items-center justify-between gap-4">
        <p className="max-w-xl text-sm leading-6 text-ink/75 dark:text-white/75">Tanya dialog, POV, dan kata baku ke pendamping AI.</p>
        <Link href="/tools/tanya-ai" className="aks-btn-primary shrink-0">Tanya Sekarang</Link>
      </div>
    </section>
  );
}

function Praktik({ title = "Praktik" }: { title?: string }) {
  return (
    <section aria-label={title}>
      <Title>{title}</Title>
      <div className="aks-card aks-card-pad mt-4 flex flex-wrap items-center justify-between gap-4">
        <p className="max-w-xl text-sm leading-6 text-ink/75 dark:text-white/75">Prompt latihan dan praktik akhir jalur badge.</p>
        <span className="flex flex-wrap gap-2">
          <Link href="/tools/prompt-latihan" className="aks-btn-secondary">Prompt Latihan</Link>
          <Link href="/misi" className="aks-btn-ghost">Praktik Jalur Badge</Link>
        </span>
      </div>
    </section>
  );
}

function ToolsBelajar({ title = "Tools Belajar", slugs = [] }: { title?: string; slugs?: string[] }) {
  const dipilih = slugs
    .map((slug) => TOOL_OPTIONS.find((t) => t.slug === slug))
    .filter((t): t is (typeof TOOL_OPTIONS)[number] => Boolean(t));
  const tampil = dipilih.length > 0
    ? dipilih
    : TOOL_OPTIONS.filter((t) => ["kbbi", "tesaurus", "kamus-bahasa", "cek-ejaan"].includes(t.slug));
  return (
    <section aria-label={title}>
      <Title href="/tools" hrefLabel="Semua Tools">{title}</Title>
      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {tampil.map((tool) => (
          <Link key={tool.slug} href={`/tools/${tool.slug}`} className="aks-card aks-card-pad flex min-h-[44px] items-center break-words font-semibold text-ink transition hover:border-ice/60 dark:text-white">{tool.name}</Link>
        ))}
      </div>
    </section>
  );
}

function Pengumuman({ title = "Pengumuman" }: { title?: string }) {
  const [teks, setTeks] = useState("");
  useEffect(() => {
    let cancelled = false;
    fetchAkspenHome()
      .then((cfg) => {
        if (!cancelled && cfg.announcement_visible) setTeks(cfg.announcement ?? "");
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, []);
  if (!teks.trim()) return null;
  return (
    <section aria-label={title}>
      <Title>{title}</Title>
      <p className="aks-card aks-card-pad mt-4 text-[15px] leading-7 text-ink/80 dark:text-white/80">{teks}</p>
    </section>
  );
}

export function BerandaBelajar() {
  const [sections, setSections] = useState<HomeSectionConfig[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetchHomeSections().then((data) => { if (!cancelled) setSections(data); }).catch(() => { /* konfigurasi gagal: pakai susunan bawaan */ });
    return () => { cancelled = true; };
  }, []);
  const render = (section: HomeSectionConfig) => {
    const title = section.titleId || undefined;
    switch (section.kind) {
      case "pengumuman": return <Pengumuman key={section.id} title={title} />;
      case "materi": return <MateriTerbaru key={section.id} title={title} limit={section.itemLimit || 8} slugs={section.sourceType === "manual" ? section.novelSlugs : []} />;
      case "badge": return <JalurBadge key={section.id} title={title} limit={section.itemLimit || 4} />;
      case "tanya_ai": return <TanyaAi key={section.id} title={title} />;
      case "praktik": return <Praktik key={section.id} title={title} />;
      case "tools": return <ToolsBelajar key={section.id} title={title} slugs={section.sourceType === "manual" ? section.novelSlugs : []} />;
      default: return null;
    }
  };
  return (
    <div className="w-full space-y-12 py-6 sm:py-10">
      <HeroBelajar />
      {sections === null ? <><MateriTerbaru /><JalurBadge /><TanyaAi /><Praktik /><ToolsBelajar /></> : sections.map(render)}
    </div>
  );
}
