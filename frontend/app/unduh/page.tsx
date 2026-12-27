import type { Metadata } from "next";
import { UnduhClient } from "@/components/UnduhClient";

export const metadata: Metadata = {
  title: "Unduh Aplikasi — AKSPEN RUSA",
  description:
    "Unduh APK Android AKSPEN RUSA atau instal dari browser. Belajar kepenulisan dan bahasa, sekarang di HP kamu, bisa offline.",
  alternates: { canonical: "/unduh" },
  openGraph: {
    title: "Unduh Aplikasi — AKSPEN RUSA",
    description:
      "Belajar kepenulisan dan bahasa, sekarang di HP kamu. Unduh APK Android atau instal dari browser, bisa offline.",
    url: "/unduh",
    type: "website",
  },
};

export default function UnduhPage() {
  return <UnduhClient />;
}
