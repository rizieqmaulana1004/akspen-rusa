import { ImageResponse } from "next/og";
import { LOGO_DATA_URI } from "@/lib/logoImage";

// Kartu share link (Open Graph) 1200x630: logo AKSPEN RUSA
// transparan apa adanya di kiri (tanpa alas/fill), tagline belajar
// di kanan, flat navy identitas AKSPEN. Logo sudah membawa tulisan
// AKSPEN RUSA COMMUNITY + pita Komunitas Aksara Pena Seluruh
// Indonesia, jadi teks kanan tidak mengulang nama.
export const alt = "AKSPEN RUSA — Komunitas Aksara Pena Seluruh Indonesia";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          alignItems: "center",
          width: "100%",
          height: "100%",
          backgroundColor: "#0a2350",
          fontFamily: "sans-serif",
          padding: "56px 72px",
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={LOGO_DATA_URI} width={430} height={480} alt="" />
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            marginLeft: 64,
            color: "#ffffff",
          }}
        >
          <div
            style={{
              display: "flex",
              fontSize: 27,
              fontWeight: 700,
              letterSpacing: 5,
              color: "#7cc4ff",
            }}
          >
            KOMUNITAS MENULIS &amp; BAHASA
          </div>
          <div
            style={{
              display: "flex",
              marginTop: 26,
              fontSize: 62,
              fontWeight: 800,
              lineHeight: 1.12,
              maxWidth: 560,
              letterSpacing: -1,
            }}
          >
            Belajar menulis, selangkah demi selangkah.
          </div>
          <div
            style={{
              display: "flex",
              marginTop: 34,
              width: 96,
              height: 6,
              borderRadius: 999,
              backgroundColor: "#38bdf8",
            }}
          />
          <div
            style={{
              display: "flex",
              marginTop: 30,
              fontSize: 32,
              fontWeight: 600,
              color: "#c7ddf5",
            }}
          >
            Materi · Praktik · Tools Belajar
          </div>
          <div
            style={{
              display: "flex",
              marginTop: 18,
              fontSize: 28,
              fontWeight: 600,
              color: "#7cc4ff",
            }}
          >
            akspenrusa.my.id
          </div>
        </div>
      </div>
    ),
    size,
  );
}
