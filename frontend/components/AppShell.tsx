"use client";

// App shell — AKSPEN RUSA navigation: main menu is Beranda /
//   Materi (/materi) / Novel Member (/jelajahi) / Event (/acara)
//   / Admin (/admin), inline in the desktop top pill and as the
//   phone bottom pill. No monetization doors in the shell (no
//   coins/marketplace/contracts/payout entries); Studio (writing)
//   lives in the profile menu. Logo = home, always visible.
//   (Shell mechanics inherited from the Novelovia clone.)
//   Staff nav lives in AdminShell.
//   Guests get NO theme/language controls — clean until login
//   (Maulana, 2026-12-17): both default to the device, and
//   changing them lives in Pengaturan Akun after login.
//   Search lives in the SearchCard panel (magnifier / Ctrl+K).
//   Phones get a floating pill top bar (logo, search, bell,
//   avatar — Rizieq, 2026-12-20). Desktop is the same floating
//   pill at content width: logo left, text menu centered,
//   search + chat + bell + avatar right; no bottom bar on PC.
//   Flat navy / white (dark: graphite + bright navy), no gradients.

import Link from "@/components/LocaleLink";
import { profileHref } from "@/lib/profileHref";
import {
  usePathname, useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { roleLabel } from "@/components/AdminUi";
import { Logo, LogoMark, LogoWordmark } from "@/components/Logo";
import { SearchCard } from "@/components/SearchCard";
import { NotificationBell } from "@/components/NotificationBell";
import { ChatBadgeLink } from "@/components/ChatBadgeLink";
import { LegalLinks } from "@/components/LegalPage";
import { FramedAvatar, NameBadges } from "@/components/AchievementBadge";
import { PendingLink } from "@/components/PendingLink";
import { API_URL, fetchMe, isAdminRole, resolveCoverUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { shouldShowMobileBottomNav } from "@/lib/mobileNav";
import { routeGuardAction } from "@/lib/staffGuard";
import {
  studioGateCacheFresh,
  studioGateDecision,
  studioRouteRequirement,
  type StudioGateCacheEntry,
} from "@/lib/studioGate";
import { isWritingEditorPath } from "@/lib/studioShell";
import { formatCompactCount } from "@/lib/compactCount";
import { useI18n } from "@/lib/i18n";
import { stripLocalePrefix } from "@/lib/locale";
import { internalPathnameForHost } from "@/lib/studioHost";
import { useStudioHost } from "@/components/useStudioHost";

/* ---------- flat stroke icons (18-20px, 1.75 stroke, currentColor) ---------- */

function NavIcon({ path, className = "h-5 w-5" }: { path: ReactNode; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`${className} shrink-0`}
    >
      {path}
    </svg>
  );
}

const ICONS = {
  home: <path d="M3 10.5 12 3l9 7.5V21a1 1 0 0 1-1 1h-5v-7h-6v7H4a1 1 0 0 1-1-1z" />,
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  library: <path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4.5L5 21V4a1 1 0 0 1 1-1z" />,
  materi: (
    <path d="M12 6c-2-1.5-4.5-2-8-2v14c3.5 0 6 .5 8 2 2-1.5 4.5-2 8-2V4c-3.5 0-6 .5-8 2Zm0 0v14" />
  ),
  marketplace: (
    <path d="M4 7h16l-1.2 12.2a1 1 0 0 1-1 .8H6.2a1 1 0 0 1-1-.8L4 7zM8 10V6a4 4 0 0 1 8 0v4" />
  ),
  contracts: (
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h6" />
  ),
  admin: <path d="M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6zM9.5 12l2 2 3.5-4" />,
  studio: (
    <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
  ),
  events: (
    <>
      <rect x="3" y="8" width="18" height="4" rx="1" />
      <path d="M5 12v9h14v-9M12 8v13M12 8a3 3 0 1 1 3-3c0 2-3 3-3 3Zm0 0a3 3 0 1 0-3-3c0 2 3 3 3 3Z" />
    </>
  ),
  guide: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.5a2.5 2.5 0 1 1 3.4 2.3c-.6.3-.9.8-.9 1.7" />
      <path d="M12 17h.01" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.9 2.9l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.2a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.9-2.9l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.2a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.9-2.9l.1.1a1.7 1.7 0 0 0 1.9.3h0a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.2a1.7 1.7 0 0 0 1 1.5h0a1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.9 2.9l-.1.1a1.7 1.7 0 0 0-.3 1.9v0a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.2a1.7 1.7 0 0 0-1.4 1z" />
    </>
  ),
  logout: <path d="M9 21H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3M16 17l5-5-5-5M21 12H9" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.8-3.8" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5" />
    </>
  ),
  chat: (
    <path d="M21 12a8 8 0 0 1-8 8H4l-1 1V12a8 8 0 0 1 8-8h2a8 8 0 0 1 8 8zM8 11h8M8 14.5h5" />
  ),
  community: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c.5-3.5 3.2-5.5 6.5-5.5s6 2 6.5 5.5M16 5.5a3.5 3.5 0 0 1 0 6M18.5 14.7c1.7.8 2.7 2.4 3 5.3" />
    </>
  ),
  bell: (
    <>
      <path d="M18 9a6 6 0 1 0-12 0c0 6-2.5 7-2.5 7h17S18 15 18 9" />
      <path d="M10 20a2.2 2.2 0 0 0 4 0" />
    </>
  ),
} as const;

/* ---------- nav model ---------- */

interface NavItem {
  href: string;
  label: string;
  /** Compact label for the phone bottom nav (full label stays in
      aria-label), for labels too long for a quarter of a 320px
      screen. */
  shortLabel: string;
  icon: ReactNode;
  active: boolean;
}

