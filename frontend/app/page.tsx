import { redirect } from "next/navigation";
import { BerandaBelajar } from "@/components/BerandaBelajar";

// Beranda belajar AKSPEN RUSA (pivot 2026-12-25): hero belajar,
// materi terbaru, jalur badge, Tanya AI, praktik. Katalog novel
// sudah dihapus total dari UI publik; URL jelajah lama
// (/?genre=…, /?q=…, /?browse=1) mendarat di Materi, kata kunci
// pencariannya ikut dibawa.
export const dynamic = "force-dynamic";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const legacyBrowse =
    params.browse !== undefined ||
    params.genre !== undefined ||
    params.q !== undefined;
  if (legacyBrowse) {
    const q = typeof params.q === "string" ? params.q.trim() : "";
    redirect(q ? `/materi?q=${encodeURIComponent(q)}` : "/materi");
  }
  return <BerandaBelajar />;
}
