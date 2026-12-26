"use client";

// Area G: tools bahasa & sastra klasik (dataset lokal
// lib/areaG.ts). Fokus bahasa + kepenulisan/sastra: tanpa
// budaya, tanpa audio/TTS, tanpa link/embed keluar — atribusi
// cukup teks. Daftar label ringkas scroll di dalam kotaknya,
// detail di popup frosted 70% blur (DictionaryPopup), satu
// aksi utama per layar, HP/desktop terang/gelap.
//
// Parent wiring: AREA_G_TOOL_COMPONENTS memetakan slug ke
// komponen; nama/deskripsi saran di AREA_G_TOOL_META.

import { useMemo, useState, type ReactNode } from "react";
import { ToolFilterBar } from "@/components/ToolFilter";
import { formatToolCount, formatToolDecimal, isCleanCollocation } from "@/lib/toolDisplay";
import { DictionaryPopup } from "@/components/DictionaryPopup";
import { EntryList, EntryPopup, usePanelEntries } from "@/components/PanelEntries";
import {
  mergeDisplayEntries,
  panelToDisplay,
  type DisplayEntry,
} from "@/lib/toolsEntries";
import {
  AUTHOR_STYLES,
  CONTOH_CATEGORIES,
  ETIMOLOGI_ORIGINS,
  KLASIK_AUTHORS,
  KLASIK_GENRES,
  KOLOKASI_TYPES,
  KUTIPAN_THEMES,
  analyzeStyle,
  concordance,
  filterAuthorStyles,
  filterContoh,
  filterEtimologi,
  filterKlasik,
  filterKolokasi,
  filterKutipan,
  wordFrequency,
  type AuthorStyle,
  type ContohEntry,
  type EtimologiEntry,
  type EtimologiSort,
  type KlasikWork,
  type KolokasiFreq,
  type KutipanEntry,
  type StyleStats,
} from "@/lib/areaG";

export const AREA_G_TOOL_META = [
  { slug: "etimologi-keluarga-kata", name: "Etimologi & Keluarga Kata", desc: "Asal serapan dan keluarga kata Indonesia.", category: "Bahasa Indonesia" },
  { slug: "contoh-kalimat", name: "Contoh Kalimat", desc: "Contoh kalimat per kata dan pola.", category: "Bahasa Indonesia" },
  { slug: "kolokasi-frekuensi", name: "Kolokasi & Frekuensi", desc: "Pasangan kata lazim dan seberapa sering muncul.", category: "Bahasa Indonesia" },
  { slug: "konkordansi-klasik", name: "Konkordansi Klasik", desc: "Cari kata dalam cuplikan sastra klasik.", category: "Sastra" },
  { slug: "perpustakaan-klasik", name: "Perpustakaan Klasik", desc: "Karya domain publik dan cuplikan bacanya.", category: "Sastra" },
  { slug: "gaya-penulis-klasik", name: "Gaya Penulis Klasik", desc: "Statistik gaya penulis klasik vs teksmu.", category: "Sastra" },
  { slug: "bank-kutipan", name: "Bank Kutipan", desc: "Kutipan domain publik siap salin.", category: "Sastra" },
] as const;

function Header({ id, title, sub }: { id: string; title: string; sub: string }) {
  return (
    <div>
      <h1 id={id} className="aks-section-title">{title}</h1>
      <span aria-hidden="true" className="mt-2 block h-[2px] w-14 rounded-full bg-ice" />
      <p className="mt-2.5 max-w-2xl text-sm leading-6 text-ink/65 dark:text-white/65">{sub}</p>
    </div>
  );
}

function SearchInput({
  id, label, value, onChange, placeholder,
}: {
  id: string; label: string; value: string;
  onChange: (v: string) => void; placeholder: string;
}) {
  return (
    <div className="mt-4">
      <label className="sr-only" htmlFor={id}>{label}</label>
      <input
        id={id}
        className="aks-input w-full"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        inputMode="search"
      />
    </div>
  );
}

