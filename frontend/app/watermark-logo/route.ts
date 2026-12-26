// Logo watermark sebagai berkas gambar cacheable, bukan base64
// di bundle JS: lib/watermarkLogo.ts (70 kB) hanya diimpor di
// server sini, klien cukup URL /watermark-logo yang di-cache
// keras browser. Pola sama app/seed-covers.

import { WATERMARK_LOGO_PNG_BASE64 } from "@/lib/watermarkLogo";

export const dynamic = "force-static";

export function GET(): Response {
  const body = Buffer.from(WATERMARK_LOGO_PNG_BASE64, "base64");
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": "image/png",
      "Content-Length": String(body.length),
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
