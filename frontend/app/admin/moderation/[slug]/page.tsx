"use client";

// Admin: inspect one novel before acting — cover, synopsis,
// author, chapter list, and the moderation actions, as a full
// page (Maulana, 2026-12-16: jangan modal).

import { useParams } from "next/navigation";
import { ModerationInspectNovelPage } from "@/components/AdminModerationInspect";

export default function AdminModerationInspectPage() {
  const params = useParams<{ slug: string }>();
  return <ModerationInspectNovelPage slug={params.slug ?? ""} />;
}
