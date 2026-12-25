// Seed cover art, served as real images.
//
// lib/covers.ts (7 base64 JPEGs, ~890 kB) is imported ONLY here, on
// the server. Client bundles reference covers by URL
// (lib/seedCovers.ts), so no route — least of all the write editor —
// ships catalog art inside its First Load JS. The catalog still
// shows the original art; the browser loads each cover as a
// cacheable image in parallel with the page.
//
// Prerendered at build time (generateStaticParams + dynamicParams
// off): these are immutable seed assets, not per-request data.

import { SEED_COVER_DATA } from "@/lib/covers";

export const dynamicParams = false;

export function generateStaticParams(): { slug: string }[] {
  return Object.keys(SEED_COVER_DATA).map((slug) => ({ slug }));
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  const { slug } = await params;
  const dataUri = SEED_COVER_DATA[slug];
  if (!dataUri) return new Response("Not found", { status: 404 });
  const match = /^data:([^;,]+);base64,(.*)$/s.exec(dataUri);
  if (!match) return new Response("Not found", { status: 404 });
  const body = Buffer.from(match[2], "base64");
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": match[1],
      "Content-Length": String(body.length),
      // Immutable seed art: cache hard, in browser and CDN alike.
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
