import type { ReactNode } from "react";
import { AntiCopas } from "@/components/AntiCopas";

// Pemasangan anti-copas global AKSPEN RUSA tanpa menyentuh
// app/layout.tsx / AppShell (pegangannya agen lain). Template root
// membungkus semua rute; AntiCopas sendiri mengecualikan /admin.
// Kalau nanti AntiCopas dipasang langsung di layout/AppShell, file
// template ini boleh dihapus agar tidak terpasang dua kali.
export default function RootTemplate({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <AntiCopas />
    </>
  );
}