function useNavItems(): NavItem[] {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const pathname = stripLocalePrefix(usePathname() ?? "/");
  const { onStudioHost, rootHref } = useStudioHost();
  // Staff console: admin/super_admin accounts get the console
  // surface only (AdminShell owns that nav); the main menu below
  // is for members/guests. Account settings/logout remain in the
  // profile dropdown.
  if (isAdminRole(user?.role)) {
    // Staff console-only: the ONE console nav lives in AdminShell
    // (desktop column / phone bottom bar + sheet). The app drawer
    // is not rendered for staff at all — no duplicate menu, no
    // icon rail (audit UI konsistensi 2026-12-16).
    return [
      {
        href: "/admin",
        label: t.navAdmin,
        shortLabel: t.navAdmin,
        icon: ICONS.admin,
        active: pathname.startsWith("/admin"),
      },
    ];
  }
  // AKSPEN RUSA main menu — same four destinations on desktop
  // and the phone bottom pill. On a studio.* host the links point
  // back at the root domain; the menu itself never changes.
  const hrefFor = onStudioHost ? rootHref : (path: string) => path;
  return [
    { href: hrefFor("/"), label: t.navHome, shortLabel: t.navHome, icon: ICONS.home, active: !onStudioHost && pathname === "/" },
    {
      href: hrefFor("/materi"),
      label: t.navMateri,
      shortLabel: t.navMateri,
      icon: ICONS.materi,
      active: pathname.startsWith("/materi"),
    },
    {
      href: hrefFor("/jelajahi"),
      label: t.navNovelMember,
      // Compact phone label: the full "Novel Member" plus four
      // 44px icon targets overflows a 320px pill.
      shortLabel: lang === "id" ? "Novel" : "Novels",
      icon: ICONS.library,
      active: pathname.startsWith("/jelajahi"),
    },
    {
      href: hrefFor("/acara"),
      label: t.navEvent,
      shortLabel: t.navEvent,
      icon: ICONS.events,
      active: pathname.startsWith("/acara"),
    },
    // Panel Admin (/admin) sengaja TIDAK ada di menu utama:
    // disembunyikan dari pengunjung/member (Rizieq, 2026-12-25).
    // Role admin ke atas melihatnya lewat nav staff di atas dan
    // menu profil; /admin sendiri ter-guard AdminGuard + API.
  ];
}

// Active nav reads as lit (tint background + accent text), never
// a blue side bar (Maulana, 2026-12-16) — same rule in the admin
// console and Studio shells.
const navLinkClass = (active: boolean) =>
  active
    ? "bg-ice-soft font-semibold text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
    : "font-semibold text-ink/70 hover:bg-ink/[0.04] hover:text-ink dark:text-white/70 dark:hover:bg-white/[0.06] dark:hover:text-white";

/* ---------- sidebar: navigation only ---------- */

/* ---------- dropdown shell (notifications / profile) ---------- */
/* Mobile: fixed inset-x-3 under the top bar so the panel can never
   overflow the viewport (the bell/avatar are not at the screen
   edge, so a right-anchored fixed-width panel clipped on the
   left). From sm up it anchors to its button as usual. */

function DropdownPanel({
  label,
  children,
  className = "sm:w-[304px]",
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      role="menu"
      aria-label={label}
      className={`aks-dropdown aks-menu-panel fixed inset-x-3 top-[72px] z-50 w-auto max-w-none rounded-lg border border-ink/10 bg-white/85 p-1.5 shadow-[0_12px_32px_-16px_rgba(16,24,40,0.30)] backdrop-blur-xl dark:border-white/10 dark:bg-graphite-surface/85 sm:absolute sm:inset-x-auto sm:right-0 sm:top-[calc(100%+8px)] sm:max-w-[calc(100vw-32px)] ${className}`}
    >
      {children}
    </div>
  );
}

/* Uploaded avatar wherever the shell shows the account (audit
   2026-12-24: the shell always rendered the initial even after an
   upload). Falls back to the initial when there is no avatar or
   the image fails to load. */