function RowList({ children, empty }: { children: ReactNode; empty: string }) {
  const has = Array.isArray(children) ? children.length > 0 : Boolean(children);
  if (!has) {
    return (
      <div className="aks-empty mt-4">
        <p className="aks-empty-title">Tidak ditemukan</p>
        <p className="aks-empty-sub">{empty}</p>
      </div>
    );
  }
  return (
    <div className="aks-card mt-4 max-h-[560px] overflow-y-auto overscroll-contain">
      <ul className="divide-y divide-ink/[0.06] dark:divide-white/[0.07]">{children}</ul>
    </div>
  );
}

function Row({
  label, meta, onClick, pressed,
}: {
  label: string; meta?: string; onClick: () => void; pressed?: boolean;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        aria-pressed={pressed}
        className={`flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition hover:bg-ice-soft/60 dark:hover:bg-ice/10 ${
          pressed ? "bg-ice-soft dark:bg-ice/15" : ""
        }`}
      >
        <span className="min-w-0">
          <span className="block truncate text-sm font-bold text-ink dark:text-white">{label}</span>
          {meta ? (
            <span className="mt-0.5 block truncate text-[12px] font-medium text-ink/55 dark:text-white/55">{meta}</span>
          ) : null}
        </span>
        <span aria-hidden="true" className="shrink-0 text-ink/35 dark:text-white/35">›</span>
      </button>
    </li>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }
  return (
    <button type="button" onClick={copy} className="aks-btn-primary mt-4 w-full">
      {copied ? "Tersalin" : label}
    </button>
  );
}

function Chips({ items }: { items: string[] }) {
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {items.map((item) => (
        <span
          key={item}
          className="rounded-full bg-ice-soft px-2.5 py-1 text-[12px] font-semibold text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
        >
          {item}
        </span>
      ))}
    </div>
  );
}

function Body({ children }: { children: ReactNode }) {
  return <div className="space-y-2.5 text-sm leading-6 text-ink/75 dark:text-white/75">{children}</div>;
}

/* ============================================================
 * Etimologi & Keluarga Kata
 * ============================================================ */

export function EtimologiKeluargaKataSection() {
  const [query, setQuery] = useState("");
  const [origin, setOrigin] = useState("");
  const [sort, setSort] = useState<EtimologiSort>("az");
  const [selected, setSelected] = useState<EtimologiEntry | null>(null);
  const rows = useMemo(() => filterEtimologi(query, origin, sort), [query, origin, sort]);

  return (
    <section aria-labelledby="etimologi-title" className="scroll-mt-24">
      <Header
        id="etimologi-title"
        title="Etimologi & Keluarga Kata"
        sub="Asal kata serapan dan keluarga katanya."
      />
      <SearchInput id="etimologi-search" label="Cari kata etimologi" value={query} onChange={setQuery} placeholder="Cari kata, asal, atau keluarga kata…" />
      <ToolFilterBar
        title="Filter Etimologi"
        groups={[{
          id: "kategori", label: "Bahasa Asal",
          options: (ETIMOLOGI_ORIGINS).map((c) => ({ value: c, label: c })),
          value: origin, onChange: setOrigin,
          allLabel: "Semua Bahasa Asal",
        }]}
        countLabel={`${rows.length} kata`}
        sort={{ options: [
          { value: "az", label: "Kata A–Z" },
          { value: "keluarga", label: "Keluarga Terbesar" },
          { value: "asal", label: "Bahasa Asal" },
        ], value: sort, onChange: (v) => setSort(v as EtimologiSort) }}
      />
      <RowList empty="Coba kata lain atau lepas filter bahasa asal.">
        {rows.map((e) => (
          <Row
            key={e.word}
            label={e.word}
            meta={`${e.origin} · ${e.rootForm} · ${e.family.length} keluarga kata`}
            onClick={() => setSelected(e)}
          />
        ))}
      </RowList>
      {selected ? (
        <DictionaryPopup eyebrow={`Etimologi · ${selected.origin}`} title={selected.word} onClose={() => setSelected(null)}>
          <Body>
            <p><strong>Bentuk asal:</strong> {selected.rootForm}</p>
            <p><strong>Makna kini:</strong> {selected.meaning}</p>
            <p>{selected.journey}</p>
            <div>
              <p className="font-bold text-ink dark:text-white">Keluarga kata</p>
              <Chips items={selected.family} />
            </div>
          </Body>
        </DictionaryPopup>
      ) : null}
    </section>
  );
}

