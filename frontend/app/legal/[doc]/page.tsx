import { notFound, redirect } from "next/navigation";
import { LEGAL_DOCS, isLegalDocId } from "@/lib/legalContent";

export function generateStaticParams() {
  return LEGAL_DOCS.map((doc) => ({ doc }));
}

interface LegalPageProps {
  params: Promise<{ doc: string }>;
}

// Deep-link lama tetap jalan, tapi Syarat & Privasi kini punya
// halaman publik tersendiri (URL Google OAuth branding) yang
// menjadi versi berlaku: /legal/terms -> /syarat-ketentuan,
// /legal/privacy -> /privasi. DMCA & Pedoman Komunitas tetap
// satu halaman /legal, jadi redirect ke bagian dokumennya.
export default async function LegalDocPage({ params }: LegalPageProps) {
  const { doc } = await params;
  if (!isLegalDocId(doc)) notFound();
  if (doc === "terms") redirect("/syarat-ketentuan");
  if (doc === "privacy") redirect("/privasi");
  redirect(`/legal#${doc}`);
}
