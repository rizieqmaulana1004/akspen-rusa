import type { Metadata } from "next";
import { TentangKami } from "@/components/TentangKami";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Visi & Misi — AKSPEN RUSA",
    description:
      "Visi dan misi AKSPEN RUSA, Komunitas Aksara Pena Seluruh Indonesia, dalam membina penulis yang paham kaidah bahasa dan kepenulisan.",
    alternates: { canonical: "/tentang/visi-misi" },
  };
}

export default function TentangVisiMisiPage() {
  return <TentangKami page="visi-misi" />;
}
