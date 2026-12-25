import type { Metadata } from "next";
import { LegalIndex } from "@/components/LegalPage";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Legal — AKSPEN RUSA",
    description:
      "Syarat Layanan, Kebijakan Privasi, DMCA, dan Pedoman Komunitas AKSPEN RUSA.",
    alternates: { canonical: "/legal" },
  };
}

export default function LegalIndexPage() {
  return <LegalIndex />;
}