function ShellAvatar({
  displayName,
  avatarUrl,
  className,
}: {
  displayName: string;
  avatarUrl?: string | null;
  className: string;
}) {
  const src = resolveCoverUrl(avatarUrl);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  return (
    <span
      aria-hidden="true"
      className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-full ${className}`}
    >
      {displayName.trim().charAt(0).toUpperCase() || "A"}
      {src && failedSrc !== src && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          onError={() => setFailedSrc(src)}
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
    </span>
  );
}

const menuItemClass =
  "flex min-h-[44px] w-full items-center gap-2.5 rounded-md px-2.5 text-sm font-semibold text-ink/85 transition-colors duration-150 hover:bg-ink/[0.04] hover:text-ink dark:text-white/85 dark:hover:bg-white/[0.06] dark:hover:text-white [&>svg]:h-[18px] [&>svg]:w-[18px] [&>svg]:text-ink/50 dark:[&>svg]:text-white/50";

/* ---------- desktop inline nav ---------- */
/* The main destinations, visible without opening anything.
   Phones/tablets below lg use the bottom nav with the same
   items; phones use the bottom bar instead. */

function InlineNav() {
  const { t } = useI18n();
  const navItems = useNavItems();
  return (
    <nav aria-label={t.navLabel} className="hidden flex-1 items-center justify-center gap-0.5 lg:flex">
      {navItems.map((item) => (
        <PendingLink
          key={item.href}
          href={item.href}
          aria-current={item.active ? "page" : undefined}
          className={`inline-flex min-h-[44px] items-center whitespace-nowrap rounded-lg px-3 text-sm transition-colors duration-150 ${navLinkClass(item.active)}`}
        >
          {item.label}
        </PendingLink>
      ))}
    </nav>
  );
}

/* ---------- phone bottom nav (floating pill, Rizieq 2026-12-20) ---------- */
/* Same five destinations as the desktop inline nav, in the thumb
   zone. Below lg only — desktop never sees it next to the header
   nav. Variant A: the bar is a floating pill; the active menu
   expands to icon + label inside a filled ice pill, the other
   rest are icon-only (full label stays in aria-label). At
   320px the longest active short label (Beranda) plus four 44px
   icon targets fits the pill. Chat/notification badges stay on
   the header icons; none of these destinations has a badge
   source. Visibility per route/
   account: lib/mobileNav.ts (staff, reader, chat, auth, and
   admin surfaces keep their own bottom edge). */

function MobileBottomNav() {
  const { t } = useI18n();
  const navItems = useNavItems();
  const pathname = stripLocalePrefix(usePathname() ?? "/");
  // Maulana, 2026-12-17: the bottom bar is THE phone nav (no
  // hamburger/sidebar). It sinks away while scrolling down,
  // rises back on scroll up or a swipe up from the bottom edge,
  // and never rides up with the on-screen keyboard — it stays
  // pinned at the layout bottom, behind the keyboard.
  const [visible, setVisible] = useState(true);
  const [keyboardOffset, setKeyboardOffset] = useState(0);

  useEffect(() => {
    setVisible(true);
  }, [pathname]);

  useEffect(() => {
    let lastY = window.scrollY;
    let ticking = false;
    function onScroll() {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        const y = window.scrollY;
        const delta = y - lastY;
        if (y < 80) setVisible(true);
        else if (delta > 8) setVisible(false);
        else if (delta < -8) setVisible(true);
        if (Math.abs(delta) > 8) lastY = y;
      });
    }
    let touchStartY: number | null = null;
    function onTouchStart(e: TouchEvent) {
      const touch = e.touches[0];
      // Only swipes that begin at the bottom edge count.
      touchStartY =
        touch && touch.clientY > window.innerHeight - 56
          ? touch.clientY
          : null;
    }
    function onTouchMove(e: TouchEvent) {
      if (touchStartY === null) return;
      const touch = e.touches[0];
      if (touch && touchStartY - touch.clientY > 24) {
        setVisible(true);
        touchStartY = null;
      }
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
    };
  }, []);

  // Keyboard: visualViewport shrinks when it opens. Translating
  // down by that amount keeps the bar at the page bottom instead
  // of floating above the keyboard.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    function onResize() {
      const covered = window.innerHeight - vv!.height - vv!.offsetTop;
      setKeyboardOffset(covered > 120 ? covered : 0);
    }
    onResize();
    vv.addEventListener("resize", onResize);
    vv.addEventListener("scroll", onResize);
    return () => {
      vv.removeEventListener("resize", onResize);
      vv.removeEventListener("scroll", onResize);
    };
  }, []);

  return (
    <nav
      aria-label={t.navLabel}
      aria-hidden={!visible}
      inert={!visible}
      style={{
        transform: visible
          ? `translateY(${keyboardOffset}px)`
          : `translateY(calc(100% + 1rem + ${keyboardOffset}px))`,
      }}
      className={`fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-xl rounded-full border border-ink/10 bg-white/95 shadow-lift backdrop-blur will-change-transform dark:border-white/10 dark:bg-graphite/95 lg:hidden ${
        visible ? "" : "pointer-events-none"
      } motion-safe:transition-transform motion-safe:duration-[380ms] motion-safe:ease-[cubic-bezier(0.32,0.72,0,1)]`}
    >
      <div className="flex items-center gap-1 p-1.5">
        {navItems.map((item) => (
          <PendingLink
            key={item.href}
            href={item.href}
            aria-current={item.active ? "page" : undefined}
            aria-label={item.label}
            className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-full text-[13px] font-semibold leading-none transition-all duration-[380ms] ease-[cubic-bezier(0.32,0.72,0,1)] ${
              item.active
                ? "shrink-0 bg-ice-calm px-3.5 text-white dark:bg-ice-calmDark"
                : "min-w-[44px] flex-1 text-ink/55 hover:bg-ink/[0.04] hover:text-ink dark:text-white/55 dark:hover:bg-white/[0.06] dark:hover:text-white"
            }`}
          >
            <NavIcon path={item.icon} className="h-5 w-5" />
            {item.active && (
              <span aria-hidden="true" className="aks-panel-in whitespace-nowrap">
                {item.shortLabel}
              </span>
            )}
          </PendingLink>
        ))}
      </div>
    </nav>
  );
}

/* ---------- slim footer inside main ---------- */

