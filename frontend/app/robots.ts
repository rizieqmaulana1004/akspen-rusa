// Robots AKSPEN RUSA: Beranda/Materi/Tools/panduan/legal publik
// boleh dirayapi. Akun/studio/admin/auth/misi/praktik tidak —
// isinya data per pengguna.

import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

// Page URLs carry no language prefix (satu bahasa saja,
// 2026-12-25); legacy /id/... and /en/... only redirect here.
const PRIVATE_PATHS = [
  "/admin",
  "/studio",
  "/library",
  "/contracts",
  "/pengaturan",
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/marketplace",
  "/misi",
  "/praktik",
  "/chat",
  "/coins",
  "/users",
  "/offline",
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
  };
}
