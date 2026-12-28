"use client";

// Worldbuilding Studio (Rizieq, 2026-12-29): halaman privat
// per karya, inline di editor, tab Tokoh / Tempat / Timeline /
// Glosarium / Peta. Daftar item label-only scroll-in-box;
// ketuk item (atau Tambah) membuka popup detail solid 100%
// buat tambah/edit/hapus sederhana. Setiap perubahan naik
// lewat onChange -> autosave pola dokumen existing yang sama
// (JSON di body doc kind "worldbuilding"). HP + desktop,
// terang/gelap, tanpa gradasi.

import { useEffect, useRef, useState } from "react";
import {
  WORLDBUILDING_TABS,
  emptyWorldbuildingItem,
  type WorldbuildingDoc,
  type WorldbuildingItem,
  type WorldbuildingTab,
} from "@/lib/documentFormats";

const TAB_META: Record<
  WorldbuildingTab,
  {
    label: string;
    addLabel: string;
    empty: string;
    nameLabel: string;
    namePlaceholder: string;
    noteLabel: string;
    notePlaceholder: string;
  }
> = {
  characters: {
    label: "Tokoh",
    addLabel: "Tambah Tokoh",
    empty: "Belum ada tokoh di worldbuilding ini.",
    nameLabel: "Nama Tokoh",
    namePlaceholder: "Nama tokoh…",
    noteLabel: "Catatan",
    notePlaceholder: "Peran, sifat, latar, relasi…",
  },
  places: {
    label: "Tempat",
    addLabel: "Tambah Tempat",
    empty: "Belum ada tempat di worldbuilding ini.",
    nameLabel: "Nama Tempat",
    namePlaceholder: "Nama tempat…",
    noteLabel: "Catatan",
    notePlaceholder: "Suasana, aturan, siapa yang tinggal di sana…",
  },
  timeline: {
    label: "Timeline",
    addLabel: "Tambah Peristiwa",
    empty: "Belum ada peristiwa di timeline ini.",
    nameLabel: "Peristiwa",
    namePlaceholder: "Judul peristiwa…",
    noteLabel: "Catatan",
    notePlaceholder: "Apa yang terjadi dan dampaknya…",
  },
  glossary: {
    label: "Glosarium",
    addLabel: "Tambah Istilah",
    empty: "Belum ada istilah di glosarium ini.",
    nameLabel: "Istilah",
    namePlaceholder: "Istilah khas duniamu…",
    noteLabel: "Arti",
    notePlaceholder: "Arti dan cara pakainya…",
  },
  maps: {
    label: "Peta",
    addLabel: "Tambah Peta",
    empty: "Belum ada peta di worldbuilding ini.",
    nameLabel: "Nama Peta",
    namePlaceholder: "Nama peta…",
    noteLabel: "Keterangan",
    notePlaceholder: "Wilayah yang digambarkan, penanda penting…",
  },
};

const sectionClass =
  "rounded-[24px] border border-ice-deep/10 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-graphite-surface sm:p-5";
const inputClass = "aks-input !rounded-2xl";
const labelClass = "aks-label";

function itemSubtitle(tab: WorldbuildingTab, item: WorldbuildingItem): string {
  if (tab === "timeline" && item.when.trim()) return item.when.trim();
  if (tab === "maps" && item.link.trim()) return item.link.trim();
  return item.note.trim().split("\n")[0] ?? "";
}

