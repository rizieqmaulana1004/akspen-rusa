import { ImageResponse } from "next/og";
import { LOGO_DATA_URI } from "@/lib/logoImage";

// PWA install icons (192/512): AKSPEN RUSA emblem on white with
// maskable-safe padding, emblem at its own 340x380 ratio. Any
// other size is a 404 — this is not a general image resizer.
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ size: string }> },
) {
  const { size: raw } = await params;
  const size = raw === "192" ? 192 : raw === "512" ? 512 : null;
  if (size === null) {
    return new Response("not found", { status: 404 });
  }
  const markHeight = Math.round(size * 0.78);
  const markWidth = Math.round(markHeight * (340 / 380));
  return new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: "100%",
          height: "100%",
          backgroundColor: "#ffffff",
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