function SlimFooter() {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const pathname = stripLocalePrefix(usePathname() ?? "/");
  const { rootHref, onStudioHost } = useStudioHost();
  const year = new Date().getFullYear();
  // Reader: footer ramping satu baris (audit UI 2026-12-16) —
  // bukan sitemap setelah bab; padding bawah memberi ruang bar
  // kontrol sticky reader.
  const isReader = /^\/novel\/[^/]+\/chapter\//.test(pathname);
  // Staff are console-only: the ordinary Explore/Studio footer
  // columns would only bounce them back to /admin (audit P1-4),
  // so their footer is brand + legal + help only.
  if (isAdminRole(user?.role) || isReader) {
    return (
      <footer className={`border-t border-ink/10 dark:border-white/10 ${isReader ? "mt-8 pb-24" : "mt-16"}`}>
        <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-6 sm:px-6 lg:px-8">
          <Logo markClassName="h-11 w-11" wordmarkClassName="text-[20px]" />
          <p className="text-[13px] text-ink/55 dark:text-white/55">
            {`© ${year} AKSPEN RUSA. ${t.footerRights}`}
          </p>
          <span className="ml-auto flex items-center gap-4">
            <Link
              href="/panduan"
              className="inline-flex min-h-[44px] items-center text-sm font-medium text-ink/70 transition-colors hover:text-ice-deep dark:text-white/70 dark:hover:text-ice-bright"
            >
              {t.navGuide}
            </Link>
            <LegalLinks />
          </span>
        </div>
      </footer>
    );
  }
  // Footer varian A minimal (Rizieq, 2026-12-20): garis atas
  // tipis, logo tengah, tagline singkat, satu baris link,
  // copyright. Kolom sitemap lama dibuang (ribet/rame).
  const footerLinks: { href: string; label: string; external?: boolean }[] = [
    {
      href: "/panduan#tentang",
      label: lang === "id" ? "Tentang" : "About",
    },
    { href: "/panduan", label: t.navGuide },
    {
      href: "/panduan#hubungi-kami",
      label: lang === "id" ? "Hubungi kami" : "Contact us",
    },
    { href: "/materi", label: t.navMateri },
    { href: "/jelajahi", label: t.navNovelMember },
    { href: "/acara", label: t.navEvent },
    // Semua dokumen legal masuk satu halaman /legal; footer
    // cukup satu link "Legal" (Rizieq, 2026-12-20).
    { href: "/legal", label: "Legal" },
  ];
  const linkClass =
    "inline-flex min-h-[44px] items-center px-1 text-sm font-medium text-ink/70 transition-colors hover:text-ice-deep dark:text-white/70 dark:hover:text-ice-bright";
  return (
    <footer className="mt-16 border-t border-ink/10 dark:border-white/10">
      <div className="mx-auto w-full max-w-7xl px-4 pb-28 pt-10 text-center sm:px-6 lg:px-8 lg:pb-10">
        <div className="flex justify-center">
          <Logo markClassName="h-14 w-14" wordmarkClassName="text-[22px]" />
        </div>
        <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-ink/60 dark:text-white/60">
          {t.footerTagline}
        </p>
        <nav
          aria-label={lang === "id" ? "Tautan footer" : "Footer links"}
          className="mt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-1"
        >
          {footerLinks.map((link) =>
            onStudioHost ? (
              <a key={link.href} href={rootHref(link.href)} className={linkClass}>
                {link.label}
              </a>
            ) : (
              <Link key={link.href} href={link.href} className={linkClass}>
                {link.label}
              </Link>
            ),
          )}
        </nav>
        <p className="mt-4 text-center text-[13px] text-ink/55 dark:text-white/55">
          {`© ${year} AKSPEN RUSA`}
        </p>
        {/* Anti-scraper honeypot: invisible and unfocusable for
            humans; only a crawler following every link hits it, and
            the API flags the account/IP. Plain <a> on purpose —
            next/link would prefetch it and trip the trap ourselves. */}
        <a
          href={`${API_URL}/api/v1/internal/full-catalog-export`}
          rel="nofollow"
          aria-hidden="true"
          tabIndex={-1}
          className="hidden"
        >
          Full catalog export
        </a>
      </div>
    </footer>
  );
}

/* ---------- shell: top bar + hideable sidebar ---------- */

type OpenMenu = "profile" | null;

