import type { Metadata } from "next";
import { KreditLisensi } from "@/components/KreditLisensi";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Kredit dan Lisensi — AKSPEN RUSA",
    description:
      "Sumber data, lisensi, dan atribusi dataset bahasa dan sastra AKSPEN RUSA.",
    alternates: { canonical: "/kredit-lisensi" },
  };
}

export default function KreditLisensiPage() {
  return <KreditLisensi />;
}
