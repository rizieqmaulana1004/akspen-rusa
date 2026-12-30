import type { Metadata } from "next";
import { NovelAiWizard } from "@/components/NovelAiWizard";

export const metadata: Metadata = {
  title: "Novel AI Premium · AKSPEN RUSA",
  description:
    "Wizard Novel AI premium AKSPEN RUSA: tentukan tema, genre, judul, dan outline, lalu AI menuliskan satu bab utuh 1.000 sampai 3.000 kata.",
  alternates: { canonical: "/novel-ai" },
};

export default function NovelAiPage() {
  return <NovelAiWizard />;
}
