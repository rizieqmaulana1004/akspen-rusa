import { ImageResponse } from "next/og";
import { LOGO_DATA_URI } from "@/lib/logoImage";

// Open Graph image: AKSPEN RUSA emblem on navy (identity colors),
// emblem at its own 340x380 ratio.
export const alt = "AKSPEN RUSA — Komunitas Aksara Pena Seluruh Indonesia";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          width: "100%",
          height: "100%",
          backgroundColor: "#0a2350",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 44 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={LOGO_DATA_URI} width={300} height={335} alt="" />
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              color: "#ffffff",
            }}
          >
            <div style={{ display: "flex", fontSize: 104, fontWeight: 800, letterSpacing: -2 }}>
              AKSPEN&nbsp;<span style={{ color: "#7cc4ff" }}>RUSA</span>
            </div>
            <div
              style={{
                display: "flex",
                marginTop: 26,
                fontSize: 38,
                fontWeight: 600,
                color: "#c7ddf5",
              }}
            >
              Komunitas Aksara Pena Seluruh Indonesia
            </div>
          </div>
        </div>
      </div>
    ),
    size,
  );
}
