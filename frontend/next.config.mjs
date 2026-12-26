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
  // Pivot belajar AKSPEN (2026-12-25): katalog novel publik
  // dihapus; route novel/jelajahi/library mendarat di Materi.
  // Studio Nulis pribadi (/studio/writer, /studio/novels,
  // /studio/write) dibuka lagi sebagai ruang karya pribadi
  // member — tidak ikut redirect. Middleware menegakkan hal
  // yang sama; redirect ini jaring pengamannya.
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
      keMateri("/acara"),
      keMateri("/acara/:path*"),
      keMateri("/komunitas"),
      keMateri("/komunitas/:path*"),
      // Konsol admin lama dimatikan; bookmark operations ke
      // panel AKSPEN aktif (middleware menegakkan yang sama).
      { source: "/admin/operations", destination: "/admin", permanent: false },
      { source: "/admin/operations/:path*", destination: "/admin", permanent: false },
    ];
  },
};

export default nextConfig;
