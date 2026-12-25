import { ImageResponse } from "next/og";
import { LOGO_DATA_URI } from "@/lib/logoImage";

// Apple touch icon: AKSPEN RUSA emblem on white, emblem kept at its
// own 340x380 ratio inside the square (never stretched).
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
          backgroundColor: "#ffffff",
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={LOGO_DATA_URI} width={150} height={168} alt="" />
      </div>
    ),
    size,
  );
}
