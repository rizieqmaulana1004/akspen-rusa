import type { Metadata } from "next";
import { TentangKami } from "@/components/TentangKami";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Tentang Kami — AKSPEN RUSA",
    description:
      "AKSPEN RUSA, Komunitas Aksara Pena Seluruh Indonesia: slogan, pengantar, dan makna logo. Belajar bahasa dan kepenulisan/sastra, serta novel member gratis. Instagram @akspen.rusa.",
    alternates: { canonical: "/tentang/home" },
  };
}

export default function TentangHomePage() {
  return <TentangKami page="home" />;
}
