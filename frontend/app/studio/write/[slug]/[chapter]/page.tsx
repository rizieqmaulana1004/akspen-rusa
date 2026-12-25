import { pageTitle } from "@/lib/pageTitle";
import { WriteEditorClient } from "@/components/WriteEditorClient";

// Studio workspace (all-in-one editor): /studio/write/{slug}/{chapter|new}.
// Renders outside the app shell (AppShell renders it bare); the client
// component fetches after mount, so this builds with the backend down
// and logged-out visitors get a login prompt.
export const generateMetadata = () => pageTitle("navStudio");

interface WritePageProps {
  params: Promise<{ slug: string; chapter: string }>;
}

export default async function WritePage({ params }: WritePageProps) {
  const { slug, chapter } = await params;
  return <WriteEditorClient slug={decodeURIComponent(slug)} chapterParam={chapter} />;
}
