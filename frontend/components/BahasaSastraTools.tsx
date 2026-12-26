"use client";

// Tools Bahasa Indonesia + Sastra tahap 1: Tata Bahasa &
// Imbuhan, Struktur Kalimat SPOK, Idiom/Peribahasa/Majas,
// dan Puisi (rima, suku kata, pantun, haiku).
//
// Semua analisis lokal (lib/bahasaSastra.ts) tanpa AI: kata
// dasar dan SPOK adalah dugaan heuristik, ditampilkan jujur
// sebagai dugaan. Dataset ungkapan lokal (lib/ungkapanData.ts)
// digabung entri admin dari glossary server kind "ungkapan";
// entri admin menimpa entri lokal beristilah sama.

import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { CategoryFilter } from "@/components/CategoryFilter";
import { DictionaryPopup } from "@/components/DictionaryPopup";
import { fetchGlossaryTerms } from "@/lib/glossary";
import {
  AFFIX_REFERENCE,
  analyzeHaiku,
  analyzeImbuhan,
  analyzePantun,
  analyzePuisi,
  analyzeSpok,
  filterUngkapan,
  mergeUngkapan,
  type BentukCheck,
  type ImbuhanResult,
  type SpokResult,
  type SpokRole,
  type UngkapanEntry,
} from "@/lib/bahasaSastra";
import { UNGKAPAN_LOKAL } from "@/lib/ungkapanData";

function SectionHeader({
  id, title, sub,
}: {
  id: string;
  title: string;
  sub: string;
}) {
  return (
    <div>
      <h1 id={id} className="aks-section-title">{title}</h1>
      <span aria-hidden="true" className="mt-2 block h-[2px] w-14 rounded-full bg-ice" />
      <p className="mt-2.5 max-w-2xl text-sm leading-6 text-ink/65 dark:text-white/65">{sub}</p>
    </div>
  );
}

function ExampleChips({
  examples, onPick,
}: {
  examples: string[];
  onPick: (value: string) => void;
}) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-1.5">
      <span className="text-[12px] font-semibold text-ink/50 dark:text-white/50">Contoh:</span>
      {examples.map((ex) => (
        <button
          key={ex}
          type="button"
          onClick={() => onPick(ex)}
          className="min-h-[44px] rounded-full bg-ink/[0.05] px-3 py-1.5 text-[13px] font-semibold text-ink/75 transition hover:bg-ice-soft hover:text-ice-deep dark:bg-white/[0.07] dark:text-white/75 dark:hover:bg-ice/15 dark:hover:text-ice-bright"
        >
          {ex.length > 42 ? `${ex.slice(0, 42)}…` : ex}
        </button>
      ))}
    </div>
  );
}

function ConfidenceBadge({ level }: { level: "tinggi" | "sedang" | "rendah" }) {
  return (
    <span className="inline-flex shrink-0 items-center rounded-full bg-ice-soft px-2.5 py-1 text-[11px] font-bold text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
      {`Keyakinan ${level}`}
    </span>
  );
}

