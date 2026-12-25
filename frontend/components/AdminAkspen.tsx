"use client";

// Pintu Studio Materi di /admin. Konfigurasi Beranda sudah
// digabung satu panel dengan Section Beranda (AdminBeranda di
// AdminNovelsSections, Rizieq 2026-12-26: jangan dobel).

export function AdminAkspenMateri() {
  return (
    <section aria-labelledby="bank-materi" className="aks-admin-glass aks-admin-card rounded-[24px] p-4 sm:p-6">
      <h2 id="bank-materi" className="font-reader text-[22px] font-bold text-ink dark:text-white">Studio Materi</h2>
      <span aria-hidden="true" className="mt-2 block h-[3px] w-12 rounded-full bg-ice" />
      <p className="mt-2.5 line-clamp-2 text-sm leading-6 text-ink/65 dark:text-white/65">
        Tulis dan terbitkan materi di Studio Materi khusus.
      </p>
      <a href="/studio/materi" className="aks-btn-primary aks-btn-sm mt-4 inline-flex shadow-lift">Buka Studio Materi</a>
    </section>
  );
}
