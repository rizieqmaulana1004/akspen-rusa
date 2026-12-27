import type { Metadata, Viewport } from "next";
import { Newsreader, Plus_Jakarta_Sans } from "next/font/google";
import type { ReactNode } from "react";
import { AppShell } from "@/components/AppShell";
import { ConfirmProvider } from "@/components/ConfirmDialog";
import { DropdownDismiss } from "@/components/DropdownDismiss";
import { ChunkRecovery } from "@/components/ChunkRecovery";
import { PwaRegister } from "@/components/PwaRegister";
import { PwaSplash } from "@/components/PwaSplash";
import { MustChangePasswordGate } from "@/components/MustChangePasswordGate";
import { LazyPengumumanPopup } from "@/components/LazyPengumumanPopup";
import { FloatingUnduhButton } from "@/components/FloatingUnduhButton";
import { ScraperDeterrent } from "@/components/ScraperDeterrent";
import { SCRAPER_NOTICE_HTML } from "@/lib/scraperDeterrent";
import { AuthProvider } from "@/lib/auth";
import { dictionaries } from "@/lib/dictionaries";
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
  // Tanpa preload: Newsreader (normal+italic, dua berkas)
  // tidak boleh merebut bandwidth/prioritas dari Plus Jakarta
  // Sans di semua halaman; browser tetap mengambilnya begitu
  // teks font-reader dirender, display swap + fallback
  // ter-adjust next/font menjaga CLS tetap kecil.
  preload: false,
});

