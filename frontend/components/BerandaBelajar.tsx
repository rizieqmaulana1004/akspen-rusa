"use client";

// Beranda AKSPEN RUSA, arah belajar penuh (pivot 2026-12-25):
// hero belajar, materi terbaru, jalur badge, Tanya AI, dan
// praktik. Tanpa novel, tanpa peringkat, tanpa cover novel.
// Section (termasuk Pengumuman) dirender sesuai konfigurasi
// admin satu panel Beranda: isi, urutan, tampil/sembunyi.

import Link from "@/components/LocaleLink";
import { useEffect, useState, type ReactNode } from "react";
import { MateriCard } from "@/components/MateriCard";
import { AkspenNovelCard } from "@/components/AkspenNovel";
import { fetchAkspenNovelsPage, type AkspenNovel } from "@/lib/akspenNovel";
import {
  akspenImageUrl,
  fetchAkspenHome,
  fetchAkspenMaterials,
  type AkspenMaterial,
} from "@/lib/akspen";
import { TOOL_OPTIONS } from "@/lib/toolsList";
import type { BadgePath } from "@/lib/akspenUjian";
import { useAuth } from "@/lib/auth";
import { fetchHomeSections, type HomeSectionConfig } from "@/lib/api";
import { variantImageSrc, variantSrcSet } from "@/lib/optimizedImage";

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
  const [heroImage, setHeroImage] = useState("/hero-akspen.webp");
  const [heroVariantFailed, setHeroVariantFailed] = useState<string | null>(null);
  const [heroAnimation, setHeroAnimation] = useState("sakura");
  const [heroCfg, setHeroCfg] = useState<{title:string;text:string;buttons:{label:string;link:string;visible:boolean}[]}|null>(null);
  useEffect(() => {
    let cancelled = false;
    fetchAkspenHome()
      .then((cfg) => {
        if (cancelled) return;
        if (cfg.hero_image_url) setHeroImage(akspenImageUrl(cfg.hero_image_url));
        if (cfg.hero_animation) setHeroAnimation(cfg.hero_animation);
        setHeroCfg({ title: cfg.hero_title || "", text: cfg.hero_text || "", buttons: [
          { label: cfg.hero_button1_label || "Mulai dari Materi", link: cfg.hero_button1_link || "/materi", visible: cfg.hero_button1_visible !== false },
          { label: cfg.hero_button2_label || "Studio Sastra", link: cfg.hero_button2_link || "/studio/writer", visible: cfg.hero_button2_visible !== false },
          { label: cfg.hero_button3_label || "Tools Belajar", link: cfg.hero_button3_link || "/tools", visible: cfg.hero_button3_visible !== false },
        ]});
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  return (
    <section
      aria-labelledby="beranda-hero-title"
      className="relative overflow-hidden rounded-[28px] bg-[#071a33] px-5 py-6 text-white dark:bg-[#041426] sm:px-10 sm:py-10"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={
          heroVariantFailed !== heroImage
            ? (variantImageSrc(heroImage, 960) ?? heroImage)
            : heroImage
        }
        srcSet={
          heroVariantFailed !== heroImage
            ? variantSrcSet(heroImage, [480, 960], 1600)
            : undefined
        }
        sizes="100vw"
        alt=""
        aria-hidden="true"
        fetchPriority="high"
        onError={() => {
          // Varian gagal -> berkas asli hero (lokal/R2 sama).
          if (variantImageSrc(heroImage, 960)) {
            setHeroVariantFailed(heroImage);
          }
        }}
        className="pointer-events-none absolute inset-0 h-full w-full object-cover object-[78%_center] sm:object-[72%_center]"
      />
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#041426]/92 via-[#071a33]/72 to-transparent dark:from-[#020814]/94 dark:via-[#041426]/78" />
      {heroAnimation !== "mati" ? (
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        {[
          [6, 0, 11], [16, 2.4, 8], [28, 1.2, 12], [42, 3.6, 9],
          [57, 0.8, 11], [69, 2.9, 8], [81, 1.7, 12], [92, 4.2, 9],
          [11, 1.5, 7], [35, 4.8, 8], [64, 1.1, 7], [87, 3.3, 8],
        ].map(([left, delay, size], i) => {
          if (heroAnimation === "hujan") return <span key={i} className="aks-hero-rain" style={{ left: `${left}%`, animationDelay: `${delay * 0.22}s` }} />;
          if (heroAnimation === "salju") return <span key={i} className="aks-hero-snow" style={{ left: `${left}%`, animationDelay: `${delay}s`, width: size * 0.55, height: size * 0.55 }} />;
          if (heroAnimation === "bintang") return <span key={i} className="aks-hero-star" style={{ left: `${left}%`, top: `${8 + (i * 13) % 62}%`, animationDelay: `${delay * 0.5}s`, width: 3 + size * 0.25, height: 3 + size * 0.25 }} />;
          if (heroAnimation === "kembang-api") return i % 3 === 0 ? <span key={i} className="aks-hero-firework" style={{ left: `${left}%`, top: `${18 + (i * 17) % 45}%`, animationDelay: `${delay * 0.7}s` }} /> : null;
          return <span key={i} className="aks-sakura-petal" style={{ left: `${left}%`, animationDelay: `${delay}s`, width: size, height: size * 0.72 }} />;
        })}
      </span>) : null}
      <div className="relative max-w-[62%] sm:max-w-[58%]">
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-sky-300 sm:text-[13px]">
          AKSPEN RUSA<span className="hidden sm:inline"> · Komunitas Aksara Pena Seluruh Indonesia</span>
        </p>
        <h1
          id="beranda-hero-title"
          className="mt-3 break-words font-reader text-[27px] font-bold leading-[1.12] drop-shadow-[0_2px_10px_rgba(0,0,0,0.45)] sm:text-[46px]"
        >
          {heroCfg?.title || (user
            ? `Lanjut belajar, ${user.displayName.split(/\s+/)[0]}.`
            : "Belajar menulis, selangkah demi selangkah.")}
        </h1>
        <p className="mt-3 max-w-2xl text-[14px] leading-6 text-white/90 sm:text-base sm:leading-7">
          {heroCfg?.text || "Materi, jalur badge, dan praktik buat belajar menulis."}
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-2 sm:mt-6">
          {(heroCfg?.buttons ?? [
            { label: "Mulai dari Materi", link: "/materi", visible: true },
            { label: "Studio Sastra", link: "/studio/writer", visible: true },
            { label: "Tools Belajar", link: "/tools", visible: true },
          ]).map((b, i) => b.visible ? (
            <Link key={i} href={b.link} className={i === 0 ? "aks-btn-primary !bg-sky-400 px-4 !text-[#062033] hover:!bg-sky-300 sm:px-5" : i === 1 ? "inline-flex min-h-[44px] items-center rounded-full border border-white/50 bg-[#041426]/35 px-4 text-sm font-semibold text-white backdrop-blur transition hover:bg-white/10" : "hidden min-h-[44px] items-center text-sm font-semibold text-white/90 underline-offset-4 transition hover:text-white hover:underline sm:inline-flex"}>
              {b.label}
            </Link>
          ) : null)}
        </div>
      </div>
    </section>
  );
}

function MateriTerbaru({ title = "Materi Terbaru", limit = 8, slugs = [] }: { title?: string; limit?: number; slugs?: string[] }) {
  const [materials, setMaterials] = useState<AkspenMaterial[] | null>(null);
  const [error, setError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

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
  }, [limit, slugs.join(","), reloadKey]);

  let body: ReactNode;
  if (error) {
    body = (
      <div role="alert" className="mt-4 flex flex-wrap items-center gap-3">
        <p className="text-sm text-ink/65 dark:text-white/65">Materi terbaru belum bisa dimuat.</p>
        <button type="button" className="aks-btn-secondary" onClick={() => { setError(false); setMaterials(null); setReloadKey((k) => k + 1); }}>Coba Lagi</button>
      </div>
    );
  } else if (materials === null) {
    body = (
      <div role="status" aria-label="Memuat materi terbaru" className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <span key={i} aria-hidden="true" className="block overflow-hidden rounded-2xl border border-ink/10 bg-white dark:border-white/10 dark:bg-graphite-surface">
            <span className="aks-skeleton block aspect-[2/3] w-full rounded-none" />
            <span className="block px-3 pb-3 pt-2.5">
              <span className="aks-skeleton block h-[42px] w-full" />
              <span className="aks-skeleton mt-1.5 block h-[18px] w-2/3" />
              <span className="aks-skeleton mt-3 block h-[20px] w-1/2" />
              <span className="aks-skeleton mt-1.5 block h-[20px] w-3/5" />
            </span>
          </span>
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

function NovelMember({ title = "Novel Member", limit = 8, slugs = [] }: { title?: string; limit?: number; slugs?: string[] }) {
  const [novels, setNovels] = useState<AkspenNovel[] | null>(null);
  const [error, setError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetchAkspenNovelsPage({ sort: "latest", limit: 60 })
      .then((page) => {
        if (cancelled) return;
        const tampil = slugs.length > 0
          ? slugs
              .map((slug) => page.novels.find((n) => n.slug === slug))
              .filter((n): n is AkspenNovel => Boolean(n))
              .slice(0, limit)
          : page.novels.slice(0, limit);
        setNovels(tampil);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [limit, slugs.join(","), reloadKey]);

  let body: ReactNode;
  if (error) {
    body = (
      <div role="alert" className="mt-4 flex flex-wrap items-center gap-3">
        <p className="text-sm text-ink/65 dark:text-white/65">Novel member belum bisa dimuat.</p>
        <button type="button" className="aks-btn-secondary" onClick={() => { setError(false); setNovels(null); setReloadKey((k) => k + 1); }}>Coba Lagi</button>
      </div>
    );
  } else if (novels === null) {
    body = (
      <div role="status" aria-label="Memuat novel member" className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <span key={i} aria-hidden="true" className="block overflow-hidden rounded-2xl border border-ink/10 bg-white dark:border-white/10 dark:bg-graphite-surface">
            <span className="aks-skeleton block aspect-[2/3] w-full rounded-none" />
            <span className="block px-3 pb-3 pt-2.5">
              <span className="aks-skeleton block h-[42px] w-full" />
              <span className="aks-skeleton mt-1.5 block h-[18px] w-2/3" />
              <span className="aks-skeleton mt-3 block h-[20px] w-1/2" />
            </span>
          </span>
        ))}
      </div>
    );
  } else if (novels.length === 0) {
    body = (
      <p className="mt-4 max-w-2xl text-sm leading-6 text-ink/65 dark:text-white/65">
        Belum ada novel terbit. Terbitkan karyamu dari Studio Sastra.
      </p>
    );
  } else {
    body = (
      <ul className="aks-stagger mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
        {novels.map((novel) => (
          <li key={novel.id} className="min-w-0">
            <AkspenNovelCard novel={novel} />
          </li>
        ))}
      </ul>
    );
  }

  return (
    <section aria-label={title}>
      <Title href="/novel" hrefLabel="Semua Novel">{title}</Title>
      {body}
    </section>
  );
}

function JalurBadge({ title = "Jalur Badge", limit = 4 }: { title?: string; limit?: number }) {
  const { user, loading: authLoading } = useAuth();
  const [paths, setPaths] = useState<BadgePath[] | null>(null);
  const [error, setError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (authLoading || !user) return;
    let cancelled = false;
    // Dynamic import: guest (mayoritas kunjungan pertama)
    // tidak mengunduh/parse chunk ujian hanya untuk section
    // badge yang isinya ajakan masuk.
    import("@/lib/akspenUjian")
      .then(({ fetchBadgePaths }) => fetchBadgePaths())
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
  }, [authLoading, user?.id, reloadKey]);

  let body: ReactNode;
  if (!authLoading && !user) {
    body = (
      <div className="aks-card aks-card-pad mt-4 flex flex-wrap items-center justify-between gap-4">
        <p className="max-w-xl text-sm leading-6 text-ink/75 dark:text-white/75">
          Baca materi, lulus tes, kerjakan praktik, dapat badge.
        </p>
        <span className="flex shrink-0 flex-wrap gap-2">
          <Link href="/login?next=/misi" className="aks-btn-primary">
            Masuk
          </Link>
          <Link href="/register?next=/misi" className="aks-btn-secondary">
            Daftar
          </Link>
        </span>
      </div>
    );
  } else if (error) {
    body = (
      <div role="alert" className="mt-4 flex flex-wrap items-center gap-3">
        <p className="text-sm text-ink/65 dark:text-white/65">Jalur badge belum bisa dimuat.</p>
        <button type="button" className="aks-btn-secondary" onClick={() => { setError(false); setPaths(null); setReloadKey((k) => k + 1); }}>Coba Lagi</button>
      </div>
    );
  } else if (paths === null) {
    body = (
      <p role="status" className="mt-4 text-sm font-semibold text-ink/70 dark:text-white/65">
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
    : TOOL_OPTIONS.filter((t) => ["tanya-ai", "kbbi", "tesaurus", "kamus-bahasa", "cek-ejaan"].includes(t.slug));
  return (
    <section aria-label={title}>
      <Title href="/tools" hrefLabel="Semua Tools">{title}</Title>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {tampil.map((tool) => (
          <Link key={tool.slug} href={`/tools/${tool.slug}`} className="aks-card aks-card-pad flex min-h-[44px] flex-col items-start gap-2.5 break-words font-semibold text-ink transition hover:-translate-y-0.5 hover:border-ice/60 dark:text-white">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5"><path d={tool.icon} /></svg>
            </span>
            <span className="min-w-0">{tool.name}</span>
          </Link>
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
    fetchHomeSections().then((data) => { if (!cancelled && data.length > 0) setSections(data); }).catch(() => { /* konfigurasi gagal: pakai susunan bawaan */ });
    return () => { cancelled = true; };
  }, []);
  const render = (section: HomeSectionConfig, key: string) => {
    const title = section.titleId || undefined;
    switch (section.kind) {
      case "pengumuman": return <Pengumuman key={key} title={title} />;
      case "materi": return <MateriTerbaru key={key} title={title} limit={section.itemLimit || 8} slugs={section.sourceType === "manual" ? section.novelSlugs : []} />;
      case "novel": return <NovelMember key={key} title={title} limit={section.itemLimit || 8} slugs={section.sourceType === "manual" ? section.novelSlugs : []} />;
      case "badge": return <JalurBadge key={key} title={title} limit={section.itemLimit || 4} />;
      case "tanya_ai": return <TanyaAi key={key} title={title} />;
      case "praktik": return <Praktik key={key} title={title} />;
      case "tools": return <ToolsBelajar key={key} title={title} slugs={section.sourceType === "manual" ? section.novelSlugs : []} />;
      default: return null;
    }
  };
  return (
    <div className="w-full space-y-12 py-6 sm:py-10">
      <HeroBelajar />
      {sections === null ? <><MateriTerbaru key="materi" /><NovelMember key="novel" /><JalurBadge key="badge" /><TanyaAi key="tanya_ai" /><Praktik key="praktik" /><ToolsBelajar key="tools" /></> : (() => {
          // Key stabil per kind (kemunculan pertama = key
          // susunan bawaan, jadi tidak remount); kind ganda
          // dari konfigurasi admin tetap unik.
          const seen = new Map<string, number>();
          return sections.map((section) => {
            const n = seen.get(section.kind) ?? 0;
            seen.set(section.kind, n + 1);
            return render(section, n === 0 ? section.kind : `${section.kind}-${n}`);
          });
        })()}
    </div>
  );
}
