"use client";

// Pencarian materi (pivot belajar 2026-12-25, menggantikan
// pencarian novel): ikon kaca pembesar / Ctrl+K membuka panel
// ini. Query kosong menampilkan materi terbaru; mengetik
// memfilter daftar materi publik di klien (judul, tema, tipe,
// kata kunci); Enter membuka halaman Materi terfilter (?q=).

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ModalShell } from "@/components/ModalShell";
import {
  fetchAkspenMaterials,
  materiTypeLabel,
  type AkspenMaterial,
} from "@/lib/akspen";
import { materiBodyWordCount, materiDurationLabel } from "@/lib/akspenMateri";
import { useI18n } from "@/lib/i18n";

export function SearchCard({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [materials, setMaterials] = useState<AkspenMaterial[] | null>(null);
  const [error, setError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setError(false);
    // Portal ModalShell terpasang render berikutnya; fokus
    // input menunggu frame itu, bukan effect pertama.
    const raf = requestAnimationFrame(() => inputRef.current?.focus());
    let cancelled = false;
    fetchAkspenMaterials()
      .then((data) => {
        if (!cancelled) setMaterials(data.materials);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, [open, reloadKey]);

  const results = useMemo(() => {
    const list = materials ?? [];
    const q = query.trim().toLowerCase();
    const matched = q
      ? list.filter((m) =>
          [m.title, m.theme, materiTypeLabel(m), m.level, ...m.keywords]
            .join(" ")
            .toLowerCase()
            .includes(q),
        )
      : [...list].sort((a, b) =>
          (b.published_at ?? b.created_at).localeCompare(
            a.published_at ?? a.created_at,
          ),
        );
    return matched.slice(0, 8);
  }, [materials, query]);

  if (!open) return null;

  const go = (href: string) => {
    onClose();
    router.push(href);
  };

  return (
    <ModalShell label={t.searchLabel} onClose={onClose} panelClassName="max-w-lg" frosted>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="aks-h2">{t.searchLabel}</h2>
        <button type="button" onClick={onClose} aria-label="Tutup pencarian" className="aks-icon-btn">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-5 w-5">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const q = query.trim();
          go(q ? `/materi?q=${encodeURIComponent(q)}` : "/materi");
        }}
      >
        <label htmlFor="akspen-search" className="aks-label mb-1.5">
          Kata kunci materi
        </label>
        <input
          ref={inputRef}
          id="akspen-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t.searchPlaceholder}
          autoComplete="off"
          className="aks-input"
        />
      </form>
      <div className="mt-3 max-h-[55vh] overflow-y-auto">
        {error ? (
          <div role="alert" className="px-2 py-6 text-center">
            <p className="text-sm font-semibold text-danger">{t.searchError}</p>
            <button type="button" className="aks-btn-secondary mt-3" onClick={() => { setError(false); setMaterials(null); setReloadKey((k) => k + 1); }}>
              Coba Lagi
            </button>
          </div>
        ) : materials === null ? (
          <p role="status" className="px-2 py-6 text-center text-sm font-semibold text-ink/70 dark:text-white/65">
            {t.searchSearching}
          </p>
        ) : results.length === 0 ? (
          <p className="px-2 py-6 text-center text-sm leading-6 text-ink/70 dark:text-white/65">
            {query.trim() ? t.searchEmpty : "Materi pertama sedang disiapkan admin."}
          </p>
        ) : (
          <>
            <h3 className="aks-stat-label px-2 pb-1 pt-1" aria-live="polite">
              {query.trim() ? `${t.searchGroupNovels} · ${results.length} hasil` : "Materi Terbaru"}
            </h3>
            <ul>
              {results.map((materi) => (
                <li key={materi.id}>
                  <button
                    type="button"
                    onClick={() => go(`/materi/${materi.slug}`)}
                    className="flex min-h-[52px] w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition hover:bg-ink/[0.04] dark:hover:bg-white/[0.06]"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-ink dark:text-white">
                        {materi.title}
                      </span>
                      <span className="aks-meta block truncate">
                        {[materiTypeLabel(materi) || materi.theme, materi.level, materiDurationLabel(materiBodyWordCount(materi.body), materi.duration)]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <p className="mt-2 px-2 text-[12px] text-ink/70 dark:text-white/65">
        {t.searchHint}
      </p>
    </ModalShell>
  );
}
