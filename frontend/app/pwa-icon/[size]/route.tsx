import { ImageResponse } from "next/og";
import { LOGO_LEFT_PATH, LOGO_RIGHT_PATH } from "@/components/Logo";

// PWA install icons (192/512), generated like apple-icon.tsx so the
// repo stays text-only (snapshot push is UTF-8-only). Any other size
// is a 404 — this is not a general image resizer.
const markSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#1C1C1F"/><g transform="translate(15 15) scale(0.7)"><path fill="#38BDF8" d="${LOGO_LEFT_PATH}"/><path fill="#FFFFFF" d="${LOGO_RIGHT_PATH}"/></g></svg>`;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ size: string }> },
) {
  const { size: raw } = await params;
  const size = raw === "192" ? 192 : raw === "512" ? 512 : null;
  if (size === null) {
    return new Response("not found", { status: 404 });
  }
  return new ImageResponse(
    (
      <div style={{ display: "flex", width: "100%", height: "100%" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={`data:image/svg+xml;utf8,${encodeURIComponent(markSvg)}`}
          width={size}
          height={size}
          alt=""
        />
      </div>
    ),
    {
      width: size,
      height: size,
      headers: { "Cache-Control": "public, max-age=31536000, immutable" },
    },
  );
}
