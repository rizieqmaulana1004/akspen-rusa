import { ImageResponse } from "next/og";
import { LOGO_LEFT_PATH, LOGO_RIGHT_PATH } from "@/components/Logo";

// Apple touch icon, generated at runtime so the repo stays SVG/text-only
// (GitHub snapshot push is UTF-8-only; a PNG file would not be pushed).
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

const markSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#1C1C1F"/><g transform="translate(15 15) scale(0.7)"><path fill="#38BDF8" d="${LOGO_LEFT_PATH}"/><path fill="#FFFFFF" d="${LOGO_RIGHT_PATH}"/></g></svg>`;

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ display: "flex", width: "100%", height: "100%" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={`data:image/svg+xml;utf8,${encodeURIComponent(markSvg)}`}
          width={180}
          height={180}
          alt=""
        />
      </div>
    ),
    size,
  );
}
