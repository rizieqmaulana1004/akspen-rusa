import { notFound } from "next/navigation";

// AKSPEN RUSA tidak punya adaptasi komik/audiobook (2026-12-25).
// File rute tetap ada, isinya 404.
export default function AdaptasiPage() {
  notFound();
}
