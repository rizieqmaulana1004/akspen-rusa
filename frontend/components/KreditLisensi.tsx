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

const STATUS_LABEL: Record<string, string> = {
  "subset-aktif": "Dipakai (subset)",
  "cache-panel": "Dipakai (cache)",
  "siap-ingest": "Siap dipakai",
  "referensi-admin": "Referensi internal",
  "izin-perlu": "Dipakai, izin menyusul",
  "jangan-pakai": "Tidak dipakai",
};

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
          Tools belajar AKSPEN RUSA memakai dataset bahasa dan
          sastra dari sumber-sumber di bawah. Data disajikan
          langsung dari server AKSPEN dengan atribusi teks;
          halaman ini tidak menautkan atau menyematkan sumber
          aslinya.
        </p>
      </header>

      <section aria-labelledby="kredit-aturan" className="mt-8">
        <h2 id="kredit-aturan" className="text-base font-bold">
          Cara Kami Memakai Data
        </h2>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-6 text-ink/75 dark:text-white/75">
          <li>
            Setiap record dataset membawa provenance: nama sumber
            (source) dan lisensinya, supaya asal data selalu bisa
            ditelusur dan dicabut per sumber bila perlu.
          </li>
          <li>
            Dataset turunan ShareAlike (CC BY-SA) dipisah dari
            data non-ShareAlike dan tetap berlisensi sama.
          </li>
          <li>
            Lisensi NonCommercial (NC) dihindari: kamus Kateglo
            di Sastrawi, korpus Leipzig yang lisensinya ambigu,
            dan treebank berlisensi NC tidak di-ingest.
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

      <section aria-labelledby="kredit-kbbi" className="mt-8">
        <h2 id="kredit-kbbi" className="text-base font-bold">
          Kamus Bahasa Indonesia (KBBI)
        </h2>
        <p className="mt-2 text-sm leading-6 text-ink/75 dark:text-white/75">
          Data kamus © Badan Pengembangan dan Pembinaan Bahasa.
          Dataset lokal yang sudah berjalan dipertahankan untuk
          komunitas belajar ini; kami tidak menambah isi KBBI
          baru dengan scraping. Bila Badan Bahasa meminta data
          ini dicopot, kill switch admin menghentikan
          penyajiannya dari server.
        </p>
      </section>

      <section aria-labelledby="kredit-takedown" className="mt-8">
        <h2 id="kredit-takedown" className="text-base font-bold">
          Prosedur Takedown
        </h2>
        <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm leading-6 text-ink/75 dark:text-white/75">
          <li>
            Pemilik hak atau perwakilannya menghubungi admin AKSPEN RUSA
            lewat halaman <Link href="/panduan" className="font-semibold underline">Panduan</Link> dengan
            menyebut dataset/sumber dan dasar haknya.
          </li>
          <li>
            Admin menyalakan kill switch sumber tersebut di panel
            admin. Backend dan panel dataset berhenti menyajikan
            record ber-provenance sumber itu seketika (kamus,
            glossary, dan entri tools terkait).
          </li>
          <li>
            Dataset kemudian dihapus dari server dan registry
            ditandai tidak dipakai, supaya tidak ter-ingest lagi.
          </li>
          <li>
            Batas jujurnya: salinan yang sudah terunduh pengguna
            atau tersimpan di cache browser tidak bisa ditarik
            kembali dari jauh; yang berhenti adalah penyajian
            dari server kami.
          </li>
        </ol>
        {killed.length > 0 ? (
          <p role="status" className="mt-2 text-sm font-semibold">
            {`Sumber yang sedang dimatikan kill switch: ${killed.join(", ")}.`}
          </p>
        ) : null}
      </section>

      {SOURCE_CATEGORIES.map((category) => {
        const sources = SOURCE_REGISTRY.filter(
          (s) => s.category === category);
        if (sources.length === 0) return null;
        return (
          <section key={category}
            aria-labelledby={`kredit-${category}`} className="mt-8">
            <h2 id={`kredit-${category}`} className="text-base font-bold">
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
