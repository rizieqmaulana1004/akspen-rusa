"use client";

// Filter popup seragam buat semua slug tools (audit tools
// 2026-12-27 wilayah D, pola Materi): satu tombol Filter
// (+badge jumlah aktif) -> popup radio list per kelompok +
// Urutkan di popup yang sama -> Terapkan, pill aktif x di
// bawahnya. Tanpa Reset: melepas lewat pilihan "Semua" di
// popup atau pill x. Chip hanya buat <=3 pilihan satu baris
// (ToolChips). Pilihan tunggal besar (bahasa 77, cuplikan 25)
// pakai ToolPicker: tombol nilai -> popup radio + cari.

import { useState } from "react";
import { Section } from "@/components/FilterBar";
import { ModalShell } from "@/components/ModalShell";

export interface ToolFilterOption {
  value: string;
  label: string;
}

export interface ToolFilterGroup {
  id: string;
  /** Judul kelompok di popup, mis. "Kategori", "Wilayah". */
  label: string;
  options: ToolFilterOption[];
  value: string;
  onChange: (value: string) => void;
  /** Nilai bawaan (tidak dihitung aktif). Default "". */
  defaultValue?: string;
  /** Label pilihan bawaan bila defaultValue "" dan bukan
   *  salah satu options, mis. "Semua Kategori". */
  allLabel?: string;
}

export interface ToolSortSpec {
  options: ToolFilterOption[];
  value: string;
  onChange: (value: string) => void;
  defaultValue?: string;
}

function groupDefault(g: ToolFilterGroup): string {
  return g.defaultValue ?? "";
}

function optionLabel(
  options: ToolFilterOption[],
  value: string,
): string {
  return options.find((o) => o.value === value)?.label ?? value;
}

