"use client";

// Pengumuman popup setiap buka Beranda (Rizieq,
// 2026-12-26: "bikin aja setiap buka beranda").
// Sumbernya panel admin Pengumuman status Terbit/Aktif.
// Muncul lagi tiap masuk Beranda (reload maupun pindah
// halaman lalu balik). Pengecualian: member mencentang
// "Jangan tampilkan lagi hari ini" di bawah gambar —
// pengumuman itu disembunyikan sampai hari berganti
// (per perangkat, per pengumuman; admin mengeditnya =
// muncul lagi). Di halaman lain tidak muncul.
// Lebih dari satu pengumuman: tampil satu per satu,
// silang dulu baru berikutnya muncul dengan animasi.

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

function tanggalHariIni() {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function kunciSembunyi(p: Pengumuman) {
  return `akspen-pengumuman-sembunyi:${p.id}:${p.updated_at ?? p.created_at ?? ""}`;
}

function disembunyikanHariIni(p: Pengumuman) {
  try {
    return window.localStorage.getItem(kunciSembunyi(p)) === tanggalHariIni();
  } catch {
    return false;
  }
}

export function PengumumanPopup() {
  const pathname = usePathname() ?? "/";
  const [antre, setAntre] = useState<Pengumuman[]>([]);
  const [janganHariIni, setJanganHariIni] = useState(false);
  const [gambarGagal, setGambarGagal] = useState<string | null>(null);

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
        setAntre(d.items.filter((p) => !disembunyikanHariIni(p)));
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [pathname]);

  const kini = antre[0];

  // Centang mulai kosong untuk tiap pengumuman berikutnya.
  useEffect(() => {
    setJanganHariIni(false);
  }, [kini?.id]);

  if (!kini) return null;

  const tutup = () => setAntre((a) => a.slice(1));

  const ubahJanganHariIni = (dicentang: boolean) => {
    setJanganHariIni(dicentang);
    try {
      if (dicentang) {
        window.localStorage.setItem(kunciSembunyi(kini), tanggalHariIni());
      } else {
        window.localStorage.removeItem(kunciSembunyi(kini));
      }
    } catch {
      // Penyimpanan penuh/diblokir: popup tetap bisa ditutup,
      // hanya pilihan hari ini yang tidak tersimpan.
    }
  };

  // Link tujuan hanya http(s) luar atau path internal web ini.
  // Data lama sebelum validasi backend (javascript:, data:,
  // //host-lain) tidak pernah jadi href.
  const linkMentah = (kini.link_url ?? "").trim();
  const link =
    /^https?:\/\//i.test(linkMentah) ||
    (linkMentah.startsWith("/") && !linkMentah.startsWith("//"))
      ? linkMentah
      : "";
  // Link eksternal disamarkan backend jadi endpoint klik
  // /api/v1/akspen-announcements/{id}/go (redirect ke tujuan
  // asli, mis. grup WhatsApp): itu tetap tujuan luar, jadi
  // buka tab baru dan arahkan ke origin API (dev :8080).
  const lewatGo = /^\/api\/v1\/akspen-announcements\/[^/]+\/go$/.test(link);
  const href = lewatGo ? `${API_URL}${link}` : link;
  const luar = /^https?:\/\//i.test(link) || lewatGo;
  // Gambar gagal dimuat: jatuh ke popup teks, bukan ikon rusak.
  const bergambar = Boolean(kini.image_url) && gambarGagal !== kini.id;
  // Rizieq 2026-12-26: popup bergambar full gambar saja +
  // tombol silang, blur backdrop tipis. Tanpa judul/kicker/
  // tombol Mengerti. Tanpa gambar: teks + silang saja.
  const isi = bergambar ? (
    // Reserve aspect-ratio sebelum gambar termuat: panel tidak
    // melompat (layout shift) saat gambar datang; gambar utuh
    // object-contain di dalam kotak yang sudah dipesan.
    <span className="block aspect-[4/5] max-h-[82dvh] w-[min(92vw,560px)] overflow-hidden rounded-[24px] shadow-lift">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={akspenImageUrl(kini.image_url as string)}
        alt={kini.title}
        onError={() => setGambarGagal(kini.id)}
        className="block h-full w-full object-contain"
      />
    </span>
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
      {/* Silang selalu cakram gelap + X putih: kelihatan di atas
          gambar pengumuman terang maupun gelap, di tema terang
          maupun gelap (sebelumnya putih transparan di mode
          gelap, hilang di atas gambar terang). */}
      <button
        type="button"
        aria-label="Tutup pengumuman"
        onClick={tutup}
        className="absolute right-3 top-3 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full bg-ink/75 text-white shadow-lift ring-1 ring-inset ring-white/35 backdrop-blur transition-colors hover:bg-ink/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-5 w-5">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
      {/* key per pengumuman: isi berganti = animasi masuk
          jalan lagi, popup berikutnya tidak numpuk. */}
      <div
        key={kini.id}
        className={`${bergambar ? "flex flex-col items-center" : ""} animate-[aks-modal-in_0.34s_cubic-bezier(0.32,0.72,0,1)_backwards] motion-reduce:animate-none`}
      >
      {link ? (
        <a
          href={href}
          {...(luar ? { target: "_blank", rel: "noopener noreferrer" } : {})}
          onClick={tutup}
          className="block cursor-pointer rounded-[24px] outline-none focus-visible:ring-2 focus-visible:ring-ice"
          aria-label={`${kini.title} — buka tautan`}
        >
          {isi}
        </a>
      ) : isi}
      {/* Rizieq 2026-12-26: tulisan centang kecil saja,
          tanpa background pill. */}
      <label
        className={
          bergambar
            ? "mx-auto mt-1 flex min-h-[44px] w-fit cursor-pointer items-center gap-2 px-2 text-[13px] font-semibold leading-tight text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.65)]"
            : "mt-3 flex min-h-[44px] w-fit cursor-pointer items-center gap-2 px-2 text-[13px] font-semibold leading-tight text-ink/80 dark:text-white/80"
        }
      >
        <input
          type="checkbox"
          checked={janganHariIni}
          onChange={(e) => ubahJanganHariIni(e.target.checked)}
          className="h-5 w-5 shrink-0 cursor-pointer accent-ice-deep dark:accent-ice"
        />
        Jangan tampilkan lagi hari ini
      </label>
      </div>
    </ModalShell>
  );
}
