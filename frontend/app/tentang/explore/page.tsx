import type { Metadata } from "next";
import { TentangKami } from "@/components/TentangKami";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Explore — AKSPEN RUSA",
    description:
      "Temukan AKSPEN RUSA di media sosial dan web lainnya, termasuk Instagram @akspen.rusa.",
    alternates: { canonical: "/tentang/explore" },
  };
}

export default function TentangExplorePage() {
  return <TentangKami page="explore" />;
}
