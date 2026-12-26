"use client";

// Halaman Kredit dan Lisensi (keputusan Rizieq): sumber data,
// lisensi, atribusi teks, share-alike/NC yang dihindari,
// provenance per record, dan prosedur takedown. TANPA
// link/embed sumber asli di UI member: atribusi cukup teks.
// URL sumber hanya ada di registry admin untuk audit internal.

import { useEffect, useState } from "react";
import Link from "@/components/LocaleLink";
import { API_URL } from "@/lib/api";
import {
  SOURCE_CATEGORIES, SOURCE_REGISTRY, memberAttribution,
} from "@/lib/sourceRegistry";

// Label status untuk member: istilah internal (subset, cache,
// ingest, dan sejenisnya) tidak ditampilkan.
const STATUS_LABEL: Record<string, string> = {
  "subset-aktif": "Dipakai",
  "cache-panel": "Dipakai",
  "siap-ingest": "Belum dipakai",
  "referensi-admin": "Tidak dipakai",
  "izin-perlu": "Dipakai",
  "jangan-pakai": "Tidak dipakai",
};

function slugKategori(category: string): string {
  return category
    .toLocaleLowerCase("id")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function KreditLisensi() {
  const [killed, setKilled] = useState<string[]>([]);
  useEffect(() => {
    fetch(`${API_URL}/api/v1/akspen-killed-sources`,
      { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setKilled(
        Array.isArray(d?.killed) ? d.killed : []))
      .catch(() => setKilled([]));
  }, []);

  return (
    <div className="mx-auto w-full max-w-4xl pb-10 pt-6 sm:py-10">
      <header>
        <p className="aks-kicker">AKSPEN RUSA</p>
        <h1 className="aks-section-title mt-1.5 text-[32px] sm:text-[38px]">
          Kredit dan Lisensi
        </h1>
        <span aria-hidden="true"
          className="mt-2.5 block h-[2px] w-14 rounded-full bg-ice" />
        <p className="mt-3 max-w-2xl text-sm leading-6 text-ink/65 dark:text-white/65">
          Data bahasa dan sastra di Tools Belajar berasal dari
          sumber-sumber berikut. Atribusinya berupa teks, tanpa
          tautan ke sumber asli.
        </p>
      </header>

      <nav
        aria-label="Daftar isi Kredit dan Lisensi"
        className="mt-6 border-y border-ink/10 py-4 dark:border-white/10"
      >
        <p className="aks-stat-label">Daftar isi</p>
        <ol className="mt-2 grid gap-x-8 sm:grid-cols-2">
          {[
            ["kredit-aturan", "Cara Kami Memakai Data"],
            ["kredit-kbbi", "Kamus Bahasa Indonesia (KBBI)"],
            ["kredit-takedown", "Prosedur Takedown"],
            ...SOURCE_CATEGORIES.filter((category) =>
              SOURCE_REGISTRY.some((src) => src.category === category),
            ).map(
              (category) =>
                [`kredit-${slugKategori(category)}`, category] as const,
            ),
          ].map(([id, label], i) => (
            <li key={id}>
              <a
                href={`#${id}`}
                className="flex min-h-[44px] items-center gap-2.5 py-1 text-sm font-medium text-ink/75 underline-offset-4 transition-colors hover:text-ice-deep hover:underline dark:text-white/75 dark:hover:text-ice-bright"
              >
                <span
                  aria-hidden="true"
                  className="shrink-0 text-xs font-semibold tabular-nums text-ink/40 dark:text-white/40"
                >
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span className="min-w-0">{label}</span>
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <section aria-labelledby="kredit-aturan" className="mt-8 scroll-mt-24">
        <h2 id="kredit-aturan" className="text-base font-bold">
          Cara Kami Memakai Data
        </h2>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-6 text-ink/75 dark:text-white/75">
          <li>
            Setiap data dicatat sumber dan lisensinya, dan dapat
            dicabut per sumber bila perlu.
          </li>
          <li>
            Data turunan ShareAlike (CC BY-SA) dipisah dari data
            lain dan tetap berlisensi sama.
          </li>
          <li>
            Data berlisensi NonCommercial (NC) tidak dipakai.
          </li>
          <li>
            Karya sastra klasik hanya yang domain publik menurut
            hukum Indonesia (pengarang wafat lebih dari 70 tahun),
            dikurasi per judul.
          </li>
          <li>
            Contoh kalimat Tatoeba berlisensi CC BY dengan
            atribusi penulis kalimatnya.
          </li>
        </ul>
      </section>

      <section aria-labelledby="kredit-kbbi" className="mt-8 scroll-mt-24">
        <h2 id="kredit-kbbi" className="text-base font-bold">
          Kamus Bahasa Indonesia (KBBI)
        </h2>
        <p className="mt-2 text-sm leading-6 text-ink/75 dark:text-white/75">
          Data kamus © Badan Pengembangan dan Pembinaan Bahasa.
          Kami tidak menambah isi KBBI baru. Bila Badan Bahasa
          meminta data ini dicopot, admin menghentikan
          penyajiannya.
        </p>
      </section>

      <section aria-labelledby="kredit-takedown" className="mt-8 scroll-mt-24">
        <h2 id="kredit-takedown" className="text-base font-bold">
          Prosedur Takedown
        </h2>
        <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm leading-6 text-ink/75 dark:text-white/75">
          <li>
            Pemilik hak atau perwakilannya menghubungi admin AKSPEN RUSA
            lewat halaman <Link href="/panduan" className="font-semibold underline">Panduan</Link> dengan
            menyebut sumber data dan dasar haknya.
          </li>
          <li>
            Admin mematikan sumber tersebut. Data dari sumber
            itu berhenti ditampilkan seketika di kamus dan
            tools terkait.
          </li>
          <li>
            Data kemudian dihapus dan ditandai tidak dipakai,
            supaya tidak tampil lagi.
          </li>
          <li>
            Batas jujurnya: salinan yang sudah terunduh pengguna
            atau tersimpan di perangkat pengguna tidak bisa
            ditarik kembali dari jauh; yang berhenti adalah
            penyajian dari kami.
          </li>
        </ol>
        {killed.length > 0 ? (
          <p role="status" className="mt-2 text-sm font-semibold">
            {`Sumber yang sedang dimatikan: ${killed
              .map(
                (id) =>
                  SOURCE_REGISTRY.find((src) => src.id === id)?.name ?? id,
              )
              .join(", ")}.`}
          </p>
        ) : null}
      </section>

      {SOURCE_CATEGORIES.map((category) => {
        const sources = SOURCE_REGISTRY.filter(
          (s) => s.category === category);
        if (sources.length === 0) return null;
        return (
          <section key={category}
            aria-labelledby={`kredit-${slugKategori(category)}`} className="mt-8 scroll-mt-24">
            <h2 id={`kredit-${slugKategori(category)}`} className="text-base font-bold">
              {category}
            </h2>
            <ul className="mt-3 grid gap-2">
              {sources.map((s) => (
                <li key={s.id} className="aks-card p-3">
                  <p className="font-bold">
                    {s.name}
                    {killed.includes(s.id) ? (
                      <span className="ml-2 rounded-md bg-danger/10 px-2 py-0.5 text-[12px] font-bold text-danger">
                        Dimatikan
                      </span>
                    ) : null}
                  </p>
                  <p className="mt-0.5 text-sm leading-6 text-ink/70 dark:text-white/70">
                    {memberAttribution(s.id)}
                  </p>
                  <p className="text-[13px] leading-5 text-ink/55 dark:text-white/55">
                    {`Lisensi: ${s.license} · Status: ${STATUS_LABEL[s.status] ?? s.status}`}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      <p className="mt-10 text-sm text-ink/60 dark:text-white/60">
        Dokumen hukum lain ada di <Link href="/legal" className="font-semibold underline">Legal</Link>.
      </p>
    </div>
  );
}
