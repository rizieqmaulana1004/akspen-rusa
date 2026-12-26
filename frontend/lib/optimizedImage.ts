// Varian gambar unggahan: backend Go meng-convert unggahan
// admin/cover/avatar jadi WebP + varian kartu/detail saat
// upload (image_webp.go), jadi kartu/popup meminta berkas
// seukuran tampilannya, bukan asli 1536px/3MB, dan optimizer
// Next tidak perlu kerja di VPS 1GB. Gambar lama dibuatkan
// variannya malas oleh backend saat pertama diminta; gagal
// convert pun backend menyajikan original, srcset tidak
// pernah broken. Lebar varian per subdir (harus sama dengan
// webpSpecs backend): banners 480/960 + utama 1600, covers
// 400/800 + utama 1200, avatars 160 + utama 512.
// Helper optimizer Next di bawah dipertahankan untuk pemakai
// lain; hanya unggahan sendiri (/uploads/...) yang disentuh,
// URL luar dikembalikan apa adanya oleh pemanggil (null).

const UPLOADS_PATH = /^\/uploads\/[a-z][a-z0-9_-]*\/[a-f0-9]{32}\.(jpg|png|webp)$/;

/** Path /uploads/... dari URL unggahan sendiri, atau null. */
export function uploadsPath(url: string): string | null {
  const clean = url.trim();
  if (UPLOADS_PATH.test(clean)) return clean;
  try {
    const parsed = new URL(clean);
    const host = parsed.hostname.toLowerCase();
    const own =
      host === "akspenrusa.my.id" ||
      host === "www.akspenrusa.my.id" ||
      host === "localhost" ||
      host === "127.0.0.1";
    if (own && UPLOADS_PATH.test(parsed.pathname)) return parsed.pathname;
  } catch {
    // Bukan URL absolut: bukan unggahan sendiri.
  }
  return null;
}

/** URL optimizer satu lebar, atau null bila bukan unggahan sendiri. */
export function optimizedImageSrc(
  url: string,
  width: number,
  quality = 75,
): string | null {
  const path = uploadsPath(url);
  if (!path) return null;
  return `/_next/image?url=${encodeURIComponent(path)}&w=${width}&q=${quality}`;
}

/** srcset optimizer untuk daftar lebar, atau undefined. */
export function optimizedSrcSet(
  url: string,
  widths: readonly number[],
  quality = 75,
): string | undefined {
  const path = uploadsPath(url);
  if (!path) return undefined;
  return widths
    .map(
      (w) =>
        `/_next/image?url=${encodeURIComponent(path)}&w=${w}&q=${quality} ${w}w`,
    )
    .join(", ");
}

/** Origin + path unggahan sendiri, atau null. */
function uploadsOriginPath(url: string): { origin: string; path: string } | null {
  const path = uploadsPath(url);
  if (!path) return null;
  const clean = url.trim();
  if (clean.startsWith("/")) return { origin: "", path };
  try {
    return { origin: new URL(clean).origin, path };
  } catch {
    return null;
  }
}

/**
 * URL varian WebP backend satu lebar; width 0 = berkas utama
 * WebP (<acak>.webp, saudara original .jpg/.png lama). Null
 * bila bukan unggahan sendiri.
 */
export function variantImageSrc(url: string, width: number): string | null {
  const found = uploadsOriginPath(url);
  if (!found) return null;
  const base = found.path.replace(/\.(jpg|png|webp)$/, "");
  return width > 0
    ? `${found.origin}${base}-${width}.webp`
    : `${found.origin}${base}.webp`;
}

/**
 * srcset varian WebP backend: lebar varian + utama WebP
 * sebagai kandidat terbesar (mainWidth). Undefined bila bukan
 * unggahan sendiri.
 */
export function variantSrcSet(
  url: string,
  widths: readonly number[],
  mainWidth: number,
): string | undefined {
  const parts = widths
    .map((w) => {
      const src = variantImageSrc(url, w);
      return src ? `${src} ${w}w` : null;
    })
    .filter((p): p is string => p !== null);
  const main = variantImageSrc(url, 0);
  if (!main || parts.length === 0) return undefined;
  parts.push(`${main} ${mainWidth}w`);
  return parts.join(", ");
}
