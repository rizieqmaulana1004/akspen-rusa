import { redirect } from "next/navigation";

// Komunitas/feed dihapus di AKSPEN RUSA (2026-12-26): route lama
// mendarat di Materi, pola sama seperti /acara.
export default function KomunitasPage() {
  redirect("/materi");
}
