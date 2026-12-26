"use client";

// Halaman khusus kumpulan Ujian Praktik (Rizieq, 2026-12-26):
// daftar praktik dari semua materi yang praktiknya aktif,
// status belum mulai / menunggu dinilai / lulus / belum lulus,
// klik masuk popup praktik materi terkait (?praktik=1 di
// halaman baca materi, gerbang tes pemahaman tetap berlaku).
import Link from "@/components/LocaleLink";
import { useEffect, useMemo, useState } from "react";
import { AdminSelect } from "@/components/AdminUi";
import {
  fetchPractices,
  formatTanggal,
  practiceStatusLabel,
  type PracticeListItem,
} from "@/lib/akspenUjian";
import { useAuth } from "@/lib/auth";

const STATUS_CLASS: Record<string, string> = {
  passed:
    "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  pending: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  failed: "bg-red-500/12 text-red-700 dark:text-red-300",
  not_started: "bg-ink/[0.06] text-ink/60 dark:bg-white/[0.08] dark:text-white/60",
};

function PraktikKartu({ item }: { item: PracticeListItem }) {
  const statusClass = STATUS_CLASS[item.status] ?? STATUS_CLASS.not_started;
  const skor =
    item.total_score !== null && item.max_score !== null
      ? `Skor ${item.total_score}/${item.max_score}`
      : null;
  return (
    <Link
      href={`/materi/${item.material_slug}/baca?praktik=1`}
      className="flex h-full flex-col rounded-[24px] border border-ink/10 bg-white/70 p-5 shadow-lift backdrop-blur-xl transition hover:border-ice/50 dark:border-white/10 dark:bg-graphite-raised/70 dark:hover:border-ice/40"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-[17px] font-bold leading-snug text-ink dark:text-white">
            {item.title}
          </h2>
          <p className="mt-0.5 text-[13px] text-ink/55 dark:text-white/55">
            {[item.type_name, item.level].filter(Boolean).join(" · ") ||
              "Ujian Praktik"}
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-bold leading-none ${statusClass}`}
        >
          {practiceStatusLabel(item.status)}
        </span>
      </div>
      {item.prompt ? (
        <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-ink/70 dark:text-white/70">
          {item.prompt}
        </p>
      ) : null}
      <p className="mt-auto pt-4 text-[13px] font-semibold text-ice-deep dark:text-ice-bright">
        {!item.quiz_passed
          ? "Selesaikan Tes Pemahaman dulu"
          : item.status === "passed"
            ? "Lihat hasil praktik"
            : item.status === "pending"
              ? "Lihat kiriman praktik"
              : "Kerjakan praktik"}
        {skor ? <span className="text-ink/50 dark:text-white/50"> · {skor}</span> : null}
        {item.submitted_at ? (
          <span className="text-ink/50 dark:text-white/50">
            {` · ${formatTanggal(item.submitted_at)}`}
          </span>
        ) : null}
      </p>
    </Link>
  );
}

export function PraktikClient() {
  const { user, loading: authLoading } = useAuth();
  const [items, setItems] = useState<PracticeListItem[] | null>(null);
  const [error, setError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (items ?? []).filter((item) => {
      if (q && !`${item.title} ${item.type_name} ${item.prompt}`.toLowerCase().includes(q)) return false;
      if (statusFilter === "terkunci") return !item.quiz_passed;
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      return true;
    });
  }, [items, query, statusFilter]);

  useEffect(() => {
    if (authLoading || !user) return;
    let alive = true;
    setError(false);
    fetchPractices()
      .then((data) => {
        if (alive) setItems(data);
      })
      .catch(() => {
        if (alive) setError(true);
      });
    return () => {
      alive = false;
    };
  }, [authLoading, user, reloadKey]);

  return (
    <div className="mx-auto w-full max-w-5xl pb-28 pt-6 sm:pt-8 lg:pb-16 lg:pt-10">
      <h1 className="text-center font-reader text-[30px] font-bold leading-tight text-ink dark:text-white sm:text-[34px] lg:text-left">
        Ujian Praktik
      </h1>
      <p className="mt-1 text-center text-sm text-ink/60 dark:text-white/60 lg:text-left">
        Praktik dari materi yang sudah kamu pelajari.
      </p>

      {authLoading ? (
        <p className="mt-10 text-center text-sm text-ink/55 dark:text-white/55">
          Memuat…
        </p>
      ) : !user ? (
        <div className="mt-10 rounded-[24px] border border-ink/10 bg-white/70 p-6 text-center shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite-raised/70">
          <p className="text-sm leading-6 text-ink/70 dark:text-white/70">
            Masuk dulu untuk melihat dan mengerjakan Ujian Praktik.
            Sesudah masuk kamu kembali ke halaman ini. Praktik terbuka
            setelah Tes Pemahaman materinya lulus.
          </p>
          <Link
            href="/login?next=/praktik"
            className="mt-4 inline-flex min-h-[44px] items-center rounded-full bg-ice-calm px-5 text-sm font-bold text-white"
          >
            Masuk
          </Link>
        </div>
      ) : error ? (
        <div className="mt-10 text-center">
          <p role="alert" className="text-sm font-semibold text-danger dark:text-danger-bright">
            Daftar praktik belum bisa dimuat. Jumlah praktik belum diketahui.
          </p>
          <button type="button" className="aks-btn-secondary mt-4" onClick={() => setReloadKey((k) => k + 1)}>
            Muat Ulang
          </button>
        </div>
      ) : items === null ? (
        <div className="mt-10" role="status" aria-busy="true">
          <span className="sr-only">Memuat praktik…</span>
          <div aria-hidden="true" className="grid gap-4 sm:grid-cols-2">
            <div className="aks-skeleton h-36 rounded-[24px]" />
            <div className="aks-skeleton h-36 rounded-[24px]" />
          </div>
        </div>
      ) : items.length === 0 ? (
        <div className="mt-10 text-center">
          <p className="text-sm text-ink/55 dark:text-white/55">
            Belum ada Ujian Praktik yang dibuka.
          </p>
          <Link href="/materi" className="aks-btn-primary mt-4 inline-flex">
            Lihat Materi
          </Link>
        </div>
      ) : (
        <>
          <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari praktik / materi…"
              aria-label="Cari ujian praktik"
              className="aks-input !mt-0 min-h-[44px] w-full rounded-full sm:max-w-xs"
            />
            <AdminSelect ariaLabel="Filter status praktik" className="sm:w-52"
              value={statusFilter} onChange={setStatusFilter}
              options={[
                { value: "all", label: "Semua status" },
                { value: "not_started", label: "Belum mulai" },
                { value: "pending", label: "Menunggu dinilai" },
                { value: "passed", label: "Lulus" },
                { value: "failed", label: "Belum lulus" },
                { value: "terkunci", label: "Terkunci (tes belum lulus)" },
              ]} />
            <span className="aks-meta font-semibold tabular-nums sm:ml-auto" role="status">
              {`${visible.length} / ${items.length} praktik`}
            </span>
          </div>
          {visible.length === 0 ? (
            <div className="mt-8 text-center">
              <p className="text-sm text-ink/55 dark:text-white/55">Tidak ada praktik yang cocok.</p>
              <button type="button" className="aks-btn-secondary aks-btn-sm mt-3"
                onClick={() => { setQuery(""); setStatusFilter("all"); }}>Reset Pencarian</button>
            </div>
          ) : (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {visible.map((item) => (
                <PraktikKartu key={item.material_slug} item={item} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
