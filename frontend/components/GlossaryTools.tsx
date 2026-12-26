"use client";

// Kamus Istilah Kepenulisan di Tools Belajar: cari istilah,
// penjelasan singkat + contoh. Dataset panel type "istilah"
// (jelajah/cari server, muat bertahap) digabung istilah admin
// dari glossary server; admin menimpa istilah sama, panel
// mati = glossary admin tampil utuh.

import { useEffect, useMemo, useState } from "react";
import { ToolFilterBar } from "@/components/ToolFilter";
import { formatToolCount, isCleanTerm, isWritingCategory } from "@/lib/toolDisplay";
import {
  EntryList,
  EntryPopup,
  glossaryToDisplay,
  usePanelEntries,
} from "@/components/PanelEntries";
import { fetchGlossaryTerms, type GlossaryTerm } from "@/lib/glossary";
import {
  filterDisplayEntries,
  mergeDisplayEntries,
  panelToDisplay,
  type DisplayEntry,
} from "@/lib/toolsEntries";

const SORT_OPTIONS = [
  { value: "az", label: "A–Z" },
  { value: "za", label: "Z–A" },
  { value: "kategori", label: "Kategori" },
];

export function GlossarySection() {
  const [terms, setTerms] = useState<GlossaryTerm[] | null>(null);
  const [error, setError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [selected, setSelected] = useState<DisplayEntry | null>(null);
  const [sort, setSort] = useState("az");
  const panel = usePanelEntries(["istilah"], query);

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

  const visible = useMemo(() => {
    const admin = filterDisplayEntries(
      (terms ?? []).map(glossaryToDisplay),
      query,
      category,
    );
    // Panel bisa berisi dump kamus umum: tampilkan hanya
    // istilah berkategori kepenulisan yang bersih. Istilah
    // admin selalu tampil.
    const fromPanel = panel.entries
      .map((e) => panelToDisplay(e, "Umum"))
      .filter((e) => isCleanTerm(e.term) && e.category !== "Umum" &&
        isWritingCategory(e.category) &&
        (!category || e.category === category));
    const out = mergeDisplayEntries([admin, fromPanel]);
    if (sort === "za") out.sort((a, b) => b.term.localeCompare(a.term, "id"));
    else if (sort === "kategori") {
      out.sort((a, b) => a.category.localeCompare(b.category, "id") || a.term.localeCompare(b.term, "id"));
    } else out.sort((a, b) => a.term.localeCompare(b.term, "id"));
    return out;
  }, [terms, panel.entries, query, category, sort]);

  const categories = useMemo(
    () => [...new Set([
      ...(terms ?? []).map((t) => t.category),
      ...panel.entries
        .map((e) => e.category || "Umum")
        .filter((c) => c !== "Umum" && isWritingCategory(c)),
    ])].sort((a, b) => a.localeCompare(b, "id")),
    [terms, panel.entries],
  );
  const glossaryLoading = terms === null && !error;
  const showLoading = glossaryLoading && panel.loading && !panel.panelActive;
  const showError = error && !panel.panelActive && !panel.loading;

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
        <ToolFilterBar
          title="Filter Kamus Istilah"
          groups={[{
            id: "kategori", label: "Kategori",
            options: (categories).map((c) => ({ value: c, label: c })),
            value: category, onChange: setCategory,
          }]}
          countLabel={showLoading ? "Memuat…"
            : `${formatToolCount(visible.length)} istilah`}
          sort={{ options: SORT_OPTIONS, value: sort, onChange: setSort }}
        />

        {showLoading ? (
          <p role="status" className="py-8 text-center text-sm font-semibold text-ink/60 dark:text-white/60">
            Memuat kamus istilah…
          </p>
        ) : showError ? (
          <div role="alert" className="py-8 text-center">
            <p className="text-sm font-semibold text-danger">Kamus istilah belum bisa dimuat.</p>
            <button type="button" className="aks-btn-secondary mt-3" onClick={() => setReloadKey((k) => k + 1)}>Coba Lagi</button>
          </div>
        ) : (
          <EntryList
            entries={visible}
            emptyText={query.trim()
              ? `Istilah “${query.trim()}” belum ada di kamus. Coba kata lain.`
              : "Belum ada istilah di kategori ini."}
            hasMore={panel.hasMore}
            loadingMore={panel.loadingMore}
            onLoadMore={panel.loadMore}
            resetKey={`${query}|${category}|${sort}`}
            onPick={setSelected}
          />
        )}
      </div>
      {selected ? (
        <EntryPopup
          eyebrow={`Kamus Istilah · ${selected.category}`}
          entry={selected}
          onClose={() => setSelected(null)}
        />
      ) : null}
    </section>
  );
}
