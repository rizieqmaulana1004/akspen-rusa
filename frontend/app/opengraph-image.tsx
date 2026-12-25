import { ImageResponse } from "next/og";
import { LOGO_LEFT_PATH, LOGO_RIGHT_PATH } from "@/components/Logo";

// Open Graph image, generated at runtime (repo stays text-only).
export const alt = "Novelovia — Serial Novels, Worldwide";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const markSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill="#38BDF8" d="${LOGO_LEFT_PATH}"/><path fill="#FFFFFF" d="${LOGO_RIGHT_PATH}"/></svg>`;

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
          backgroundColor: "#111113",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 36 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`data:image/svg+xml;utf8,${encodeURIComponent(markSvg)}`}
            width={190}
            height={190}
            alt=""
          />
          <div
            style={{
              display: "flex",
              fontSize: 118,
              fontWeight: 800,
              letterSpacing: -2,
              color: "#FFFFFF",
            }}
          >
            Novelo<span style={{ color: "#38BDF8" }}>v</span>ia
          </div>
        </div>
        <div
          style={{
            display: "flex",
            marginTop: 34,
            fontSize: 40,
            fontWeight: 600,
            color: "#A1A1AA",
          }}
        >
          Serial Novels, Worldwide
        </div>
      </div>
    ),
    size,
  );
}
