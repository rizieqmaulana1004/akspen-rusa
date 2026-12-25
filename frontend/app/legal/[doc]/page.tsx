import { notFound, redirect } from "next/navigation";
import { LEGAL_DOCS, isLegalDocId } from "@/lib/legalContent";
import { withLocale } from "@/lib/locale";
import { serverLanguage } from "@/lib/pageTitle";

export function generateStaticParams() {
  return LEGAL_DOCS.map((doc) => ({ doc }));
}

interface LegalPageProps {
  params: Promise<{ doc: string }>;
}

// Deep-link lama (/legal/terms, /legal/privacy, dst.) tetap
// jalan: semua dokumen kini satu halaman /legal, jadi redirect
// ke bagian dokumennya dan accordion-nya terbuka otomatis.
export default async function LegalDocPage({ params }: LegalPageProps) {
  const { doc } = await params;
  if (!isLegalDocId(doc)) notFound();
  redirect(`${withLocale("/legal", await serverLanguage())}#${doc}`);
}
