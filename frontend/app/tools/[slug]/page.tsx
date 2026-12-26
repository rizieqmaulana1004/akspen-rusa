import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ToolPage } from "@/components/ToolsRegistry";
import { toolOption } from "@/lib/toolsList";

// Judul tab per tool dari daftar kanonis; slug tak dikenal =
// 404 sungguhan, bukan halaman kosong 200.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const tool = toolOption(slug);
  if (!tool) return { title: "Tool tidak ditemukan · AKSPEN RUSA" };
  return {
    title: `${tool.name} · AKSPEN RUSA`,
    description: tool.desc,
    alternates: { canonical: `/tools/${tool.slug}` },
  };
}

export default async function ToolDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if (!toolOption(slug)) notFound();
  return <ToolPage slug={slug} />;
}
