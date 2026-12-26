"use client";

// Popup pengumuman hanya hidup di Beranda: chunk-nya (popup +
// ModalShell) dimuat terpisah dan hanya saat pathname "/",
// jadi halaman Materi/Tools/Admin tidak ikut mengunduh +
// parse JS popup. Di Beranda chunk dimuat paralel dengan
// hidrasi; fetch pengumumannya sendiri tetap sesudah idle
// (lihat PengumumanPopup) supaya tidak merebut jalur LCP.

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";

const PengumumanPopup = dynamic(
  () =>
    import("@/components/PengumumanPopup").then((m) => m.PengumumanPopup),
  { ssr: false },
);

export function LazyPengumumanPopup() {
  const pathname = usePathname() ?? "/";
  if (pathname !== "/") return null;
  return <PengumumanPopup />;
}
