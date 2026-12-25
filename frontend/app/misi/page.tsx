import type { Metadata } from "next";
import { MisiClient } from "@/components/MisiClient";

export const metadata: Metadata = {
  title: "Misi — AKSPEN RUSA",
  description: "Misi dan pencapaian AKSPEN RUSA: gelar, badge, dan bingkai profil.",
};

export default function MisiPage() {
  return <MisiClient />;
}
