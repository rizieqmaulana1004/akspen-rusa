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
//
// Dua rumah unggahan sendiri, bentuk varian sama persis
// (<32hex>-<lebar>.webp di subdir yang sama):
// - lokal lama: /uploads/<subdir>/<32hex>.jpg|png|webp
//   (relatif, atau absolut host sendiri/localhost dev);
// - R2: https://media.akspenrusa.my.id/<subdir>/<32hex>.webp
//   (upload baru + hasil migrasi gambar lama; tanpa /uploads).
// URL luar tidak pernah disentuh: helper mengembalikan
// null/undefined dan pemanggil menampilkan URL apa adanya.

const UPLOADS_PATH = /^\/uploads\/[a-z][a-z0-9_-]*\/[a-f0-9]{32}\.(jpg|png|webp)$/;
// Path di host media R2: subdir + nama acak yang sama, WebP saja.
const MEDIA_PATH = /^\/[a-z][a-z0-9_-]*\/[a-f0-9]{32}\.webp$/;
export const MEDIA_IMAGE_HOST = "media.akspenrusa.my.id";

/** Path /uploads/... dari URL unggahan lokal, atau null. */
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
    // Bukan URL absolut: bukan unggahan lokal.
  }
  return null;
}

/**
 * Origin + path unggahan sendiri (lokal /uploads atau R2
 * media), atau null. Origin "" = path relatif lokal.
 */
function ownImageOriginPath(
  url: string,
): { origin: string; path: string } | null {
  const clean = url.trim();
  const local = uploadsPath(clean);
  if (local) {
    if (clean.startsWith("/")) return { origin: "", path: local };
    try {
      return { origin: new URL(clean).origin, path: local };
    } catch {
      return null;
    }
  }
  try {
    const parsed = new URL(clean);
    if (
      parsed.protocol === "https:" &&
      parsed.hostname.toLowerCase() === MEDIA_IMAGE_HOST &&
      MEDIA_PATH.test(parsed.pathname)
    ) {
      return { origin: parsed.origin, path: parsed.pathname };
    }
  } catch {
    // Bukan URL absolut: bukan unggahan R2.
  }
  return null;
}

/** True bila URL gambar unggahan sendiri (lokal lama atau R2). */
export function isOwnImageUrl(url: string): boolean {
  return ownImageOriginPath(url) !== null;
}

/**
 * URL optimizer Next satu lebar, atau null bila bukan
 * unggahan sendiri. Lokal diteruskan sebagai path /uploads,
 * R2 sebagai URL penuhnya (remotePatterns media di
 * next.config); pemakai utama tetap varian backend di bawah
 * supaya optimizer tidak kerja di VPS 1GB.
 */
export function optimizedImageSrc(
  url: string,
  width: number,
  quality = 75,
): string | null {
  const found = ownImageOriginPath(url);
  if (!found) return null;
  const target = `${found.origin}${found.path}`;
  return `/_next/image?url=${encodeURIComponent(target)}&w=${width}&q=${quality}`;
}

/** srcset optimizer untuk daftar lebar, atau undefined. */
export function optimizedSrcSet(
  url: string,
  widths: readonly number[],
  quality = 75,
): string | undefined {
  if (!ownImageOriginPath(url)) return undefined;
  return widths
    .map((w) => `${optimizedImageSrc(url, w, quality)} ${w}w`)
    .join(", ");
}

/**
 * URL varian WebP satu lebar; width 0 = berkas utama WebP
 * (<acak>.webp, saudara original .jpg/.png lama). Sama untuk
 * /uploads lokal dan URL R2: origin + subdir dipertahankan,
 * hanya akhiran -<lebar> yang ditambah. Null bila bukan
 * unggahan sendiri.
 */
export function variantImageSrc(url: string, width: number): string | null {
  const found = ownImageOriginPath(url);
  if (!found) return null;
  const base = found.path.replace(/\.(jpg|png|webp)$/, "");
  return width > 0
    ? `${found.origin}${base}-${width}.webp`
    : `${found.origin}${base}.webp`;
}

/**
 * srcset varian WebP: lebar varian + utama WebP sebagai
 * kandidat terbesar (mainWidth). Undefined bila bukan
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
