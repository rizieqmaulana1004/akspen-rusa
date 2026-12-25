"use client";

// Watermark materi AKSPEN RUSA: tulisan miring berulang di atas
// isi materi (detail + reader), pointer-events-none supaya tidak
// mengganggu baca/klik. Anti-copas global tetap dari AntiCopas
// (semua rute kecuali /admin).

export function MateriWatermark() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      <div className="absolute inset-0 flex flex-wrap content-around justify-around gap-x-10 gap-y-16 p-6">
        {Array.from({ length: 18 }).map((_, i) => (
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
