"use client";

// Halaman Tokoh per karya (Rizieq, 2026-12-29): daftar tokoh
// label-only scroll-in-box, tambah/edit/hapus banyak tokoh,
// detail di popup solid 100%. Sumber data = endpoint
// characters final (/author/novels/{slug}/characters), entri
// yang sama dengan Tokoh & Kata kind "character" (token
// mention [[bible:id|nama]]), jadi tokoh lama langsung
// tampil di sini, panel Tokoh & Kata tetap utuh, dan @ di
// editor bab memanggil daftar yang sama lalu menyisipkan
// nama tokohnya. Halaman ini privat penulis.

import { useEffect, useMemo, useRef, useState } from "react";
import type { BibleEntry } from "@/lib/studio";

interface CharacterDraft {
  id: string | null;
  name: string;
  summary: string;
  details: string;
}

const inputClass = "aks-input !rounded-2xl";
const labelClass = "aks-label";

export function CharacterPage({
  entries,
  loadError,
  onRetryLoad,
  onSave,
  onDelete,
}: {
  /** Hanya entri kind character karya ini. */
  entries: BibleEntry[];
  loadError: boolean;
  onRetryLoad: () => void;
  /** Buat (id null) atau ubah tokoh; throw = gagal, pesan tampil. */
  onSave: (draft: CharacterDraft) => Promise<void>;
  onDelete: (entry: BibleEntry) => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<CharacterDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = [...entries].sort((a, b) =>
      a.name.localeCompare(b.name, "id"),
    );
    return q
      ? rows.filter(
          (entry) =>
            entry.name.toLowerCase().includes(q) ||
            entry.summary.toLowerCase().includes(q),
        )
      : rows;
  }, [entries, query]);

  useEffect(() => {
    if (!draft) return;
    setConfirmDelete(false);
    setError("");
    const timer = window.setTimeout(() => nameInputRef.current?.focus(), 50);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && event.isTrusted && !busy) {
        setDraft(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
    };
    // draft.id: popup baru/edit lain; ketikan tidak me-reset.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft?.id, draft === null]);

  const save = async () => {
    if (!draft || busy || !draft.name.trim()) return;
    setBusy(true);
    setError("");
    try {
      await onSave({ ...draft, name: draft.name.trim() });
      setDraft(null);
    } catch {
      setError("Tokoh belum bisa disimpan. Coba lagi sebentar.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!draft?.id || busy) return;
    const entry = entries.find((e) => e.id === draft.id);
    if (!entry) {
      setDraft(null);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onDelete(entry);
      setDraft(null);
    } catch {
      setError("Tokoh belum bisa dihapus. Coba lagi sebentar.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-[24px] border border-ice-deep/10 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-graphite-surface sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 text-sm leading-6 text-ink/65 dark:text-white/65">
          Siapkan tokoh karya ini di sini. Di editor bab, ketik{" "}
          <strong className="font-bold text-ink dark:text-white">@</strong>{" "}
          buat memanggil daftar ini dan menyisipkan namanya.
        </p>
        <button
          type="button"
          onClick={() =>
            setDraft({ id: null, name: "", summary: "", details: "" })
          }
          className="aks-btn-primary aks-btn-sm shrink-0 !rounded-full"
        >
          + Tambah Tokoh
        </button>
      </div>

      {entries.length > 6 && (
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari tokoh…"
          aria-label="Cari tokoh"
          className="aks-input mt-4 !rounded-full"
        />
      )}

      {loadError && entries.length === 0 ? (
        <div className="px-1 py-8 text-center">
          <p role="alert" className="text-sm font-semibold text-ink/75 dark:text-white/75">
            Daftar tokoh belum bisa dimuat.
          </p>
          <button
            type="button"
            onClick={onRetryLoad}
            className="aks-btn-secondary aks-btn-sm mt-3 !rounded-full"
          >
            Coba Lagi
          </button>
        </div>
      ) : visible.length === 0 ? (
        <p className="px-1 py-8 text-center text-sm font-medium text-ink/55 dark:text-white/55">
          {entries.length === 0
            ? "Belum ada tokoh. Tambah tokoh pertamamu buat karya ini."
            : "Tidak ada tokoh yang cocok."}
        </p>
      ) : (
        <div className="aks-scroll-visible mt-4 max-h-[min(520px,62dvh)] overscroll-contain rounded-2xl border border-ink/10 dark:border-white/10">
          <ul className="divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
            {visible.map((entry) => (
              <li key={entry.id}>
                <button
                  type="button"
                  onClick={() =>
                    setDraft({
                      id: entry.id,
                      name: entry.name,
                      summary: entry.summary,
                      details: entry.details,
                    })
                  }
                  aria-label={`Buka tokoh ${entry.name}`}
                  className="flex min-h-[52px] w-full items-center gap-2 px-4 py-2.5 text-left transition hover:bg-ink/[0.03] active:scale-[0.995] dark:hover:bg-white/[0.04]"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold leading-snug text-ink dark:text-white">
                      {entry.name}
                    </span>
                    {entry.summary.trim() && (
                      <span className="block truncate text-[13px] leading-snug text-ink/55 dark:text-white/55">
                        {entry.summary.trim().split("\n")[0]}
                      </span>
                    )}
                  </span>
                  <span
                    aria-hidden="true"
                    className="shrink-0 font-semibold text-ink/30 dark:text-white/30"
                  >
                    {"→"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Popup detail tokoh: solid 100% terang/gelap
          (aks-modal-panel), klik luar / Escape / Batal tutup. */}
      {draft && (
        <div
          className="aks-modal-backdrop fixed inset-0 z-[80] flex items-center justify-center bg-navy-deeper/50 p-3 backdrop-blur-md dark:bg-black/60 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={draft.id ? `Tokoh ${draft.name}` : "Tambah Tokoh"}
          onClick={() => {
            if (!busy) setDraft(null);
          }}
        >
          <div
            className="aks-modal-panel max-h-[calc(100dvh-1.5rem)] w-full max-w-md overflow-y-auto overscroll-contain rounded-[20px] border border-ice-deep/15 bg-white p-5 shadow-lift dark:border-white/10 dark:bg-graphite"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-reader text-[20px] font-bold leading-tight text-ink dark:text-white">
              {draft.id ? draft.name || "Tokoh" : "Tambah Tokoh"}
            </h3>
            <div className="mt-4 space-y-4">
              <div>
                <label htmlFor="tokoh-name" className={labelClass}>
                  Nama Tokoh
                </label>
                <input
                  ref={nameInputRef}
                  id="tokoh-name"
                  value={draft.name}
                  maxLength={120}
                  placeholder="Nama tokoh…"
                  onChange={(e) =>
                    setDraft({ ...draft, name: e.target.value })
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void save();
                    }
                  }}
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="tokoh-summary" className={labelClass}>
                  Ringkasan
                </label>
                <input
                  id="tokoh-summary"
                  value={draft.summary}
                  maxLength={300}
                  placeholder="Peran singkat, mis. penjaga mercusuar…"
                  onChange={(e) =>
                    setDraft({ ...draft, summary: e.target.value })
                  }
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="tokoh-details" className={labelClass}>
                  Detail
                </label>
                <textarea
                  id="tokoh-details"
                  value={draft.details}
                  rows={5}
                  maxLength={5000}
                  placeholder="Sifat, latar, keinginan, relasi, catatan lain…"
                  onChange={(e) =>
                    setDraft({ ...draft, details: e.target.value })
                  }
                  className={`${inputClass} resize-y leading-6`}
                />
              </div>
            </div>
            {error && (
              <p role="alert" className="mt-3 text-sm font-semibold text-danger dark:text-danger-bright">
                {error}
              </p>
            )}
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy || !draft.name.trim()}
                onClick={() => void save()}
                className="aks-btn-primary min-w-0 flex-1 !rounded-full disabled:opacity-50"
              >
                {busy ? "Menyimpan…" : "Simpan"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setDraft(null)}
                className="aks-btn-secondary min-w-0 flex-1 !rounded-full"
              >
                Batal
              </button>
            </div>
            {draft.id &&
              (confirmDelete ? (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <p className="min-w-0 flex-1 text-sm font-semibold text-danger dark:text-danger-bright">
                    {`Hapus tokoh ${draft.name}? Nama yang sudah disisipkan di bab tidak ikut hilang.`}
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void remove()}
                    className="inline-flex min-h-[44px] items-center rounded-full bg-danger px-4 text-sm font-bold text-white transition active:scale-[0.98] disabled:opacity-50"
                  >
                    Ya, Hapus
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmDelete(false)}
                    className="aks-btn-ghost !rounded-full"
                  >
                    Tidak
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmDelete(true)}
                  className="mt-2 inline-flex min-h-[44px] items-center text-sm font-semibold text-danger transition hover:underline dark:text-danger-bright"
                >
                  Hapus Tokoh
                </button>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
