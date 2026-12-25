import { redirect } from "next/navigation";

// Event dihapus total (Rizieq, 2026-12-26): route lama
// mendarat di Materi.
export default function AcaraPage() {
  redirect("/materi");
}