export function ToolFilterBar({
  title,
  groups,
  sort,
  countLabel,
}: {
  /** Judul popup, mis. "Filter Kamus Istilah". */
  title: string;
  groups: ToolFilterGroup[];
  sort?: ToolSortSpec;
  countLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [draftSort, setDraftSort] = useState("");
  const [openSection, setOpenSection] = useState<string>("");

  const usableGroups = groups.filter((g) => g.options.length > 0);
  if (usableGroups.length === 0 && !sort?.options.length) return null;

  const sortDefault = sort?.defaultValue ?? sort?.options[0]?.value ?? "";
  const activeGroups = usableGroups.filter(
    (g) => g.value !== groupDefault(g),
  );
  const sortActive = Boolean(sort && sort.value !== sortDefault);
  const activeCount = activeGroups.length + (sortActive ? 1 : 0);

  function openPopup() {
    const next: Record<string, string> = {};
    for (const g of usableGroups) next[g.id] = g.value;
    setDraft(next);
    setDraftSort(sort?.value ?? sortDefault);
    setOpenSection(usableGroups[0]?.id ?? "urutkan");
    setOpen(true);
  }

  function apply() {
    for (const g of usableGroups) {
      const v = draft[g.id] ?? g.value;
      if (v !== g.value) g.onChange(v);
    }
    if (sort && draftSort !== sort.value) sort.onChange(draftSort);
    setOpen(false);
  }

  const draftActive =
    usableGroups.filter((g) => (draft[g.id] ?? "") !== groupDefault(g))
      .length + (sort && draftSort !== sortDefault ? 1 : 0);

  return (
    <div className="mt-3">
      <div className="flex items-center gap-2 rounded-full border border-ink/10 bg-white/70 aks-glass-chrome p-1.5 shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite/70 sm:gap-3 sm:p-2">
        <button
          type="button"
          onClick={openPopup}
          aria-expanded={open}
          aria-haspopup="dialog"
          className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition active:scale-[0.97] sm:gap-2 sm:px-4 ${
            activeCount > 0
              ? "bg-ice-calm text-white shadow-card hover:bg-ice-calmHover dark:bg-ice-calmDark"
              : "bg-ice-soft text-ice-deep hover:bg-ice/20 dark:bg-ice/15 dark:text-ice-bright dark:hover:bg-ice/25"
          }`}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]">
            <path d="M4 5h16l-6.2 7.2V19l-3.6-2v-4.8L4 5Z" />
          </svg>
          Filter
          {activeCount > 0 ? (
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-white/25 px-1 text-[11px] font-bold tabular-nums text-white">
              {activeCount}
            </span>
          ) : null}
        </button>
        {countLabel ? (
          <p aria-live="polite" className="aks-meta min-w-0 truncate tabular-nums">
            {countLabel}
          </p>
        ) : null}
      </div>

      {activeCount > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {activeGroups.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => g.onChange(groupDefault(g))}
              aria-label={`Hapus filter ${g.label}: ${optionLabel(g.options, g.value)}`}
              className="aks-fade-in aks-pill max-w-full !bg-ice-soft text-ice-deep hover:!bg-ice/25 dark:!bg-ice/15 dark:text-ice-bright dark:hover:!bg-ice/25"
            >
              <span className="min-w-0 truncate">
                {optionLabel(g.options, g.value)}
              </span>
              <span aria-hidden="true" className="shrink-0 text-base leading-none">×</span>
            </button>
          ))}
          {sortActive && sort ? (
            <button
              type="button"
              onClick={() => sort.onChange(sortDefault)}
              aria-label={`Hapus urutan: ${optionLabel(sort.options, sort.value)}`}
              className="aks-fade-in aks-pill max-w-full !bg-ice-soft text-ice-deep hover:!bg-ice/25 dark:!bg-ice/15 dark:text-ice-bright dark:hover:!bg-ice/25"
            >
              <span className="min-w-0 truncate">
                {`Urut: ${optionLabel(sort.options, sort.value)}`}
              </span>
              <span aria-hidden="true" className="shrink-0 text-base leading-none">×</span>
            </button>
          ) : null}
        </div>
      ) : null}

      {open ? (
        <ModalShell label={title} onClose={() => setOpen(false)} closeOnBack frosted panelClassName="max-w-lg">
          <div>
            <div className="sticky -top-5 z-10 -mx-5 -mt-5 flex items-center justify-between gap-3 bg-transparent px-5 pb-3 pt-5 backdrop-blur-xl sm:-top-6 sm:-mx-6 sm:-mt-6 sm:px-6 sm:pt-6">
              <h3 className="aks-h2">{title}</h3>
              <button type="button" onClick={() => setOpen(false)} aria-label="Tutup filter" className="aks-icon-btn">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-5 w-5">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
            <div className="mt-3 sm:mt-5">
              {usableGroups.map((g) => {
                const def = groupDefault(g);
                const hasDefaultOption = g.options.some((o) => o.value === def);
                const options = [
                  ...(hasDefaultOption
                    ? []
                    : [{
                        key: "__all",
                        label: g.allLabel ?? `Semua ${g.label}`,
                        checked: (draft[g.id] ?? "") === def,
                        onChange: () => setDraft((d) => ({ ...d, [g.id]: def })),
                      }]),
                  ...g.options.map((o) => ({
                    // Nilai bawaan bukan pilihan aktif: badge
                    // seksi tidak menghitungnya (Section
                    // mengecualikan kunci __all).
                    key: o.value === def ? "__all" : o.value,
                    label: o.label,
                    checked: (draft[g.id] ?? "") === o.value,
                    onChange: () => setDraft((d) => ({ ...d, [g.id]: o.value })),
                  })),
                ];
                return (
                  <Section
                    key={g.id}
                    title={g.label}
                    type="radio"
                    name={`tool-filter-${g.id}`}
                    open={openSection === g.id}
                    onToggle={() =>
                      setOpenSection((cur) => (cur === g.id ? "" : g.id))}
                    searchPlaceholder="Cari pilihan"
                    noMatchLabel="Tidak ada pilihan yang cocok."
                    options={options}
                  />
                );
              })}
              {sort?.options.length ? (
                <Section
                  title="Urutkan"
                  type="radio"
                  name="tool-filter-urutkan"
                  open={openSection === "urutkan"}
                  onToggle={() =>
                    setOpenSection((cur) => (cur === "urutkan" ? "" : "urutkan"))}
                  searchPlaceholder="Cari urutan"
                  noMatchLabel="Tidak ada urutan yang cocok."
                  options={sort.options.map((o) => ({
                    key: o.value === sortDefault ? "__all" : o.value,
                    label: o.label,
                    checked: draftSort === o.value,
                    onChange: () => setDraftSort(o.value),
                  }))}
                />
              ) : null}
            </div>
            <div className="sticky bottom-0 -mx-5 -mb-5 mt-4 bg-transparent px-5 pb-5 pt-3 backdrop-blur-xl sm:-mx-6 sm:-mb-6 sm:px-6 sm:pb-6">
              <p className="aks-meta" aria-live="polite">
                {draftActive > 0
                  ? `${draftActive} filter aktif.`
                  : "Belum ada filter aktif."}
              </p>
              <div className="mt-3 flex items-center justify-end gap-2">
                <button type="button" onClick={apply} className="aks-btn-primary">
                  Terapkan
                </button>
              </div>
            </div>
          </div>
        </ModalShell>
      ) : null}
    </div>
  );
}

/** Chip sejajar satu baris, hanya buat <=3 pilihan pendek. */
export function ToolChips({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: ToolFilterOption[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex flex-nowrap gap-1.5" role="group" aria-label={label}>
      {options.slice(0, 3).map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={`min-h-[44px] min-w-0 flex-1 truncate rounded-full border px-2 text-[13px] font-semibold transition sm:flex-none sm:px-4 sm:text-sm ${
            value === o.value
              ? "border-ice bg-ice-soft text-ice-deep dark:bg-ice/20 dark:text-ice-bright"
              : "border-ink/10 text-ink/70 hover:border-ice/50 dark:border-white/10 dark:text-white/70"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Pilihan tunggal dari daftar panjang (bahasa, cuplikan,
 *  negara): tombol nilai terpilih -> popup radio + cari,
 *  klik pilihan langsung terpasang dan popup tertutup. */
export function ToolPicker({
  label,
  title,
  options,
  value,
  onChange,
  className = "",
}: {
  /** Label di atas tombol, mis. "Bahasa asal". */
  label: string;
  /** Judul popup; default "Pilih {label}". */
  title?: string;
  options: ToolFilterOption[];
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selectedLabel = options.some((o) => o.value === value)
    ? optionLabel(options, value)
    : `Pilih ${label}`;
  const needle = query.trim().toLowerCase();
  const visible = needle
    ? options.filter((o) => o.label.toLowerCase().includes(needle))
    : options;
  return (
    <div className={className}>
      <span className="aks-label mb-1.5 block">{label}</span>
      <button
        type="button"
        onClick={() => { setQuery(""); setOpen(true); }}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}: ${selectedLabel}. Ketuk buat ganti.`}
        className="aks-input mt-0 flex min-h-[44px] w-full min-w-0 items-center justify-between gap-2 text-left"
      >
        <span className="min-w-0 truncate font-semibold">{selectedLabel}</span>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px] shrink-0 text-ink/65 dark:text-white/65">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open ? (
        <ModalShell
          label={title ?? `Pilih ${label}`}
          onClose={() => setOpen(false)}
          closeOnBack
          frosted
          panelClassName="max-w-lg"
        >
          <div>
            <div className="flex items-center justify-between gap-3">
              <h3 className="aks-h2">{title ?? `Pilih ${label}`}</h3>
              <button type="button" onClick={() => setOpen(false)} aria-label="Tutup pilihan" className="aks-icon-btn">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-5 w-5">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
            {options.length > 8 ? (
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Cari ${label.toLowerCase()}…`}
                aria-label={`Cari ${label.toLowerCase()}`}
                className="aks-input mt-3 w-full"
              />
            ) : null}
            <p className="aks-meta mt-2 tabular-nums" aria-live="polite">
              {`${visible.length} pilihan`}
            </p>
            <div className="mt-2 max-h-[52vh] overflow-y-auto overscroll-contain pr-1">
              <div className="flex flex-col" role="radiogroup" aria-label={label}>
                {visible.map((o) => (
                  <label
                    key={o.value}
                    className={`flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-md px-2 text-sm transition-colors hover:bg-ink/[0.03] dark:hover:bg-white/[0.04] ${
                      o.value === value
                        ? "font-semibold text-ice-deep dark:text-ice-bright"
                        : "font-medium text-ink/80 dark:text-white/80"
                    }`}
                  >
                    <input
                      type="radio"
                      name={`tool-picker-${label}`}
                      checked={o.value === value}
                      onChange={() => { onChange(o.value); setOpen(false); }}
                      className="h-6 w-6 shrink-0 cursor-pointer accent-ice-deep"
                    />
                    <span className="min-w-0 break-words">{o.label}</span>
                  </label>
                ))}
                {visible.length === 0 ? (
                  <p className="aks-meta px-2 py-2">Tidak ada pilihan yang cocok.</p>
                ) : null}
              </div>
            </div>
          </div>
        </ModalShell>
      ) : null}
    </div>
  );
}
