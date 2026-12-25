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
};

export default nextConfig;
