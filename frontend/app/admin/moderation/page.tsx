"use client";

// Admin: content moderation list. Static sibling of [section]
// (like hero/users) so the inspection pages can live under
// /admin/moderation/[slug] and .../chapter/[chapterId] —
// "Periksa" is a real page, not a modal (Maulana, 2026-12-16).

import { AdminDashboardClient } from "@/components/AdminDashboardClient";

export default function AdminModerationPage() {
  return <AdminDashboardClient section="moderation" />;
}
