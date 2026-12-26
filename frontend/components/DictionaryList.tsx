"use client";

// Daftar kata kamus/tesaurus buat dijelajahi, bukan cuma cari
// (Rizieq 2026-12-25). Filter kelas kata + sort seragam kayak
// Materi, tabel scroll di kotaknya sendiri, muat bertahap
// saat scroll, tanpa pagination (Rizieq 2026-12-26).

import { useCallback, useEffect, useRef, useState } from "react";
import { ToolFilterBar } from "@/components/ToolFilter";
import { formatToolCount } from "@/lib/toolDisplay";
import { fetchKbbiList, type KbbiListItem } from "@/lib/kbbi";

const SORT_OPTIONS = [
  { value: "az", label: "A–Z" },
  { value: "za", label: "Z–A" },
  { value: "pendek", label: "Terpendek" },
  { value: "panjang", label: "Terpanjang" },
];

export function DictionaryList({
  kind,
  query,
  onPick,
}: {
  kind: "kbbi" | "tesaurus";
  query: string;
  onPick: (word: string) => void;
}) {
  const [items, setItems] = useState<KbbiListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [classes, setClasses] = useState<string[]>([]);
  const [wordClass, setWordClass] = useState("");
  const [sort, setSort] = useState("az");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const reqRef = useRef(0);
  const sentinelRef = useRef<HTMLLIElement | null>(null);
  const perPage = 30;
  const hasMore = items.length < total;

  // Ganti cari/filter/sort = mulai dari atas lagi.
  useEffect(() => {
    setPage(1);
    setItems([]);
  }, [query, kind, wordClass, sort]);

  useEffect(() => {
    const req = ++reqRef.current;
    setLoading(true);
    const t = setTimeout(() => {
      fetchKbbiList(kind, query, page, perPage, { wordClass, sort })
        .then((res) => {
          if (reqRef.current !== req) return;
          setItems((prev) => {
            if (page === 1) return res.items;
            const seen = new Set(prev.map((i) => i.lemma));
            return [...prev, ...res.items.filter((i) => !seen.has(i.lemma))];
          });
          setTotal(res.total);
          if (res.classes.length > 0) setClasses(res.classes);
          setError(false);
        })
        .catch(() => { if (reqRef.current === req) setError(true); })
        .finally(() => { if (reqRef.current === req) setLoading(false); });
    }, page === 1 ? 300 : 0);
    return () => clearTimeout(t);
  }, [kind, query, page, wordClass, sort, reloadKey]);

  const loadMore = useCallback(() => {
    if (!loading && hasMore) setPage((p) => p + 1);
  }, [loading, hasMore]);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => { if (entries[0]?.isIntersecting) loadMore(); },
      { root: el.closest("[data-scroll-box]"), rootMargin: "240px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [loadMore, items.length]);

  return (
    <div className="mt-6 border-t border-ink/10 pt-4 dark:border-white/10">
      <h3 className="text-sm font-bold text-ink dark:text-white">
        {kind === "tesaurus" ? "Daftar Tesaurus" : "Daftar Kata KBBI"}
      </h3>
      <ToolFilterBar
        title={kind === "tesaurus" ? "Filter Tesaurus" : "Filter KBBI"}
        groups={[{
          id: "kategori", label: "Kelas Kata",
          options: (classes).map((c) => ({ value: c, label: c })),
          value: wordClass, onChange: setWordClass,
          allLabel: "Semua Kelas Kata",
        }]}
        countLabel={loading && items.length === 0 ? "Memuat…" : `${formatToolCount(total)} kata`}
        sort={{ options: SORT_OPTIONS, value: sort, onChange: setSort }}
      />
      {error && items.length === 0 ? (
        <div role="alert" className="mt-3 flex flex-wrap items-center gap-3">
          <p className="text-sm font-semibold text-danger">Daftar belum bisa dimuat.</p>
          <button type="button" className="aks-btn-secondary" onClick={() => { setError(false); setReloadKey((k) => k + 1); }}>Coba Lagi</button>
        </div>
      ) : items.length === 0 && !loading ? (
        <p role="status" className="mt-3 text-sm text-ink/60 dark:text-white/60">
          Tidak ada kata yang cocok.
        </p>
      ) : (
        <div
          data-scroll-box
          className="mt-3 max-h-[420px] overflow-y-auto overscroll-contain rounded-2xl border border-ink/10 px-2 dark:border-white/10 sm:max-h-[520px]"
        >
          <ul aria-busy={loading} className="divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
            {items.map((it) => (
              <li key={it.lemma}>
                <button
                  type="button"
                  onClick={() => onPick(it.lemma)}
                  className="flex min-h-[48px] w-full items-center gap-3 px-1 py-2.5 text-left transition hover:bg-ice-soft/50 dark:hover:bg-white/[0.04]"
                >
                  <span title={it.lemma} className="min-w-0 flex-1 truncate font-reader text-[16px] font-bold text-ink dark:text-white">
                    {it.lemma}
                  </span>
                  <span aria-hidden="true" className="shrink-0 text-ink/35 dark:text-white/35">›</span>
                </button>
              </li>
            ))}
            {hasMore || loading ? (
              <li
                ref={sentinelRef}
                aria-hidden="true"
                className="py-3 text-center text-[13px] font-semibold text-ink/45 dark:text-white/45"
              >
                Memuat…
              </li>
            ) : null}
          </ul>
        </div>
      )}
    </div>
  );
}