/* ============================================================
 * Contoh Kalimat
 * ============================================================ */

export function ContohKalimatSection() {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState<"az" | "kategori">("az");
  const [selected, setSelected] = useState<ContohEntry | null>(null);
  const rows = useMemo(() => filterContoh(query, category, sort), [query, category, sort]);

  return (
    <section aria-labelledby="contoh-title" className="scroll-mt-24">
      <Header
        id="contoh-title"
        title="Contoh Kalimat"
        sub="Contoh kalimat per kata, pola kalimat, kata penghubung, dan imbuhan."
      />
      <SearchInput id="contoh-search" label="Cari contoh kalimat" value={query} onChange={setQuery} placeholder="Cari kata atau pola, mis. meskipun…" />
      <ToolFilterBar
        title="Filter Contoh Kalimat"
        groups={[{
          id: "kategori", label: "Kategori",
          options: (CONTOH_CATEGORIES).map((c) => ({ value: c, label: c })),
          value: category, onChange: setCategory,
        }]}
        countLabel={`${rows.length} entri`}
        sort={{ options: [
          { value: "az", label: "Nama A–Z" },
          { value: "kategori", label: "Kategori" },
        ], value: sort, onChange: (v) => setSort(v as "az" | "kategori") }}
      />
      <RowList empty="Coba kata lain atau kategori Semua.">
        {rows.map((c) => (
          <Row
            key={c.head}
            label={c.head}
            meta={`${c.category} · ${c.sentences.length} contoh`}
            onClick={() => setSelected(c)}
          />
        ))}
      </RowList>
      {selected ? (
        <DictionaryPopup eyebrow={`Contoh Kalimat · ${selected.category}`} title={selected.head} onClose={() => setSelected(null)}>
          <Body>
            <p>{selected.note}</p>
            <ul className="space-y-2">
              {selected.sentences.map((s) => (
                <li key={s} className="rounded-2xl bg-ink/[0.04] px-3.5 py-2.5 font-reader text-[15px] dark:bg-white/[0.06]">{s}</li>
              ))}
            </ul>
          </Body>
          <CopyButton text={selected.sentences.join("\n")} label="Salin Contoh" />
        </DictionaryPopup>
      ) : null}
    </section>
  );
}

/* ============================================================
 * Kolokasi & Frekuensi
 * ============================================================ */

function FreqBar({ relative }: { relative: number }) {
  return (
    <span className="block h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-ink/[0.08] dark:bg-white/[0.1]" aria-hidden="true">
      <span className="block h-full rounded-full bg-ice" style={{ width: `${relative}%` }} />
    </span>
  );
}

