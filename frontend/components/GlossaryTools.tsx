"use client";

// Kamus Istilah Kepenulisan di Tools Belajar: cari istilah,
// penjelasan singkat + contoh. Dinamis dari server
// (lib/glossary.ts); admin mengelola dari panel admin.

import { useEffect, useMemo, useRef, useState } from "react";
import { CategoryFilter } from "@/components/CategoryFilter";
import { DictionaryPopup } from "@/components/DictionaryPopup";
import {
  fetchGlossaryTerms,
  filterGlossaryTerms,
  type GlossaryTerm,
} from "@/lib/glossary";

const SORT_OPTIONS = [
  { value: "az", label: "A–Z" },
  { value: "za", label: "Z–A" },
  { value: "kategori", label: "Kategori" },
];
function sortTerms(list: GlossaryTerm[], sort: string): GlossaryTerm[] {
  const out = [...list];
  if (sort === "za") out.sort((a, b) => b.term.localeCompare(a.term, "id"));
  else if (sort === "kategori") out.sort((a, b) => a.category.localeCompare(b.category, "id") || a.term.localeCompare(b.term, "id"));
  else out.sort((a, b) => a.term.localeCompare(b.term, "id"));
  return out;
}

export function GlossarySection() {
  const [terms, setTerms] = useState<GlossaryTerm[] | null>(null);
  const [error, setError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [selected, setSelected] = useState<GlossaryTerm | null>(null);
  const [sort, setSort] = useState("az");
  const [limit, setLimit] = useState(24);
  const sentinelRef = useRef<HTMLLIElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(false);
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
  }, [reloadKey]);

  const categories = useMemo(
    () => [...new Set((terms ?? []).map((t) => t.category))].sort(),
    [terms],
  );
  const visible = useMemo(
    () => sortTerms(filterGlossaryTerms(terms ?? [], query, category), sort),
    [terms, query, category, sort],
  );
  useEffect(() => { setLimit(24); }, [query, category, sort]);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => { if (entries[0]?.isIntersecting) setLimit((n) => n + 24); },
      { root: el.closest("[data-scroll-box]"), rootMargin: "200px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [visible.length, limit]);

  return (
    <section id="kamus-istilah" aria-labelledby="kamus-istilah-title" className="scroll-mt-24">
      <div>
        <h1 id="kamus-istilah-title" className="aks-section-title">
          Kamus Istilah Kepenulisan
        </h1>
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
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Coba: POV, dialog tag, klimaks…"
          autoComplete="off"
          className="aks-input mt-0 min-w-0 flex-1"
        />
        </div>
        <CategoryFilter
          title="Filter Kamus Istilah"
          categories={categories}
          value={category}
          onChange={setCategory}
          countLabel={terms ? `${visible.length} istilah` : "Memuat…"}
          sortOptions={SORT_OPTIONS}
          sortValue={sort}
          onSortChange={setSort}
        />

        {terms === null && !error ? (
          <p role="status" className="py-8 text-center text-sm font-semibold text-ink/60 dark:text-white/60">
            Memuat kamus istilah…
          </p>
        ) : error ? (
          <div role="alert" className="py-8 text-center">
            <p className="text-sm font-semibold text-danger">Kamus istilah belum bisa dimuat.</p>
            <button type="button" className="aks-btn-secondary mt-3" onClick={() => setReloadKey((k) => k + 1)}>Coba Lagi</button>
          </div>
        ) : visible.length === 0 ? (
          <p className="py-8 text-center text-sm leading-6 text-ink/65 dark:text-white/65">
            {query.trim()
              ? `Istilah “${query.trim()}” belum ada di kamus. Coba kata lain.`
              : "Belum ada istilah di kategori ini."}
          </p>
        ) : (
          <>
            <div data-scroll-box className="mt-2 max-h-[420px] overflow-y-auto overscroll-contain rounded-2xl border border-ink/10 px-2 dark:border-white/10 sm:max-h-[520px]">
            <ul className="divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
              {visible.slice(0, limit).map((term) => (
                <li key={term.id || term.slug}>
                  <button
                    type="button"
                    onClick={() => setSelected(term)}
                    aria-label={`Lihat detail ${term.term}`}
                    className="flex min-h-[48px] w-full items-center gap-3 px-1 py-2.5 text-left transition hover:bg-ice-soft/50 dark:hover:bg-white/[0.04]"
                  >
                    <span className="min-w-0 flex-1 truncate font-reader text-[16px] font-bold text-ink dark:text-white">
                      {term.term}
                    </span>
                    <span aria-hidden="true" className="shrink-0 text-ink/35 dark:text-white/35">›</span>
                  </button>
                </li>
              ))}
              {visible.length > limit ? (
                <li ref={sentinelRef} aria-hidden="true" className="py-3 text-center text-[13px] font-semibold text-ink/45 dark:text-white/45">
                  Memuat lagi…
                </li>
              ) : null}
            </ul>
            </div>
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
