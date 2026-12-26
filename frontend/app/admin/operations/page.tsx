import { redirect } from "next/navigation";

// Route legacy konsol Novelovia dimatikan (2026-12-26):
// bookmark lama mendarat di panel admin AKSPEN aktif.
export default function AdminOperationsLegacyPage() {
  redirect("/admin");
}
