import type { Metadata } from "next";
import { PolicyPage } from "@/components/PolicyPage";
import { TERMS_OF_SERVICE } from "@/lib/akspenPolicy";

// Halaman publik tanpa login: URL Syarat & Ketentuan yang
// didaftarkan pada Google OAuth branding.
export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Syarat & Ketentuan — AKSPEN RUSA",
    description: TERMS_OF_SERVICE.description,
    alternates: { canonical: "/syarat-ketentuan" },
  };
}

export default function SyaratKetentuanPage() {
  return (
    <PolicyPage document={TERMS_OF_SERVICE} currentPath="/syarat-ketentuan" />
  );
}
