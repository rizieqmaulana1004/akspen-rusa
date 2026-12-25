"use client";

// Section Beranda AKSPEN dari konfigurasi admin (/admin):
// pengumuman dan event berjalan, sesuai urutan + visibilitas
// yang disimpan server-side. Pivot belajar 2026-12-25: section
// novel pilihan member dihapus total; hero/materi terbaru/
// jalur badge/Tanya AI/praktik dirender BerandaBelajar.
// Config lama yang masih mengisi field sambutan/novel
// dibersihkan normalizeAkspenHomeConfig sebelum sampai ke
// sini, dan section di luar pengumuman/event tidak dirender.

import { useEffect, useState, type ReactNode } from "react";
import Link from "@/components/LocaleLink";
import { fetchAkspenHome, type AkspenHomeConfig } from "@/lib/akspen";
import { liveAkspenHomeSections } from "@/lib/akspenHome";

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

  useEffect(() => {
    let alive = true;
    fetchAkspenHome()
      .then((cfg) => {
        if (alive) setConfig(cfg);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  if (!config) return null;
  const sections = liveAkspenHomeSections(config.sections).filter(
    (s) => s.visible,
  );

  const rendered: ReactNode[] = [];
  for (const sec of sections) {
    if (sec.id === "pengumuman") {
      if (!config.announcement_visible || !config.announcement) continue;
      rendered.push(
        <section key={sec.id}>
          <Title>{sec.title}</Title>
          <p className="aks-card aks-card-pad mt-4 text-[15px] leading-7 text-ink/80 dark:text-white/80">
            {config.announcement}
          </p>
        </section>,
      );
    } else if (sec.id === "event") {
      if (!config.event_visible || !config.event_title) continue;
      rendered.push(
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
        </section>,
      );
    }
  }

  if (rendered.length === 0) return null;
  return <div className="space-y-10 py-8">{rendered}</div>;
}
