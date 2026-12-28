"use client";

// App shell — AKSPEN RUSA navigation (pivot belajar
//   2026-12-25): main menu is Beranda / Materi (/materi) /
//   Novel Member (/novel, publish gratis sesama member
//   2026-12-28) / Tools Belajar (/tools) / Studio Sastra
//   (/studio/writer), inline in the desktop top
//   pill and as the phone bottom pill. Logo =
//   home, always visible.
//   (Shell mechanics inherited from the Novelovia clone.)
//   Staff (admin/super_admin) use the same shell as members;
//   the Admin door lives only in the profile menu (Rizieq,
//   2026-12-26); AdminShell owns /admin itself.
//   Tamu dapat toggle tema ringkas di navbar (audit area B
//   2026-12-27); bahasa tetap Indonesia saja.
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
import { ThemeToggle } from "@/components/ThemeToggle";
import { NotificationBell } from "@/components/NotificationBell";
import { AnchoredPanel } from "@/components/AnchoredPanel";
import { focusMenuItem, handleMenuKeyDown } from "@/components/menuKeyboard";
import { LegalLinks } from "@/components/LegalPage";
import { FramedAvatar, NameBadges } from "@/components/AchievementBadge";
import { PendingLink } from "@/components/PendingLink";
import { fetchMe, isAdminRole, resolveCoverUrl } from "@/lib/api";
import {
  akspenImageUrl,
  fetchAkspenMaterialBookmarksPage,
  fetchMateriAccess,
} from "@/lib/akspen";
import { fetchAkspenNovelBookmarksPage } from "@/lib/akspenNovel";
import {
  fetchMyFollowing,
  type FollowedAuthor,
} from "@/lib/akspenFollow";
import {
  materialBookmarkItem,
  mergeAkspenBookmarks,
  novelBookmarkItem,
  type AkspenBookmarkItem,
} from "@/lib/akspenBookmarks";
import { variantImageSrc, variantSrcSet } from "@/lib/optimizedImage";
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
  tools: (
    <path d="M14.7 6.3a4.5 4.5 0 0 0-6 6L3 18l3 3 5.7-5.7a4.5 4.5 0 0 0 6-6L14 13l-3-3 3.7-3.7Z" />
  ),
  materi: (
    <path d="M12 6c-2-1.5-4.5-2-8-2v14c3.5 0 6 .5 8 2 2-1.5 4.5-2 8-2V4c-3.5 0-6 .5-8 2Zm0 0v14" />
  ),
  novel: (
    <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V4a1 1 0 0 0-1-1H6.5A2.5 2.5 0 0 0 4 5.5v14ZM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" />
  ),
  admin: <path d="M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6zM9.5 12l2 2 3.5-4" />,
  studio: (
    <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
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
  bookmark: <path d="M6 3h12v18l-6-4.5L6 21z" />,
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
  misi: (
    <>
      <circle cx="12" cy="9" r="6" />
      <path d="m8.5 14-2 7 5.5-3 5.5 3-2-7" />
    </>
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
  about: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5" />
      <path d="M12 8h.01" />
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
  const { t } = useI18n();
  const { user } = useAuth();
  const pathname = stripLocalePrefix(usePathname() ?? "/");
  const { onStudioHost, rootHref } = useStudioHost();
  // AKSPEN RUSA main menu — same destinations on desktop and
  // the phone bottom pill, for guests, members, and staff alike.
  // On a studio.* host the links point back at the root domain;
  // the menu itself never changes.
  const hrefFor = onStudioHost ? rootHref : (path: string) => path;
  const items: NavItem[] = [
    { href: hrefFor("/"), label: t.navHome, shortLabel: t.navHome, icon: ICONS.home, active: !onStudioHost && pathname === "/" },
    {
      href: hrefFor("/materi"),
      label: t.navMateri,
      shortLabel: t.navMateri,
      icon: ICONS.materi,
      // /studio/materi (isi materi oleh admin) ikut menyalakan
      // Materi: pill global tampil di sana, jadi harus ada tab
      // aktifnya, bukan pill tanpa penunjuk.
      active:
        pathname.startsWith("/materi") ||
        pathname === "/studio/materi" ||
        pathname.startsWith("/studio/materi/"),
    },
    {
      href: hrefFor("/novel"),
      label: t.navNovelMember,
      shortLabel: "Novel",
      icon: ICONS.novel,
      active: pathname === "/novel" || pathname.startsWith("/novel/"),
    },
    {
      href: hrefFor("/tools"),
      label: t.navToolsBelajar,
      // Compact phone label: "Tools Belajar" penuh plus empat
      // target ikon 44px meluber dari pill 320px.
      shortLabel: "Tools",
      icon: ICONS.tools,
      active: pathname.startsWith("/tools"),
    },
    {
      href: hrefFor("/studio/writer"),
      label: t.navStudioNulis,
      shortLabel: "Nulis",
      icon: ICONS.studio,
      active:
        pathname === "/studio" ||
        pathname.startsWith("/studio/writer") ||
        pathname.startsWith("/studio/novels") ||
        pathname.startsWith("/studio/write"),
    },
  ];
  // Misi (/misi) tidak ada di nav utama/bottom nav (Rizieq,
  // 2026-12-26): pintu Misi hanya di menu profil, bottom nav
  // jadi 5 button (Beranda, Materi, Novel, Tools, Nulis).
  // Panel Admin (/admin) tidak ada di nav utama/bottom nav
  // (Rizieq, 2026-12-26): pintu Admin hanya di menu profil,
  // untuk role admin ke atas; /admin sendiri ter-guard
  // AdminGuard + API.
  return items;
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
/* Panel menu di-portal keluar pill header lewat AnchoredPanel
   (components/AnchoredPanel.tsx): di dalam pill, blur panel
   kalah backdrop-root header dan teks halaman tembus tajam
   (audit 2026-12-27). HP panel inset-x-3 di bawah header,
   sm ke atas rata kanan ke tombol pemicu. */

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
  // Avatar tampil kecil: varian WebP backend 160w (utama
  // 512w di srcset), gagal -> berkas asli, gagal -> inisial.
  const [failedVariant, setFailedVariant] = useState<string | null>(null);
  const variantSrc =
    src && failedVariant !== src ? variantImageSrc(src, 160) : null;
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
          src={variantSrc ?? src}
          srcSet={variantSrc ? variantSrcSet(src, [160], 512) : undefined}
          sizes="64px"
          alt=""
          loading="eager"
          decoding="async"
          onError={() => {
            if (variantSrc) setFailedVariant(src);
            else setFailedSrc(src);
          }}
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
    </span>
  );
}

