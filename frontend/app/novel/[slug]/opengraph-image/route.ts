import NovelOpengraphImage from "../(detail)/opengraph-image";

// Path polos /novel/{slug}/opengraph-image: file convention
// (detail)/opengraph-image.tsx di-serve Next dengan suffix hash
// (opengraph-image-<hash>) di produksi, jadi URL polos yang
// dirujuk metadata OG/Twitter dan tombol "Unduh gambar" akan 404
// tanpa route handler ini. Generatornya satu — file ini hanya
// meneruskan ke komponen OG yang sama.
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  return NovelOpengraphImage({ params });
}
