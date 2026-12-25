import type { Metadata } from "next";
import { AdaptationDetailClient } from "@/components/AdaptationUi";

// Halaman adaptasi sendiri (komik/audiobook/fanfic/terjemahan).
// Route internal tanpa prefix; middleware menambah /[bahasa]
// (mis. /id/adaptasi/<id>) seperti route lain. Entitlement bab
// diputuskan server, jadi data dimuat client-side dengan sesi.
export const metadata: Metadata = { title: "Adaptasi — Novelovia" };

export default async function AdaptasiPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <AdaptationDetailClient id={decodeURIComponent(id)} />;
}