const menuItemClass =
  "flex min-h-[44px] w-full items-center gap-2.5 rounded-md px-2.5 text-sm font-semibold text-ink/85 transition-colors duration-150 hover:bg-ink/[0.04] hover:text-ink dark:text-white/85 dark:hover:bg-white/[0.06] dark:hover:text-white [&>svg]:h-[18px] [&>svg]:w-[18px] [&>svg]:text-ink/65 dark:[&>svg]:text-white/65";

/* ---------- bookmark di card profil ---------- */
/* Rizieq, 2026-12-28: "bookmark taro di profil card loh bukan
   di halaman profil. dan bikin bukan cuma novel aja yang bisa
   di simpen, tapi materi juga". Satu daftar gabungan novel +
   materi urut terbaru disimpan, baris label-only + ikon jenis,
   scroll-in-box terbatas supaya card tidak memanjang. Komponen
   hanya ter-mount saat card dibuka, jadi fetch hanya saat itu
   (bukan beban tiap halaman) dan selalu segar tiap dibuka. */

function ProfileBookmarks({ onNavigate }: { onNavigate: () => void }) {
  const [items, setItems] = useState<AkspenBookmarkItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [failed, setFailed] = useState(false);
  const [partial, setPartial] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setItems(null);
    setFailed(false);
    setPartial(false);
    Promise.allSettled([
      fetchAkspenNovelBookmarksPage({ limit: 60, offset: 0 }),
      fetchAkspenMaterialBookmarksPage({ limit: 60, offset: 0 }),
    ]).then(([novels, materials]) => {
      if (cancelled) return;
      if (novels.status === "rejected" && materials.status === "rejected") {
        setFailed(true);
        return;
      }
      setPartial(
        novels.status === "rejected" || materials.status === "rejected",
      );
      const merged = mergeAkspenBookmarks([
        ...(novels.status === "fulfilled"
          ? novels.value.novels.map(novelBookmarkItem)
          : []),
        ...(materials.status === "fulfilled"
          ? materials.value.materials.map((m) =>
              materialBookmarkItem(m, akspenImageUrl),
            )
          : []),
      ]);
      setItems(merged);
      setTotal(
        (novels.status === "fulfilled" ? novels.value.total : 0) +
          (materials.status === "fulfilled" ? materials.value.total : 0),
      );
    });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  return (
    <div
      role="group"
      aria-label="Bookmark"
      className="mt-1.5 border-t border-ink/[0.08] pt-1.5 dark:border-white/10"
    >
      <div className="flex min-h-[32px] items-center gap-2 px-2.5">
        <NavIcon path={ICONS.bookmark} className="h-[18px] w-[18px] text-ink/65 dark:text-white/65" />
        <span className="text-sm font-bold text-ink dark:text-white">
          Bookmark
        </span>
        {items !== null && total > 0 && (
          <span className="rounded-full bg-ice-soft px-2 py-0.5 text-[11px] font-bold tabular-nums text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
            {total}
          </span>
        )}
      </div>
      {failed ? (
        <div className="px-2.5 pb-2">
          <p role="alert" className="text-[13px] leading-5 text-ink/70 dark:text-white/70">
            Bookmark belum bisa dimuat.
          </p>
          <button
            type="button"
            data-menu-item
            role="menuitem"
            onClick={() => setReloadKey((k) => k + 1)}
            className="mt-1 inline-flex min-h-[44px] items-center text-sm font-bold text-ice-deep dark:text-ice-bright"
          >
            Coba Lagi
          </button>
        </div>
      ) : items === null ? (
        <div aria-busy="true" className="space-y-1 px-2.5 pb-2">
          <span className="sr-only" role="status">
            Memuat bookmark…
          </span>
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} aria-hidden="true" className="flex items-center gap-2.5 py-1.5">
              <span className="aks-skeleton h-9 w-9 shrink-0 rounded-lg" />
              <span className="min-w-0 flex-1">
                <span className="aks-skeleton block h-3.5 w-4/5" />
                <span className="aks-skeleton mt-1.5 block h-3 w-2/5" />
              </span>
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <p className="px-2.5 pb-2.5 text-[13px] leading-5 text-ink/65 dark:text-white/65">
          Belum ada bookmark. Simpan novel atau materi buat dibaca
          lagi di sini.
        </p>
      ) : (
        <>
          <div className="max-h-[216px] overflow-y-auto overscroll-contain">
            {items.map((item) => (
              <Link
                key={`${item.kind}:${item.slug}`}
                data-menu-item
                role="menuitem"
                href={item.href}
                onClick={onNavigate}
                aria-label={`${item.kind === "novel" ? "Novel" : "Materi"}: ${item.title}`}
                className="flex min-h-[52px] w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 transition-colors duration-150 hover:bg-ink/[0.04] dark:hover:bg-white/[0.06]"
              >
                <span
                  aria-hidden="true"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
                >
                  <NavIcon
                    path={item.kind === "novel" ? ICONS.novel : ICONS.materi}
                    className="h-[18px] w-[18px]"
                  />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold leading-snug text-ink/90 dark:text-white/90">
                    {item.title}
                  </span>
                  <span className="block truncate text-[12px] leading-snug text-ink/70 dark:text-white/70">
                    {item.kind === "novel" ? "Novel" : "Materi"}
                    {item.subtitle ? ` · ${item.subtitle}` : ""}
                  </span>
                </span>
              </Link>
            ))}
          </div>
          {partial ? (
            <div className="flex items-center gap-2 px-2.5 pb-1">
              <p role="alert" className="min-w-0 flex-1 text-[12px] leading-4 text-ink/65 dark:text-white/65">
                Sebagian bookmark belum bisa dimuat.
              </p>
              <button
                type="button"
                data-menu-item
                role="menuitem"
                onClick={() => setReloadKey((k) => k + 1)}
                className="inline-flex min-h-[44px] shrink-0 items-center text-[13px] font-bold text-ice-deep dark:text-ice-bright"
              >
                Coba Lagi
              </button>
            </div>
          ) : total > items.length ? (
            <p className="px-2.5 pb-2 pt-1 text-[12px] leading-4 text-ink/70 dark:text-white/70">
              Menampilkan {items.length} terbaru dari {total} bookmark.
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}

/* ---------- penulis diikuti di card profil ---------- */
/* Rizieq, 2026-12-29: daftar penulis yang diikuti tinggal di
   card dropdown profil, pola sama dengan Bookmark di atasnya
   (label-only, scroll-in-box, hanya ter-mount saat card
   dibuka jadi fetch hanya saat itu). Baris membuka profil
   penulisnya. */

function ProfileFollowing({ onNavigate }: { onNavigate: () => void }) {
  const [authors, setAuthors] = useState<FollowedAuthor[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setAuthors(null);
    setFailed(false);
    fetchMyFollowing()
      .then((rows) => {
        if (!cancelled) setAuthors(rows);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  return (
    <div
      role="group"
      aria-label="Penulis Diikuti"
      className="mt-1.5 border-t border-ink/[0.08] pt-1.5 dark:border-white/10"
    >
      <div className="flex min-h-[32px] items-center gap-2 px-2.5">
        <NavIcon path={ICONS.community} className="h-[18px] w-[18px] text-ink/65 dark:text-white/65" />
        <span className="text-sm font-bold text-ink dark:text-white">
          Penulis Diikuti
        </span>
        {authors !== null && authors.length > 0 && (
          <span className="rounded-full bg-ice-soft px-2 py-0.5 text-[11px] font-bold tabular-nums text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
            {authors.length}
          </span>
        )}
      </div>
      {failed ? (
        <div className="px-2.5 pb-2">
          <p role="alert" className="text-[13px] leading-5 text-ink/70 dark:text-white/70">
            Penulis diikuti belum bisa dimuat.
          </p>
          <button
            type="button"
            data-menu-item
            role="menuitem"
            onClick={() => setReloadKey((k) => k + 1)}
            className="mt-1 inline-flex min-h-[44px] items-center text-sm font-bold text-ice-deep dark:text-ice-bright"
          >
            Coba Lagi
          </button>
        </div>
      ) : authors === null ? (
        <div aria-busy="true" className="space-y-1 px-2.5 pb-2">
          <span className="sr-only" role="status">
            Memuat penulis diikuti…
          </span>
          {Array.from({ length: 2 }, (_, i) => (
            <div key={i} aria-hidden="true" className="flex items-center gap-2.5 py-1.5">
              <span className="aks-skeleton h-9 w-9 shrink-0 rounded-full" />
              <span className="min-w-0 flex-1">
                <span className="aks-skeleton block h-3.5 w-3/5" />
                <span className="aks-skeleton mt-1.5 block h-3 w-2/5" />
              </span>
            </div>
          ))}
        </div>
      ) : authors.length === 0 ? (
        <p className="px-2.5 pb-2.5 text-[13px] leading-5 text-ink/65 dark:text-white/65">
          Belum mengikuti penulis. Ketuk ikon orang+ di samping
          nama penulis buat dapat kabar bab barunya.
        </p>
      ) : (
        <div className="max-h-[216px] overflow-y-auto overscroll-contain">
          {authors.map((author) => (
            <Link
              key={author.id}
              data-menu-item
              role="menuitem"
              href={profileHref(author.username, author.id)}
              onClick={onNavigate}
              aria-label={`Profil penulis ${author.penName || author.displayName}`}
              className="flex min-h-[52px] w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 transition-colors duration-150 hover:bg-ink/[0.04] dark:hover:bg-white/[0.06]"
            >
              <ShellAvatar
                displayName={author.penName || author.displayName}
                avatarUrl={author.avatarUrl}
                className="h-9 w-9 bg-ice-soft text-[13px] font-bold text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold leading-snug text-ink/90 dark:text-white/90">
                  {author.penName || author.displayName}
                </span>
                <span className="block truncate text-[12px] leading-snug text-ink/70 dark:text-white/70">
                  {[
                    author.username ? `@${author.username}` : "",
                    author.novelsCount !== null
                      ? `${author.novelsCount} novel`
                      : "",
                    author.latestChapterPublishedAt
                      ? `bab terbaru ${new Date(author.latestChapterPublishedAt).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })}`
                      : author.latestNovelTitle
                        ? author.latestChapterNumber
                          ? `${author.latestNovelTitle} · Bab ${author.latestChapterNumber}`
                          : author.latestNovelTitle
                        : "",
                  ]
                    .filter(Boolean)
                    .join(" · ") || "Penulis"}
                </span>
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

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
/* Same destinations as the desktop inline nav, in the thumb
   zone. Below lg only — desktop never sees it next to the header
   nav. Floating pill, SEMUA tab ikon + label bertumpuk
   (audit 2026-12-27: label cuma di tab aktif bikin pengguna
   baru menebak ikon Tools/Nulis). Lima tab flex-1 sama lebar,
   target >=52px tinggi; label pendek (Tools/Nulis) muat
   sampai 320px. Tab aktif pill ice terisi, sisanya teks
   ink/70 supaya terbaca di atas kaca 70%.
   Chat/notification badges stay on
   the header icons; none of these destinations has a badge
   source. Visibility per route/
   account: lib/mobileNav.ts (reader, chat, auth, and admin
   surfaces keep their own bottom edge). Admin is not here:
   its door is the profile menu only (Rizieq, 2026-12-26). */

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
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [keyboardOffset, setKeyboardOffset] = useState(0);
  useEffect(() => {
    const onDrawer = (e: Event) => setDrawerOpen(Boolean((e as CustomEvent).detail?.open));
    window.addEventListener("akspen:drawer", onDrawer);
    return () => window.removeEventListener("akspen:drawer", onDrawer);
  }, []);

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
      aria-label={t.navLabel === "Navigasi utama" ? "Navigasi bawah" : "Bottom navigation"}
      inert={!visible || drawerOpen}
      style={{
        transform: visible && !drawerOpen
          ? `translateY(${keyboardOffset}px)`
          : `translateY(calc(100% + 1rem + ${keyboardOffset}px))`,
      }}
      className={`fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-xl rounded-full max-[360px]:inset-x-2 border border-ink/10 bg-white/70 aks-glass-chrome shadow-lift backdrop-blur-xl will-change-transform dark:border-white/10 dark:bg-graphite/70 lg:hidden ${
        visible && !drawerOpen ? "" : "pointer-events-none"
      } motion-safe:transition-transform motion-safe:duration-[380ms] motion-safe:ease-[cubic-bezier(0.32,0.72,0,1)]`}
    >
      <div className="flex min-w-0 items-stretch gap-0.5 p-1 min-[361px]:gap-1 min-[361px]:p-1.5">
        {navItems.map((item) => (
          <PendingLink
            key={item.href}
            href={item.href}
            aria-current={item.active ? "page" : undefined}
            aria-label={
              item.shortLabel === item.label
                ? item.label
                : `${item.shortLabel} (${item.label})`
            }
            className={`flex min-h-[52px] min-w-0 flex-1 basis-0 flex-col items-center justify-center gap-0.5 rounded-full px-1 py-1.5 text-[11px] font-semibold leading-none transition-colors duration-200 ${
              item.active
                ? "bg-ice-calm text-white dark:bg-ice-calmDark"
                : "text-ink/70 hover:bg-ink/[0.04] hover:text-ink dark:text-white/70 dark:hover:bg-white/[0.06] dark:hover:text-white"
            }`}
          >
            <NavIcon path={item.icon} className="h-5 w-5" />
            <span aria-hidden="true" className="max-w-full truncate">
              {item.shortLabel}
            </span>
          </PendingLink>
        ))}
      </div>
    </nav>
  );
}

/* ---------- slim footer inside main ---------- */

function SlimFooter() {
  const { t, lang } = useI18n();
  const pathname = stripLocalePrefix(usePathname() ?? "/");
  const { rootHref, onStudioHost } = useStudioHost();
  const year = new Date().getFullYear();
  // Reader: footer ramping satu baris (audit UI 2026-12-16) —
  // bukan sitemap setelah bab; padding bawah memberi ruang bar
  // kontrol sticky reader.
  const isReader = /^\/materi\/[^/]+\/baca\/?$/.test(pathname);
  // /admin keeps the slim footer (console surface); staff on
  // ordinary pages get the full member footer like everyone.
  const isAdminSurface =
    pathname === "/admin" || pathname.startsWith("/admin/");
  if (isReader || isAdminSurface) {
    return (
      <footer className={`border-t border-ink/10 dark:border-white/10 ${isReader ? "mt-8 pb-24" : "mt-16"}`}>
        <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-6 sm:px-6 lg:px-8">
          <Logo markClassName="h-11 w-11" wordmarkClassName="text-[20px]" />
          <p className="text-[13px] text-ink/70 dark:text-white/65">
            {`© ${year} AKSPEN RUSA. ${t.footerRights}`}
          </p>
          <span className="ml-auto flex items-center gap-4">
            {[
              { href: "/materi", label: t.navMateri },
              { href: "/novel", label: t.navNovelMember },
              { href: "/tools", label: t.navToolsBelajar },
              { href: "/panduan", label: t.navGuide },
              {
                href: "/tentang/home",
                label: lang === "id" ? "Tentang Kami" : "About Us",
              },
            ].map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="inline-flex min-h-[44px] items-center text-sm font-medium text-ink/70 transition-colors hover:text-ice-deep dark:text-white/70 dark:hover:text-ice-bright"
              >
                {link.label}
              </Link>
            ))}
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
      href: "/tentang/home",
      label: lang === "id" ? "Tentang Kami" : "About Us",
    },
    { href: "/panduan", label: lang === "id" ? "Panduan Belajar" : "Learning Guide" },
    {
      href: "/panduan/studio",
      label: lang === "id" ? "Panduan Editor" : "Editor Guide",
    },
    {
      href: "/panduan#hubungi-kami",
      label: lang === "id" ? "Hubungi kami" : "Contact us",
    },
    { href: "/materi", label: t.navMateri },
    { href: "/novel", label: t.navNovelMember },
    { href: "/tools", label: t.navToolsBelajar },
    { href: "/studio/writer", label: t.navStudioNulis },
    // Semua dokumen legal masuk satu halaman /legal; footer
    // cukup satu link "Legal" (Rizieq, 2026-12-20).
    { href: "/legal", label: "Legal" },
    { href: "/kredit-lisensi", label: "Kredit dan Lisensi" },
  ];
  const linkClass =
    "inline-flex min-h-[44px] items-center px-1 text-sm font-medium text-ink/70 transition-colors hover:text-ice-deep dark:text-white/70 dark:hover:text-ice-bright";
  return (
    <footer className="mt-16 border-t border-ink/10 dark:border-white/10">
      <div className="mx-auto w-full max-w-7xl px-4 pb-28 pt-10 text-center sm:px-6 lg:px-8 lg:pb-10">
        <div className="flex justify-center">
          <Logo markClassName="h-14 w-14" wordmarkClassName="text-[22px]" />
        </div>
        <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-ink/70 dark:text-white/65">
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
        <p className="mt-4 text-center text-[13px] text-ink/70 dark:text-white/65">
          {`© ${year} AKSPEN RUSA`}
        </p>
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
  // Pintu Studio Materi di menu profil: hanya admin berizin
  // bidang Materi/Editor Cover (dicek ke server).
  const [studioMateriBoleh, setStudioMateriBoleh] = useState(false);
  useEffect(() => {
    if (!user || !isAdminRole(user.role)) {
      setStudioMateriBoleh(false);
      return;
    }
    let hidup = true;
    fetchMateriAccess()
      .then((a) => {
        if (hidup) setStudioMateriBoleh(a.can_write_materials || Boolean(a.can_edit_cover));
      })
      .catch(() => { if (hidup) setStudioMateriBoleh(false); });
    return () => { hidup = false; };
  }, [user]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  // Navbar tenggelam/muncul (Rizieq, 2026-12-20): scroll turun
  // pill slide keluar ke atas, scroll naik muncul lagi dari atas;
  // di paling atas selalu tampil, dan panel profil/notifikasi/
  // pencarian yang terbuka mengunci navbar tetap tampil.
  const [headerVisible, setHeaderVisible] = useState(true);
  // Sidebar/drawer admin terbuka: navbar hide beranimasi,
  // ditutup: muncul lagi (Rizieq, 2026-12-25).
  const [drawerOpen, setDrawerOpen] = useState(false);
  useEffect(() => {
    const onDrawer = (e: Event) =>
      setDrawerOpen(Boolean((e as CustomEvent).detail?.open));
    window.addEventListener("akspen:drawer", onDrawer);
    return () => window.removeEventListener("akspen:drawer", onDrawer);
  }, []);
  const headerShown = headerVisible && !drawerOpen;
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
  const profileTriggerRef = useRef<HTMLButtonElement>(null);
  const profilePanelRef = useRef<HTMLDivElement>(null);
  // Phone bottom nav (lib/mobileNav.ts): reader/chat/auth/admin
  // surfaces keep their own bottom edge instead. Staff get the
  // bar like members.
  const showBottomNav = shouldShowMobileBottomNav(internalPathname);
  const router = useRouter();
  // Route guard (audit P1-4): guests on protected routes
  // redirect to login instead of rendering a broken shell /
  // inline gate. Decided only once the session is resolved;
  // while redirecting, a plain status placeholder replaces the
  // page. Signed-in accounts — staff included — pass everywhere
  // members do.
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
      "/novel": t.navNovelMember,
      "/tools": t.navToolsBelajar,
      "/misi": "Misi",
      "/praktik": "Praktik",
      "/panduan": lang === "id" ? "Panduan Belajar" : "Learning Guide",
      "/panduan/studio": lang === "id" ? "Panduan Editor" : "Editor Guide",
      "/pengaturan": t.tabSettings,
      "/verify-email": t.verifyEmailTitle,
      "/admin": t.navAdmin,
    };
    const entry =
      titles[internalPathname] ??
      (internalPathname.startsWith("/admin/") ? t.navAdmin : null);
    if (entry) document.title = `${entry} — AKSPEN RUSA`;
  }, [pathname, internalPathname, onStudioHost, t]);

  useEffect(() => {
    setHeaderVisible(true);
    // Navigasi (termasuk Back) menutup menu yang terbuka:
    // panel profil/notifikasi tidak nyangkut di halaman baru.
    setOpenMenu(null);
    window.dispatchEvent(new Event("akspen:close-notifications"));
  }, [pathname]);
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
      if (isWritingEditorPath(internalPathname)) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpenMenu(null);
        window.dispatchEvent(new Event("akspen:close-notifications"));
        setSearchOpen(true);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [internalPathname]);

  // Dropdowns: close on outside click / Escape.
  useEffect(() => {
    if (!openMenu) return;
    function onDown(e: MouseEvent) {
      // Panel portal di body: klik di panel bukan klik luar.
      const target = e.target as Node;
      if (
        !profileRef.current?.contains(target) &&
        !profilePanelRef.current?.contains(target)
      ) {
        setOpenMenu(null);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && e.isTrusted) {
        setOpenMenu(null);
        profileTriggerRef.current?.focus({ preventScroll: true });
      }
    }
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onDown);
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
            ? t.errLoginRequired
            : studioGatePending
              ? t.mpLoading
              : t.gateStudioBody}
        </p>
      </div>
    ) : null;

  // Dedicated writing editor: full-screen page outside the normal
  // shell (no top bar / sidebar / footer). Hooks above run regardless.
  // The guard still applies: guests never see the editor shell;
  // staff write like members.
  if (isWritingEditorPath(internalPathname)) {
    return guardPlaceholder ?? <>{children}</>;
  }

  // Tanya AI full layar kayak WhatsApp (Rizieq, 2026-12-26):
  // chat punya header + composer sendiri, jadi navbar, footer,
  // dan bottom nav dilepas di route ini.
  if (internalPathname === "/tools/tanya-ai") {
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
            ? "pb-[calc(6.5rem+env(safe-area-inset-bottom))] lg:pb-0"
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
            centered, search + chat + bell + avatar right; the admin
            console runs full width so its pill does too.
            Sticky sub-bars offset 72px (phones) / 76px
            (desktop) to clear the pill. */}
        <header
          inert={!headerShown}
          onFocusCapture={() => setHeaderVisible(true)}
          style={{ transform: headerShown ? "translateY(0)" : "translateY(-110%)" }}
          className={`sticky top-0 z-50 pt-[env(safe-area-inset-top)] will-change-transform motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-out ${headerShown ? "" : "pointer-events-none"}`}
        >
          <div
            className={`mx-2 mt-2 flex h-14 min-w-0 items-center gap-0.5 rounded-full border border-ink/10 bg-white/70 aks-glass-chrome px-2.5 shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite/70 sm:gap-1.5 sm:px-4 lg:mt-3 lg:px-5 ${
              internalPathname.startsWith("/admin")
                ? "lg:mx-4"
                : "lg:mx-4 xl:mx-auto lg:max-w-7xl"
            }`}
          >
            {/* Logo = home for everyone (staff included), full
                logo on every size — no hamburger on phones
                anymore (Maulana, 2026-12-17), the bottom bar is
                the nav. */}
            <Link
              href="/"
              aria-label="AKSPEN RUSA"
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1 sm:gap-1.5 lg:gap-2"
            >
              <LogoMark className="h-9 w-9 sm:h-10 sm:w-10" />
              <LogoWordmark className={`text-[13px] sm:text-[16px] lg:text-[20px] ${!loading && !user ? "hidden min-[480px]:inline" : ""}`} />
            </Link>
            <InlineNav />
            {/* Phones: push search + bell + avatar into one tight
                group at the pill's right corner (Rizieq,
                2026-12-20); desktop's centered InlineNav
                (flex-1) already does this. */}
            <div className="min-w-0 flex-1 lg:hidden" />

            {/* Search: magnifier icon only; opens the search card
                (history / most searched / recommendations).
                Staff search the catalogue like members. */}
            <button
              type="button"
              onClick={() => {
                setOpenMenu(null);
                window.dispatchEvent(new Event("akspen:close-notifications"));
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


            {/* Notifications */}
            <NotificationBell
              icon={<NavIcon path={ICONS.bell} />}
              onOpenChange={(open) => {
                setNotifOpen(open);
                if (open) setOpenMenu(null);
              }}
            />

            {/* Profile / auth */}
            {!loading && !user && (
              <div className="flex shrink-0 items-center gap-1 sm:gap-2">
                <ThemeToggle compact />
                <Link
                  href="/login"
                  className="aks-btn-ghost px-2 sm:px-4"
                >
                  {t.login}
                </Link>
                <Link
                  href="/register"
                  className="aks-btn-primary rounded-full px-3 sm:px-6"
                >
                  {t.register}
                </Link>
              </div>
            )}

            {!loading && user && (
              <div ref={profileRef} className="relative shrink-0">
                <button
                  ref={profileTriggerRef}
                  type="button"
                  onClick={() => {
                    if (openMenu !== "profile") {
                      window.dispatchEvent(new Event("akspen:close-notifications"));
                    }
                    setOpenMenu(openMenu === "profile" ? null : "profile");
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
                    e.preventDefault();
                    const where = e.key === "ArrowDown" ? "first" : "last";
                    if (openMenu === "profile") {
                      focusMenuItem(profilePanelRef.current, where);
                    } else {
                      setOpenMenu("profile");
                      requestAnimationFrame(() =>
                        focusMenuItem(profilePanelRef.current, where),
                      );
                    }
                  }}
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
                  <AnchoredPanel
                    label={t.profileLabel}
                    anchorRef={profileTriggerRef}
                    width={320}
                    className="aks-menu-panel max-h-[calc(100dvh-72px-6.5rem-env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain rounded-2xl p-1.5 sm:max-h-[calc(100dvh-7rem)]"
                    panelRef={profilePanelRef}
                    onKeyDown={(e) =>
                      handleMenuKeyDown(e, profilePanelRef.current, {
                        onClose: () => setOpenMenu(null),
                        trigger: profileTriggerRef.current,
                      })
                    }
                  >
                    {/* Identity — variant B blur header (Rizieq,
                        2026-12-20): dark ice-blurred ground like
                        detail/hero, framed avatar, white name.
                        Stats bar below is real: /me enriches
                        user.stats (followers/following) + badge
                        pencapaian. Tanpa karya/novel (pivot
                        belajar). */}
                    <Link
                      data-menu-item
                      role="menuitem"
                      href={rootHref(profileHref(user.username, user.id))}
                      onClick={() => setOpenMenu(null)}
                      aria-label={t.hubMyProfile}
                      className="relative block overflow-hidden rounded-xl bg-ice-calmHover/70 px-4 py-4 backdrop-blur-xl transition-opacity hover:opacity-95"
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
                          <span aria-hidden="true" className="absolute inset-0 bg-graphite/55" />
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
                        <span className="mt-0.5 block truncate text-[13px] font-medium text-white/90">
                          {(() => {
                            // AKSPEN roles only: inherited worker
                            // roles (editor/translator/...) never
                            // label themselves in the shell.
                            const shown = (
                              user.roles && user.roles.length > 0
                                ? user.roles
                                : [user.role]
                            ).filter((r) =>
                              ["author", "reader", "admin", "super_admin"].includes(r),
                            );
                            // Pivot belajar: author/reader lama
                            // sama-sama tampil "Member", bukan
                            // Penulis/Pembaca novel.
                            const labels = (shown.length > 0 ? shown : ["reader"]).map(
                              (r) =>
                                r === "author" || r === "reader"
                                  ? "Member"
                                  : roleLabel(t, r as typeof user.role),
                            );
                            return [...new Set(labels)].join(" · ");
                          })()}
                        </span>
                      </span>
                      </div>
                      {user.stats && (
                        <div className="relative mt-3.5 grid grid-cols-3 gap-2 border-t border-white/15 pt-3 text-center">
                          {([
                            [user.stats.practicePassed ?? 0, "Lulus Praktik"],
                            [
                              user.stats.practiceRating
                                ? Math.round(user.stats.practiceRating)
                                : 0,
                              "Rating %",
                            ],
                            [user.achievements?.badges.length ?? 0, "Badge"],
                          ] as const).map(([value, label]) => (
                            <div key={label} className="min-w-0">
                              <span className="block text-[15px] font-bold leading-tight text-white">
                                {formatCompactCount(value, lang)}
                              </span>
                              <span className="mt-0.5 block truncate text-[11px] font-medium text-white/85">{label}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </Link>

                    <ProfileBookmarks onNavigate={() => setOpenMenu(null)} />

                    <ProfileFollowing onNavigate={() => setOpenMenu(null)} />

                    {/* Account entries. AKSPEN RUSA has no
                        monetization doors here. */}
                    <div role="group" className="mt-1.5 border-t border-ink/[0.08] pt-1.5 dark:border-white/10">
                      <Link data-menu-item role="menuitem" href="/tools" onClick={() => setOpenMenu(null)} className={menuItemClass}>
                        <NavIcon path={ICONS.tools} />
                        {t.navToolsBelajar}
                      </Link>
                      <Link data-menu-item role="menuitem" href="/misi" onClick={() => setOpenMenu(null)} className={menuItemClass}>
                        <NavIcon path={ICONS.misi} />
                        Misi
                      </Link>
                      <Link data-menu-item role="menuitem" href="/panduan" onClick={() => setOpenMenu(null)} className={menuItemClass}>
                        <NavIcon path={ICONS.guide} />
                        {t.menuHelpGuide}
                      </Link>
                      {/* Tentang Kami hanya di footer + menu
                          profil (Rizieq, 2026-12-29): jangan
                          masuk nav atas/bottom nav. */}
                      <Link data-menu-item role="menuitem" href="/tentang/home" onClick={() => setOpenMenu(null)} className={menuItemClass}>
                        <NavIcon path={ICONS.about} />
                        {lang === "id" ? "Tentang Kami" : "About Us"}
                      </Link>
                    </div>

                    <div role="group" className="mt-1.5 border-t border-ink/[0.08] pt-1.5 dark:border-white/10">
                      {isAdminRole(user.role) && (
                        <Link
                          data-menu-item
                          role="menuitem"
                          href="/admin"
                          onClick={() => setOpenMenu(null)}
                          className={menuItemClass}
                        >
                          <NavIcon path={ICONS.admin} />
                          {t.navAdmin}
                        </Link>
                      )}
                      {studioMateriBoleh && (
                        <Link
                          data-menu-item
                          role="menuitem"
                          href="/studio/materi"
                          onClick={() => setOpenMenu(null)}
                          className={menuItemClass}
                        >
                          <NavIcon path={ICONS.materi} />
                          Studio Materi
                        </Link>
                      )}
                      <Link data-menu-item role="menuitem" href="/pengaturan" onClick={() => setOpenMenu(null)} className={menuItemClass}>
                        <NavIcon path={ICONS.settings} />
                        {t.tabSettings}
                      </Link>
                      <button
                        type="button"
                        data-menu-item
                        role="menuitem"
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
                  </AnchoredPanel>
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
