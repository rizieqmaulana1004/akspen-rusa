"use client";

// Section Beranda AKSPEN dari konfigurasi admin (/admin):
// sambutan hero, pengumuman, materi pilihan/terbaru, event
// berjalan, novel pilihan member, sesuai urutan + visibilitas
// yang disimpan server-side.

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  fetchAkspenHome,
  fetchAkspenMaterials,
  type AkspenHomeConfig,
  type AkspenMaterial,
} from "@/lib/akspen";

function Title({ children }: { children: string }) {
  return (
    <div>
      <h2 className="aks-section-title">{children}</h2>
      <span aria-hidden="true" className="mt-2 block h-[2px] w-14 rounded-full bg-ice" />
    </div>
  );
}

export function AkspenHomeExtras() {
  const [config, setConfig] = useState<AkspenHomeConfig | null>(null);
  const [materials, setMaterials] = useState<AkspenMaterial[]>([]);

  useEffect(() => {
    let alive = true;
    Promise.all([fetchAkspenHome(), fetchAkspenMaterials()])
      .then(([cfg, mats]) => {
        if (!alive) return;
        setConfig(cfg);
        setMaterials(mats.materials.filter((m) => m.status === "published"));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  if (!config) return null;
  const featured =
    config.featured_material_slugs.length > 0
      ? config.featured_material_slugs
          .map((slug) => materials.find((m) => m.slug === slug))
          .filter((m): m is AkspenMaterial => Boolean(m))
      : materials.slice(0, 3);
  const heroMaterial = materials.find(
    (m) => m.slug === config.hero_material_slug,
  );
  const sections = [...config.sections]
    .filter((s) => s.visible)
    .sort((a, b) => a.sort - b.sort);

  return (
    <div className="space-y-10 py-8">
      <section className="aks-card relative overflow-hidden">
        <div className="aks-card-pad relative sm:p-7">
          <p className="aks-kicker">AKSPEN RUSA Community</p>
          <h2 className="aks-section-title mt-1.5 text-[30px] sm:text-[36px]">
            {config.hero_title}
          </h2>
          <span aria-hidden="true" className="mt-2.5 block h-[2px] w-14 rounded-full bg-ice" />
          <p className="mt-3 max-w-3xl text-[15px] leading-7 text-ink/75 dark:text-white/75">
            {config.hero_text}
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            {heroMaterial ? (
              <Link href="/materi" className="aks-btn-primary">
                Baca {heroMaterial.title}
              </Link>
            ) : (
              <Link href="/materi" className="aks-btn-primary">
                Lihat Materi
              </Link>
            )}
            {config.hero_novel_slug ? (
              <Link
                href={`/novel/${config.hero_novel_slug}`}
                className="aks-btn-secondary"
              >
                Novel Pilihan
              </Link>
            ) : null}
          </div>
        </div>
      </section>

      {sections.map((sec) => {
        if (sec.id === "pengumuman") {
          if (!config.announcement_visible || !config.announcement) return null;
          return (
            <section key={sec.id}>
              <Title>{sec.title}</Title>
              <p className="aks-card aks-card-pad mt-4 text-[15px] leading-7 text-ink/80 dark:text-white/80">
                {config.announcement}
              </p>
            </section>
          );
        }
        if (sec.id === "materi") {
          if (featured.length === 0) return null;
          return (
            <section key={sec.id}>
              <Title>{sec.title}</Title>
              <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {featured.map((m) => (
                  <article key={m.id} className="aks-card p-2">
                    <div className="flex h-full flex-col rounded-md border border-ink/10 p-4 dark:border-white/10 sm:p-5">
                      <p className="aks-kicker">{m.theme}</p>
                      <h3 className="mt-2 font-reader text-[21px] font-bold leading-tight text-ink dark:text-white">
                        {m.title}
                      </h3>
                      <p className="mt-2 flex-1 text-sm leading-6 text-ink/70 dark:text-white/70">
                        {m.summary}
                      </p>
                      <Link href="/materi" className="aks-btn-primary mt-4 w-full">
                        Baca materi
                      </Link>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          );
        }
        if (sec.id === "event") {
          if (!config.event_visible || !config.event_title) return null;
          return (
            <section key={sec.id}>
              <Title>{sec.title}</Title>
              <div className="aks-card aks-card-pad mt-4">
                <h3 className="font-reader text-[22px] font-bold text-ink dark:text-white">
                  {config.event_title}
                </h3>
                {config.event_text ? (
                  <p className="mt-2 max-w-3xl text-[15px] leading-7 text-ink/75 dark:text-white/75">
                    {config.event_text}
                  </p>
                ) : null}
                <Link href="/acara" className="aks-btn-secondary mt-4">
                  Lihat Event
                </Link>
              </div>
            </section>
          );
        }
        if (sec.id === "novel") {
          if (config.featured_novel_slugs.length === 0) return null;
          return (
            <section key={sec.id}>
              <Title>{sec.title}</Title>
              <div className="mt-4 flex flex-wrap gap-2">
                {config.featured_novel_slugs.map((slug) => (
                  <Link
                    key={slug}
                    href={`/novel/${slug}`}
                    className="inline-flex min-h-[44px] items-center rounded-full border border-ink/10 bg-white/70 px-4 text-sm font-semibold text-ink/80 backdrop-blur transition hover:border-ink/30 dark:border-white/10 dark:bg-graphite-surface/70 dark:text-white/85"
                  >
                    {slug.replace(/-/g, " ")}
                  </Link>
                ))}
              </div>
            </section>
          );
        }
        return null;
      })}
    </div>
  );
}
