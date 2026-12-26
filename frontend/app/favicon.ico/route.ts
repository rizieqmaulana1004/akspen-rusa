import { createElement } from "react";
import { ImageResponse } from "next/og";
import { LOGO_DATA_URI } from "@/lib/logoImage";

// /favicon.ico beneran (dulu 404, Google menampilkan ikon
// generik di hasil pencarian). Isinya PNG 48x48 emblem
// AKSPEN RUSA transparan dibungkus kontainer ICO standar
// (ICO modern boleh berisi PNG). Route handler, bukan file
// biner, karena push snapshot GitHub hanya UTF-8.
export async function GET() {
  const size = 48;
  const markHeight = Math.round(size * 0.94);
  const markWidth = Math.round(markHeight * (409 / 456));
  const png = new ImageResponse(
    createElement(
      "div",
      {
        style: {
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: "100%",
          height: "100%",
        },
      },
      createElement("img", {
        src: LOGO_DATA_URI,
        width: markWidth,
        height: markHeight,
        alt: "",
      }),
    ),
    { width: size, height: size },
  );
  const pngBytes = new Uint8Array(await png.arrayBuffer());

  // ICONDIR (6 byte) + satu ICONDIRENTRY (16 byte) + PNG.
  const ico = new Uint8Array(6 + 16 + pngBytes.length);
  const view = new DataView(ico.buffer);
  view.setUint16(0, 0, true); // reserved
  view.setUint16(2, 1, true); // type: icon
  view.setUint16(4, 1, true); // count
  ico[6] = size; // width (0 berarti 256)
  ico[7] = size; // height
  ico[8] = 0; // palette
  ico[9] = 0; // reserved
  view.setUint16(10, 1, true); // color planes
  view.setUint16(12, 32, true); // bits per pixel
  view.setUint32(14, pngBytes.length, true);
  view.setUint32(18, 6 + 16, true); // offset data PNG
  ico.set(pngBytes, 6 + 16);

  return new Response(ico, {
    headers: {
      "Content-Type": "image/x-icon",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
