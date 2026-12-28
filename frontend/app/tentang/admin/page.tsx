import type { Metadata } from "next";
import { TentangKami } from "@/components/TentangKami";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Para Admin — AKSPEN RUSA",
    description:
      "Kenalan dengan para admin yang mengelola AKSPEN RUSA, Komunitas Aksara Pena Seluruh Indonesia.",
    alternates: { canonical: "/tentang/admin" },
  };
}

export default function TentangAdminPage() {
  return <TentangKami page="admin" />;
}
