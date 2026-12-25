"use client";

// Daftar Tools Belajar: /tools menampilkan kartu semua tool,
// tiap tool halaman sendiri di /tools/[slug].

import Link from "@/components/LocaleLink";
import { useEffect, useState, type ReactNode } from "react";
import { API_URL } from "@/lib/api";
import { EjaanSection, KbbiSection } from "@/components/KbbiTools";
import { GlossarySection } from "@/components/GlossaryTools";
import {
  TanyaAi,
  TextTools,
} from "@/components/ToolsBelajarClient";
import {
  AnalisisBabSection,
  AnalisisDialogAiSection,
  AnalisisNarasiSection,
  PromptLatihanAi,
} from "@/components/AiAnalysisTools";
import {
  KamusBahasaSection,
  KosakataSastraSection,
  NamaTokohSection,
  TesaurusSection,
  TranslateSection,
} from "@/components/ToolsExtra";

export interface ToolDef {
  slug: string;
  name: string;
  desc: string;
  icon: string;
  render: () => ReactNode;
}

export const TOOLS: ToolDef[] = [
  { slug: "tanya-ai", name: "Tanya AI", desc: "Tanya materi kepenulisan dan bahasa.", icon: "M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 1 1-7.6-12.7 8.38 8.38 0 0 1 3.8.9L21 3v8.5z", render: () => <TanyaAi /> },
  { slug: "kbbi", name: "Cek KBBI & Kata Baku", desc: "Makna, kelas kata, dan bentuk baku.", icon: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5z", render: () => <KbbiSection /> },
  { slug: "tesaurus", name: "Tesaurus", desc: "Sinonim dan antonim satu kata.", icon: "M8 3v18M8 7l-4 4 4 4M16 21V3M16 17l4-4-4-4", render: () => <TesaurusSection /> },
  { slug: "kamus-bahasa", name: "Kamus Bahasa Dunia", desc: "Arti, kelas kata, contoh, padanan.", icon: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z", render: () => <KamusBahasaSection /> },
  { slug: "translate", name: "Translate", desc: "Terjemahkan teks antar bahasa dunia.", icon: "M5 8h14M12 5v3c0 4-2.5 7.5-6 9M8 13c1.5 2.5 4 4.5 7 5.5M14 21l4-9 4 9M15.5 17.5h5", render: () => <TranslateSection /> },
  { slug: "kosakata-sastra", name: "Kosakata Sastra", desc: "Kata sastra, makna, contoh kalimat.", icon: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z", render: () => <KosakataSastraSection /> },
  { slug: "kamus-istilah", name: "Kamus Istilah Kepenulisan", desc: "POV, dialog tag, klimaks, dan lainnya.", icon: "M5 4h11l3 3v13H5zM9 9h6M9 13h4", render: () => <GlossarySection /> },
  { slug: "cek-ejaan", name: "Cek Ejaan PUEBI/EYD", desc: "Kata baku, di-/ke-, kapital, tanda baca.", icon: "M20 6L9 17l-5-5", render: () => <EjaanSection /> },
  { slug: "hitung-kata", name: "Hitung Kata & Kata Berulang", desc: "Statistik draf dan kata yang berulang.", icon: "M4 6h16M4 12h16M4 18h10", render: () => <TextTools /> },
  { slug: "analisis-bab", name: "Analisis Bab", desc: "Struktur, ritme, hook bab dinilai AI.", icon: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5z", render: () => <AnalisisBabSection /> },
  { slug: "analisis-dialog", name: "Analisis Dialog & Narasi", desc: "Porsi dialog lokal, kualitas dinilai AI.", icon: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z", render: () => <AnalisisDialogAiSection /> },
  { slug: "analisis-narasi", name: "Analisis Narasi", desc: "POV, deskripsi, ritme dinilai AI.", icon: "M4 6h16M4 12h16M4 18h10", render: () => <AnalisisNarasiSection /> },
  { slug: "nama-tokoh", name: "Generator Nama Tokoh", desc: "Nama acak buat tokohmu.", icon: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", render: () => <NamaTokohSection /> },
  { slug: "prompt-latihan", name: "Prompt Latihan", desc: "Prompt lokal atau dibuat AI.", icon: "M13 2L3 14h7l-1 8 10-12h-7z", render: () => <PromptLatihanAi /> },
];

function useToolsConfig() {
  const [cfg, setCfg] = useState<{ slug: string; visible: boolean; sort: number }[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch(`${API_URL}/api/v1/akspen-tools-config`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled) setCfg(d?.tools ?? []); })
      .catch(() => { if (!cancelled) setCfg([]); });
    return () => { cancelled = true; };
  }, []);
  if (!cfg || cfg.length === 0) return TOOLS;
  const order = new Map(cfg.map((c) => [c.slug, c]));
  return TOOLS.filter((t) => order.get(t.slug)?.visible !== false)
    .sort((a, b) => (order.get(a.slug)?.sort ?? 999) - (order.get(b.slug)?.sort ?? 999));
}

export function ToolsIndex() {
  const tools = useToolsConfig();
  return (
    <div className="mx-auto w-full max-w-5xl pb-10 pt-6 sm:py-10 lg:pb-4">
      <header>
        <p className="aks-kicker">AKSPEN RUSA · Tools Belajar</p>
        <h1 className="aks-section-title mt-1.5 text-[32px] sm:text-[38px]">Tools Belajar</h1>
        <span aria-hidden="true" className="mt-2.5 block h-[2px] w-14 rounded-full bg-ice" />
        <p className="mt-3 max-w-2xl text-sm leading-6 text-ink/65 dark:text-white/65">
          Alat bantu belajar dan latihan menulis. Pilih satu.
        </p>
      </header>
      <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {tools.map((tool) => (
          <Link key={tool.slug} href={`/tools/${tool.slug}`}
            className="aks-card aks-card-pad group block h-full transition hover:-translate-y-0.5">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
                <path d={tool.icon} />
              </svg>
            </span>
            <span className="mt-3 block break-words font-bold">{tool.name}</span>
            <span className="mt-1 line-clamp-2 text-sm leading-6 text-ink/65 dark:text-white/65">
              {tool.desc}
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}

export function ToolPage({ slug }: { slug: string }) {
  const tools = useToolsConfig();
  const tool = tools.find((t) => t.slug === slug);
  if (!tool) {
    return (
      <div className="aks-empty mx-auto my-16 max-w-lg">
        <h1 className="aks-page-title">Tool tidak ditemukan</h1>
        <Link href="/tools" className="aks-btn-primary mt-7">← Semua Tools</Link>
      </div>
    );
  }
  const others = tools.filter((t) => t.slug !== slug);
  return (
    <div className="mx-auto w-full max-w-5xl pb-10 pt-6 sm:py-10 lg:pb-4">
      <Link href="/tools" className="aks-btn-ghost aks-btn-sm -ml-3 mb-4 inline-flex">
        ← Semua Tools
      </Link>
      {tool.render()}
      <nav aria-label="Tools lain" className="mt-12 border-t border-ink/10 pt-6 dark:border-white/10">
        <h2 className="text-sm font-bold">Tools Lain</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {others.map((t) => (
            <Link key={t.slug} href={`/tools/${t.slug}`}
              className="aks-pill max-w-full">
              {t.name}
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}
