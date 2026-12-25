"use client";

// Halaman khusus kumpulan Ujian Praktik (Rizieq, 2026-12-26):
// daftar praktik dari semua materi yang praktiknya aktif,
// status belum mulai / menunggu dinilai / lulus / belum lulus,
// klik masuk popup praktik materi terkait (?praktik=1 di
// halaman baca materi, gerbang tes pemahaman tetap berlaku).
import Link from "@/components/LocaleLink";
import { useEffect, useState } from "react";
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
      className="flex h-full flex-col rounded-[24px] border border-ink/10 bg-white/75 p-5 shadow-lift backdrop-blur-xl transition hover:border-ice/50 dark:border-white/10 dark:bg-graphite-raised/80 dark:hover:border-ice/40"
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
            {" "}· {formatTanggal(item.submitted_at)}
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

  useEffect(() => {
    if (authLoading || !user) return;
    let alive = true;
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
  }, [authLoading, user]);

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
        <div className="mt-10 rounded-[24px] border border-ink/10 bg-white/75 p-6 text-center shadow-lift dark:border-white/10 dark:bg-graphite-raised/80">
          <p className="text-sm text-ink/70 dark:text-white/70">
            Masuk dulu untuk melihat dan mengerjakan Ujian Praktik.
          </p>
          <Link
            href="/login?next=/praktik"
            className="mt-4 inline-flex min-h-[44px] items-center rounded-full bg-ice-calm px-5 text-sm font-bold text-white"
          >
            Masuk
          </Link>
        </div>
      ) : error ? (
        <p className="mt-10 text-center text-sm text-ink/55 dark:text-white/55">
          Daftar praktik belum bisa dimuat. Coba lagi sebentar.
        </p>
      ) : items === null ? (
        <p className="mt-10 text-center text-sm text-ink/55 dark:text-white/55">
          Memuat praktik…
        </p>
      ) : items.length === 0 ? (
        <p className="mt-10 text-center text-sm text-ink/55 dark:text-white/55">
          Belum ada Ujian Praktik yang dibuka.
        </p>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {items.map((item) => (
            <PraktikKartu key={item.material_slug} item={item} />
          ))}
        </div>
      )}
    </div>
  );
}
