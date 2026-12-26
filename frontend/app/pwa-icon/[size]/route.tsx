import { ImageResponse } from "next/og";
import { LOGO_DATA_URI } from "@/lib/logoImage";

// Brand icons: favicon Google (48/96, kelipatan 48 sesuai
// syarat favicon Search) + PWA install (192/512). Transparent
// AKSPEN RUSA emblem, no backing fill, 409x456 ratio. Ikon
// kecil mark-nya lebih penuh biar emblem tetap kebaca di
// hasil pencarian; ikon besar maskable-safe padding. Any
// other size is a 404 — this is not a general image resizer.
const SIZES = [48, 96, 192, 512] as const;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ size: string }> },
) {
  const { size: raw } = await params;
  const size = SIZES.find((s) => String(s) === raw) ?? null;
  if (size === null) {
    return new Response("not found", { status: 404 });
  }
  const markHeight = Math.round(size * (size <= 96 ? 0.94 : 0.78));
  const markWidth = Math.round(markHeight * (409 / 456));
  return new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: "100%",
          height: "100%",
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={LOGO_DATA_URI} width={markWidth} height={markHeight} alt="" />
      </div>
    ),
    {
      width: size,
      height: size,
      headers: { "Cache-Control": "public, max-age=31536000, immutable" },
    },
  );
}
