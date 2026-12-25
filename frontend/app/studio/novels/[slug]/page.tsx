import { redirect } from "next/navigation";

// Studio Sastra pribadi: tidak ada detail novel publik.
// Kelola judul, bab, editor, dan export dari modal Kelola
// Karya di Studio Sastra — slug diteruskan sebagai ?manage=
// supaya modal karya yang dimaksud langsung terbuka di
// tab Karya, bukan redirect polos yang kehilangan konteks.
export default async function StudioNovelPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  redirect(
    `/studio/writer?tab=works&manage=${encodeURIComponent(slug)}`,
  );
}