export function KolokasiFrekuensiSection() {
  const [query, setQuery] = useState("");
  const [type, setType] = useState("");
  const [sort, setSort] = useState<"frekuensi" | "az">("frekuensi");
  const [selected, setSelected] = useState<DisplayEntry | null>(null);
  // Dataset panel type "kolokasi" digabung subset lokal
  // (lokal menimpa frasa sama, frekuensi lokal tetap tampil);
  // panel mati = lokal tampil utuh.
  const panel = usePanelEntries(["kolokasi"], query);
  const localRows = useMemo(() => filterKolokasi(query, type, sort), [query, type, sort]);
  const localByPhrase = useMemo(
    () => new Map(localRows.map((k) => [k.phrase.toLowerCase(), k])),
    [localRows],
  );
  const words = useMemo(() => wordFrequency(24), []);

  const categories = useMemo(
    () => [...new Set([
      ...KOLOKASI_TYPES,
      ...panel.entries.map((e) => e.category).filter(Boolean),
    ])],
    [panel.entries],
  );
  const rows = useMemo(() => {
    const lokal: DisplayEntry[] = localRows.map((k) => ({
      key: `lokal-${k.phrase.toLowerCase()}`,
      term: k.phrase,
      category: k.type,
      meaning: k.meaning,
      example: k.examples[0] ?? "",
      detail: "",
      source: "",
      license: "",
      origin: "lokal",
    }));
    const fromPanel = panel.entries
      .map((e) => panelToDisplay(e, "Kolokasi"))
      .filter((e) => !type || e.category === type);
    const out = mergeDisplayEntries([lokal, fromPanel])
      .filter((e) => isCleanCollocation(e.term));
    if (sort === "az") out.sort((a, b) => a.term.localeCompare(b.term, "id"));
    return out;
  }, [localRows, panel.entries, type, sort]);
  const selectedLocal = selected
    ? localByPhrase.get(selected.term.toLowerCase())
    : undefined;

  return (
    <section aria-labelledby="kolokasi-title" className="scroll-mt-24">
      <Header
        id="kolokasi-title"
        title="Kolokasi & Frekuensi"
        sub="Pasangan kata yang lazim berdampingan, plus seberapa sering pasangan itu muncul di contoh teks AKSPEN."
      />
      <SearchInput id="kolokasi-search" label="Cari kolokasi" value={query} onChange={setQuery} placeholder="Cari frasa, mis. mengambil keputusan…" />
      <ToolFilterBar
        title="Filter Kolokasi"
        groups={[{
          id: "kategori", label: "Jenis Kolokasi",
          options: (categories).map((c) => ({ value: c, label: c })),
          value: type, onChange: setType,
          allLabel: "Semua Jenis",
        }]}
        countLabel={`${formatToolCount(rows.length)} frasa`}
        sort={{ options: [
          { value: "frekuensi", label: "Frekuensi Relatif" },
          { value: "az", label: "Frasa A–Z" },
        ], value: sort, onChange: (v) => setSort(v as "frekuensi" | "az") }}
      />
      <EntryList
        entries={rows}
        emptyText="Coba frasa lain atau lepas filter jenis."
        hasMore={panel.hasMore}
        loadingMore={panel.loadingMore}
        onLoadMore={panel.loadMore}
        resetKey={`${query}|${type}|${sort}`}
        metaOf={(e) => {
          const local = localByPhrase.get(e.term.toLowerCase());
          return local ? `${local.type} · ${local.count}×` : e.category;
        }}
        rightOf={(e) => {
          const local = localByPhrase.get(e.term.toLowerCase());
          return local ? <FreqBar relative={local.relative} /> : null;
        }}
        onPick={setSelected}
      />

      <div className="aks-card aks-card-pad mt-4">
        <h2 className="text-sm font-bold text-ink dark:text-white">Kata Tersering di Contoh Teks</h2>
        <p className="mt-1 text-[12px] leading-5 text-ink/55 dark:text-white/55">
          Dihitung langsung dari kalimat contoh, cuplikan klasik, dan kutipan AKSPEN. Kata tugas umum disisihkan.
        </p>
        {/* Daftar kata tersering tetap di halaman (daftar, bukan
            detail); scroll di kotaknya sendiri. */}
        <ul className="mt-3 grid max-h-[320px] gap-x-6 gap-y-2 overflow-y-auto overscroll-contain pr-1 sm:grid-cols-2">
          {words.map((w) => (
            <li key={w.word} className="flex items-center justify-between gap-3">
              <span className="min-w-0 truncate text-sm font-semibold text-ink/80 dark:text-white/80">{w.word}</span>
              <span className="flex shrink-0 items-center gap-2">
                <FreqBar relative={w.relative} />
                <span className="w-8 text-right text-[12px] font-bold tabular-nums text-ink/55 dark:text-white/55">{w.count}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
      {selected ? (
        <EntryPopup
          eyebrow={`Kolokasi · ${selected.category}`}
          entry={selectedLocal ? { ...selected, example: "" } : selected}
          onClose={() => setSelected(null)}
        >
          {selectedLocal ? (
            <Body>
              <p><strong>Hindari:</strong> {selectedLocal.avoid}</p>
              <p>{`Frekuensi di contoh teks: ${selectedLocal.count} kemunculan (relatif ${selectedLocal.relative} dari 100).`}</p>
              <ul className="space-y-2">
                {selectedLocal.examples.map((ex) => (
                  <li key={ex} className="rounded-2xl bg-ink/[0.04] px-3.5 py-2.5 font-reader text-[15px] dark:bg-white/[0.06]">{ex}</li>
                ))}
              </ul>
            </Body>
          ) : null}
          {selectedLocal || selected.example ? (
            <CopyButton
              text={selectedLocal ? selectedLocal.examples.join("\n") : selected.example}
              label="Salin Contoh"
            />
          ) : null}
        </EntryPopup>
      ) : null}
    </section>
  );
}

/* ============================================================
 * Konkordansi Klasik
 * ============================================================ */

export function KonkordansiKlasikSection() {
  const [query, setQuery] = useState("hati");
  const [author, setAuthor] = useState("");
  const [sort, setSort] = useState<"karya" | "penulis">("karya");
  const [selected, setSelected] = useState<(typeof hits)[number] | null>(null);
  const hits = useMemo(() => concordance(query, author, sort), [query, author, sort]);

  return (
    <section aria-labelledby="konkordansi-title" className="scroll-mt-24">
      <Header
        id="konkordansi-title"
        title="Konkordansi Klasik"
        sub="Cari kata dalam cuplikan pendek sastra klasik domain publik, tampil sebagai baris konteks kiri–kanan."
      />
      <SearchInput id="konkordansi-search" label="Cari kata dalam teks klasik" value={query} onChange={setQuery} placeholder="Kata yang dicari, mis. hati, laut, hidup…" />
      <ToolFilterBar
        title="Filter Konkordansi"
        groups={[{
          id: "kategori", label: "Penulis",
          options: (KLASIK_AUTHORS).map((c) => ({ value: c, label: c })),
          value: author, onChange: setAuthor,
          allLabel: "Semua Penulis",
        }]}
        countLabel={query.trim() ? `${hits.length} kemunculan` : "Ketik kata dulu"}
        sort={{ options: [
          { value: "karya", label: "Judul Karya" },
          { value: "penulis", label: "Penulis" },
        ], value: sort, onChange: (v) => setSort(v as "karya" | "penulis") }}
      />
      {query.trim() ? (
        <RowList empty="Kata itu belum muncul di cuplikan teks ini. Coba kata lain.">
          {hits.map((h, i) => (
            <li key={`${h.workId}-${i}`}>
              <button
                type="button"
                onClick={() => setSelected(h)}
                className="block min-h-[52px] w-full px-4 py-2.5 text-left transition hover:bg-ice-soft/60 dark:hover:bg-ice/10"
              >
                <span className="block break-words font-reader text-[15px] leading-6 text-ink/75 dark:text-white/75">
                  {h.left ? `…${h.left} ` : ""}
                  <mark className="rounded bg-ice-soft px-0.5 font-bold text-ice-deep dark:bg-ice/25 dark:text-ice-bright">{h.match}</mark>
                  {h.right ? ` ${h.right}…` : ""}
                </span>
                <span className="mt-0.5 block truncate text-[12px] font-medium text-ink/55 dark:text-white/55">
                  {`${h.title} · ${h.author}`}
                </span>
              </button>
            </li>
          ))}
        </RowList>
      ) : (
        <div className="aks-empty mt-4">
          <p className="aks-empty-title">Ketik kata untuk mulai</p>
          <p className="aks-empty-sub">Misalnya: hati, bahasa, hidup, laut, sunyi.</p>
        </div>
      )}
      {selected ? (
        <DictionaryPopup eyebrow="Konkordansi Klasik" title={selected.title} onClose={() => setSelected(null)}>
          <Body>
            <p className="font-semibold text-ink dark:text-white">{selected.author}</p>
            <blockquote className="font-reader text-[17px] leading-8 text-ink dark:text-white">
              {selected.left ? `…${selected.left} ` : ""}
              <mark className="rounded bg-ice-soft px-0.5 font-bold text-ice-deep dark:bg-ice/25 dark:text-ice-bright">{selected.match}</mark>
              {selected.right ? ` ${selected.right}…` : ""}
            </blockquote>
            <p className="text-[13px] leading-5 text-ink/55 dark:text-white/55">
              Baris konteks dari cuplikan karya ini, persis yang kamu klik.
            </p>
          </Body>
        </DictionaryPopup>
      ) : null}
    </section>
  );
}


/* ============================================================
 * Perpustakaan Klasik
 * ============================================================ */

export function PerpustakaanKlasikSection() {
  const [query, setQuery] = useState("");
  const [genre, setGenre] = useState("");
  const [sort, setSort] = useState<"az" | "penulis" | "tahun">("az");
  const [selected, setSelected] = useState<KlasikWork | null>(null);
  const rows = useMemo(() => filterKlasik(query, genre, sort), [query, genre, sort]);

  return (
    <section aria-labelledby="perpustakaan-title" className="scroll-mt-24">
      <Header
        id="perpustakaan-title"
        title="Perpustakaan Klasik"
        sub="Karya sastra klasik domain publik dan cuplikan bacanya."
      />
      <SearchInput id="perpustakaan-search" label="Cari karya klasik" value={query} onChange={setQuery} placeholder="Cari judul, penulis, atau bahasa…" />
      <ToolFilterBar
        title="Filter Perpustakaan Klasik"
        groups={[{
          id: "kategori", label: "Jenis Karya",
          options: (KLASIK_GENRES).map((c) => ({ value: c, label: c })),
          value: genre, onChange: setGenre,
          allLabel: "Semua Jenis",
        }]}
        countLabel={`${rows.length} karya`}
        sort={{ options: [
          { value: "az", label: "Judul A–Z" },
          { value: "penulis", label: "Penulis" },
          { value: "tahun", label: "Tahun Terbit" },
        ], value: sort, onChange: (v) => setSort(v as "az" | "penulis" | "tahun") }}
      />
      <RowList empty="Coba judul atau penulis lain.">
        {rows.map((w) => (
          <Row
            key={w.id}
            label={w.title}
            meta={`${w.author} · ${w.year} · ${w.genre} · ${w.language}`}
            onClick={() => setSelected(w)}
          />
        ))}
      </RowList>
      {selected ? (
        <DictionaryPopup eyebrow={`Klasik · ${selected.genre}`} title={selected.title} onClose={() => setSelected(null)}>
          <Body>
            <p className="font-semibold text-ink dark:text-white">
              {`${selected.author} · ${selected.year} · ${selected.language}`}
            </p>
            <p>{selected.synopsis}</p>
            <div className="rounded-2xl bg-ink/[0.04] px-4 py-3 dark:bg-white/[0.06]">
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ice-deep dark:text-ice-bright">Cuplikan</p>
              <p className="mt-1.5 font-reader text-[16px] leading-7">{selected.excerpt}</p>
              {selected.lines.map((line) => (
                <p key={line} className="mt-2 font-reader text-[15px] leading-7 text-ink/70 dark:text-white/70">{line}</p>
              ))}
            </div>
          </Body>
        </DictionaryPopup>
      ) : null}
    </section>
  );
}

/* ============================================================
 * Gaya Penulis Klasik
 * ============================================================ */

const STYLE_ROWS: { label: string; get: (s: StyleStats) => number; format: (n: number) => string; max: number }[] = [
  { label: "Kata per kalimat", get: (s) => s.avgSentenceWords, format: (n) => formatToolDecimal(n), max: 40 },
  { label: "Huruf per kata", get: (s) => s.avgWordChars, format: (n) => formatToolDecimal(n), max: 8 },
  { label: "Porsi dialog (%)", get: (s) => s.dialoguePct, format: (n) => `${Math.floor(n)}%`, max: 100 },
  { label: "Kata unik (rasio)", get: (s) => s.uniqueRatio, format: (n) => formatToolDecimal(n, 2), max: 1 },
  { label: "Tanda baca per 100 kata", get: (s) => s.punctuationPer100, format: (n) => formatToolDecimal(n), max: 40 },
];

function CompareBars({ author, mine }: { author: StyleStats; mine: StyleStats | null }) {
  return (
    <ul className="mt-3 space-y-3">
      {STYLE_ROWS.map((row) => {
        const a = row.get(author);
        const m = mine ? row.get(mine) : null;
        return (
          <li key={row.label}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[13px] font-semibold text-ink/75 dark:text-white/75">{row.label}</span>
              <span className="text-[12px] font-bold tabular-nums text-ink/60 dark:text-white/60">
                {m === null ? row.format(a) : `${row.format(a)} · teksmu ${row.format(m)}`}
              </span>
            </div>
            <span className="mt-1 block h-2 overflow-hidden rounded-full bg-ink/[0.08] dark:bg-white/[0.1]" aria-hidden="true">
              <span className="block h-full rounded-full bg-ice" style={{ width: `${Math.min(100, (a / row.max) * 100)}%` }} />
            </span>
            {m !== null ? (
              <span className="mt-1 block h-2 overflow-hidden rounded-full bg-ink/[0.08] dark:bg-white/[0.1]" aria-hidden="true">
                <span className="block h-full rounded-full bg-ice-deep dark:bg-ice-bright" style={{ width: `${Math.min(100, (m / row.max) * 100)}%` }} />
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

export function GayaPenulisKlasikSection() {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"az" | "kalimat" | "kata">("az");
  const [selected, setSelected] = useState<AuthorStyle>(AUTHOR_STYLES[0]);
  const [draft, setDraft] = useState("");
  const [mine, setMine] = useState<StyleStats | null>(null);
  const [popupOpen, setPopupOpen] = useState(false);
  const [error, setError] = useState("");
  const rows = useMemo(() => filterAuthorStyles(query, sort), [query, sort]);

  return (
    <section aria-labelledby="gaya-title" className="scroll-mt-24">
      <Header
        id="gaya-title"
        title="Gaya Penulis Klasik"
        sub="Statistik gaya penulis klasik dibandingkan teksmu."
      />
      <SearchInput id="gaya-search" label="Cari penulis klasik" value={query} onChange={setQuery} placeholder="Cari penulis atau karya…" />
      <ToolFilterBar
        title="Urutkan Penulis Klasik"
        groups={[]}
        countLabel={`${rows.length} penulis`}
        sort={{ options: [
          { value: "az", label: "Penulis A–Z" },
          { value: "kalimat", label: "Kalimat Terpanjang" },
          { value: "kata", label: "Kata Terpanjang" },
        ], value: sort, onChange: (v) => setSort(v as "az" | "kalimat" | "kata") }}
      />
      <RowList empty="Coba nama penulis lain.">
        {rows.map((a) => (
          <Row
            key={a.author}
            label={a.author}
            meta={`${a.workTitle} · ${formatToolDecimal(a.stats.avgSentenceWords)} kata/kalimat · sampel ${a.stats.words} kata`}
            pressed={selected.author === a.author}
            onClick={() => { setSelected(a); setPopupOpen(true); }}
          />
        ))}
      </RowList>

      {/* Detail penulis + hasil banding teksmu: popup tengah
          (klik luar/silang buat tutup), bukan kartu nempel bawah. */}
      {popupOpen ? (
        <DictionaryPopup eyebrow="Gaya Penulis Klasik" title={selected.author}
          onClose={() => setPopupOpen(false)}>
          <p className="text-sm leading-6 text-ink/70 dark:text-white/70">
            {`${selected.workTitle} · ${selected.language}. ${selected.note}`}
          </p>
          <p className="mt-2 text-[12px] leading-5 text-ink/50 dark:text-white/50">
            {`Sampel cuplikan pendek: ${selected.stats.words} kata, ${selected.stats.sentences} kalimat, ${selected.stats.questions} pertanyaan, ${selected.stats.exclamations} seruan. Gambaran kasar, bukan vonis gaya. Batang pertama penulis klasik, batang kedua teksmu.`}
          </p>
          {mine ? (
            <p role="status" className="mt-2 text-sm font-semibold text-ink/70 dark:text-white/70">
              {`Teksmu: ${mine.words} kata, ${mine.sentences} kalimat, ${formatToolDecimal(mine.avgSentenceWords)} kata/kalimat, dialog ${Math.floor(mine.dialoguePct)}%.`}
            </p>
          ) : null}
          <CompareBars author={selected.stats} mine={mine} />
          {selected.stats.topWords.length ? (
            <div className="mt-3">
              <p className="text-[13px] font-semibold text-ink/75 dark:text-white/75">Kata khas sampel</p>
              <Chips items={selected.stats.topWords.map((w) => `${w.word} (${w.count})`)} />
            </div>
          ) : null}
          {mine?.topWords.length ? (
            <div className="mt-3">
              <p className="text-[13px] font-semibold text-ink/75 dark:text-white/75">Kata khas teksmu</p>
              <Chips items={mine.topWords.map((w) => `${w.word} (${w.count})`)} />
            </div>
          ) : null}
        </DictionaryPopup>
      ) : null}

      <div className="aks-card aks-card-pad mt-4">
        <label className="aks-label" htmlFor="gaya-draft">Teks kamu</label>
        <textarea
          id="gaya-draft"
          className="aks-input mt-2 min-h-[160px] w-full"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Tempel satu-dua paragraf tulisanmu di sini…"
        />
        <button
          type="button"
          className="aks-btn-primary mt-3 w-full sm:w-auto"
          onClick={() => {
            if (draft.trim().split(/\s+/).filter(Boolean).length < 20) {
              setError("Tempel minimal 20 kata dulu buat dibandingkan.");
              return;
            }
            setError("");
            setMine(analyzeStyle(draft));
            setPopupOpen(true);
          }}
        >
          Analisis &amp; Bandingkan
        </button>
        {error ? <p role="alert" className="mt-3 text-sm font-semibold text-red-700 dark:text-red-300">{error}</p> : null}
        {mine && !popupOpen ? (
          <button type="button" className="aks-btn-ghost mt-3" onClick={() => setPopupOpen(true)}>
            Lihat Hasil Banding
          </button>
        ) : null}
      </div>
    </section>
  );
}

/* ============================================================
 * Bank Kutipan
 * ============================================================ */

export function BankKutipanSection() {
  const [query, setQuery] = useState("");
  const [theme, setTheme] = useState("");
  const [sort, setSort] = useState<"penulis" | "tema" | "az">("penulis");
  const [selected, setSelected] = useState<KutipanEntry | null>(null);
  const rows = useMemo(() => filterKutipan(query, theme, sort), [query, theme, sort]);

  return (
    <section aria-labelledby="kutipan-title" className="scroll-mt-24">
      <Header
        id="kutipan-title"
        title="Bank Kutipan"
        sub="Kutipan domain publik bertema, siap salin untuk epigraf atau latihan menulis."
      />
      <SearchInput id="kutipan-search" label="Cari kutipan" value={query} onChange={setQuery} placeholder="Cari isi, penulis, atau tema…" />
      <ToolFilterBar
        title="Filter Bank Kutipan"
        groups={[{
          id: "kategori", label: "Tema",
          options: (KUTIPAN_THEMES).map((c) => ({ value: c, label: c })),
          value: theme, onChange: setTheme,
          allLabel: "Semua Tema",
        }]}
        countLabel={`${rows.length} kutipan`}
        sort={{ options: [
          { value: "penulis", label: "Penulis" },
          { value: "tema", label: "Tema" },
          { value: "az", label: "Isi A–Z" },
        ], value: sort, onChange: (v) => setSort(v as "penulis" | "tema" | "az") }}
      />
      <RowList empty="Coba kata atau tema lain.">
        {rows.map((q) => (
          <Row
            key={`${q.author}-${q.text}`}
            label={q.author}
            meta={q.theme}
            onClick={() => setSelected(q)}
          />
        ))}
      </RowList>
      {selected ? (
        <DictionaryPopup eyebrow={`Kutipan · ${selected.theme}`} title={selected.author} onClose={() => setSelected(null)}>
          <Body>
            <blockquote className="font-reader text-[19px] leading-8 text-ink dark:text-white">
              {`“${selected.text}”`}
            </blockquote>
          </Body>
          <CopyButton
            text={`“${selected.text}” — ${selected.author}`}
            label="Salin Kutipan"
          />
        </DictionaryPopup>
      ) : null}
    </section>
  );
}

/** Peta slug Area G untuk wiring parent (ToolsRegistry). */
export const AREA_G_TOOL_COMPONENTS: Record<string, () => ReactNode> = {
  "etimologi-keluarga-kata": () => <EtimologiKeluargaKataSection />,
  "contoh-kalimat": () => <ContohKalimatSection />,
  "kolokasi-frekuensi": () => <KolokasiFrekuensiSection />,
  "konkordansi-klasik": () => <KonkordansiKlasikSection />,
  "perpustakaan-klasik": () => <PerpustakaanKlasikSection />,
  "gaya-penulis-klasik": () => <GayaPenulisKlasikSection />,
  "bank-kutipan": () => <BankKutipanSection />,
};
