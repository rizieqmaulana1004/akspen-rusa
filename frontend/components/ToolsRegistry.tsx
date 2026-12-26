"use client";

// Daftar Tools Belajar: /tools menampilkan kartu semua tool,
// tiap tool halaman sendiri di /tools/[slug].

import Link from "@/components/LocaleLink";
import { useEffect, useState, type ReactNode } from "react";
import { API_URL } from "@/lib/api";
import { TOOL_OPTIONS } from "@/lib/toolsList";
import { EjaanSection, KbbiSection } from "@/components/KbbiTools";
import { GlossarySection } from "@/components/GlossaryTools";
import {
  TanyaAi,
  TextTools,
} from "@/components/ToolsBelajarClient";
import { RiwayatAnalisisSection } from "@/components/AnalysisHistory";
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

const TOOL_RENDER: Record<string, () => ReactNode> = {
  "tanya-ai": () => <TanyaAi />,
  kbbi: () => <KbbiSection />,
  tesaurus: () => <TesaurusSection />,
  "kamus-bahasa": () => <KamusBahasaSection />,
  translate: () => <TranslateSection />,
  "kosakata-sastra": () => <KosakataSastraSection />,
  "kamus-istilah": () => <GlossarySection />,
  "cek-ejaan": () => <EjaanSection />,
  "hitung-kata": () => <TextTools />,
  "analisis-bab": () => <AnalisisBabSection />,
  "analisis-dialog": () => <AnalisisDialogAiSection />,
  "analisis-narasi": () => <AnalisisNarasiSection />,
  "riwayat-analisis": () => <RiwayatAnalisisSection />,
  "nama-tokoh": () => <NamaTokohSection />,
  "prompt-latihan": () => <PromptLatihanAi />,
};

// Nama/deskripsi/ikon/urutan satu sumber lib/toolsList, sama
// di Beranda, HP, dan desktop.
export const TOOLS: ToolDef[] = TOOL_OPTIONS.map((t) => ({
  ...t,
  render: TOOL_RENDER[t.slug],
}));

// Tools Lain hanya menampilkan yang relevan dengan tool yang sedang dibuka,
// bukan semua tool. Urutan = paling relevan dulu; diambil 6 teratas yang tampil.
const RELATED_TOOLS: Record<string, string[]> = {
  "tanya-ai": ["analisis-bab", "analisis-dialog", "analisis-narasi", "prompt-latihan", "kamus-istilah", "kosakata-sastra", "nama-tokoh", "cek-ejaan"],
  kbbi: ["tesaurus", "cek-ejaan", "kosakata-sastra", "kamus-istilah", "kamus-bahasa", "translate", "tanya-ai", "hitung-kata"],
  tesaurus: ["kbbi", "kosakata-sastra", "kamus-istilah", "cek-ejaan", "kamus-bahasa", "translate", "tanya-ai", "hitung-kata"],
  "kamus-bahasa": ["translate", "kbbi", "tesaurus", "kosakata-sastra", "kamus-istilah", "cek-ejaan", "tanya-ai", "hitung-kata"],
  translate: ["kamus-bahasa", "kbbi", "tesaurus", "kosakata-sastra", "kamus-istilah", "cek-ejaan", "tanya-ai", "hitung-kata"],
  "kosakata-sastra": ["tesaurus", "kbbi", "kamus-istilah", "cek-ejaan", "nama-tokoh", "prompt-latihan", "tanya-ai", "kamus-bahasa"],
  "kamus-istilah": ["kosakata-sastra", "kbbi", "tesaurus", "cek-ejaan", "tanya-ai", "analisis-bab", "prompt-latihan", "hitung-kata"],
  "cek-ejaan": ["kbbi", "tesaurus", "kamus-istilah", "kosakata-sastra", "hitung-kata", "tanya-ai", "analisis-narasi", "kamus-bahasa"],
  "hitung-kata": ["analisis-bab", "analisis-dialog", "analisis-narasi", "cek-ejaan", "kbbi", "tanya-ai", "prompt-latihan", "kamus-istilah"],
  "analisis-bab": ["riwayat-analisis", "analisis-dialog", "analisis-narasi", "hitung-kata", "tanya-ai", "prompt-latihan", "kamus-istilah", "nama-tokoh", "kosakata-sastra"],
  "analisis-dialog": ["riwayat-analisis", "analisis-narasi", "analisis-bab", "hitung-kata", "tanya-ai", "kosakata-sastra", "kamus-istilah", "prompt-latihan", "nama-tokoh"],
  "analisis-narasi": ["riwayat-analisis", "analisis-dialog", "analisis-bab", "hitung-kata", "kosakata-sastra", "tanya-ai", "kamus-istilah", "cek-ejaan", "prompt-latihan"],
  "riwayat-analisis": ["analisis-bab", "analisis-dialog", "analisis-narasi", "hitung-kata", "tanya-ai", "prompt-latihan", "kamus-istilah", "kosakata-sastra"],
  "nama-tokoh": ["prompt-latihan", "kosakata-sastra", "kamus-istilah", "tanya-ai", "analisis-bab", "analisis-dialog", "kamus-bahasa", "tesaurus"],
  "prompt-latihan": ["nama-tokoh", "analisis-bab", "analisis-dialog", "analisis-narasi", "tanya-ai", "kosakata-sastra", "kamus-istilah", "hitung-kata"],
};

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
  const canonical = new Map(TOOLS.map((t, i) => [t.slug, i]));
  return TOOLS.filter((t) => order.get(t.slug)?.visible !== false)
    .sort((a, b) =>
      (order.get(a.slug)?.sort ?? 999) - (order.get(b.slug)?.sort ?? 999) ||
      (canonical.get(a.slug) ?? 0) - (canonical.get(b.slug) ?? 0));
}