function NoteList({ items }: { items: string[] }) {
  if (items.length === 0) return null;
  return (
    <ul className="mt-3 space-y-1.5">
      {items.map((item) => (
        <li key={item} className="flex gap-2 text-sm leading-6 text-ink/70 dark:text-white/70">
          <span aria-hidden="true" className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-ice" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

/* ============================================================
 * Tata Bahasa & Imbuhan
 * ============================================================ */

export function TataBahasaSection() {
  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  const [picked, setPicked] = useState<(typeof AFFIX_REFERENCE)[number] | null>(null);
  const [result, setResult] = useState<ImbuhanResult | null>(null);

  function run(value: string) {
    const word = value.trim().split(/\s+/)[0] ?? "";
    setInput(word);
    setResult(word ? analyzeImbuhan(word) : null);
  }
  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!input.trim()) { setError("Tulis satu kata berimbuhan dulu."); return; }
    setError("");
    run(input);
  }

  return (
    <section aria-labelledby="tata-bahasa-title" className="scroll-mt-24">
      <SectionHeader
        id="tata-bahasa-title"
        title="Tata Bahasa & Imbuhan"
        sub="Bedah awalan, akhiran, sisipan, dan konfiks satu kata, lengkap dengan kata dasar dugaan dan."
      />
      <div className="aks-card aks-card-pad mt-4">
        <form onSubmit={onSubmit} className="flex gap-2">
          <label htmlFor="tata-bahasa-input" className="sr-only">Kata yang mau dianalisis imbuhannya</label>
          <input
            id="tata-bahasa-input"
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Coba: membacakan, keindahan, penulis…"
            autoComplete="off"
            className="aks-input mt-0 min-w-0 flex-1"
          />
          <button type="submit" className="aks-btn-primary shrink-0">Analisis</button>
        </form>
        <ExampleChips
          examples={["membacakan", "keindahan", "pembangunan", "menyapu", "sebaiknya", "gemuruh"]}
          onPick={(v) => { setError(""); run(v); }}
        />
        {error ? <p role="alert" className="mt-3 text-sm font-semibold text-red-700 dark:text-red-300">{error}</p> : null}

        {result ? (
          <div className="mt-5 border-t border-ink/10 pt-4 dark:border-white/10" aria-live="polite">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-reader text-[22px] font-bold leading-tight text-ink dark:text-white">
                {result.word}
              </p>
              <ConfidenceBadge level={result.confidence} />
            </div>
            <p className="mt-1.5 text-sm font-semibold text-ice-deep dark:text-ice-bright">
              Pola: {result.pattern}
            </p>
            <p className="mt-1 text-sm leading-6 text-ink/70 dark:text-white/70">
              {`Kata dasar dugaan: `}
              <strong className="text-ink dark:text-white">{result.rootCandidates[0] ?? "-"}</strong>
              {result.rootCandidates.length > 1
                ? ` (kemungkinan lain: ${result.rootCandidates.slice(1).join(", ")})`
                : ""}
            </p>

            <ol className="mt-4 flex flex-wrap items-stretch gap-1.5" aria-label="Pecahan imbuhan">
              {result.parts.map((part, idx) => (
                <li key={`${part.form}-${idx}`} className="flex items-center gap-1.5">
                  <span
                    className={
                      part.type === "kata dasar"
                        ? "rounded-2xl bg-ice px-3.5 py-2 text-center text-white"
                        : "rounded-2xl bg-ice-soft px-3.5 py-2 text-center dark:bg-ice/15"
                    }
                  >
                    <span className={`block font-reader text-[16px] font-bold leading-tight ${part.type === "kata dasar" ? "text-white" : "text-ice-deep dark:text-ice-bright"}`}>
                      {part.form}
                    </span>
                    <span className={`block text-[11px] font-semibold ${part.type === "kata dasar" ? "text-white/85" : "text-ink/55 dark:text-white/55"}`}>
                      {part.label}
                    </span>
                  </span>
                  {idx < result.parts.length - 1 ? (
                    <span aria-hidden="true" className="font-bold text-ink/35 dark:text-white/35">+</span>
                  ) : null}
                </li>
              ))}
            </ol>

            <NoteList items={result.explanation} />
            <div className="mt-4 rounded-2xl bg-ink/[0.04] px-4 py-3 dark:bg-white/[0.05]">
              <NoteList items={result.notes} />
            </div>
          </div>
        ) : (
          <p className="py-6 text-center text-sm leading-6 text-ink/60 dark:text-white/60">
            Tulis satu kata berimbuhan, lalu tekan Analisis.
          </p>
        )}
      </div>

      <div className="aks-card aks-card-pad mt-4">
        <h2 className="text-base font-bold text-ink dark:text-white">Imbuhan yang Sering Dipakai</h2>
        <ul className="mt-3 grid max-h-[420px] gap-2 overflow-y-auto overscroll-contain pr-1 sm:grid-cols-2">
          {AFFIX_REFERENCE.map((ref) => (
            <li key={ref.form}>
              <button type="button" onClick={() => setPicked(ref)}
                aria-label={`Lihat imbuhan ${ref.form}`}
                className="flex min-h-[56px] w-full items-center gap-3 rounded-2xl border border-ink/10 px-3.5 py-2.5 text-left transition hover:border-ice/50 hover:bg-ice-soft/50 dark:border-white/10 dark:hover:bg-white/[0.04]">
                <span className="shrink-0 font-reader text-[16px] font-bold text-ice-deep dark:text-ice-bright">{ref.form}</span>
                <span className="min-w-0 flex-1 truncate text-sm italic text-ink/60 dark:text-white/60">{ref.example}</span>
                <span aria-hidden="true" className="shrink-0 text-ink/35 dark:text-white/35">›</span>
              </button>
            </li>
          ))}
        </ul>
        {picked ? (
          <DictionaryPopup eyebrow="Imbuhan" title={picked.form}
            onClose={() => setPicked(null)}>
            <p className="text-sm italic text-ink/65 dark:text-white/65">{picked.example}</p>
            <p className="mt-2 text-sm leading-6 text-ink/80 dark:text-white/80">{picked.meaning}</p>
          </DictionaryPopup>
        ) : null}
      </div>
    </section>
  );
}

/* ============================================================
 * Struktur Kalimat SPOK
 * ============================================================ */

const ROLE_LABEL: Record<SpokRole, string> = {
  S: "Subjek", P: "Predikat", O: "Objek", K: "Keterangan", Pel: "Pelengkap", "?": "Belum jelas",
};
const ROLE_CLASS: Record<SpokRole, string> = {
  S: "bg-ice-soft text-ice-deep dark:bg-ice/20 dark:text-ice-bright",
  P: "bg-ice text-white dark:bg-ice dark:text-white",
  O: "bg-ink/[0.07] text-ink dark:bg-white/[0.12] dark:text-white",
  K: "border border-dashed border-ice/60 text-ice-deep dark:text-ice-bright",
  Pel: "bg-ink/[0.04] text-ink/80 dark:bg-white/[0.07] dark:text-white/80",
  "?": "border border-dashed border-ink/30 text-ink/60 dark:border-white/30 dark:text-white/60",
};

export function StrukturKalimatSection() {
  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<SpokResult | null>(null);

  function run(value: string) {
    setInput(value);
    setResult(value.trim() ? analyzeSpok(value) : null);
  }
  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!input.trim()) { setError("Tulis satu kalimat dulu."); return; }
    setError("");
    run(input);
  }

  return (
    <section aria-labelledby="struktur-kalimat-title" className="scroll-mt-24">
      <SectionHeader
        id="struktur-kalimat-title"
        title="Struktur Kalimat SPOK"
        sub="Tandai Subjek, Predikat, Objek, dan Keterangan dalam satu kalimat, plus saran perbaikan."
      />
      <div className="aks-card aks-card-pad mt-4">
        <form onSubmit={onSubmit}>
          <label htmlFor="struktur-kalimat-input" className="sr-only">Kalimat yang mau dianalisis strukturnya</label>
          <textarea
            id="struktur-kalimat-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Coba: Rani membaca buku di perpustakaan kemarin."
            rows={3}
            className="aks-input mt-0 resize-y leading-6"
          />
          <button type="submit" className="aks-btn-primary mt-3 w-full sm:w-auto">
            Analisis Kalimat
          </button>
        </form>
        <ExampleChips
          examples={[
            "Rani membaca buku di perpustakaan kemarin.",
            "Kemarin, kami pergi ke pasar.",
            "Buku itu dibaca oleh Rani.",
            "Dia sangat rajin.",
          ]}
          onPick={(v) => { setError(""); run(v); }}
        />
        {error ? <p role="alert" className="mt-3 text-sm font-semibold text-red-700 dark:text-red-300">{error}</p> : null}

        {result ? (
          <div className="mt-5 border-t border-ink/10 pt-4 dark:border-white/10" aria-live="polite">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-bold text-ink dark:text-white">
                Pola: <span className="text-ice-deep dark:text-ice-bright">{result.pattern || "-"}</span>
              </p>
              <ConfidenceBadge level={result.confidence} />
            </div>
            <ol className="mt-3 flex flex-wrap gap-1.5" aria-label="Pecahan struktur kalimat">
              {result.segments.map((seg, idx) => (
                <li key={idx} className={`rounded-2xl px-3.5 py-2 ${ROLE_CLASS[seg.role]}`}>
                  <span className="block text-[11px] font-bold uppercase tracking-[0.08em] opacity-75">
                    {seg.role} · {ROLE_LABEL[seg.role]}
                  </span>
                  <span className="block font-reader text-[16px] font-bold leading-snug">{seg.text}</span>
                </li>
              ))}
            </ol>
            <NoteList items={result.segments.map((s) => `${s.role} “${s.text}”: ${s.reason}`)} />
            {result.suggestions.length > 0 ? (
              <div className="mt-4 rounded-2xl bg-ink/[0.04] px-4 py-3 dark:bg-white/[0.05]">
                <p className="text-sm font-bold text-ink dark:text-white">Saran</p>
                <NoteList items={result.suggestions} />
              </div>
            ) : null}
            <p className="mt-3 text-[13px] leading-5 text-ink/55 dark:text-white/55">
              Heuristik lokal bisa keliru pada kalimat majemuk, inversi, dan kata kerja langka.
              Pakai hasilnya sebagai bahan periksa, bukan jawaban mutlak.
            </p>
          </div>
        ) : (
          <p className="py-6 text-center text-sm leading-6 text-ink/60 dark:text-white/60">
            Tulis satu kalimat, lalu tekan Analisis Kalimat.
          </p>
        )}
      </div>
    </section>
  );
}

/* ============================================================
 * Idiom / Peribahasa / Majas
 * ============================================================ */

const SORT_OPTIONS = [
  { value: "az", label: "A–Z" },
  { value: "za", label: "Z–A" },
  { value: "kategori", label: "Kategori" },
];

export function UngkapanSection() {
  const [entries, setEntries] = useState<UngkapanEntry[]>(UNGKAPAN_LOKAL);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState("az");
  const [selected, setSelected] = useState<UngkapanEntry | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchGlossaryTerms("", "ungkapan")
      .then((terms) => {
        if (!cancelled && terms.length > 0) {
          setEntries(mergeUngkapan(UNGKAPAN_LOKAL, terms));
        }
      })
      .catch(() => {
        // Server belum siap/kosong: dataset lokal tetap tampil.
      });
    return () => { cancelled = true; };
  }, []);

  const categories = useMemo(
    () => [...new Set(entries.map((e) => e.category))].sort((a, b) => a.localeCompare(b, "id")),
    [entries],
  );
  const visible = useMemo(() => {
    const list = filterUngkapan(entries, query, category);
    const out = [...list];
    if (sort === "za") out.sort((a, b) => b.term.localeCompare(a.term, "id"));
    else if (sort === "kategori") {
      out.sort((a, b) => a.category.localeCompare(b.category, "id") || a.term.localeCompare(b.term, "id"));
    } else out.sort((a, b) => a.term.localeCompare(b.term, "id"));
    return out;
  }, [entries, query, category, sort]);

  return (
    <section aria-labelledby="ungkapan-title" className="scroll-mt-24">
      <SectionHeader
        id="ungkapan-title"
        title="Idiom, Peribahasa & Majas"
        sub="Ungkapan kiasan bahasa Indonesia: makna dan contoh pemakaiannya buat memperkaya tulisanmu."
      />
      <div className="aks-card aks-card-pad mt-4">
        <label htmlFor="ungkapan-input" className="sr-only">Cari idiom, peribahasa, atau majas</label>
        <input
          id="ungkapan-input"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Coba: besar kepala, tong kosong, metafora…"
          autoComplete="off"
          className="aks-input mt-0 min-w-0 w-full"
        />
        <CategoryFilter
          title="Filter Idiom, Peribahasa & Majas"
          categories={categories}
          value={category}
          onChange={setCategory}
          countLabel={`${visible.length} ungkapan`}
          sortOptions={SORT_OPTIONS}
          sortValue={sort}
          onSortChange={setSort}
        />

        {visible.length === 0 ? (
          <p className="py-8 text-center text-sm leading-6 text-ink/65 dark:text-white/65">
            {query.trim()
              ? `Ungkapan “${query.trim()}” belum ada. Coba kata lain.`
              : "Belum ada ungkapan di kategori ini."}
          </p>
        ) : (
          <div className="mt-2 max-h-[460px] overflow-y-auto overscroll-contain rounded-2xl border border-ink/10 px-2 dark:border-white/10 sm:max-h-[560px]">
            <ul className="divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
              {visible.map((entry) => (
                <li key={`${entry.category}-${entry.term}`}>
                  <button
                    type="button"
                    onClick={() => setSelected(entry)}
                    aria-label={`Lihat detail ${entry.term}`}
                    className="flex min-h-[48px] w-full items-center gap-3 px-1 py-2.5 text-left transition hover:bg-ice-soft/50 dark:hover:bg-white/[0.04]"
                  >
                    <span className="min-w-0 flex-1 truncate font-reader text-[16px] font-bold text-ink dark:text-white">
                      {entry.term}
                    </span>
                    <span aria-hidden="true" className="shrink-0 text-ink/35 dark:text-white/35">›</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {selected ? (
        <DictionaryPopup
          eyebrow={selected.category}
          title={selected.term}
          onClose={() => setSelected(null)}
        >
          <p className="break-words text-[15px] leading-7 text-ink/85 dark:text-white/85">
            {selected.definition}
          </p>
          {selected.example ? (
            <p className="mt-3 break-words border-l-2 border-ice/50 pl-3 font-reader text-[15px] italic leading-7 text-ink/70 dark:text-white/70">
              {selected.example}
            </p>
          ) : null}
        </DictionaryPopup>
      ) : null}
    </section>
  );
}

/* ============================================================
 * Puisi: rima, suku kata, pantun, haiku
 * ============================================================ */

type PuisiMode = "bebas" | "pantun" | "haiku";

const PUISI_MODES: { value: PuisiMode; label: string }[] = [
  { value: "bebas", label: "Puisi Bebas" },
  { value: "pantun", label: "Pantun" },
  { value: "haiku", label: "Haiku" },
];

const PUISI_EXAMPLES: Record<PuisiMode, string> = {
  bebas: "Senja turun di tepi telaga\nAngin membawa bau hujan\nHatiku pulang pada kenangan",
  pantun: "Pergi ke pasar membeli jamu\nJamu diminum hati pun senang\nKalau belajar janganlah jemu\nIlmu dicari masa depan terang",
  haiku: "Daun jatuh diam\nAngin sore berbisik\nHati pun tenang",
};

function CheckList({ checks }: { checks: BentukCheck[] }) {
  return (
    <ul className="mt-4 space-y-2">
      {checks.map((check) => (
        <li key={check.label} className="flex gap-2.5 text-sm leading-6">
          <span
            aria-hidden="true"
            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[12px] font-bold ${
              check.ok
                ? "bg-ice text-white"
                : "bg-ink/[0.08] text-ink/60 dark:bg-white/[0.12] dark:text-white/60"
            }`}
          >
            {check.ok ? "✓" : "!"}
          </span>
          <span className="text-ink/75 dark:text-white/75">
            <strong className="text-ink dark:text-white">{check.label}.</strong> {check.detail}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function PuisiSection() {
  const [mode, setMode] = useState<PuisiMode>("bebas");
  const [error, setError] = useState("");
  const [input, setInput] = useState("");
  const [submitted, setSubmitted] = useState<{ mode: PuisiMode; text: string } | null>(null);

  const result = useMemo(() => {
    if (!submitted) return null;
    if (submitted.mode === "pantun") return { kind: "pantun" as const, data: analyzePantun(submitted.text) };
    if (submitted.mode === "haiku") return { kind: "haiku" as const, data: analyzeHaiku(submitted.text) };
    return { kind: "bebas" as const, data: analyzePuisi(submitted.text) };
  }, [submitted]);

  function run(value: string, nextMode: PuisiMode = mode) {
    setInput(value);
    setSubmitted(value.trim() ? { mode: nextMode, text: value } : null);
  }
  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!input.trim()) { setError("Tulis puisimu dulu, satu baris per larik."); return; }
    setError("");
    run(input);
  }

  let checks: ReactNode = null;
  let suggestions: string[] = [];
  if (result && result.kind !== "bebas") {
    checks = <CheckList checks={result.data.checks} />;
    suggestions = result.data.suggestions;
  }

  return (
    <section aria-labelledby="puisi-title" className="scroll-mt-24">
      <SectionHeader
        id="puisi-title"
        title="Puisi, Pantun & Haiku"
        sub="Hitung suku kata tiap baris, baca pola rima akhirnya, dan cek bentuk pantun a-b-a-b atau haiku 5-7-5."
      />
      <div className="aks-card aks-card-pad mt-4">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Bentuk puisi">
          {PUISI_MODES.map((m) => (
            <button
              key={m.value}
              type="button"
              aria-pressed={mode === m.value}
              onClick={() => { setMode(m.value); setSubmitted(null); }}
              className={`min-h-[44px] rounded-full px-4 py-2 text-sm font-semibold transition ${
                mode === m.value
                  ? "bg-ice text-white"
                  : "bg-ink/[0.06] text-ink/75 hover:bg-ice-soft hover:text-ice-deep dark:bg-white/[0.08] dark:text-white/75 dark:hover:bg-ice/15 dark:hover:text-ice-bright"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <form onSubmit={onSubmit} className="mt-3">
          <label htmlFor="puisi-input" className="sr-only">Teks puisi, satu baris per larik</label>
          <textarea
            id="puisi-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={"Tulis puisimu, satu baris per larik…"}
            rows={mode === "haiku" ? 3 : 5}
            className="aks-input mt-0 resize-y font-reader leading-7"
          />
          {error ? <p role="alert" className="mt-3 text-sm font-semibold text-red-700 dark:text-red-300">{error}</p> : null}
          <button type="submit" className="aks-btn-primary mt-3 w-full sm:w-auto">
            Cek Puisi
          </button>
        </form>
        <ExampleChips
          examples={[PUISI_EXAMPLES[mode]]}
          onPick={(value) => run(value)}
        />

        {result ? (
          <div className="mt-5 border-t border-ink/10 pt-4 dark:border-white/10" aria-live="polite">
            <p className="text-sm font-bold text-ink dark:text-white">
              {`Pola rima akhir: `}
              <span className="text-ice-deep dark:text-ice-bright">{result.data.pattern || "-"}</span>
              <span className="ml-2 font-semibold text-ink/55 dark:text-white/55">
                {`${result.data.totalSyllables} suku kata`}
              </span>
            </p>
            <div className="mt-3 overflow-hidden rounded-2xl border border-ink/10 dark:border-white/10">
              <ul className="divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
                {result.data.lines.map((line, idx) => (
                  <li key={idx} className="flex items-center gap-3 px-3 py-2.5">
                    <span
                      aria-label={`Rima ${line.rhymeLetter}`}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ice-soft font-reader text-[15px] font-bold text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
                    >
                      {line.rhymeLetter}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block break-words font-reader text-[15px] leading-6 text-ink dark:text-white">
                        {line.text}
                      </span>
                      <span className="block text-[12px] font-semibold text-ink/50 dark:text-white/50">
                        {result.kind === "pantun" && result.data.lines.length === 4
                          ? idx < 2 ? "Sampiran · " : "Isi · "
                          : ""}
                        {`akhiran -${line.rhymeKey || "?"}`}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-[16px] font-bold leading-tight text-ink dark:text-white">
                        {line.syllables}
                      </span>
                      <span className="block text-[11px] font-semibold text-ink/50 dark:text-white/50">
                        suku kata
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            {checks}
            {suggestions.length > 0 ? (
              <div className="mt-4 rounded-2xl bg-ink/[0.04] px-4 py-3 dark:bg-white/[0.05]">
                <p className="text-sm font-bold text-ink dark:text-white">Saran</p>
                <NoteList items={suggestions} />
              </div>
            ) : null}
            <p className="mt-3 text-[13px] leading-5 text-ink/55 dark:text-white/55">
              Hitungan suku kata mengikuti gugus vokal dan diftong bahasa Indonesia;
              kata serapan atau nama asing bisa terbaca beda dari pelafalanmu.
            </p>
          </div>
        ) : (
          <p className="py-6 text-center text-sm leading-6 text-ink/60 dark:text-white/60">
            Tulis puisimu per baris, lalu tekan Cek Puisi.
          </p>
        )}
      </div>
    </section>
  );
}
