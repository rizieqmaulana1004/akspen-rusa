"use client";

// Watermark materi AKSPEN RUSA: logo watermark + tulisan nama
// "AKSPEN RUSA" miring berulang memenuhi 1 layar penuh (fixed
// inset-0, grid rata selebar + setinggi viewport) di detail +
// reader, pointer-events-none supaya tidak mengganggu
// baca/klik dan tetap kelihatan di posisi scroll mana pun.
// Lapisan di BELAKANG teks (z-0, isi artikel relative z-10):
// gambar watermark tidak lagi menimpa/memotong kata yang
// sedang dibaca, tapi tetap kelihatan di sela paragraf dan
// ikut tertangkap screenshot.
// Opasitas dikalibrasi: tema terang 0.10 (samar tapi jelas
// kelihatan di sela paragraf), tema gelap 0.08.
// Warna logo + tulisan: mode terang blue navy, mode gelap ice
// blue keputihan (WatermarkLogo). Anti-copas global tetap dari
// AntiCopas (semua rute kecuali /admin).

import { WatermarkLogo } from "@/components/WatermarkLogo";

export function MateriWatermark() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
    >
      {/* 9 tile cukup memenuhi layar; lebih ringan dicat ulang
          saat scroll daripada 12 tile sebelumnya. */}
      <div className="grid h-full grid-cols-2 grid-rows-5 items-center justify-items-center [contain:strict] sm:grid-cols-3 sm:grid-rows-3">
        {Array.from({ length: 9 }).map((_, i) => (
          <div
            key={i}
            className="flex -rotate-12 flex-col items-center gap-1.5 opacity-[0.10] dark:opacity-[0.08]"
          >
            <WatermarkLogo className="h-20 w-[74px]" />
            <span className="whitespace-nowrap text-[13px] font-extrabold tracking-[0.22em] text-navy dark:text-[#DCEBFF]">
              AKSPEN RUSA
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
