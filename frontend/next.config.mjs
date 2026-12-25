/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Local studio subdomain (studio.localhost:3000) is a dev origin
  // of its own; without this Next canonicalizes it to localhost
  // and the middleware short-URL rewrites break locally.
  allowedDevOrigins: ["studio.localhost", "*.localhost", "dunianaskah.my.id", "studio.dunianaskah.my.id", "*.dunianaskah.my.id"],
  // Build di PC Maulana (HDD) lambat (2026-12-17): lewati type-check
  // dan lint saat build — keduanya sudah diverifikasi Anya sebelum
  // push (tsc --strict + test), jadi build lokal cukup compile saja.
  typescript: { ignoreBuildErrors: true },
  eslint: { ignoreDuringBuilds: true },
  experimental: {
    webpackMemoryOptimizations: true,
  },
  // Pivot belajar AKSPEN (2026-12-25): novel dihapus total dari
  // UI publik. Route novel/jelajahi/library/studio writer lama
  // (termasuk tautan yang sudah tersebar) mendarat di Materi,
  // bukan 404. Middleware menegakkan hal yang sama untuk
  // prefix bahasa lama + host studio; redirect ini jaring
  // pengamannya. Studio Materi (/studio/materi) TIDAK ikut:
  // itu ruang admin menulis materi, bukan studio writer.
  async redirects() {
    const keMateri = (source) => ({
      source,
      destination: "/materi",
      permanent: false,
    });
    return [
      keMateri("/jelajahi"),
      keMateri("/jelajahi/:path*"),
      keMateri("/library"),
      keMateri("/library/:path*"),
      keMateri("/novel"),
      keMateri("/novel/:path*"),
      keMateri("/studio"),
      keMateri("/studio/writer"),
      keMateri("/studio/writer/:path*"),
      keMateri("/studio/novels"),
      keMateri("/studio/novels/:path*"),
      keMateri("/studio/write/:path*"),
      keMateri("/panduan/studio"),
    ];
  },
};

export default nextConfig;
