"use client";

// Daftar Tools Belajar: /tools menampilkan kartu semua tool,
// tiap tool halaman sendiri di /tools/[slug].

import Link from "@/components/LocaleLink";
import { useEffect, useState, type ReactNode } from "react";
import { API_URL } from "@/lib/api";
import {
  fuzzyFilter, loadToolFavorites, loadToolHistory, recordToolVisit,
  saveToolFavorites, toggleFavorite,
} from "@/lib/toolShell";
import { TOOL_CATEGORIES, TOOL_OPTIONS, type ToolCategory } from "@/lib/toolsList";
import { ToolFilterBar } from "@/components/ToolFilter";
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
import { CekPovSection, JudulBlurbSection, KemiripanTeksSection, KonsistensiTokohSection, OutlineBeatSection, PlotHoleSection, ShowDontTellSection } from "@/components/KepenulisanTools";
import { PuisiSection, StrukturKalimatSection, TataBahasaSection, UngkapanSection } from "@/components/BahasaSastraTools";
import { FonetikIpaSection, KonjugasiSection, KoreksiKalimatSection, TesCefrSection } from "@/components/BahasaAsingTools";
import { FlashcardSrsSection } from "@/components/FlashcardTools";
import { AREA_G_TOOL_COMPONENTS } from "@/components/AreaGTools";
import { AREA_H_TOOL_COMPONENTS } from "@/components/AreaHTools";
import {
  KamusBahasaSection,
  KosakataSastraSection,
  NamaTokohSection,
  TesaurusSection,
  TranslateSection,
} from "@/components/ToolsExtra";

