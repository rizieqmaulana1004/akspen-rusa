/** @type {import('next').NextConfig} */
const isProd = process.env.NODE_ENV === "production";

// Header keamanan HTML (audit 2026-12-27). CSP sengaja hanya
// direktif yang tidak mematahkan inline script tema/hydration
// guard + chunk Next: frame-ancestors/base-uri/object-src/
// form-action. Script/style-src ketat butuh nonce menyeluruh —
// jangan setengah-setengah sampai mematahkan halaman.
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Content-Security-Policy",
    value:
      "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
  },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
  {
    key: "Permissions-Policy",
    value:
      "accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()",
  },
  ...(isProd
    ? [{ key: "Strict-Transport-Security", value: "max-age=31536000" }]
    : []),
];

// Backend Go lokal: tujuan rewrite /uploads + sumber optimizer
// gambar. Produksi satu VPS (Caddy meneruskan /uploads ke Go
// sebelum Next), jadi rewrite ini terutama dipakai optimizer
// Next yang mengambil gambar dari server ini sendiri, plus dev
// tanpa Caddy. INTERNAL_API_URL menimpa bila backend pisah host.
const internalApiUrl = (
  process.env.INTERNAL_API_URL || "http://127.0.0.1:8080"
).replace(/\/+$/, "");

const nextConfig = {
  reactStrictMode: true,
  // Jangan iklankan framework di tiap respons HTML.
  poweredByHeader: false,
  // gzip HTML/JS/CSS dari Next sendiri (Caddy juga encode;
  // eksplisit supaya jalur tanpa Caddy tetap terkompresi).
  compress: true,
  // Optimizer gambar: cover unggahan asli 1536px/3MB tidak
  // boleh turun utuh ke kartu 170-340px (audit 2026-12-27,
  // Beranda 7,8MB gambar). Komponen bersama meminta varian
  // WebP seukuran tampilannya lewat lib/optimizedImage.
  // WebP saja (bukan AVIF): encode AVIF di VPS 1GB mahal CPU
  // untuk hasil pertama; WebP cukup dan cache-nya setahun
  // karena nama unggahan acak/immutable. Lebar dibatasi daftar
  // ini supaya varian yang dibuat+disimpan terbatas.
  images: {
    formats: ["image/webp"],
    deviceSizes: [360, 480, 640, 768, 960, 1280],
    imageSizes: [64, 96, 128, 192, 256, 384],
    minimumCacheTTL: 31536000,
    remotePatterns: [
      { protocol: "https", hostname: "akspenrusa.my.id", pathname: "/uploads/**" },
      // Gambar R2 (upload baru + migrasi): host media publik,
      // path /<subdir>/<32hex>.webp + varian -<lebar>.webp.
      { protocol: "https", hostname: "media.akspenrusa.my.id", pathname: "/**" },
      { protocol: "http", hostname: "localhost", port: "8080", pathname: "/uploads/**" },
      { protocol: "http", hostname: "127.0.0.1", port: "8080", pathname: "/uploads/**" },
    ],
  },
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
  // Route warisan fitur terhapus (jelajahi/library/novel/
  // acara/komunitas/marketplace/coins/chat/contracts/lists/
  // adaptasi/studio role lama) dijawab 410 Gone oleh
  // middleware.ts — redirect di sini akan menimpanya jadi
  // soft-redirect, jadi jangan ditambah lagi di sini.
  async rewrites() {
    return [
      // Unggahan dilayani backend Go. Di produksi Caddy
      // mengambil /uploads duluan; rewrite ini melayani
      // optimizer gambar Next (ambil dari origin sendiri)
      // dan dev lokal tanpa Caddy.
      {
        source: "/uploads/:path*",
        destination: `${internalApiUrl}/uploads/:path*`,
      },
    ];
  },
  async redirects() {
    return [
      // Konsol admin lama dimatikan; bookmark operations ke
      // panel AKSPEN aktif (middleware menegakkan yang sama).
      { source: "/admin/operations", destination: "/admin", permanent: false },
      { source: "/admin/operations/:path*", destination: "/admin", permanent: false },
    ];
  },
  async headers() {
    return [
      {
        // Semua halaman HTML + route metadata.
        source: "/:path*",
        headers: securityHeaders,
      },
      {
        // Aset build ber-hash: immutable setahun (Next juga
        // memasang ini; ditegaskan supaya proxy/CDN tidak
        // menurunkannya).
        source: "/_next/static/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      {
        // Ikon/manifest/sitemap/robots: cache pendek wajar,
        // tetap segar setelah deploy.
        source: "/:file(icon.svg|manifest.webmanifest|sitemap.xml|robots.txt)",
        headers: [
          { key: "Cache-Control", value: "public, max-age=3600" },
        ],
      },
      {
        // Logo/watermark route + gambar publik statis: isinya
        // tidak berubah tanpa deploy, cache keras setahun.
        // (Route handler juga memasang header ini; ditegaskan
        // di sini supaya proxy tidak menurunkannya.)
        source:
          "/:file(logo-akspen|watermark-logo|logo-akspen-rusa.png|pengumuman-selamat-datang.webp)",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      {
        // APK Android dari public/unduh/akspen-rusa.apk.
        // Content-Type ditegaskan (mime bawaan Next sudah
        // benar untuk .apk) supaya unduhan dikenali Android,
        // bukan octet-stream generik. URL tetap antarversi,
        // jadi jangan cache keras: selalu revalidasi (ETag
        // statis Next membuat cek ulang murah, 304 bila sama)
        // supaya versi baru tidak tertahan cache lama.
        source: "/unduh/akspen-rusa.apk",
        headers: [
          {
            key: "Content-Type",
            value: "application/vnd.android.package-archive",
          },
          {
            key: "Content-Disposition",
            value: 'attachment; filename="akspen-rusa.apk"',
          },
          {
            key: "Cache-Control",
            value: "public, max-age=0, must-revalidate",
          },
        ],
      },
      {
        // Service worker harus selalu dicek ulang supaya
        // deploy baru tidak tertahan SW lama.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
        ],
      },
    ];
  },
};

export default nextConfig;
