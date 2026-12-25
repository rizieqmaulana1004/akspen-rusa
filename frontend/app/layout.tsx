import type { Metadata, Viewport } from "next";
import { Newsreader, Plus_Jakarta_Sans } from "next/font/google";
import type { ReactNode } from "react";
import { AppShell } from "@/components/AppShell";
import { ConfirmProvider } from "@/components/ConfirmDialog";
import { DropdownDismiss } from "@/components/DropdownDismiss";
import { ChunkRecovery } from "@/components/ChunkRecovery";
import { PwaRegister } from "@/components/PwaRegister";
import { ScraperDeterrent } from "@/components/ScraperDeterrent";
import { SCRAPER_NOTICE_HTML } from "@/lib/scraperDeterrent";
import { AuthProvider } from "@/lib/auth";
import { dictionaries, type UiLanguage } from "@/lib/dictionaries";
import { serverLanguage } from "@/lib/pageTitle";
import { I18nProvider } from "@/lib/i18n";
import { LibraryProvider } from "@/lib/library";
import { SITE_URL } from "@/lib/site";
import "./globals.css";

// AKSPEN RUSA type system (inherited): Plus Jakarta Sans for UI and
// headings — modern, clean, restrained — and Newsreader, a contemporary
// serif, for the reading column. next/font self-hosts them at build time;
// CSS stacks in tailwind.config remain as graceful fallbacks.
// Both families load as variable fonts (no fixed weight list) so the
// type scale can use in-between weights: body copy sits at 450–460
// instead of a thin 400 on small screens, while titles take a true
// 700 and buttons/nav stay at a calm 600 (Maulana, 2026-12-15).
const body = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-body",
  display: "swap",
});

const reader = Newsreader({
  subsets: ["latin"],
  style: ["normal", "italic"],
  variable: "--font-reader",
  display: "swap",
});

// UI language: the URL locale prefix, else cookie/device
// (lib/pageTitle serverLanguage) — first paint already matches,
// no flip after mount. No canonical here: it would point every
// page at home; pages with a canonical (novel, legal) declare
// their own prefixed one + hreflang alternates.
export async function generateMetadata(): Promise<Metadata> {
  const lang = await serverLanguage();
  const t = dictionaries[lang];
  return {
    // Resolves relative canonical/OG URLs against the real origin
    // (NEXT_PUBLIC_SITE_URL in production).
    metadataBase: new URL(SITE_URL),
    title: t.homeTabTitle,
    description: t.homeTabDescription,
    manifest: "/manifest.webmanifest",
    appleWebApp: { capable: true, title: "AKSPEN RUSA", statusBarStyle: "default" },
    // Icons come from file conventions: app/icon.svg (favicon),
    // app/apple-icon.tsx (Apple touch), app/opengraph-image.tsx (OG).
    openGraph: {
      title: t.homeTabTitle,
      description: t.homeTabDescription,
      siteName: "AKSPEN RUSA",
      type: "website",
      locale: lang === "id" ? "id_ID" : "en_US",
      alternateLocale: lang === "id" ? ["en_US"] : ["id_ID"],
    },
    twitter: { card: "summary_large_image" },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Required for env(safe-area-inset-*) to report real values on
  // notched iPhones: without viewport-fit=cover the insets are 0
  // and every fixed bottom bar (mobile nav, reader controls,
  // sheets) sits under the home indicator. Bars pair this with
  // safe-area padding; the header takes the top inset.
  viewportFit: "cover",
  // Android Chrome: shrink the layout viewport when the keyboard
  // opens so fixed bottom bars (editor toolbar) ride above it
  // instead of hiding underneath. iOS ignores this; the editor's
  // visualViewport lift covers it there.
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#111113" },
  ],
};

// Runs before first paint: apply the saved theme, else the device/OS
// preference (and keep following it live until a manual choice is saved)
// so there is no flash of the wrong mode. Keep in sync with ThemeToggle.
// Cookie-first (domain-wide, shared root <-> studio), localStorage
// fallback migrated into the cookie so the other subdomain picks
// the manual choice up on first paint — no wrong-theme flash.
const themeInitScript = `(function(){try{var ck=function(n){var m=document.cookie.match(new RegExp("(?:^|; )"+n+"=([^;]*)"));return m?decodeURIComponent(m[1]):null;};var dom=function(){var h=location.hostname.toLowerCase();if(h==="localhost"||h.slice(-10)===".localhost")return"; domain=localhost";if(/^[0-9.]+$/.test(h)||h.indexOf(":")>=0)return"";var p=h.replace(/^(studio|www)\\./,"");return p.indexOf(".")>=0?"; domain=."+p:"";};var wr=function(n,v){document.cookie=n+"="+v+"; path=/; max-age=31536000; SameSite=Lax"+(location.protocol==="https:"?"; Secure":"")+dom();};var t=ck("novelovia-theme")||localStorage.getItem("novelovia-theme")||localStorage.getItem("aksara-theme");if(t==="dark"||t==="light"){wr("novelovia-theme",t);}var mq=window.matchMedia("(prefers-color-scheme: dark)");if(t==="dark"||(!t&&mq.matches)){document.documentElement.classList.add("dark");}if(mq.addEventListener){mq.addEventListener("change",function(e){if(!ck("novelovia-theme")&&!localStorage.getItem("novelovia-theme")&&!localStorage.getItem("aksara-theme")){document.documentElement.classList.toggle("dark",e.matches);}});}var pm=location.pathname.match(/^\/(id|en)(\/|$)/);var l=pm?pm[1]:(ck("novelovia_ui_language")||localStorage.getItem("novelovia_ui_language")||localStorage.getItem("aksara_ui_language"));if(l==="en"||l==="id"){document.documentElement.lang=l;wr("novelovia_ui_language",l);}}catch(e){}})();`;

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  const lang = await serverLanguage();
  return (
    <html
      lang={lang}
      suppressHydrationWarning
      className={`${body.variable} ${reader.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        {/* Scroll-reveal starts hidden; keep content visible without JS. */}
        <noscript>
          <style>{`.aks-reveal,.aks-reveal .aks-stagger>*{opacity:1!important;transform:none!important}`}</style>
        </noscript>
      </head>
      <body>
        {/* Scraper notice: raw HTML comment at the top of the
            document (visible in view-source / Elements). */}
        <div
          hidden
          aria-hidden="true"
          dangerouslySetInnerHTML={{ __html: SCRAPER_NOTICE_HTML }}
        />
        <ScraperDeterrent />
        <I18nProvider initialLang={lang}>
          <AuthProvider>
            <LibraryProvider>
                <ConfirmProvider>
                  <DropdownDismiss />
                  <PwaRegister />
                  <ChunkRecovery />
                  <AppShell>{children}</AppShell>
                </ConfirmProvider>
            </LibraryProvider>
          </AuthProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
