"use client";

// Daftar kata kamus/tesaurus buat dijelajahi, bukan cuma cari
// (Rizieq 2026-12-25): cari filter + pagination dari server.

import { useEffect, useRef, useState } from "react";
import { fetchKbbiList, type KbbiListItem } from "@/lib/kbbi";

export function DictionaryList({
  kind,
  query,
  onPick,
  onReset,
}: {
  kind: "kbbi" | "tesaurus";
  query: string;
  onPick: (word: string) => void;
  onReset?: () => void;
}) {
  const [items, setItems] = useState<KbbiListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const reqRef = useRef(0);
  const perPage = 20;
  const pages = Math.max(1, Math.ceil(total / perPage));

  useEffect(() => { setPage(1); }, [query, kind]);

  useEffect(() => {
    const req = ++reqRef.current;
    setLoading(true);
    const t = setTimeout(() => {
      fetchKbbiList(kind, query, page, perPage)
        .then((res) => {
          if (reqRef.current !== req) return;
          setItems(res.items);
          setTotal(res.total);
          setError(false);
        })
        .catch(() => { if (reqRef.current === req) setError(true); })
        .finally(() => { if (reqRef.current === req) setLoading(false); });
    }, 300);
    return () => clearTimeout(t);
  }, [kind, query, page]);

  return (
    <div className="mt-6 border-t border-ink/10 pt-4 dark:border-white/10">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-bold text-ink dark:text-white">
          {kind === "tesaurus" ? "Daftar Tesaurus" : "Daftar Kata KBBI"}
        </h3>
        <span className="flex items-center gap-2">
          <span className="text-[13px] font-semibold text-ink/55 dark:text-white/55">
            {loading ? "Memuat…" : `${total.toLocaleString("id-ID")} kata`}
          </span>
          {query.trim() && onReset ? (
            <button type="button" onClick={() => { setPage(1); onReset(); }} className="aks-btn-secondary px-3.5 py-1.5 text-[13px]">Reset</button>
          ) : null}
        </span>
      </div>
      {error ? (
        <p className="mt-3 text-sm font-semibold text-danger">
          Daftar belum bisa dimuat. Coba lagi sebentar.
        </p>
      ) : items.length === 0 && !loading ? (
        <p className="mt-3 text-sm text-ink/60 dark:text-white/60">
          Tidak ada kata yang cocok.
        </p>
      ) : (
        <ul aria-busy={loading} className={`mt-3 divide-y divide-ink/[0.07] dark:divide-white/[0.07] ${loading ? "opacity-60" : ""}`}>
          {items.map((it) => (
            <li key={it.lemma}>
              <button
                type="button"
                onClick={() => onPick(it.lemma)}
                className="flex w-full items-baseline gap-3 px-1 py-2.5 text-left transition hover:bg-ice-soft/50 dark:hover:bg-white/[0.04]"
              >
                <span title={it.lemma} className="min-w-0 max-w-[45%] shrink-0 truncate font-reader text-[16px] font-bold text-ink dark:text-white">
                  {it.lemma}
                </span>
                {it.wordClass ? (
                  <span className="shrink-0 rounded-md bg-ice-soft px-1.5 py-0.5 text-[11px] font-bold text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
                    {it.wordClass}
                  </span>
                ) : null}
                <span className="min-w-0 flex-1 truncate text-sm text-ink/60 dark:text-white/60">
                  {kind === "tesaurus"
                    ? [
                        it.synonyms.length ? `≈ ${it.synonyms.slice(0, 4).join(", ")}` : "",
                        it.antonyms.length ? `≠ ${it.antonyms.slice(0, 3).join(", ")}` : "",
                      ].filter(Boolean).join("  ·  ")
                    : it.meaning}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {pages > 1 ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <span className="order-first w-full text-center text-[13px] font-semibold tabular-nums text-ink/60 dark:text-white/60 sm:order-2 sm:w-auto">
            Halaman {page} dari {pages.toLocaleString("id-ID")}
          </span>
          <button type="button" disabled={page <= 1 || loading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="aks-btn-secondary flex-1 px-3 disabled:opacity-40 sm:order-1 sm:flex-none sm:px-4">
            ← Sebelumnya
          </button>
          <button type="button" disabled={page >= pages || loading}
            onClick={() => setPage((p) => Math.min(pages, p + 1))}
            className="aks-btn-secondary flex-1 px-3 disabled:opacity-40 sm:order-3 sm:flex-none sm:px-4">
            Berikutnya →
          </button>
        </div>
      ) : null}
    </div>
  );
}
