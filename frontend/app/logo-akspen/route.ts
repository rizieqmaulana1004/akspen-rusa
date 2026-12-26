// Logo AKSPEN RUSA sebagai berkas gambar cacheable, bukan
// base64 di bundle JS/HTML: lib/logoImage.ts (64 kB base64)
// hanya diimpor di server sini, klien cukup URL /logo-akspen
// yang di-cache keras browser. Sebelumnya data URI yang sama
// ikut ter-serialisasi di tiap kemunculan LogoMark (navbar,
// footer, placeholder tiap kartu materi) dan ikut di-parse
// sebagai string JS di semua halaman. Pola sama
// app/watermark-logo.

import { LOGO_PNG_BASE64 } from "@/lib/logoImage";

export const dynamic = "force-static";

export function GET(): Response {
  const body = Buffer.from(LOGO_PNG_BASE64, "base64");
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": "image/png",
      "Content-Length": String(body.length),
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
