"use client";

// Filter kategori rapi kayak filter Materi (Rizieq, 2026-12-26):
// tombol Filter (badge jumlah aktif) + pill aktif yang bisa
// dihapus, pilihan kategori di popup radio, bukan chip geser
// yang kepotong kiri di HP.

import { useState } from "react";
import { Section } from "@/components/FilterBar";
import { ModalShell } from "@/components/ModalShell";

export function CategoryFilter({
  title,
  categories,
  value,
  onChange,
  countLabel,
  sortOptions,
  sortValue,
  onSortChange,
  filterLabel = "Kategori",
  allLabel = "Semua Kategori",
}: {
  /** Judul popup, mis. "Filter Kosakata Sastra". */
  title: string;
  categories: string[];
  value: string;
  onChange: (category: string) => void;
  /** Teks jumlah hasil di samping tombol, mis. "48 kata". */
  countLabel?: string;
  /** Urutan seragam kayak Materi: dropdown Urutkan di kanan. */
  sortOptions?: { value: string; label: string }[];
  sortValue?: string;
  onSortChange?: (sort: string) => void;
  filterLabel?: string;
  allLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const [sectionOpen, setSectionOpen] = useState(true);

  if (categories.length < 2 && !sortOptions?.length) return null;

  return (
    <div className="mt-3">
      <div className="flex items-center gap-2 rounded-full border border-ink/10 bg-white/70 p-1.5 shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite/70 sm:gap-3 sm:p-2">
        {categories.length >= 2 ? (
        <button
          type="button"
          onClick={() => {
            setDraft(value);
            setOpen(true);
          }}
          aria-expanded={open}
          aria-haspopup="dialog"
          className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition active:scale-[0.97] sm:gap-2 sm:px-4 ${
            value
              ? "bg-ice-calm text-white shadow-card hover:bg-ice-calmHover dark:bg-ice-calmDark"
              : "bg-ice-soft text-ice-deep hover:bg-ice/20 dark:bg-ice/15 dark:text-ice-bright dark:hover:bg-ice/25"
          }`}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]">
            <path d="M4 5h16l-6.2 7.2V19l-3.6-2v-4.8L4 5Z" />
          </svg>
          Filter
          {value && (
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-white/25 px-1 text-[11px] font-bold tabular-nums text-white">
              1
            </span>
          )}
        </button>
        ) : null}
        {countLabel ? (
          <p aria-live="polite" className="aks-meta hidden min-w-0 truncate tabular-nums min-[430px]:block">
            {countLabel}
          </p>
        ) : null}
        {sortOptions?.length && onSortChange ? (
          <label className="ml-auto flex min-w-0 items-center justify-end gap-2 text-sm font-medium text-ink/60 dark:text-white/60">
            <span className="hidden sm:inline">Urutkan</span>
            <span className="relative inline-flex min-w-0 max-w-[190px] flex-1 sm:flex-none">
              <select
                value={sortValue}
                onChange={(e) => onSortChange(e.target.value)}
                aria-label={`Urutkan ${title.replace(/^Filter /, "").toLowerCase()}`}
                className="min-h-[44px] w-full min-w-0 cursor-pointer appearance-none truncate rounded-full border border-transparent bg-ink/[0.05] py-2 pl-3.5 pr-9 text-sm font-semibold text-ink outline-none transition hover:bg-ink/[0.08] focus:border-ice-deep focus:ring-2 focus:ring-ice/25 active:scale-[0.98] dark:bg-white/[0.08] dark:text-white dark:hover:bg-white/[0.12] [&>option]:bg-white [&>option]:text-ink dark:[&>option]:bg-graphite-surface dark:[&>option]:text-white"
              >
                {sortOptions.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="pointer-events-none absolute right-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-ink/45 dark:text-white/45">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </span>
          </label>
        ) : null}
      </div>

      {value && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onChange("")}
            aria-label={`Hapus filter: ${value}`}
            className="aks-fade-in aks-pill max-w-full !bg-ice-soft text-ice-deep hover:!bg-ice/25 dark:!bg-ice/15 dark:text-ice-bright dark:hover:!bg-ice/25"
          >
            <span className="min-w-0 truncate">{value}</span>
            <span aria-hidden="true" className="shrink-0 text-base leading-none">×</span>
          </button>
          <button
            type="button"
            onClick={() => onChange("")}
            className="inline-flex min-h-[44px] items-center rounded-md px-2.5 text-[13px] font-semibold text-ink/60 underline-offset-4 transition hover:text-ice-deep hover:underline dark:text-white/60 dark:hover:text-ice-bright"
          >
            Hapus Filter
          </button>
        </div>
      )}

      {open && (
        <ModalShell
          label={title}
          onClose={() => setOpen(false)}
          closeOnBack
          frosted
          panelClassName="max-w-lg"
        >
          <div>
            <div className="sticky -top-5 z-10 -mx-5 -mt-5 flex items-center justify-between gap-3 bg-white/70 px-5 pb-3 pt-5 backdrop-blur-xl dark:bg-graphite-surface/70 sm:-top-6 sm:-mx-6 sm:-mt-6 sm:px-6 sm:pt-6">
              <h3 className="aks-h2">{title}</h3>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Tutup filter"
                className="aks-icon-btn"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-5 w-5">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>

            <div className="mt-3 sm:mt-5">
              <Section
                title={filterLabel}
                type="radio"
                name="filter-kategori"
                open={sectionOpen}
                onToggle={() => setSectionOpen((v) => !v)}
                searchPlaceholder="Cari pilihan"
                noMatchLabel="Tidak ada pilihan yang cocok."
                options={[
                  {
                    key: "__all",
                    label: allLabel,
                    checked: draft === "",
                    onChange: () => setDraft(""),
                  },
                  ...categories.map((cat) => ({
                    key: cat,
                    label: cat,
                    checked: draft === cat,
                    onChange: () => setDraft(cat),
                  })),
                ]}
              />
            </div>

            <div className="sticky -bottom-5 -mx-5 mt-2 border-t border-ink/10 bg-white/70 px-5 pb-5 pt-4 backdrop-blur-xl dark:border-white/10 dark:bg-graphite-surface/70 sm:-bottom-6 sm:-mx-6 sm:px-6 sm:pb-6">
              <p className="aks-meta" aria-live="polite">
                {draft ? `1 filter aktif: ${draft}` : "Belum ada filter aktif."}
              </p>
              <div className="mt-3 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDraft("")}
                  className="aks-btn-secondary"
                >
                  Reset
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onChange(draft);
                    setOpen(false);
                  }}
                  className="aks-btn-primary"
                >
                  Terapkan
                </button>
              </div>
            </div>
          </div>
        </ModalShell>
      )}
    </div>
  );
}
