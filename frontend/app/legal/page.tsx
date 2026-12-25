import type { Metadata } from "next";
import { LegalIndex } from "@/components/LegalPage";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Legal — Novelovia",
    description:
      "Syarat Layanan, Kebijakan Privasi, DMCA, dan Pedoman Komunitas Novelovia.",
    alternates: { canonical: "/legal" },
  };
}

export default function LegalIndexPage() {
  return <LegalIndex />;
}
