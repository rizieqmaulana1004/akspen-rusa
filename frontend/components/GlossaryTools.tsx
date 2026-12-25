"use client";

// Kamus Istilah Kepenulisan di Tools Belajar: cari istilah,
// penjelasan singkat + contoh. Dinamis dari server
// (lib/glossary.ts); admin mengelola dari panel admin.

import { useEffect, useMemo, useState } from "react";
import { DictionaryPopup } from "@/components/DictionaryPopup";
import {
  fetchGlossaryTerms,
  filterGlossaryTerms,
  type GlossaryTerm,
} from "@/lib/glossary";

export function GlossarySection() {
  const [terms, setTerms] = useState<GlossaryTerm[] | null>(null);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [limit, setLimit] = useState(24);
  const [selected, setSelected] = useState<GlossaryTerm | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchGlossaryTerms()
      .then((data) => {
        if (!cancelled) setTerms(data);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const categories = useMemo(
    () => [...new Set((terms ?? []).map((t) => t.category))].sort(),
    [terms],
  );
  const visible = useMemo(
    () => filterGlossaryTerms(terms ?? [], query, category),
    [terms, query, category],
  );

  return (
    <section id="kamus-istilah" aria-labelledby="kamus-istilah-title" className="scroll-mt-24">
      <div>
        <h2 id="kamus-istilah-title" className="aks-section-title">
          Kamus Istilah Kepenulisan
        </h2>
        <span aria-hidden="true" className="mt-2 block h-[2px] w-14 rounded-full bg-ice" />
        <p className="mt-2.5 max-w-2xl text-sm leading-6 text-ink/65 dark:text-white/65">
          Istilah menulis, dijelaskan singkat pakai contoh.
        </p>
      </div>
      <div className="aks-card aks-card-pad mt-4">
        <label htmlFor="kamus-istilah-input" className="sr-only">
          Cari istilah kepenulisan
        </label>
        <div className="flex gap-2">
        <input
          id="kamus-istilah-input"
          type="search"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setLimit(24); }}
          placeholder="Coba: POV, dialog tag, klimaks…"
          autoComplete="off"
          className="aks-input mt-0 min-w-0 flex-1"
        />
        </div>
        {categories.length > 1 ? (
          <ul aria-label="Kategori istilah" className="-mx-4 mt-3 flex flex-nowrap gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
            {["", ...categories].map((cat) => (
              <li key={cat || "semua"} className="shrink-0">
                <button
                  type="button"
                  onClick={() => { setCategory(cat); setLimit(24); }}
                  aria-pressed={category === cat}
                  className={`inline-flex min-h-[44px] items-center rounded-full px-3.5 text-sm font-semibold transition ${
                    category === cat
                      ? "bg-ice-calm text-white"
                      : "bg-ink/[0.06] text-ink/75 hover:bg-ink/[0.09] dark:bg-white/[0.08] dark:text-white/75 dark:hover:bg-white/[0.12]"
                  }`}
                >
                  {cat || "Semua"}
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        {terms === null && !error ? (
          <p role="status" className="py-8 text-center text-sm font-semibold text-ink/60 dark:text-white/60">
            Memuat kamus istilah…
          </p>
        ) : error ? (
          <p role="alert" className="py-8 text-center text-sm font-semibold text-danger">
            Kamus istilah belum bisa dimuat. Coba muat ulang halaman.
          </p>
        ) : visible.length === 0 ? (
          <p className="py-8 text-center text-sm leading-6 text-ink/65 dark:text-white/65">
            {query.trim()
              ? `Istilah “${query.trim()}” belum ada di kamus. Coba kata lain.`
              : "Belum ada istilah di kategori ini."}
          </p>
        ) : (
          <>
            <p aria-live="polite" className="aks-meta mt-4">
              {`${visible.length} istilah`}
            </p>
            <ul className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {visible.slice(0, limit).map((term) => (
                <li key={term.id || term.slug} className="h-full">
                  <button
                    type="button"
                    onClick={() => setSelected(term)}
                    aria-label={`Lihat detail ${term.term}`}
                    className="flex h-full w-full flex-col rounded-2xl border border-ink/10 bg-ink/[0.02] px-4 py-4 text-left transition hover:border-ice/50 dark:border-white/10 dark:bg-white/[0.03]"
                  >
                  <h3 className="flex items-start justify-between gap-3">
                    <span className="min-w-0 break-words font-reader text-[18px] font-bold leading-snug text-ink dark:text-white">
                      {term.term}
                    </span>
                    <span className="max-w-[45%] shrink-0 truncate rounded-full bg-ice-soft px-2 py-1 text-[11px] font-bold leading-none text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
                      {term.category}
                    </span>
                  </h3>
                  <p className="mt-1.5 line-clamp-4 break-words text-sm leading-6 text-ink/80 dark:text-white/80">
                    {term.definition}
                  </p>
                  {term.example ? (
                    <p className="mt-1.5 line-clamp-3 break-words border-l-2 border-ice/50 pl-3 text-sm italic leading-6 text-ink/65 dark:text-white/65">
                      {term.example}
                    </p>
                  ) : null}
                  </button>
                </li>
              ))}
            </ul>
            {visible.length > limit ? (
              <button type="button" className="aks-btn-secondary mt-4"
                onClick={() => setLimit((n) => n + 24)}>
                {`Muat Lagi (${visible.length - limit} istilah lagi)`}
              </button>
            ) : null}
          </>
        )}
      </div>
      {selected ? (
        <DictionaryPopup
          eyebrow={`Kamus Istilah · ${selected.category}`}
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