export function WorldbuildingEditor({
  doc,
  onChange,
  readOnly = false,
}: {
  doc: WorldbuildingDoc;
  onChange?: (next: WorldbuildingDoc) => void;
  /** Panel pin di samping bab: baca saja, tanpa popup edit. */
  readOnly?: boolean;
}) {
  const [tab, setTab] = useState<WorldbuildingTab>("characters");
  // Popup detail: item yang sedang diedit (salinan draft),
  // null = tutup. isNew membedakan tambah vs edit.
  const [draft, setDraft] = useState<WorldbuildingItem | null>(null);
  const [draftIsNew, setDraftIsNew] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (draft) {
      setConfirmDelete(false);
      const timer = window.setTimeout(
        () => nameInputRef.current?.focus(),
        50,
      );
      return () => window.clearTimeout(timer);
    }
  }, [draft?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!draft) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && event.isTrusted) setDraft(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [draft]);

  const meta = TAB_META[tab];
  const items = doc[tab];

  const commit = (nextItems: WorldbuildingItem[]) => {
    onChange?.({ ...doc, [tab]: nextItems });
  };

  const saveDraft = () => {
    if (!draft || !draft.name.trim()) return;
    const saved = { ...draft, name: draft.name.trim() };
    commit(
      draftIsNew
        ? [...items, saved]
        : items.map((item) => (item.id === saved.id ? saved : item)),
    );
    setDraft(null);
  };

  const deleteDraft = () => {
    if (!draft) return;
    commit(items.filter((item) => item.id !== draft.id));
    setDraft(null);
  };

  return (
    <div className={sectionClass}>
      {/* Tab pill rata halaman, geser di HP bila sempit. */}
      <div
        role="tablist"
        aria-label="Bagian worldbuilding"
        className="-mx-1 flex gap-1.5 overflow-x-auto overscroll-contain px-1 pb-1"
      >
        {WORLDBUILDING_TABS.map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition active:scale-[0.98] ${
              tab === key
                ? "bg-ice-calm text-white"
                : "bg-ink/[0.05] text-ink/70 hover:bg-ice-soft hover:text-ice-deep dark:bg-white/[0.07] dark:text-white/70 dark:hover:bg-ice/15 dark:hover:text-ice-bright"
            }`}
          >
            {TAB_META[key].label}
            {doc[key].length > 0 && (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold tabular-nums leading-none ${
                  tab === key
                    ? "bg-white/25 text-white"
                    : "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
                }`}
              >
                {doc[key].length}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Daftar label-only, scroll di dalam kotaknya. */}
      {items.length === 0 ? (
        <p className="px-1 py-8 text-center text-sm font-medium text-ink/55 dark:text-white/55">
          {meta.empty}
        </p>
      ) : (
        <div className="aks-scroll-visible mt-3 max-h-[min(480px,60dvh)] overscroll-contain rounded-2xl border border-ink/10 dark:border-white/10">
          <ul className="divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
            {items.map((item) => {
              const subtitle = itemSubtitle(tab, item);
              const row = (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold leading-snug text-ink dark:text-white">
                      {item.name || "(tanpa nama)"}
                    </span>
                    {subtitle && (
                      <span className="block truncate text-[13px] leading-snug text-ink/55 dark:text-white/55">
                        {subtitle}
                      </span>
                    )}
                  </span>
                  {!readOnly && (
                    <span
                      aria-hidden="true"
                      className="shrink-0 font-semibold text-ink/30 dark:text-white/30"
                    >
                      {"→"}
                    </span>
                  )}
                </>
              );
              return (
                <li key={item.id}>
                  {readOnly ? (
                    <div className="flex min-h-[52px] w-full items-center gap-2 px-4 py-2.5">
                      {row}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setDraft({ ...item });
                        setDraftIsNew(false);
                      }}
                      aria-label={`Buka ${meta.label.toLowerCase()} ${item.name || "tanpa nama"}`}
                      className="flex min-h-[52px] w-full items-center gap-2 px-4 py-2.5 text-left transition hover:bg-ink/[0.03] active:scale-[0.995] dark:hover:bg-white/[0.04]"
                    >
                      {row}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {!readOnly && (
        <button
          type="button"
          onClick={() => {
            setDraft(emptyWorldbuildingItem());
            setDraftIsNew(true);
          }}
          className="aks-btn-secondary aks-btn-sm mt-4 !rounded-full"
        >
          {`+ ${meta.addLabel}`}
        </button>
      )}

      {/* Popup detail tambah/edit: solid 100% terang/gelap
          (aks-modal-panel), klik luar / Escape / Batal tutup
          tanpa menyimpan draft. */}
      {draft && !readOnly && (
        <div
          className="aks-modal-backdrop fixed inset-0 z-[80] flex items-center justify-center bg-navy-deeper/50 p-3 backdrop-blur-md dark:bg-black/60 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={`${draftIsNew ? meta.addLabel : `Edit ${meta.label}`}`}
          onClick={() => setDraft(null)}
        >
          <div
            className="aks-modal-panel max-h-[calc(100dvh-1.5rem)] w-full max-w-md overflow-y-auto overscroll-contain rounded-[20px] border border-ice-deep/15 bg-white p-5 shadow-lift dark:border-white/10 dark:bg-graphite"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-reader text-[20px] font-bold leading-tight text-ink dark:text-white">
              {draftIsNew ? meta.addLabel : `Edit ${meta.label}`}
            </h3>
            <div className="mt-4 space-y-4">
              <div>
                <label htmlFor="wb-item-name" className={labelClass}>
                  {meta.nameLabel}
                </label>
                <input
                  ref={nameInputRef}
                  id="wb-item-name"
                  value={draft.name}
                  maxLength={200}
                  placeholder={meta.namePlaceholder}
                  onChange={(e) =>
                    setDraft({ ...draft, name: e.target.value })
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      saveDraft();
                    }
                  }}
                  className={inputClass}
                />
              </div>
              {tab === "timeline" && (
                <div>
                  <label htmlFor="wb-item-when" className={labelClass}>
                    Waktu
                  </label>
                  <input
                    id="wb-item-when"
                    value={draft.when}
                    maxLength={120}
                    placeholder="Mis. Tahun 1024, sebelum perang besar…"
                    onChange={(e) =>
                      setDraft({ ...draft, when: e.target.value })
                    }
                    className={inputClass}
                  />
                </div>
              )}
              {tab === "maps" && (
                <div>
                  <label htmlFor="wb-item-link" className={labelClass}>
                    Tautan Gambar Peta
                  </label>
                  <input
                    id="wb-item-link"
                    value={draft.link}
                    maxLength={500}
                    inputMode="url"
                    placeholder="https://… (boleh kosong)"
                    onChange={(e) =>
                      setDraft({ ...draft, link: e.target.value })
                    }
                    className={inputClass}
                  />
                  {/^https?:\/\//i.test(draft.link.trim()) && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={draft.link.trim()}
                      alt={draft.name ? `Peta ${draft.name}` : "Pratinjau peta"}
                      loading="lazy"
                      className="mt-3 max-h-56 w-full rounded-2xl border border-ink/10 object-contain dark:border-white/10"
                      onError={(e) => {
                        e.currentTarget.style.display = "none";
                      }}
                    />
                  )}
                </div>
              )}
              <div>
                <label htmlFor="wb-item-note" className={labelClass}>
                  {meta.noteLabel}
                </label>
                <textarea
                  id="wb-item-note"
                  value={draft.note}
                  rows={5}
                  maxLength={5000}
                  placeholder={meta.notePlaceholder}
                  onChange={(e) =>
                    setDraft({ ...draft, note: e.target.value })
                  }
                  className={`${inputClass} resize-y leading-6`}
                />
              </div>
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!draft.name.trim()}
                onClick={saveDraft}
                className="aks-btn-primary min-w-0 flex-1 !rounded-full disabled:opacity-50"
              >
                Simpan
              </button>
              <button
                type="button"
                onClick={() => setDraft(null)}
                className="aks-btn-secondary min-w-0 flex-1 !rounded-full"
              >
                Batal
              </button>
            </div>
            {!draftIsNew &&
              (confirmDelete ? (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <p className="min-w-0 flex-1 text-sm font-semibold text-danger dark:text-danger-bright">
                    {`Hapus ${draft.name || meta.label.toLowerCase()} ini?`}
                  </p>
                  <button
                    type="button"
                    onClick={deleteDraft}
                    className="inline-flex min-h-[44px] items-center rounded-full bg-danger px-4 text-sm font-bold text-white transition active:scale-[0.98]"
                  >
                    Ya, Hapus
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="aks-btn-ghost !rounded-full"
                  >
                    Tidak
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="mt-2 inline-flex min-h-[44px] items-center text-sm font-semibold text-danger transition hover:underline dark:text-danger-bright"
                >
                  {`Hapus ${meta.label}`}
                </button>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
