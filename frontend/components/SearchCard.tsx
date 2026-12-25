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
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setError(false);
    inputRef.current?.focus();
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
    };
  }, [open]);

  const results = useMemo(() => {
    const list = (materials ?? []).filter((m) => m.status === "published");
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
    <ModalShell label={t.searchLabel} onClose={onClose} panelClassName="max-w-lg">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const q = query.trim();
          go(q ? `/materi?q=${encodeURIComponent(q)}` : "/materi");
        }}
      >
        <label htmlFor="akspen-search" className="sr-only">
          {t.searchLabel}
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
          <p role="alert" className="px-2 py-6 text-center text-sm font-semibold text-danger">
            {t.searchError}
          </p>
        ) : materials === null ? (
          <p role="status" className="px-2 py-6 text-center text-sm font-semibold text-ink/60 dark:text-white/60">
            {t.searchSearching}
          </p>
        ) : results.length === 0 ? (
          <p className="px-2 py-6 text-center text-sm leading-6 text-ink/65 dark:text-white/65">
            {query.trim() ? t.searchEmpty : "Materi pertama sedang disiapkan admin."}
          </p>
        ) : (
          <>
            <h3 className="aks-stat-label px-2 pb-1 pt-1">
              {query.trim() ? t.searchGroupNovels : "Materi Terbaru"}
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
                        {[materiTypeLabel(materi) || materi.theme, materi.level, materi.duration]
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
      <p className="mt-2 px-2 text-[12px] text-ink/50 dark:text-white/50">
        {t.searchHint}
      </p>
    </ModalShell>
  );
}
