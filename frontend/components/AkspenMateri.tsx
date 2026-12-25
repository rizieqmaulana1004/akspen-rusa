"use client";

// Halaman Materi AKSPEN RUSA, dinamis dari server: daftar, cari,
// filter tema, dan isi artikel semuanya dari API. Admin menambah
// materi layaknya artikel dari /admin. Watermark tetap di detail.

import { useEffect, useState } from "react";
import {
  akspenImageUrl,
  fetchAkspenMaterial,
  fetchAkspenMaterials,
  type AkspenMaterial,
} from "@/lib/akspen";

function Watermark() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute inset-0 flex flex-wrap content-around justify-around gap-x-10 gap-y-16 p-6">
        {Array.from({ length: 12 }).map((_, i) => (
          <span
            key={i}
            className="-rotate-12 whitespace-nowrap text-[13px] font-bold uppercase tracking-[0.3em] text-navy/[0.055] dark:text-white/[0.05]"
          >
            AKSPEN RUSA
          </span>
        ))}
      </div>
    </div>
  );
}

function MateriDetail({
  materi,
  onBack,
}: {
  materi: AkspenMaterial;
  onBack: () => void;
}) {
  const paragraphs = (materi.body ?? "")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  return (
    <article className="aks-card relative overflow-hidden">
      <Watermark />
      <div className="aks-card-pad relative sm:p-7">
        <button type="button" onClick={onBack} className="aks-btn-ghost aks-btn-sm -ml-3">
          ← Semua materi
        </button>
        <p className="aks-kicker mt-3">
          {materi.theme} · {materi.level}
          {materi.duration ? ` · ${materi.duration}` : ""}
        </p>
        <h2 className="aks-section-title mt-1.5">{materi.title}</h2>
        <span aria-hidden="true" className="mt-2.5 block h-[2px] w-14 rounded-full bg-ice" />
        {materi.summary ? (
          <p className="mt-3 max-w-3xl text-[15px] leading-7 text-ink/75 dark:text-white/75">
            {materi.summary}
          </p>
        ) : null}
        {materi.image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={akspenImageUrl(materi.image_url)}
            alt={`Infografis ${materi.title}`}
            draggable={false}
            className="mt-5 w-full max-w-3xl rounded-lg border border-ink/10 dark:border-white/10"
          />
        ) : null}
        <div className="mt-6 max-w-3xl space-y-4">
          {paragraphs.map((p, i) => (
            <p
              key={i}
              className="font-reader text-[17px] leading-8 text-ink/90 dark:text-white/90"
            >
              {p}
            </p>
          ))}
        </div>
        <p className="mt-9 border-t border-ink/10 pt-4 text-[13px] font-semibold uppercase tracking-[0.18em] text-ink/40 dark:border-white/10 dark:text-white/40">
          Materi AKSPEN RUSA
        </p>
      </div>
    </article>
  );
}

export function AkspenMateri() {
  const [query, setQuery] = useState("");
  const [tema, setTema] = useState("Semua");
  const [materials, setMaterials] = useState<AkspenMaterial[]>([]);
  const [themes, setThemes] = useState<string[]>([]);
  const [selected, setSelected] = useState<AkspenMaterial | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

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

  const open = async (m: AkspenMaterial) => {
    try {
      setSelected(await fetchAkspenMaterial(m.slug));
    } catch {
      setError("Materi belum bisa dibuka. Coba lagi sebentar.");
    }
  };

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

      {selected ? (
        <div className="mt-7">
          <MateriDetail materi={selected} onBack={() => setSelected(null)} />
        </div>
      ) : (
        <>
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
            <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {materials.map((m) => {
                const hold = m.status === "hold";
                return (
                  <article key={m.id} className="aks-card p-2">
                    <div className="flex h-full flex-col rounded-md border border-ink/10 p-4 dark:border-white/10 sm:p-5">
                      <div className="flex items-center justify-between gap-3">
                        <p className="aks-kicker">{m.theme}</p>
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.06em] ${
                            hold
                              ? "bg-warning-soft text-warning dark:bg-warning/15 dark:text-warning-bright"
                              : "bg-success-soft text-success dark:bg-success/15 dark:text-success-bright"
                          }`}
                        >
                          {hold ? "Segera" : "Terbit"}
                        </span>
                      </div>
                      <h2 className="mt-2.5 font-reader text-[22px] font-bold leading-tight text-ink dark:text-white">
                        {m.title}
                      </h2>
                      <span aria-hidden="true" className="mt-2 block h-[2px] w-10 rounded-full bg-ice" />
                      <p className="mt-2.5 flex-1 text-sm leading-6 text-ink/70 dark:text-white/70">
                        {m.summary}
                      </p>
                      <p className="mt-4 text-[13px] font-semibold text-ink/50 dark:text-white/50">
                        {m.level}
                        {m.duration ? ` · ${m.duration}` : ""}
                      </p>
                      {hold ? (
                        <p className="mt-3 inline-flex min-h-[44px] items-center justify-center rounded-lg bg-ink/[0.05] px-4 text-sm font-semibold text-ink/45 dark:bg-white/[0.06] dark:text-white/45">
                          Masih disiapkan
                        </p>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void open(m)}
                          className="aks-btn-primary mt-3 w-full"
                        >
                          Baca materi
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
