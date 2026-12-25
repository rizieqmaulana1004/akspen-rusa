import { pageTitle } from "@/lib/pageTitle";
import { ChapterPreviewClient } from "@/components/ChapterPreviewClient";

// Dedicated chapter preview page (Maulana, 2026-12-15): full page
// like the reader, reached from the editor's Pratinjau button, with
// Kembali ke Editor + Terbitkan. Renders bare like the editor
// (AppShell skips /studio/write).
export const generateMetadata = () => pageTitle("wrPreview");

interface PreviewPageProps {
  params: Promise<{ slug: string; chapter: string }>;
}

export default async function ChapterPreviewPage({ params }: PreviewPageProps) {
  const { slug, chapter } = await params;
  return (
    <ChapterPreviewClient slug={decodeURIComponent(slug)} chapterParam={chapter} />
  );
}
