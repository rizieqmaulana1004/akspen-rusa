// Robots AKSPEN RUSA: Beranda/Materi/Tools/panduan/legal publik
// boleh dirayapi Google. Akun/studio/admin/auth/misi/praktik,
// API, dan route warisan fitur terhapus (410) tidak.

import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

const PRIVATE_PATHS = [
  "/api/",
  "/admin",
  "/studio",
  "/pengaturan",
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/misi",
  "/praktik",
  "/users",
  "/offline",
  // Warisan fitur terhapus: 410 di middleware, jangan rayapi.
  "/jelajahi",
  "/library",
  "/novel",
  "/acara",
  "/komunitas",
  "/marketplace",
  "/coins",
  "/chat",
  "/contracts",
  "/lists",
  "/adaptasi",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/"],
        disallow: PRIVATE_PATHS,
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
