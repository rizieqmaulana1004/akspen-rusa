"use client";

// Halaman Materi AKSPEN RUSA model rak novel: kartu materi
// berbingkai cover 2:3 (MateriCard) dalam grid rak yang sama
// dengan Beranda novel. Daftar, cari, dan filter tema dinamis
// dari API; admin menambah materi layaknya artikel dari /admin.
// Klik kartu membuka detail materi (/materi/[slug]).

import { useEffect, useState } from "react";
import { MateriCard } from "@/components/MateriCard";
import {
  fetchAkspenMaterials,
  type AkspenMaterial,
} from "@/lib/akspen";

export function AkspenMateri() {
  const [query, setQuery] = useState("");
  const [tema, setTema] = useState("Semua");
  const [materials, setMaterials] = useState<AkspenMaterial[]>([]);
  const [themes, setThemes] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Chip tema/kata kunci di detail materi mendarat di sini
  // dengan ?tema= / ?q= terisi.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const temaParam = params.get("tema")?.trim();
    const qParam = params.get("q")?.trim();
    if (temaParam) setTema(temaParam);
    if (qParam) setQuery(qParam);
  }, []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    const timer = setTimeout(() => {
      fetchAkspenMaterials(query.trim(), tema === "Semua" ? "" : tema)
        .then((data) => {
          if (!alive) return;
          setMaterials(data.materials);
          if (tema === "Semua" && !query.trim()) setThemes(data.themes);
          setError("");
        })
        .catch(() => {
          if (alive) setError("Materi belum bisa dimuat. Coba lagi sebentar.");
        })
        .finally(() => {
          if (alive) setLoading(false);
        });
    }, 250);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [query, tema]);

  const terbit = materials.filter((m) => m.status === "published").length;
  const segera = materials.length - terbit;

  return (
    <div className="w-full py-6 sm:py-10">
      <header>
        <p className="aks-kicker">AKSPEN RUSA · Materi</p>
        <h1 className="aks-section-title mt-1.5 text-[32px] sm:text-[38px]">
          Materi Menulis
        </h1>
        <span aria-hidden="true" className="mt-2.5 block h-[2px] w-14 rounded-full bg-ice" />
        <p className="mt-3 max-w-3xl text-[15px] leading-7 text-ink/70 dark:text-white/70">
          Bahan belajar kepenulisan untuk member AKSPEN RUSA. Baca materinya,
          kerjakan latihannya, lalu bawa hasilnya ke karya dan diskusi grup.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <span className="inline-flex min-h-[36px] items-center rounded-full border border-ink/10 bg-white/70 px-3.5 text-[13px] font-semibold text-ink/75 backdrop-blur dark:border-white/10 dark:bg-graphite-surface/70 dark:text-white/80">
            {`${terbit} materi terbit`}
          </span>
          <span className="inline-flex min-h-[36px] items-center rounded-full border border-ink/10 bg-white/70 px-3.5 text-[13px] font-semibold text-ink/75 backdrop-blur dark:border-white/10 dark:bg-graphite-surface/70 dark:text-white/80">
            {`${segera} materi segera`}
          </span>
        </div>
      </header>

      <div className="mt-7">
        <label htmlFor="cari-materi" className="aks-label">
          Cari materi
        </label>
        <input
          id="cari-materi"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Coba: dialog, ruangan, deskripsi…"
          className="aks-input max-w-xl"
        />
      </div>

      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Filter tema materi">
        {["Semua", ...themes].map((t) => {
          const active = tema === t;
          return (
            <button
              key={t}
              type="button"
              aria-pressed={active}
              onClick={() => setTema(t)}
              className={`inline-flex min-h-[44px] items-center rounded-full border px-4 text-[13px] font-semibold backdrop-blur transition active:scale-[0.98] ${
                active
                  ? "border-navy bg-navy text-white dark:border-ice-calm dark:bg-ice-calm"
                  : "border-ink/10 bg-white/70 text-ink/75 hover:border-ink/30 hover:text-ink dark:border-white/10 dark:bg-graphite-surface/70 dark:text-white/80 dark:hover:border-white/30 dark:hover:text-white"
              }`}
            >
              {t}
            </button>
          );
        })}
      </div>

      {error ? (
        <p role="alert" className="mt-6 text-sm font-semibold text-danger dark:text-danger-bright">
          {error}
        </p>
      ) : loading ? (
        <p className="mt-6 text-sm font-semibold text-ink/60 dark:text-white/60">
          Memuat materi…
        </p>
      ) : materials.length === 0 ? (
        <div className="aks-card aks-card-pad mt-6 text-center">
          <p className="text-[15px] font-semibold text-ink dark:text-white">
            Materi tidak ditemukan
          </p>
          <p className="mx-auto mt-1.5 max-w-md text-sm leading-6 text-ink/65 dark:text-white/65">
            Coba kata kunci lain atau kembalikan filter tema ke Semua.
          </p>
          <button
            type="button"
            className="aks-btn-secondary aks-btn-sm mt-4"
            onClick={() => {
              setQuery("");
              setTema("Semua");
            }}
          >
            Tampilkan semua materi
          </button>
        </div>
      ) : (
        <ul className="aks-stagger mt-6 grid grid-cols-2 gap-x-4 gap-y-6 min-[480px]:grid-cols-3 sm:grid-cols-4 sm:gap-x-6 lg:grid-cols-5">
          {materials.map((m) => (
            <li key={m.id} className="min-w-0">
              <MateriCard materi={m} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
