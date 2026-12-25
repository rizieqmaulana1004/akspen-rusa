import type { Metadata } from "next";
import { ToolPage } from "@/components/ToolsRegistry";

export const metadata: Metadata = {
  title: "Tools Belajar · AKSPEN RUSA",
  description: "Alat bantu belajar dan latihan menulis AKSPEN RUSA.",
};

export default async function ToolDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return <ToolPage slug={slug} />;
}
