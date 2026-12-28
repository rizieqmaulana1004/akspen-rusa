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
import { API_URL } from "@/lib/apiUrl";
import { variantImageSrc, variantSrcSet } from "@/lib/optimizedImage";

// Sama seperti akspenImageUrl (lib/akspen), lokal di sini
// supaya popup tidak menarik graf lib/akspen + lib/api.
function akspenImageUrl(url: string): string {
  return url.startsWith("/uploads/") ? `${API_URL}${url}` : url;
}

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
  const [varianGagal, setVarianGagal] = useState<string | null>(null);
  useEffect(() => {
    // Hanya Beranda. Keluar dari Beranda mengosongkan antrean,
    // masuk lagi (termasuk reload) mengambil ulang dan popup
    // tampil lagi, walau sebelumnya sudah ditutup.
    // Fetch pertama sudah dimulai sejak HTML Beranda diparse
    // (script di app/page.tsx, promise di window) + gambarnya
    // di-preload: popup adalah elemen terbesar Beranda, jadi
    // menunggu idle/hidrasi justru membuat LCP-nya telat.
    // Navigasi klien balik ke Beranda tidak punya promise itu,
    // jadi fetch biasa di sini.
    if (pathname !== "/") {
      setAntre([]);
      return;
    }
    let cancelled = false;
    const w = window as unknown as {
      __akspenPengumuman?: Promise<{ items?: Pengumuman[] } | null>;
    };
    const early = w.__akspenPengumuman;
    if (early) delete w.__akspenPengumuman;
    (early ??
      fetch(`${API_URL}/api/v1/akspen-announcements`, {
        headers: { Accept: "application/json" },
      }).then((r) => (r.ok ? r.json() : null)))
      .then((d: { items?: Pengumuman[] } | null) => {
        if (cancelled || !d?.items?.length) return;
        setAntre(d.items.filter((p) => !disembunyikanHariIni(p)));
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [pathname]);

  const kini = antre[0];

  // Pengumuman berikutnya diantre: gambarnya dimuat duluan di
  // latar supaya popup berikutnya muncul seketika, tidak
  // menunggu unduhan setelah silang diklik.
  const berikutnya = antre[1];
  useEffect(() => {
    if (!berikutnya?.image_url) return;
    const asli = akspenImageUrl(berikutnya.image_url);
    const img = new window.Image();
    // Muat varian WebP backend yang sama dengan yang akan
    // tampil (bukan berkas asli MB-an) supaya cache kepakai.
    const srcset = variantSrcSet(asli, [480, 960], 1600);
    if (srcset) {
      img.srcset = srcset;
      img.sizes = "(max-width: 640px) 92vw, 560px";
    }
    img.src = variantImageSrc(asli, 960) ?? asli;
  }, [berikutnya?.id, berikutnya?.image_url]);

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
  // //host-lain, /\host-lain — backslash dibaca browser
  // sebagai slash) tidak pernah jadi href.
  const linkMentah = (kini.link_url ?? "").trim();
  const link =
    /^https?:\/\//i.test(linkMentah) ||
    (linkMentah.startsWith("/") &&
      !linkMentah.startsWith("//") &&
      !linkMentah.startsWith("/\\"))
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
  // Gambar pengumuman tampil maks 560px: minta varian WebP
  // backend 480/960/1600w, bukan berkas asli unggahan admin.
  const gambarAsli = kini.image_url ? akspenImageUrl(kini.image_url) : "";
  const gambarVarian =
    bergambar && varianGagal !== kini.id
      ? variantImageSrc(gambarAsli, 960)
      : null;
  // Rizieq 2026-12-26: popup bergambar full gambar saja +
  // tombol silang, blur backdrop tipis. Tanpa judul/kicker/
  // tombol Mengerti. Tanpa gambar: teks + silang saja.
  const isi = bergambar ? (
    // Kotak mengikuti ukuran gambar asli (bukan rasio paksa):
    // tombol silang nempel di dalam pojok gambar, bukan di
    // area kosong letterbox.
    <span className="block w-fit overflow-hidden rounded-[24px] shadow-lift">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={gambarVarian ?? gambarAsli}
        srcSet={
          gambarVarian
            ? variantSrcSet(gambarAsli, [480, 960], 1600)
            : undefined
        }
        sizes="(max-width: 640px) 92vw, 560px"
        alt={kini.title}
        width={1080}
        height={1080}
        loading="eager"
        fetchPriority="auto"
        decoding="async"
        onError={() => {
          if (gambarVarian) setVarianGagal(kini.id);
          else setGambarGagal(kini.id);
        }}
        className="block h-auto max-h-[82dvh] w-auto max-w-[min(92vw,560px)] object-contain"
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
      panelClassName={bergambar ? undefined : "aks-promo-panel max-w-md"}
      backdropClassName={bergambar ? "bg-ink/25 backdrop-blur-[2px] dark:bg-black/35" : undefined}
      closeOnBack
    >
      {/* key per pengumuman: isi berganti = animasi masuk
          jalan lagi, popup berikutnya tidak numpuk. */}
      <div
        key={kini.id}
        className={`${bergambar ? "flex flex-col items-center" : ""} animate-[aks-modal-in_0.34s_cubic-bezier(0.32,0.72,0,1)_backwards] motion-reduce:animate-none`}
      >
      <div className={bergambar ? "relative w-fit" : undefined}>
        {link ? (
          <a
            href={href}
            {...(luar ? { target: "_blank", rel: "noopener noreferrer" } : {})}
            onClick={tutup}
            className="block cursor-pointer select-none rounded-[24px] outline-none focus:outline-none focus-visible:outline-none"
            aria-label={`${kini.title} — buka tautan`}
          >
            {isi}
          </a>
        ) : isi}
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
      </div>
      {/* Rizieq 2026-12-26: tulisan centang kecil saja,
          tanpa background pill. */}
      <label
        className={
          bergambar
            ? "mx-auto mt-1 flex select-none min-h-[44px] w-fit cursor-pointer items-center gap-2 px-2 text-[13px] font-semibold leading-tight text-ink [text-shadow:0_1px_3px_rgba(255,255,255,0.85)] dark:text-white dark:[text-shadow:0_1px_3px_rgba(0,0,0,0.65)]"
            : "mt-3 flex min-h-[44px] w-fit cursor-pointer items-center gap-2 px-2 text-[13px] font-semibold leading-tight text-ink/80 dark:text-white/80"
        }
      >
        <input
          type="checkbox"
          checked={janganHariIni}
          onChange={(e) => ubahJanganHariIni(e.target.checked)}
          className="h-6 w-6 shrink-0 cursor-pointer rounded accent-ice-deep outline-none focus-visible:ring-2 focus-visible:ring-ice-deep focus-visible:ring-offset-2 dark:accent-ice dark:focus-visible:ring-ice-bright"
        />
        Jangan tampilkan lagi hari ini
      </label>
      </div>
    </ModalShell>
  );
}