// Satu bahasa saja: Indonesia (Rizieq, 2026-12-25). No
// canonical here: it would point every page at home; pages with
// a canonical (novel, legal) declare their own bare one. No
// hreflang alternates: there is no other language version.
// SINKRON, jangan async: fungsi ini tidak meng-await apa pun,
// dan versi async membuat Next men-stream metadata (title,
// description, link manifest, ikon) ke <body> alih-alih <head>.
// Chrome mengabaikan <link rel="manifest"> di body, jadi PWA
// tidak terdeteksi installable ("aplikasi tidak dapat
// diinstal" di Chrome Android, 2026-12-27; terbukti via CDP
// Page.getInstallabilityErrors = no-manifest).
export function generateMetadata(): Metadata {
  const t = dictionaries.id;
  return {
    // Resolves relative canonical/OG URLs against the real origin
    // (NEXT_PUBLIC_SITE_URL in production).
    metadataBase: new URL(SITE_URL),
    title: t.homeTabTitle,
    description: t.homeTabDescription,
    applicationName: "AKSPEN RUSA",
    authors: [{ name: "AKSPEN RUSA", url: SITE_URL }],
    keywords: [
      "AKSPEN RUSA",
      "Komunitas Aksara Pena Seluruh Indonesia",
      "komunitas menulis",
      "belajar menulis",
      "kepenulisan",
      "sastra",
      "bahasa Indonesia",
      "tools belajar",
      "KBBI",
    ],
    // manifest: TIDAK di sini — link-nya ditulis eksplisit di
    // <head> manual di bawah supaya selalu di head walau
    // metadata halaman anak di-stream async (manifest di body
    // diabaikan Chrome, PWA jadi tidak installable).
    appleWebApp: { capable: true, title: "AKSPEN RUSA", statusBarStyle: "default" },
    // Ikon eksplisit semua ukuran: Google Search mengambil
    // favicon PNG kelipatan 48px (dulu cuma icon.svg +
    // favicon.ico 404, hasil pencarian ikon generik).
    icons: {
      icon: [
        { url: "/favicon.ico", sizes: "48x48", type: "image/x-icon" },
        { url: "/pwa-icon/48", sizes: "48x48", type: "image/png" },
        { url: "/pwa-icon/96", sizes: "96x96", type: "image/png" },
        { url: "/pwa-icon/192", sizes: "192x192", type: "image/png" },
        { url: "/pwa-icon/512", sizes: "512x512", type: "image/png" },
        { url: "/icon.svg", type: "image/svg+xml" },
      ],
      shortcut: [{ url: "/favicon.ico", type: "image/x-icon" }],
      apple: [{ url: "/apple-icon", sizes: "180x180", type: "image/png" }],
    },
    openGraph: {
      title: t.homeTabTitle,
      description: t.homeTabDescription,
      siteName: "AKSPEN RUSA",
      type: "website",
      locale: "id_ID",
      url: SITE_URL,
      images: [
        {
          url: "/opengraph-image",
          width: 1200,
          height: 630,
          alt: "AKSPEN RUSA, Komunitas Aksara Pena Seluruh Indonesia",
          type: "image/png",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: t.homeTabTitle,
      description: t.homeTabDescription,
      images: ["/opengraph-image"],
    },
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
const themeInitScript = `(function(){try{var ck=function(n){var m=document.cookie.match(new RegExp("(?:^|; )"+n+"=([^;]*)"));return m?decodeURIComponent(m[1]):null;};var dom=function(){var h=location.hostname.toLowerCase();if(h==="localhost"||h.slice(-10)===".localhost")return"; domain=localhost";if(/^[0-9.]+$/.test(h)||h.indexOf(":")>=0)return"";var p=h.replace(/^(studio|www)\\./,"");return p.indexOf(".")>=0?"; domain=."+p:"";};var wr=function(n,v){document.cookie=n+"="+v+"; path=/; max-age=31536000; SameSite=Lax"+(location.protocol==="https:"?"; Secure":"")+dom();};var t=ck("novelovia-theme")||localStorage.getItem("novelovia-theme")||localStorage.getItem("aksara-theme");if(t==="dark"||t==="light"){wr("novelovia-theme",t);}var mq=window.matchMedia("(prefers-color-scheme: dark)");if(t==="dark"||(!t&&mq.matches)){document.documentElement.classList.add("dark");}if(mq.addEventListener){mq.addEventListener("change",function(e){if(!ck("novelovia-theme")&&!localStorage.getItem("novelovia-theme")&&!localStorage.getItem("aksara-theme")){document.documentElement.classList.toggle("dark",e.matches);}});}}catch(e){}})();`;

// Early hydration guard (React #418, 2026-12-26): a tab left open
// across a deploy, or an extension/auto-translate rewriting text
// before React hydrates, makes the server HTML mismatch the JS.
// ChunkRecovery's effect registers too late to see that error, so
// this inline listener is installed in <head> before any chunk
// runs: one guarded reload (same sessionStorage guard as
// lib/chunkRecovery) fetches a consistent HTML + chunk pair.
const hydrationGuardScript = `(function(){try{window.addEventListener("error",function(e){var m=String((e&&e.message)||"");if(!/Minified React error #(418|423|425)\\b|Hydration failed|server rendered HTML didn't match|Text content does not match/i.test(m))return;try{var k="novelovia_chunk_reload_at";var last=Number(sessionStorage.getItem(k)||0);if(last&&Date.now()-last<30000)return;sessionStorage.setItem(k,String(Date.now()));}catch(_){}location.reload();},true);}catch(_){}})();`;

// Splash sekali per sesi: tandai sebelum paint pertama kalau
// sesi ini sudah pernah splash, supaya overlay-nya tidak
// berkedip di muat ulang berikutnya (lihat PwaSplash).
const splashGuardScript = `(function(){try{if(sessionStorage.getItem("akspen-splash-shown")==="1"){document.documentElement.classList.add("akspen-splash-done");}}catch(e){}})();`;

// JSON-LD dasar buat Google: organisasi + situs, URL apex
// kanonis (SITE_URL), tanpa data pribadi/member apa pun.
const siteJsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: "AKSPEN RUSA",
      alternateName: [
        "Komunitas Aksara Pena Seluruh Indonesia",
        "AKSPENRUSA",
      ],
      description:
        "Komunitas belajar menulis dan bahasa: materi kepenulisan dan sastra, tools belajar, praktik, badge, dan Studio Sastra.",
      url: SITE_URL,
      logo: {
        "@type": "ImageObject",
        url: `${SITE_URL}/pwa-icon/512`,
        width: 512,
        height: 512,
      },
      image: `${SITE_URL}/opengraph-image`,
      // Akun resmi terverifikasi dari hasil pencarian
      // 2026-12-27: @akspen.rusa (titik, bukan underscore).
      sameAs: ["https://www.instagram.com/akspen.rusa/"],
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      name: "AKSPEN RUSA",
      alternateName: [
        "Komunitas Aksara Pena Seluruh Indonesia",
        "akspenrusa.my.id",
      ],
      description:
        "Belajar menulis dan bahasa lewat materi, 48 tools belajar, praktik, badge, dan Studio Sastra.",
      url: SITE_URL,
      inLanguage: "id-ID",
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
  ],
};

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <html
      lang="id"
      // Indonesian-only site: browser auto-translate rewriting text
      // nodes before hydration is a classic React #418 trigger.
      translate="no"
      suppressHydrationWarning
      className={`${body.variable} ${reader.variable}`}
    >
      <head>
        <link rel="manifest" href="/manifest.webmanifest" />
        <meta name="google" content="notranslate" />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(siteJsonLd).replace(/</g, "\\u003c"),
          }}
        />
        <script dangerouslySetInnerHTML={{ __html: splashGuardScript }} />
        <script dangerouslySetInnerHTML={{ __html: hydrationGuardScript }} />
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
        <I18nProvider>
          <AuthProvider>
            <LibraryProvider>
                <ConfirmProvider>
                  <DropdownDismiss />
                  <PwaSplash />
                  <PwaRegister />
                  <ChunkRecovery />
                  <MustChangePasswordGate>
                    <LazyPengumumanPopup />
                    <AppShell>{children}</AppShell>
                    <FloatingUnduhButton />
                  </MustChangePasswordGate>
                </ConfirmProvider>
            </LibraryProvider>
          </AuthProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
