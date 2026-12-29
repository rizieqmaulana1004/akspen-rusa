import type { Metadata } from "next";
import { PolicyPage } from "@/components/PolicyPage";
import { PRIVACY_POLICY } from "@/lib/akspenPolicy";

// Halaman publik tanpa login: URL Kebijakan Privasi yang
// didaftarkan pada Google OAuth branding.
export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Kebijakan Privasi — AKSPEN RUSA",
    description: PRIVACY_POLICY.description,
    alternates: { canonical: "/privasi" },
  };
}

export default function PrivasiPage() {
  return <PolicyPage document={PRIVACY_POLICY} currentPath="/privasi" />;
}
