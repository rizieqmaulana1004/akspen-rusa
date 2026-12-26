"use client";

// Pengumuman popup setiap buka Beranda (Rizieq,
// 2026-12-26: "bikin aja setiap buka beranda").
// Sumbernya panel admin Pengumuman status Terbit/Aktif.
// Muncul lagi tiap masuk Beranda (reload maupun pindah
// halaman lalu balik), tanpa simpan "sudah dilihat".
// Di halaman lain tidak muncul.

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { ModalShell } from "@/components/ModalShell";
import { API_URL } from "@/lib/api";
import { akspenImageUrl } from "@/lib/akspen";

type Pengumuman = {
  id: string;
  title: string;
  category: string;
  detail: string;
  image_url?: string;
  link_url?: string;
  created_at?: string;
  updated_at?: string;
};

export function PengumumanPopup() {
  const pathname = usePathname() ?? "/";
  const [antre, setAntre] = useState<Pengumuman[]>([]);

  useEffect(() => {
    // Hanya Beranda. Keluar dari Beranda mengosongkan antrean,
    // masuk lagi (termasuk reload) mengambil ulang dan popup
    // tampil lagi, walau sebelumnya sudah ditutup.
    if (pathname !== "/") {
      setAntre([]);
      return;
    }
    let cancelled = false;
    fetch(`${API_URL}/api/v1/akspen-announcements`, { headers: { Accept: "application/json" } })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { items?: Pengumuman[] } | null) => {
        if (cancelled || !d?.items?.length) return;
        setAntre(d.items);
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [pathname]);

  const kini = antre[0];
  if (!kini) return null;

  const tutup = () => setAntre((a) => a.slice(1));

  const link = (kini.link_url ?? "").trim();
  const luar = /^https?:\/\//i.test(link);
  const bergambar = Boolean(kini.image_url);
  // Rizieq 2026-12-26: popup bergambar full gambar saja +
  // tombol silang, blur backdrop tipis. Tanpa judul/kicker/
  // tombol Mengerti. Tanpa gambar: teks + silang saja.
  const isi = bergambar ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={akspenImageUrl(kini.image_url as string)}
      alt={kini.title}
      className="block h-auto max-h-[90dvh] w-[min(92vw,560px)] rounded-[24px] object-contain shadow-lift"
    />
  ) : (
    <>
      <h2 className="break-words pr-10 font-reader text-[24px] font-bold leading-tight text-ink dark:text-white">
        {kini.title}
      </h2>
      {kini.detail ? (
        <p className="mt-3 whitespace-pre-line break-words text-[15px] leading-7 text-ink/80 dark:text-white/80">
          {kini.detail}
        </p>
      ) : null}
    </>
  );

  return (
    <ModalShell
      label={`Pengumuman: ${kini.title}`}
      onClose={tutup}
      frosted={!bergambar}
      barePanel={bergambar}
      backdropClassName={bergambar ? "bg-ink/25 backdrop-blur-[2px] dark:bg-black/35" : undefined}
      closeOnBack
    >
      <button
        type="button"
        aria-label="Tutup pengumuman"
        onClick={tutup}
        className="absolute right-3 top-3 z-10 inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/80 text-ink/65 ring-1 ring-inset ring-ink/10 backdrop-blur transition-colors hover:text-ink dark:bg-white/[0.08] dark:text-white/65 dark:ring-white/10 dark:hover:text-white"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-5 w-5">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
      {link ? (
        <a
          href={link}
          {...(luar ? { target: "_blank", rel: "noopener noreferrer" } : {})}
          onClick={tutup}
          className="block cursor-pointer rounded-[24px] outline-none focus-visible:ring-2 focus-visible:ring-ice"
          aria-label={`${kini.title} — buka tautan`}
        >
          {isi}
        </a>
      ) : isi}
    </ModalShell>
  );
}