export interface ToolDef {
  slug: string;
  category: ToolCategory;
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
  "cek-kemiripan": () => <KemiripanTeksSection />,
  "konsistensi-tokoh": () => <KonsistensiTokohSection />,
  "plot-hole": () => <PlotHoleSection />,
  "show-dont-tell": () => <ShowDontTellSection />,
  "cek-pov": () => <CekPovSection />,
  "judul-blurb": () => <JudulBlurbSection />,
  "outline-beat": () => <OutlineBeatSection />,
  "tata-bahasa": () => <TataBahasaSection />,
  "struktur-kalimat": () => <StrukturKalimatSection />,
  "idiom-peribahasa-majas": () => <UngkapanSection />,
  puisi: () => <PuisiSection />,
  "fonetik-ipa": () => <FonetikIpaSection />,
  konjugasi: () => <KonjugasiSection />,
  "tes-cefr": () => <TesCefrSection />,
  "koreksi-kalimat": () => <KoreksiKalimatSection />,
  "flashcard-srs": () => <FlashcardSrsSection />,
  ...AREA_G_TOOL_COMPONENTS,
  ...AREA_H_TOOL_COMPONENTS,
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
  "cek-kemiripan": ["analisis-bab", "show-dont-tell", "cek-pov", "hitung-kata", "riwayat-analisis", "tanya-ai"],
  "konsistensi-tokoh": ["plot-hole", "outline-beat", "nama-tokoh", "analisis-bab", "cek-pov", "riwayat-analisis"],
  "plot-hole": ["outline-beat", "konsistensi-tokoh", "analisis-bab", "judul-blurb", "prompt-latihan", "riwayat-analisis"],
  "show-dont-tell": ["cek-pov", "analisis-narasi", "analisis-dialog", "hitung-kata", "kosakata-sastra", "riwayat-analisis"],
  "cek-pov": ["show-dont-tell", "analisis-narasi", "konsistensi-tokoh", "kamus-istilah", "analisis-bab", "riwayat-analisis"],
  "judul-blurb": ["outline-beat", "plot-hole", "prompt-latihan", "analisis-bab", "nama-tokoh", "tanya-ai"],
  "outline-beat": ["plot-hole", "judul-blurb", "konsistensi-tokoh", "prompt-latihan", "analisis-bab", "nama-tokoh"],
  "tata-bahasa": ["struktur-kalimat", "cek-ejaan", "kbbi", "tesaurus", "idiom-peribahasa-majas", "tanya-ai"],
  "struktur-kalimat": ["tata-bahasa", "cek-ejaan", "kbbi", "show-dont-tell", "hitung-kata", "tanya-ai"],
  "idiom-peribahasa-majas": ["puisi", "kosakata-sastra", "tesaurus", "kbbi", "tata-bahasa", "prompt-latihan"],
  puisi: ["idiom-peribahasa-majas", "kosakata-sastra", "hitung-kata", "prompt-latihan", "tesaurus", "tanya-ai"],
  "fonetik-ipa": ["konjugasi", "kamus-bahasa", "flashcard-srs", "koreksi-kalimat", "tes-cefr", "translate"],
  konjugasi: ["fonetik-ipa", "koreksi-kalimat", "kamus-bahasa", "flashcard-srs", "tes-cefr", "translate"],
  "tes-cefr": ["flashcard-srs", "koreksi-kalimat", "fonetik-ipa", "konjugasi", "kamus-bahasa", "tanya-ai"],
  "koreksi-kalimat": ["konjugasi", "fonetik-ipa", "tes-cefr", "translate", "kamus-bahasa", "flashcard-srs"],
  "flashcard-srs": ["tes-cefr", "kamus-bahasa", "fonetik-ipa", "konjugasi", "koreksi-kalimat", "kosakata-sastra"],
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

function ToolCard({ tool, favorite, onToggleFavorite }: {
  tool: ToolDef;
  favorite?: boolean;
  onToggleFavorite?: (slug: string) => void;
}) {
  return (
    <div className="relative">
      {onToggleFavorite ? (
        <button type="button"
          aria-label={favorite
            ? `Hapus ${tool.name} dari favorit`
            : `Favoritkan ${tool.name}`}
          aria-pressed={Boolean(favorite)}
          onClick={() => onToggleFavorite(tool.slug)}
          className="absolute right-1 top-1 z-10 flex h-11 w-11 items-center justify-center rounded-full text-base text-ink/70 transition hover:text-ice-deep dark:text-white/65 dark:hover:text-ice-bright">
          <span aria-hidden="true">{favorite ? "★" : "☆"}</span>
        </button>
      ) : null}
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
    </div>
  );
}

export function ToolsIndex() {
  const tools = useToolsConfig();
  const [query, setQuery] = useState("");
  // "" = Semua Kategori (bawaan, tidak dihitung filter aktif).
  const [categoryFilter, setCategoryFilter] = useState<string>("");
  const [sort, setSort] = useState<string>("bawaan");
  const [favorites, setFavorites] = useState<string[]>([]);
  const [history, setHistory] = useState<string[]>([]);
  useEffect(() => {
    setFavorites(loadToolFavorites());
    setHistory(loadToolHistory());
  }, []);
  function onToggleFavorite(slug: string) {
    setFavorites((prev) => {
      const next = toggleFavorite(prev, slug);
      saveToolFavorites(next);
      return next;
    });
  }
  const inCategory = tools.filter((tool) =>
    !categoryFilter || tool.category === categoryFilter);
  const matched = fuzzyFilter(inCategory, query,
    (tool) => `${tool.name} ${tool.desc} ${tool.category}`);
  const visible = sort === "bawaan"
    ? matched
    : [...matched].sort((a, b) =>
        sort === "az"
          ? a.name.localeCompare(b.name, "id")
          : b.name.localeCompare(a.name, "id"));
  const jelajahPolos = !query && !categoryFilter && sort === "bawaan";
  // Novel AI premium bukan tool /tools/[slug] (halamannya
  // sendiri di /novel-ai), jadi kartunya unggulan terpisah di
  // atas daftar: tampil saat jelajah polos, atau saat pencarian
  // memang mengarah ke sana.
  const showNovelAi =
    jelajahPolos ||
    (!query && categoryFilter === "Kepenulisan") ||
    /novel|premium|bab/.test(query.trim().toLowerCase());
  const favoriteTools = favorites
    .map((slug) => tools.find((t) => t.slug === slug))
    .filter((t): t is ToolDef => Boolean(t));
  const historyTools = history
    .map((slug) => tools.find((t) => t.slug === slug))
    .filter((t): t is ToolDef => Boolean(t));
  return (
    <div className="mx-auto w-full max-w-5xl pb-10 pt-6 sm:py-10 lg:pb-4">
      <header>
        <p className="aks-kicker">AKSPEN RUSA · Tools Belajar</p>
        <h1 className="aks-section-title mt-1.5 text-[32px] sm:text-[38px]">Tools Belajar</h1>
        <span aria-hidden="true" className="mt-2.5 block h-[2px] w-14 rounded-full bg-ice" />
      </header>
      <div className="mt-6 grid gap-3">
        <label className="sr-only" htmlFor="tools-search">Cari tools</label>
        <input id="tools-search" className="aks-input w-full" value={query}
          onChange={(e) => setQuery(e.target.value)} placeholder="Cari tools…" inputMode="search" />
        {/* Klasifikasi seragam (audit 2026-12-27): satu tombol
            Filter (+badge) -> popup radio Kategori + Urutkan,
            pill aktif x; bukan chip kategori wrap 2 baris. */}
        <ToolFilterBar
          title="Filter Tools"
          groups={[{
            id: "kategori",
            label: "Kategori",
            options: TOOL_CATEGORIES.map((category) => ({
              value: category,
              label: category,
            })),
            value: categoryFilter,
            onChange: setCategoryFilter,
            allLabel: "Semua Kategori",
          }]}
          sort={{
            options: [
              { value: "bawaan", label: "Urutan Bawaan" },
              { value: "az", label: "Nama A–Z" },
              { value: "za", label: "Nama Z–A" },
            ],
            value: sort,
            onChange: setSort,
          }}
          countLabel={`${visible.length} tools`}
        />
      </div>
      {showNovelAi ? (
        <Link href="/novel-ai"
          className="aks-card group mt-6 flex items-center gap-3.5 p-4 transition hover:-translate-y-0.5 sm:gap-4 sm:p-5">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-ice-calm text-white sm:h-14 sm:w-14">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6 sm:h-7 sm:w-7">
              <path d="M12 3l1.9 4.6L18.5 9l-4.6 1.4L12 15l-1.9-4.6L5.5 9l4.6-1.4L12 3zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z" />
            </svg>
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="text-[15px] font-bold leading-tight sm:text-base">Novel AI</span>
              <span className="rounded-full bg-ice-calm px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                Premium AI
              </span>
            </span>
            <span className="mt-1 block text-[13px] leading-5 text-ink/65 dark:text-white/65">
              Tema, genre, judul, outline, lalu AI menuliskan satu bab
              utuh 1.000–3.000 kata buat kamu.
            </span>
          </span>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"
            className="h-5 w-5 shrink-0 text-ice-deep transition group-hover:translate-x-0.5 dark:text-ice-bright">
            <path d="M9 5l7 7-7 7" />
          </svg>
        </Link>
      ) : null}
      {visible.length === 0 && !showNovelAi ? (
        <div className="aks-empty mt-8">
          <h2 className="aks-page-title">Tools tidak ditemukan</h2>
          <p className="aks-page-sub">Coba kata lain atau lepas filter kategori.</p>
        </div>
      ) : null}
      {jelajahPolos && favoriteTools.length > 0 ? (
        <section aria-labelledby="tools-favorit" className="mt-8">
          <h2 id="tools-favorit" className="text-base font-bold">Favorit</h2>
          <div className="mt-3 grid grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-3 lg:grid-cols-3 xl:grid-cols-6">
            {favoriteTools.map((tool) => (
              <ToolCard key={tool.slug} tool={tool} favorite
                onToggleFavorite={onToggleFavorite} />
            ))}
          </div>
        </section>
      ) : null}
      {jelajahPolos && historyTools.length > 0 ? (
        <section aria-labelledby="tools-riwayat" className="mt-8">
          <h2 id="tools-riwayat" className="text-base font-bold">
            Terakhir Dibuka
          </h2>
          <div className="mt-3 grid grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-3 lg:grid-cols-3 xl:grid-cols-6">
            {historyTools.slice(0, 5).map((tool) => (
              <ToolCard key={tool.slug} tool={tool}
                favorite={favorites.includes(tool.slug)}
                onToggleFavorite={onToggleFavorite} />
            ))}
          </div>
        </section>
      ) : null}
      {sort !== "bawaan" && visible.length > 0 ? (
        <section aria-labelledby="tools-semua" className="mt-8">
          <h2 id="tools-semua" className="text-base font-bold">
            {categoryFilter || "Semua Tools"}
          </h2>
          <div className="mt-3 grid grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-3 lg:grid-cols-3 xl:grid-cols-6">
            {visible.map((tool) => (
              <ToolCard key={tool.slug} tool={tool}
                favorite={favorites.includes(tool.slug)}
                onToggleFavorite={onToggleFavorite} />
            ))}
          </div>
        </section>
      ) : null}
      {sort === "bawaan" && TOOL_CATEGORIES.map((category) => {
        const inCategory = visible.filter((tool) => tool.category === category);
        if (!inCategory.length) return null;
        return (
          <section key={category} aria-labelledby={`tools-${category}`} className="mt-8">
            <h2 id={`tools-${category}`} className="text-base font-bold">{category}</h2>
            <div className="mt-3 grid grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-3 lg:grid-cols-3 xl:grid-cols-6">
              {inCategory.map((tool) => (
                <ToolCard key={tool.slug} tool={tool}
                  favorite={favorites.includes(tool.slug)}
                  onToggleFavorite={onToggleFavorite} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

export function ToolPage({ slug }: { slug: string }) {
  const tools = useToolsConfig();
  useEffect(() => { recordToolVisit(slug); }, [slug]);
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
  // tanpa wrapper, tanpa Tools Lainnya; AppShell juga melepas
  // navbar/footer/bottom nav di route ini.
  if (slug === "tanya-ai") return <>{tool.render()}</>;
  // Tools Lainnya selalu tepat 6: relevan dulu, lalu kategori
  // sama, lalu sisanya; tanpa dobel dan tanpa tool ini sendiri.
  const relatedSlugs = [
    ...(RELATED_TOOLS[slug] ?? []),
    ...tools.filter((t) => t.category === tool.category).map((t) => t.slug),
    ...tools.map((t) => t.slug),
  ];
  const seenSlugs = new Set<string>([slug]);
  const others: ToolDef[] = [];
  for (const relatedSlug of relatedSlugs) {
    if (seenSlugs.has(relatedSlug)) continue;
    seenSlugs.add(relatedSlug);
    const found = tools.find((t) => t.slug === relatedSlug);
    if (found) others.push(found);
    if (others.length >= 6) break;
  }
  return (
    <div className="mx-auto w-full max-w-5xl pb-10 pt-6 sm:py-10 lg:pb-4">
      {tool.render()}
      {others.length > 0 && (
        <nav aria-label="Tools lainnya" className="mt-12 border-t border-ink/10 pt-6 dark:border-white/10">
          <h2 className="text-sm font-bold">Tools Lainnya</h2>
          <div className="mt-3 grid grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-3 lg:grid-cols-3 xl:grid-cols-6">
            {others.map((t) => (
              <ToolCard key={t.slug} tool={t} />
            ))}
          </div>
        </nav>
      )}
    </div>
  );
}
