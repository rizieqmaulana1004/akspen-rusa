import type { Metadata } from "next";
import { LegalIndex } from "@/components/LegalPage";
import { localeAlternates, withLocale } from "@/lib/locale";
import { serverLanguage } from "@/lib/pageTitle";

export async function generateMetadata(): Promise<Metadata> {
  const lang = await serverLanguage();
  return {
    title: "Legal — Novelovia",
    description:
      "Syarat Layanan, Kebijakan Privasi, DMCA, dan Pedoman Komunitas Novelovia.",
    alternates: {
      canonical: withLocale("/legal", lang),
      languages: localeAlternates("/legal"),
    },
  };
}

export default function LegalIndexPage() {
  return <LegalIndex />;
}
