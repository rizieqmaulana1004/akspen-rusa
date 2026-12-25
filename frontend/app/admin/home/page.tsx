"use client";

// Halaman lama Section Beranda sudah digabung ke panel Beranda
// di /admin (Rizieq, 2026-12-26: jangan dobel). Route ini
// tinggal mengarahkan ke sana.

import { useEffect } from "react";

export default function AdminHomeRedirect() {
  useEffect(() => {
    window.location.replace("/admin#beranda");
  }, []);
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-16 text-center">
      <p className="text-sm font-semibold text-ink/60 dark:text-white/60">
        Beranda sekarang diatur dari panel admin…
      </p>
    </main>
  );
}
