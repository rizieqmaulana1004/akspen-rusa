export const generateMetadata = () => ({
  title: "Panduan Belajar — AKSPEN RUSA",
  alternates: { canonical: "/panduan" },
});

import { ReaderGuideClient } from "@/components/ReaderGuideClient";

// Panduan Belajar: materi, praktik, badge, dan Tools Belajar.
// Panduan Editor Studio Sastra terpisah di /panduan/studio.
export default function PanduanPage() {
  return <ReaderGuideClient />;
}
