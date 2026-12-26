"use client";

// Watermark materi AKSPEN RUSA: logo watermark miring berulang
// di atas isi materi (detail + reader), pointer-events-none
// supaya tidak mengganggu baca/klik. Warna logo: mode terang
// blue navy, mode gelap ice blue keputihan (WatermarkLogo).
// Anti-copas global tetap dari AntiCopas (semua rute kecuali
// /admin).

import { WatermarkLogo } from "@/components/WatermarkLogo";

export function MateriWatermark() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      <div className="absolute inset-0 flex flex-wrap content-around justify-around gap-x-14 gap-y-20 p-6">
        {Array.from({ length: 18 }).map((_, i) => (
          <WatermarkLogo
            key={i}
            className="h-24 w-[88px] -rotate-12 opacity-[0.055] dark:opacity-[0.07]"
          />
        ))}
      </div>
    </div>
  );
}
