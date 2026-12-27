import type { Metadata } from "next";
import { AkspenNovelCatalog } from "@/components/AkspenNovel";

export const metadata: Metadata = {
  title: "Novel Member · AKSPEN RUSA",
  description:
    "Novel gratis dari sesama member AKSPEN RUSA: baca, beri rating, dan semangati penulisnya.",
  alternates: { canonical: "/novel" },
};

export default function NovelCatalogPage() {
  return <AkspenNovelCatalog />;
}