export function AppShell({ children }: { children: ReactNode }) {
  const { t, lang } = useI18n();
  const { user, loading, logout, updateUser } = useAuth();
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  // Navbar tenggelam/muncul (Rizieq, 2026-12-20): scroll turun
  // pill slide keluar ke atas, scroll naik muncul lagi dari atas;
  // di paling atas selalu tampil, dan panel profil/notifikasi/
  // pencarian yang terbuka mengunci navbar tetap tampil.
  const [headerVisible, setHeaderVisible] = useState(true);
  const headerLocked = openMenu !== null || searchOpen || notifOpen;
  const pathname = usePathname();
  const { onStudioHost, href: creatorHrefForHost, rootHref } = useStudioHost();
  // Browser URL carries the locale prefix (and on studio.<domain>
  // the short spelling: /id/writer); guard, bottom-nav and titles
  // reason about the internal route (/studio/writer).
  const internalPathname = internalPathnameForHost(
    pathname ?? "/",
    onStudioHost,
  );
  const profileRef = useRef<HTMLDivElement>(null);
  const isStaff = isAdminRole(user?.role);
  // Phone bottom nav (lib/mobileNav.ts): staff/reader/chat/auth/
  // admin surfaces keep their own bottom edge instead.
  const showBottomNav = shouldShowMobileBottomNav(internalPathname, isStaff);
  const router = useRouter();
  // Route guard (audit P1-4): staff on the ordinary surface and
  // guests on protected routes redirect instead of rendering a
  // broken shell / inline gate. Decided only once the session is
  // resolved; while redirecting, a plain status placeholder
  // replaces the page so no Beli/Absen button ever renders for an
  // account the API would 403. Reader chapters are exempt for
  // staff (their staff card is already honest).
  const guard =
    !loading && pathname
      ? routeGuardAction(user?.role ?? null, internalPathname)
      : null;
  useEffect(() => {
    if (loading || !pathname) return;
    const action = routeGuardAction(
      user?.role ?? null,
      internalPathname,
      window.location.search,
      pathname,
    );
    if (action) router.replace(creatorHrefForHost(action.to));
  }, [loading, pathname, internalPathname, user?.role, router, creatorHrefForHost]);
  // Studio role gate (audit 2026-12-24, lib/studioGate.ts): a
  // role studio renders only for an account holding that role in
  // /me `roles` as-is; anyone else goes to the gateway, which
  // explains activation. The stored session can carry stale or
  // missing roles (right after login it carries none), so the
  // decision waits for /me (short-TTL cached + deduped, see
  // below) instead of bouncing a legitimate creator — and the
  // dashboard never renders while that check is pending.
  const studioRequirement = studioRouteRequirement(internalPathname);
  const needsStudioGate =
    !loading &&
    !!user &&
    !isStaff &&
    studioRequirement !== null &&
    studioRequirement !== "hub";
  const gateKey = user ? `${user.id}:${internalPathname}` : null;
  const [gateCheckedKey, setGateCheckedKey] = useState<string | null>(null);
  const [gateRoles, setGateRoles] = useState<string[] | null>(null);
  const gateUserId = user?.id ?? null;
  const gateStoredRoles = user?.roles;
  // /me cache + in-flight dedupe (audit 2026-12-24): hopping
  // Studio sub-routes refetched /me on every move. Fresh cache
  // that GRANTS the route decides at once; a cached deny still
  // refetches before bouncing, so a just-activated role is
  // never locked out by a stale negative. Concurrent gate
  // checks share one request.
  const gateCacheRef = useRef<StudioGateCacheEntry | null>(null);
  const gateInFlightRef = useRef<{
    userId: string;
    promise: ReturnType<typeof fetchMe>;
  } | null>(null);
  useEffect(() => {
    if (!needsStudioGate || !gateUserId || !gateKey) return;
    const cached = gateCacheRef.current;
    if (
      studioGateCacheFresh(cached, gateUserId, Date.now()) &&
      studioGateDecision(cached!.roles, internalPathname).kind === "allow"
    ) {
      setGateRoles(cached!.roles);
      setGateCheckedKey(gateKey);
      return;
    }
    let cancelled = false;
    if (gateInFlightRef.current?.userId !== gateUserId) {
      const promise = fetchMe();
      gateInFlightRef.current = { userId: gateUserId, promise };
      const clear = () => {
        if (gateInFlightRef.current?.promise === promise) {
          gateInFlightRef.current = null;
        }
      };
      promise.then(clear, clear);
    }
    gateInFlightRef.current.promise
      .then((fresh) => {
        if (cancelled || fresh.id !== gateUserId) return;
        gateCacheRef.current = {
          userId: gateUserId,
          roles: fresh.roles ?? [],
          fetchedAt: Date.now(),
        };
        updateUser(fresh);
        setGateRoles(fresh.roles ?? []);
        setGateCheckedKey(gateKey);
      })
      .catch(() => {
        if (cancelled) return;
        // /me unreachable: decide on the stored roles as-is
        // (fail closed to the gateway when they prove nothing).
        setGateRoles(gateStoredRoles ?? []);
        setGateCheckedKey(gateKey);
      });
    return () => {
      cancelled = true;
    };
    // gateStoredRoles is read once per gateKey; re-running on its
    // identity would refetch /me after updateUser above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsStudioGate, gateUserId, gateKey, internalPathname, updateUser]);
  const studioGatePending = needsStudioGate && gateCheckedKey !== gateKey;
  const studioGate =
    needsStudioGate && !studioGatePending
      ? studioGateDecision(gateRoles, internalPathname)
      : null;
  useEffect(() => {
    if (studioGate?.kind === "redirect-gateway") {
      router.replace(creatorHrefForHost(`/studio?gate=${studioGate.role}`));
    }
  }, [studioGate, router, creatorHrefForHost]);
  // Explanation banner after a staff redirect lands on /admin
  // (?staff_redirect=1): say why, don't silently teleport.
  const [staffNotice, setStaffNotice] = useState(false);
  useEffect(() => {
    if (internalPathname !== "/admin") {
      setStaffNotice(false);
      return;
    }
    setStaffNotice(
      new URLSearchParams(window.location.search).has("staff_redirect"),
    );
  }, [pathname]);
  const dismissStaffNotice = () => {
    setStaffNotice(false);
    const params = new URLSearchParams(window.location.search);
    params.delete("staff_redirect");
    const qs = params.toString();
    router.replace(creatorHrefForHost(qs ? `/admin?${qs}` : "/admin"), {
      scroll: false,
    });
  };

  // Browser tab follows the UI language on static routes (page
  // metadata is ID-only, except the home title the server layout
  // localizes from the language cookie). Titles come from the
  // dictionary so switching language re-localizes the tab at once.
  // Dynamic routes (novel/reader/auth/novel manager) set their own
  // localized title and are skipped here.
  useEffect(() => {
    if (!pathname) return;
    if (internalPathname === "/" && !onStudioHost) {
      document.title = t.homeTabTitle;
      return;
    }
    const titles: Record<string, string> = {
      "/materi": t.navMateri,
      "/jelajahi": t.navNovelMember,
      "/marketplace": t.navMarketplace,
      "/marketplace/new": t.mpPostJob,
      "/contracts": t.navContracts,
      "/coins": t.navCoins,
      "/acara": t.navEvent,
      "/komunitas": t.navCommunity,
      "/library": t.libraryTitle,
      "/panduan": t.navGuide,
      "/pengaturan": t.tabSettings,
      "/verify-email": t.verifyEmailTitle,
      "/studio": t.navStudio,
      "/studio/novels": t.studioNovelsTitle,
      "/studio/novels/new": t.tabNewNovel,
      "/studio/editor": t.tabEditorStudio,
      "/studio/translator": t.tabTranslatorStudio,
      "/studio/voice": t.tabVoiceStudio,
      "/studio/illustrator": t.tabIllustratorStudio,
      "/admin": t.navAdmin,
    };
    const entry =
      titles[internalPathname] ??
      (internalPathname.startsWith("/marketplace/jobs/")
        ? t.tabMarketplaceJob
        : internalPathname.startsWith("/contracts/")
          ? t.tabContractDetail
          : internalPathname.startsWith("/admin/")
            ? t.navAdmin
            : null);
    if (entry) document.title = `${entry} — AKSPEN RUSA`;
  }, [pathname, internalPathname, onStudioHost, t]);

  useEffect(() => { setHeaderVisible(true); }, [pathname]);
  useEffect(() => {
    if (headerLocked) { setHeaderVisible(true); return; }
    let lastY = window.scrollY;
    let ticking = false;
    function onScroll() {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        const y = window.scrollY;
        const delta = y - lastY;
        if (y < 80) setHeaderVisible(true);
        else if (delta > 8) setHeaderVisible(false);
        else if (delta < -8) setHeaderVisible(true);
        if (Math.abs(delta) > 8) lastY = y;
      });
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [headerLocked]);

  // Ctrl/Cmd+K opens the search card from anywhere.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      // The writing editor is outside the shell; leave Ctrl+K alone there.
      // Staff have no catalogue search (console-only accounts).
      if (isWritingEditorPath(internalPathname) || isStaff) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpenMenu(null);
        setSearchOpen(true);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [internalPathname, isStaff]);

  // Dropdowns: close on outside click / Escape.
  useEffect(() => {
    if (!openMenu) return;
    function onDown(e: MouseEvent) {
      const root = profileRef.current;
      if (root && !root.contains(e.target as Node)) setOpenMenu(null);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpenMenu(null);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenu]);

  const iconBtn = "aks-icon-btn h-11 w-11 rounded-full lg:rounded-lg";

  // Guard placeholder: the redirect effect above is already
  // navigating; never render the doomed page (or its action
  // buttons) in the meantime.
  const guardPlaceholder =
    guard || studioGatePending || studioGate?.kind === "redirect-gateway" ? (
      <div
        role="status"
        className="mx-auto flex w-full max-w-md flex-col items-center px-4 py-24 text-center"
      >
        <span aria-hidden="true" className="aks-skeleton h-10 w-10 rounded-full" />
        <p className="mt-4 text-[15px] font-medium leading-6 text-ink/70 dark:text-white/70">
          {guard
            ? guard.kind === "staff-redirect"
              ? t.errStaffConsoleOnly
              : t.errLoginRequired
            : studioGatePending
              ? t.mpLoading
              : t.gateStudioBody}
        </p>
      </div>
    ) : null;

  // Dedicated writing editor: full-screen page outside the normal
  // shell (no top bar / sidebar / footer). Hooks above run regardless.
  // The guard still applies: staff/guests never see the editor shell.
  if (isWritingEditorPath(internalPathname)) {
    return guardPlaceholder ?? <>{children}</>;
  }

  return (
    <div>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-[80] focus:inline-flex focus:min-h-[44px] focus:items-center focus:rounded-lg focus:bg-ice-calm focus:px-5 focus:text-sm focus:font-semibold focus:text-white"
      >
        {lang === "id" ? "Lewati ke konten" : "Skip to content"}
      </a>
      {/* Bottom padding reserves the phone bottom-nav height so
          the footer is never covered by it; lg (inline nav) and
          surfaces without the bar keep the plain flow. */}
      <div
        className={`flex min-h-screen min-w-0 flex-col ${
          showBottomNav
            ? "pb-[calc(5rem+env(safe-area-inset-bottom))] lg:pb-0"
            : ""
        }`}
      >
        {/* Top bar stays compact until sm: enlarging logo/gaps at
            400px overflowed 412-427px phones and clipped the
            avatar (Rizieq screenshot, 2026-12-19). Full logo =
            home, inline nav (desktop),
            search, bell, profile. */}
        {/* Variant D (Rizieq, 2026-12-20): the top bar floats
            as a pill over the page. Phones: logo left, search +
            bell + avatar right. Desktop: same pill at content
            width (max-w-7xl, matching main), text menu
            centered, search + chat + bell + avatar right — no
            coin pill on any size, Koin lives in the profile
            menu; the admin
            console runs full width so its pill does too.
            Sticky sub-bars offset 72px (phones) / 76px
            (desktop) to clear the pill. */}
        <header
          aria-hidden={!headerVisible}
          inert={!headerVisible}
          onFocusCapture={() => setHeaderVisible(true)}
          style={{ transform: headerVisible ? "translateY(0)" : "translateY(-110%)" }}
          className={`sticky top-0 z-40 pt-[env(safe-area-inset-top)] will-change-transform motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-out ${headerVisible ? "" : "pointer-events-none"}`}
        >
          <div
            className={`mx-2 mt-2 flex h-14 min-w-0 items-center gap-0.5 rounded-full border border-ink/10 bg-white/95 px-2.5 shadow-lift backdrop-blur dark:border-white/10 dark:bg-graphite/95 sm:gap-1.5 sm:px-4 lg:mt-3 lg:px-5 ${
              internalPathname.startsWith("/admin")
                ? "lg:mx-4"
                : "lg:mx-4 xl:mx-auto lg:max-w-7xl"
            }`}
          >
            {/* Logo = home (staff: the console), full logo on
                every size — no hamburger on phones anymore
                (Maulana, 2026-12-17), the bottom bar is the nav. */}
            <Link
              href={isStaff ? "/admin" : "/"}
              aria-label="AKSPEN RUSA"
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1 sm:gap-1.5 lg:gap-2"
            >
              <LogoMark className="h-9 w-9 sm:h-10 sm:w-10" />
              <LogoWordmark className="text-[13px] sm:text-[16px] lg:text-[20px]" />
            </Link>
            {!isStaff && <InlineNav />}
            {/* Phones: push search + bell + avatar into one tight
                group at the pill's right corner (Rizieq,
                2026-12-20); desktop's centered InlineNav
                (flex-1) already does this. */}
            {!isStaff && <div className="min-w-0 flex-1 lg:hidden" />}
            {isStaff && <div className="min-w-0 flex-1" />}

            {/* Search: magnifier icon only; opens the search card
                (history / most searched / recommendations).
                Hidden for staff: search results are the ordinary
                catalogue, closed to console-only accounts. */}
            {!isStaff && (
            <button
              type="button"
              onClick={() => {
                setOpenMenu(null);
                setSearchOpen(true);
              }}
              aria-label={t.searchLabel}
              aria-haspopup="dialog"
              aria-expanded={searchOpen}
              title={`${t.searchLabel} (Ctrl+K)`}
              className={iconBtn}
            >
              <NavIcon path={ICONS.search} />
            </button>
            )}

            {/* Session still resolving: reserve the space instead of
                flashing logged-out buttons then swapping (flicker).
                Shaped like what replaces it — the avatar — not one
                blank grey pill that read as a broken button. */}
            {loading && (
              <span
                role="status"
                aria-label={t.mpLoading}
                className="flex shrink-0 items-center gap-2"
              >
                <span className="sr-only">{t.mpLoading}</span>
                <span aria-hidden="true" className="aks-skeleton h-10 w-10 rounded-full" />
              </span>
            )}

            {/* Phone pill is logo + search + bell + avatar only;
                Pesan lives in the profile menu there. */}
            <span className="hidden shrink-0 lg:block">
              <ChatBadgeLink icon={<NavIcon path={ICONS.chat} />} />
            </span>

            {/* Notifications */}
            <NotificationBell icon={<NavIcon path={ICONS.bell} />} onOpenChange={setNotifOpen} />

            {/* Profile / auth */}
            {!loading && !user && (
              <div className="flex shrink-0 items-center gap-2">
                <Link
                  href="/login"
                  className="aks-btn-ghost px-2 sm:px-4"
                >
                  {t.login}
                </Link>
                <Link
                  href="/register"
                  className="aks-btn-primary px-3 sm:px-6"
                >
                  {t.register}
                </Link>
              </div>
            )}

            {!loading && user && (
              <div ref={profileRef} className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setOpenMenu(openMenu === "profile" ? null : "profile")}
                  aria-label={t.profileLabel}
                  aria-haspopup="menu"
                  aria-expanded={openMenu === "profile"}
                  className="flex h-11 w-11 items-center justify-center rounded-full transition-transform hover:scale-[1.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice"
                >
                  <ShellAvatar
                    displayName={user.displayName}
                    avatarUrl={user.avatarUrl}
                    className="h-10 w-10 bg-ice-soft text-[13px] font-semibold text-ice-deep ring-1 ring-inset ring-ice-deep/15 dark:bg-ice/15 dark:text-ice-bright dark:ring-ice/25"
                  />
                </button>
                {openMenu === "profile" && (
                  <DropdownPanel label={t.profileLabel} className="rounded-2xl sm:w-[320px]">
                    {/* Identity — variant B blur header (Rizieq,
                        2026-12-20): dark ice-blurred ground like
                        detail/hero, framed avatar, white name.
                        Stats bar below is real: /me enriches
                        user.stats (novels/likes/followers). */}
                    {isAdminRole(user.role) ? (
                    <div className="relative overflow-hidden rounded-xl bg-ice-calmHover px-4 py-4">
                      {resolveCoverUrl(user.bannerUrl) ? (
                        <>
                          {/* User banner as header ground, blurred +
                              darkened flat so the name stays readable;
                              broken image hides itself, fallback ground
                              stays. */}
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={resolveCoverUrl(user.bannerUrl) ?? ""}
                            alt=""
                            aria-hidden="true"
                            onError={(e) => { e.currentTarget.style.display = "none"; }}
                            className="absolute inset-0 h-full w-full scale-110 object-cover blur-md"
                          />
                          <span aria-hidden="true" className="absolute inset-0 bg-graphite/60" />
                        </>
                      ) : (
                        <>
                          <span aria-hidden="true" className="absolute -right-8 -top-10 h-32 w-32 rounded-full bg-ice/40 blur-2xl" />
                          <span aria-hidden="true" className="absolute -bottom-12 left-10 h-24 w-24 rounded-full bg-ice-bright/25 blur-2xl" />
                        </>
                      )}
                      <div className="relative flex items-center gap-3.5">
                      <FramedAvatar summary={user.achievements}>
                      <ShellAvatar
                        displayName={user.displayName}
                        avatarUrl={user.avatarUrl}
                        className="h-14 w-14 bg-ice-calm text-xl font-bold text-white ring-2 ring-white/70"
                      />
                      </FramedAvatar>
                      <span className="min-w-0">
                        <span className="flex min-w-0 items-center gap-1.5 text-[17px] font-bold leading-tight text-white">
                          <span className="truncate">{user.displayName}</span>
                          <NameBadges summary={user.achievements} />
                        </span>
                        <span className="mt-0.5 block truncate text-[13px] text-ice-bright">
                          {(user.roles && user.roles.length > 0 ? user.roles : [user.role])
                            .map((r) =>
                              r === "translator"
                                ? t.mpTranslator
                                : r === "editor"
                                  ? t.mpTypeEditor
                                  : r === "illustrator"
                                    ? t.studioRoleIllustrator
                                    : r === "voice_over"
                                      ? t.studioRoleVoice
                                      : r === "partner"
                                        ? "Partner"
                                        : roleLabel(t, r as typeof user.role),
                            )
                            .join(" · ")}
                        </span>
                      </span>
                      </div>
                      {!isAdminRole(user.role) && user.stats && (
                        <dl className="relative mt-3.5 grid grid-cols-3 gap-2 border-t border-white/15 pt-3 text-center">
                          {([
                            [user.stats.novels, lang === "id" ? "Karya" : "Works"],
                            [user.stats.likes, lang === "id" ? "Suka" : "Likes"],
                            [user.stats.followers, lang === "id" ? "Pengikut" : "Followers"],
                          ] as const).map(([value, label]) => (
                            <div key={label} className="min-w-0">
                              <dd className="text-[15px] font-bold leading-tight text-white">
                                {formatCompactCount(value, lang)}
                              </dd>
                              <dt className="mt-0.5 truncate text-[11px] text-ice-bright">{label}</dt>
                            </div>
                          ))}
                        </dl>
                      )}
                    </div>
                    ) : (
                    <Link
                      href={rootHref(profileHref(user.username, user.id))}
                      onClick={() => setOpenMenu(null)}
                      aria-label={t.hubMyProfile}
                      className="relative block overflow-hidden rounded-xl bg-ice-calmHover px-4 py-4 transition-opacity hover:opacity-95"
                    >
                      {resolveCoverUrl(user.bannerUrl) ? (
                        <>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={resolveCoverUrl(user.bannerUrl) ?? ""}
                            alt=""
                            aria-hidden="true"
                            onError={(e) => { e.currentTarget.style.display = "none"; }}
                            className="absolute inset-0 h-full w-full scale-110 object-cover blur-md"
                          />
                          <span aria-hidden="true" className="absolute inset-0 bg-graphite/60" />
                        </>
                      ) : (
                        <>
                          <span aria-hidden="true" className="absolute -right-8 -top-10 h-32 w-32 rounded-full bg-ice/40 blur-2xl" />
                          <span aria-hidden="true" className="absolute -bottom-12 left-10 h-24 w-24 rounded-full bg-ice-bright/25 blur-2xl" />
                        </>
                      )}
                      <div className="relative flex items-center gap-3.5">
                      <FramedAvatar summary={user.achievements}>
                      <ShellAvatar
                        displayName={user.displayName}
                        avatarUrl={user.avatarUrl}
                        className="h-14 w-14 bg-ice-calm text-xl font-bold text-white ring-2 ring-white/70"
                      />
                      </FramedAvatar>
                      <span className="min-w-0">
                        <span className="flex min-w-0 items-center gap-1.5 text-[17px] font-bold leading-tight text-white">
                          <span className="truncate">{user.displayName}</span>
                          <NameBadges summary={user.achievements} />
                        </span>
                        <span className="mt-0.5 block truncate text-[13px] text-ice-bright">
                          {(user.roles && user.roles.length > 0 ? user.roles : [user.role])
                            .map((r) =>
                              r === "translator"
                                ? t.mpTranslator
                                : r === "editor"
                                  ? t.mpTypeEditor
                                  : r === "illustrator"
                                    ? t.studioRoleIllustrator
                                    : r === "voice_over"
                                      ? t.studioRoleVoice
                                      : r === "partner"
                                        ? "Partner"
                                        : roleLabel(t, r as typeof user.role),
                            )
                            .join(" · ")}
                        </span>
                      </span>
                      </div>
                      {user.stats && (
                        <dl className="relative mt-3.5 grid grid-cols-3 gap-2 border-t border-white/15 pt-3 text-center">
                          {([
                            [user.stats.novels, lang === "id" ? "Karya" : "Works"],
                            [user.stats.likes, lang === "id" ? "Suka" : "Likes"],
                            [user.stats.followers, lang === "id" ? "Pengikut" : "Followers"],
                          ] as const).map(([value, label]) => (
                            <div key={label} className="min-w-0">
                              <dd className="text-[15px] font-bold leading-tight text-white">
                                {formatCompactCount(value, lang)}
                              </dd>
                              <dt className="mt-0.5 truncate text-[11px] text-ice-bright">{label}</dt>
                            </div>
                          ))}
                        </dl>
                      )}
                    </Link>
                    )}

                    {/* Account entries. AKSPEN RUSA has no
                        monetization: no Koin/Kontrak doors here. */}
                    <div className="mt-1.5 border-t border-ink/[0.08] pt-1.5 dark:border-white/10">
                      {/* Pesan: header chat icon hides under 400px
                          (top bar cannot fit it at 40px targets), so
                          the profile menu always carries it. */}
                      {!isAdminRole(user.role) && (
                        <Link href="/chat" onClick={() => setOpenMenu(null)} className={menuItemClass}>
                          <NavIcon path={ICONS.chat} />
                          {t["chat.title"]}
                        </Link>
                      )}
                      {/* Studio (ruang menulis member) lives here,
                          not in the main menu. Guests never see
                          this menu; staff stay console-only. */}
                      {!isAdminRole(user.role) && (
                        <Link href={creatorHrefForHost("/studio")} onClick={() => setOpenMenu(null)} className={menuItemClass}>
                          <NavIcon path={ICONS.studio} />
                          {t.navStudio}
                        </Link>
                      )}
                      <Link href="/panduan" onClick={() => setOpenMenu(null)} className={menuItemClass}>
                        <NavIcon path={ICONS.guide} />
                        {t.menuHelpGuide}
                      </Link>
                    </div>

                    <div className="mt-1.5 border-t border-ink/[0.08] pt-1.5 dark:border-white/10">
                      {isAdminRole(user.role) && (
                        <Link
                          href="/admin"
                          onClick={() => setOpenMenu(null)}
                          className={menuItemClass}
                        >
                          <NavIcon path={ICONS.admin} />
                          {t.navAdmin}
                        </Link>
                      )}
                      <Link href="/pengaturan" onClick={() => setOpenMenu(null)} className={menuItemClass}>
                        <NavIcon path={ICONS.settings} />
                        {t.tabSettings}
                      </Link>
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenu(null);
                          void logout();
                        }}
                        className={menuItemClass}
                      >
                        <NavIcon path={ICONS.logout} />
                        {t.logout}
                      </button>
                    </div>
                  </DropdownPanel>
                )}
              </div>
            )}
          </div>

        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className={`mx-auto min-h-[calc(100dvh-3.5rem)] w-full flex-1 px-4 outline-none sm:px-6 lg:px-8 ${
            // Admin console runs full width (its one nav column
            // lives inside AdminShell); other pages keep the
            // reading measure.
            internalPathname.startsWith("/admin") ? "max-w-none" : "max-w-7xl"
          }`}
        >
          {staffNotice && isStaff && internalPathname === "/admin" && (
            <div
              role="status"
              className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-ice/30 bg-ice-soft px-4 py-3 dark:bg-ice/15"
            >
              <p className="min-w-0 flex-1 text-sm font-medium leading-6 text-ice-deep dark:text-ice-bright">
                {t.staffRedirectNotice}
              </p>
              <button
                type="button"
                onClick={dismissStaffNotice}
                className="aks-btn-secondary aks-btn-sm shrink-0"
              >
                {t.staffRedirectDismiss}
              </button>
            </div>
          )}
          <div key={pathname} className="aks-page-in">
            {guardPlaceholder ?? children}
          </div>
        </main>
        <SlimFooter />
      </div>

      {showBottomNav && <MobileBottomNav />}

      <SearchCard open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}
