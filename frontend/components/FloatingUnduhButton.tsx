"use client";

// Tombol melayang pojok kanan bawah (Rizieq, 2026-12-27):
// karakter anime AKSPEN (cewek ponytail pita biru dari poster
// Unduh APK) melayang/melambai, klik mengarah ke /unduh.
// - HP: duduk DI ATAS bottom nav pill (bottom nav tinggi
//   ~64px + margin 12px + safe-area), jadi tidak menutup
//   Beranda/Materi/Tools/Nulis. Desktop: pojok kanan bawah.
// - Bisa ditutup (X kecil), sembunyi 3 hari di perangkat itu.
// - Sembunyi di /unduh sendiri, panel admin, auth, dan chat
//   Tanya AI full layar; juga sembunyi kalau sudah jalan
//   sebagai aplikasi terinstal (PWA standalone).
// - Terang/gelap ikut tema web; animasi mati di
//   prefers-reduced-motion.

import Link from "@/components/LocaleLink";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { stripLocalePrefix } from "@/lib/locale";

const DISMISS_KEY = "akspen-unduh-float-dismissed-at";
const DISMISS_MS = 3 * 24 * 60 * 60 * 1000;

const HIDDEN_PREFIXES = ["/unduh", "/admin", "/login", "/register", "/forgot-password", "/reset-password", "/verify-email", "/tools/tanya-ai", "/chat", "/tentang"];

export function FloatingUnduhButton() {
  const pathname = stripLocalePrefix(usePathname() ?? "/");
  const [ready, setReady] = useState(false);
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    try {
      const standalone =
        window.matchMedia("(display-mode: standalone)").matches ||
        window.matchMedia("(display-mode: fullscreen)").matches ||
        (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
      // Di dalam APK Capacitor: bridge native ada di window.
      const capacitor = (
        window as Window & {
          Capacitor?: { isNativePlatform?: () => boolean };
        }
      ).Capacitor;
      const inApk =
        capacitor?.isNativePlatform?.() === true ||
        document.referrer.startsWith("android-app://");
      if (standalone || inApk) return;
      const at = Number(localStorage.getItem(DISMISS_KEY) || 0);
      setDismissed(Boolean(at) && Date.now() - at < DISMISS_MS);
    } catch {
      setDismissed(false);
    }
    setReady(true);
  }, []);

  if (!ready || dismissed) return null;
  if (HIDDEN_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return null;

  const close = () => {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      /* abaikan */
    }
    setDismissed(true);
  };

  return (
    <div className="aks-unduh-float fixed right-3 z-40 bottom-[calc(5.9rem+env(safe-area-inset-bottom))] lg:right-6 lg:bottom-6">
      <style>{`
        @keyframes aks-unduh-bob {
          0%, 100% { transform: translateY(0) rotate(-2deg); }
          50% { transform: translateY(-7px) rotate(2.5deg); }
        }
        @keyframes aks-unduh-ring {
          0% { transform: scale(1); opacity: .35; }
          100% { transform: scale(1.3); opacity: 0; }
        }
        @keyframes aks-unduh-label {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-4px); }
        }
        @keyframes aks-unduh-in {
          from { transform: translateY(18px) scale(.85); opacity: 0; }
          to { transform: translateY(0) scale(1); opacity: 1; }
        }
        .aks-unduh-float { animation: aks-unduh-in .5s cubic-bezier(.32,.72,0,1) both; }
        .aks-unduh-char { animation: aks-unduh-bob 2.6s ease-in-out infinite; transform-origin: 50% 85%; }
        .aks-unduh-ring { animation: aks-unduh-ring 2.6s ease-out infinite; }
        .aks-unduh-label { animation: aks-unduh-label 2.6s ease-in-out infinite; }
        /* X kecil permintaan Rizieq: lewati lantai sentuh global 44px */
        .aks-unduh-close { min-width: 0 !important; min-height: 0 !important; }
        .aks-unduh-float:hover .aks-unduh-char,
        .aks-unduh-float:focus-within .aks-unduh-char { animation-duration: 1.1s; }
        @media (prefers-reduced-motion: reduce) {
          .aks-unduh-float, .aks-unduh-char, .aks-unduh-ring, .aks-unduh-label { animation: none !important; }
        }
      `}</style>
      <Link
        href="/unduh"
        aria-label="Unduh aplikasi AKSPEN RUSA"
        className="group flex items-end gap-2 outline-none"
      >
        <span className="aks-unduh-label mb-3 inline-flex items-center gap-1.5 rounded-full border border-ink/10 bg-white/70 px-2.5 py-1.5 text-xs font-bold text-ink shadow-lift backdrop-blur-xl aks-glass-chrome dark:border-white/10 dark:bg-graphite/70 dark:text-white sm:px-3 sm:text-[13px]">
          Unduh APK
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 text-ice-deep dark:text-ice-bright" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 3v12m0 0 4.5-4.5M12 15 7.5 10.5M4 20h16" />
          </svg>
        </span>
        <span className="relative block h-16 w-16 shrink-0 lg:h-[72px] lg:w-[72px]">
          <span aria-hidden="true" className="aks-unduh-ring absolute inset-0 rounded-full bg-ice-bright/50" />
          <span className="aks-unduh-char relative block h-full w-full overflow-hidden rounded-full border-[3px] border-white shadow-lift ring-1 ring-ink/10 transition-transform duration-200 group-hover:scale-105 dark:border-graphite dark:ring-white/20">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/karakter-unduh.webp"
              alt=""
              width={144}
              height={144}
              loading="eager"
              className="h-full w-full object-cover"
            />
          </span>
          <span
            aria-hidden="true"
            className="absolute -bottom-0.5 -right-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-ice-calm text-white shadow-lift ring-2 ring-white dark:bg-ice-calmDark dark:ring-graphite"
          >
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3v12m0 0 4.5-4.5M12 15 7.5 10.5M4 20h16" />
            </svg>
          </span>
        </span>
      </Link>
      <button
        type="button"
        onClick={close}
        aria-label="Tutup tombol unduh aplikasi"
        className="aks-unduh-close absolute -right-1 -top-1 z-10 flex h-5 w-5 items-center justify-center rounded-full border border-ink/10 bg-white/85 text-ink/60 shadow backdrop-blur-xl transition-colors hover:text-ink dark:border-white/15 dark:bg-graphite/85 dark:text-white/60 dark:hover:text-white"
      >
        <svg viewBox="0 0 24 24" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true">
          <path d="M5 5l14 14M19 5L5 19" />
        </svg>
      </button>
    </div>
  );
}
