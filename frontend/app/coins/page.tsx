import { notFound } from "next/navigation";

// AKSPEN RUSA tidak punya fitur koin (Rizieq, 2026-12-25:
// "fitur koin hapus total"). File rute tetap ada karena snapshot
// push tidak bisa menghapus file remote, tapi isinya 404.
export default function CoinsPage() {
  notFound();
}
