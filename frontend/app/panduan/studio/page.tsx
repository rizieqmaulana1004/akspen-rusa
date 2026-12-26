export const generateMetadata = () => ({
  title: "Panduan Editor Studio Sastra — AKSPEN RUSA",
  alternates: { canonical: "/panduan/studio" },
});

import { DocsClient } from "@/components/DocsClient";

// Panduan Editor Studio Sastra, terpisah dari Panduan Belajar:
// perintah simbol, dialog koma, Tokoh & Kata, Kerangka, kotak
// teks, alat tulis, mesin tik, impor dan ekspor. Pribadi.
export default function PanduanStudioPage() {
  return <DocsClient />;
}
