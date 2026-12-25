"use client";

// Admin: read one chapter in full before acting (paywall does
// not apply to staff), rendered like the reader, as a full page
// with prev/next navigation (Maulana, 2026-12-16: jangan modal).

import { useParams } from "next/navigation";
import { ModerationInspectChapterPage } from "@/components/AdminModerationInspect";

export default function AdminModerationChapterPage() {
  const params = useParams<{ slug: string; chapterId: string }>();
  return (
    <ModerationInspectChapterPage
      slug={params.slug ?? ""}
      chapterId={params.chapterId ?? ""}
    />
  );
}