function ToolCard({ tool }: { tool: ToolDef }) {
  return (
    <Link href={`/tools/${tool.slug}`}
      className="aks-card group flex aspect-square flex-col items-center justify-center gap-2 p-2 text-center transition hover:-translate-y-0.5 sm:gap-3 sm:p-4">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright sm:h-12 sm:w-12">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5 sm:h-6 sm:w-6">
          <path d={tool.icon} />
        </svg>
      </span>
      <span className="block break-words text-[11px] font-bold leading-tight sm:text-sm sm:leading-snug">{tool.name}</span>
    </Link>
  );
}

export function ToolsIndex() {
  const tools = useToolsConfig();
  return (
    <div className="mx-auto w-full max-w-5xl pb-10 pt-6 sm:py-10 lg:pb-4">
      <header>
        <p className="aks-kicker">AKSPEN RUSA · Tools Belajar</p>
        <h1 className="aks-section-title mt-1.5 text-[32px] sm:text-[38px]">Tools Belajar</h1>
        <span aria-hidden="true" className="mt-2.5 block h-[2px] w-14 rounded-full bg-ice" />
      </header>
      <div className="mt-6 grid grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-3 lg:grid-cols-5">
        {tools.map((tool) => (
          <ToolCard key={tool.slug} tool={tool} />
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
        <h1 className="aks-page-title">Tool tidak ditemukan (404)</h1>
        <p className="aks-page-sub">Tool ini tidak ada atau sedang disembunyikan admin.</p>
        <span className="mt-7 flex flex-wrap justify-center gap-2">
          <Link href="/tools" className="aks-btn-primary">Semua Tools</Link>
          <Link href="/" className="aks-btn-secondary">Kembali ke Beranda</Link>
        </span>
      </div>
    );
  }
  // Tanya AI full layar kayak WhatsApp (Rizieq, 2026-12-26):
  // tanpa wrapper, tanpa Tools Lain; AppShell juga melepas
  // navbar/footer/bottom nav di route ini.
  if (slug === "tanya-ai") return <>{tool.render()}</>;
  const relatedSlugs = RELATED_TOOLS[slug] ?? [];
  const others = relatedSlugs
    .map((relatedSlug) => tools.find((t) => t.slug === relatedSlug))
    .filter((t): t is ToolDef => Boolean(t))
    .slice(0, 6);
  return (
    <div className="mx-auto w-full max-w-5xl pb-10 pt-6 sm:py-10 lg:pb-4">
      {tool.render()}
      {others.length > 0 && (
        <nav aria-label="Tools lain" className="mt-12 border-t border-ink/10 pt-6 dark:border-white/10">
          <h2 className="text-sm font-bold">Tools Lain</h2>
          <div className="mt-3 grid grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-3 lg:grid-cols-5">
            {others.map((t) => (
              <ToolCard key={t.slug} tool={t} />
            ))}
          </div>
        </nav>
      )}
    </div>
  );
}
