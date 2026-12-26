import { ImageResponse } from "next/og";
import { LOGO_DATA_URI } from "@/lib/logoImage";

// Apple touch icon: transparent AKSPEN RUSA emblem, no backing
// fill, kept at its own 409x456 ratio (never stretched).
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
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
        <img src={LOGO_DATA_URI} width={152} height={170} alt="" />
      </div>
    ),
    size,
  );
}
