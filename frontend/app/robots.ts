// Robots rules: public catalogue, novel pages, free chapters, and
// legal docs are crawlable. Account/studio/admin surfaces and auth
// pages are not — they hold per-user data and locked content, and
// crawling them wastes budget at best. Chapter URLs stay allowed:
// free chapters are a discovery surface, and locked ones render
// metadata + paywall only (content never reaches anonymous HTML).

import type { MetadataRoute } from "next";
import { LOCALES } from "@/lib/locale";
import { SITE_URL } from "@/lib/site";

// Page URLs are locale-prefixed (/{locale}/...), so every rule
// is emitted per locale plus the legacy unprefixed spelling
// (which only redirects). Sitemap/robots themselves stay
// unprefixed.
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
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: LOCALES.map((locale) => `/${locale}/`),
        disallow: [
          ...PRIVATE_PATHS,
          ...LOCALES.flatMap((locale) =>
            PRIVATE_PATHS.map((path) => `/${locale}${path}`),
          ),
        ],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
