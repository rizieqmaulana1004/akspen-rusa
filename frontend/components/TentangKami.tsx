"use client";

// Halaman Tentang terpisah (000132): /tentang/home (hero,
// slogan, intro, makna logo ringkas, section bebas, CTA),
// /tentang/visi-misi (Visi + Misi full), /tentang/admin
// (daftar para admin + popup perkenalan), /tentang/explore
// (tautan media sosial + web lainnya). BUKAN landing satu
// halaman; navigasi antarhalaman pill navy/putih elegan.
// Seluruh isi dinamis dari config server (panel admin Tentang
// Kami yang sama), bawaan persis poster AKSPEN RUSA; daftar
// admin awal kosong (pesan kosong, nama tidak dikarang).
// Navy/putih flat, pill/blur ala iPhone, reveal halus +
// emblem melayang; semua gerak mati di prefers-reduced-motion.
// Terang/gelap + HP/desktop.

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "@/components/LocaleLink";
import { LogoMark } from "@/components/Logo";
import { akspenImageUrl } from "@/lib/akspen";
import {
  DEFAULT_AKSPEN_ABOUT,
  aboutBodyBlocks,
  fetchAkspenAbout,
  type AkspenAboutAdmin,
  type AkspenAboutConfig,
  type AkspenAboutAnimation,
  type AkspenAboutExploreIcon,
} from "@/lib/akspenAbout";

export type TentangPage = "home" | "visi-misi" | "admin" | "explore";

const TENTANG_NAV: { page: TentangPage; href: string; label: string }[] = [
  { page: "home", href: "/tentang/home", label: "Home" },
  { page: "visi-misi", href: "/tentang/visi-misi", label: "Visi & Misi" },
  { page: "admin", href: "/tentang/admin", label: "Admin" },
  { page: "explore", href: "/tentang/explore", label: "Explore" },
];

const TK_STYLE = `
@keyframes tk-float { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-10px) } }
@keyframes tk-hero-in { from { opacity: 0; transform: translateY(22px) scale(.985) } to { opacity: 1; transform: none } }
@keyframes tk-page-in { from { opacity: 0; transform: translateY(14px) } to { opacity: 1; transform: none } }
@keyframes tk-ring { from { transform: rotate(0deg) } to { transform: rotate(360deg) } }
@keyframes tk-twinkle { 0%,100% { opacity: .25; transform: scale(.7) } 50% { opacity: 1; transform: scale(1.3) } }
@keyframes tk-popup-in { from { opacity: 0; transform: translateY(18px) scale(.97) } to { opacity: 1; transform: none } }
.tk-hero-in { animation: tk-hero-in .7s cubic-bezier(.22,1,.36,1) backwards }
.tk-page-in { animation: tk-page-in .55s cubic-bezier(.22,1,.36,1) backwards }
.tk-float { animation: tk-float 5s ease-in-out infinite }
.tk-ring { animation: tk-ring 60s linear infinite }
.tk-star { animation: tk-twinkle 2.8s ease-in-out infinite }
.tk-popup-in { animation: tk-popup-in .35s cubic-bezier(.22,1,.36,1) backwards }
.tk-reveal { opacity: 0; transform: translateY(26px); transition: opacity .7s cubic-bezier(.22,1,.36,1), transform .7s cubic-bezier(.22,1,.36,1) }
.tk-reveal[data-shown="true"] { opacity: 1; transform: none }
.tk-card { border-radius: 28px; border: 1px solid rgba(10,31,77,.09); background: #fff; box-shadow: 0 24px 56px -32px rgba(10,31,77,.35) }
.dark .tk-card { border-color: rgba(255,255,255,.1); background: #141a2e; box-shadow: 0 24px 56px -32px rgba(0,0,0,.7) }
.tk-anim { position: fixed; inset: 0; z-index: 30; overflow: hidden; pointer-events: none }
.tk-petal { position: absolute; top: -24px; border-radius: 90% 0 90% 0; background: rgba(255,183,213,.72); box-shadow: inset -2px -2px 4px rgba(244,114,182,.25); animation: tk-fall 11s linear infinite; will-change: transform, opacity }
@keyframes tk-fall { 0% { transform: translate3d(0,-24px,0) rotate(0deg); opacity: 0 } 8% { opacity: .9 } 55% { transform: translate3d(34px,55vh,0) rotate(220deg) } 100% { transform: translate3d(-18px,112vh,0) rotate(400deg); opacity: 0 } }
.tk-rain { position: absolute; top: -34px; width: 2px; height: 24px; border-radius: 999px; background: rgba(56,150,220,.55); transform: rotate(12deg); animation: tk-rain 1.5s linear infinite }
@keyframes tk-rain { to { transform: translate3d(-12vh,112vh,0) rotate(12deg); opacity: .15 } }
.tk-snow { position: absolute; top: -14px; border-radius: 999px; background: rgba(160,200,240,.9); box-shadow: 0 0 8px rgba(125,180,240,.7); animation: tk-snow 10s linear infinite }
@keyframes tk-snow { 0% { transform: translate3d(0,-14px,0); opacity: 0 } 10% { opacity: .95 } 55% { transform: translate3d(28px,55vh,0) } 100% { transform: translate3d(-20px,112vh,0); opacity: 0 } }
.tk-anim-star { position: absolute; border-radius: 999px; background: #7db8f0; box-shadow: 0 0 10px 2px rgba(125,184,240,.75); animation: tk-twinkle 2.6s ease-in-out infinite }
.tk-firework { position: absolute; width: 7px; height: 7px; border-radius: 999px; background: #f2c94c; box-shadow: 0 -34px 0 -2px #f9a8d4,24px -24px 0 -2px #7dd3fc,34px 0 0 -2px #f2c94c,24px 24px 0 -2px #86efac,0 34px 0 -2px #f9a8d4,-24px 24px 0 -2px #7dd3fc,-34px 0 0 -2px #f2c94c,-24px -24px 0 -2px #c4b5fd; animation: tk-firework 3s ease-out infinite }
@keyframes tk-firework { 0% { opacity: 0; transform: scale(.25) } 18% { opacity: 1 } 55% { opacity: .9; transform: scale(1) } 100% { opacity: 0; transform: scale(1.25) translateY(12px) } }
@media (max-width: 639px) { .tk-anim > span:nth-child(n+11) { display: none } }
@media (prefers-reduced-motion: reduce) {
  .tk-card { border-radius: 28px; border: 1px solid rgba(10,31,77,.09); background: #fff; box-shadow: 0 24px 56px -32px rgba(10,31,77,.35) }
.dark .tk-card { border-color: rgba(255,255,255,.1); background: #141a2e; box-shadow: 0 24px 56px -32px rgba(0,0,0,.7) }
.tk-anim { display: none }
  .tk-hero-in, .tk-page-in, .tk-float, .tk-ring, .tk-star, .tk-popup-in { animation: none }
  .tk-reveal { opacity: 1; transform: none; transition: none }
}
`;

function Reveal({
  children,
  delay = 0,
  className = "",
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      setShown(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShown(true);
          io.disconnect();
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div
      ref={ref}
      data-shown={shown}
      className={`tk-reveal ${className}`}
      style={{ transitionDelay: `${delay}ms` }}
    >
      {children}
    </div>
  );
}

function BodyText({ body, className = "" }: { body: string; className?: string }) {
  const blocks = aboutBodyBlocks(body);
  const out: ReactNode[] = [];
  let list: string[] = [];
  const flush = (key: string) => {
    if (!list.length) return;
    const items = list;
    list = [];
    out.push(
      <ul key={key} className="mt-3 space-y-2">
        {items.map((item, i) => (
          <li key={i} className="flex gap-2.5">
            <span
              aria-hidden="true"
              className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-ice"
            />
            <span>{item}</span>
          </li>
        ))}
      </ul>,
    );
  };
  blocks.forEach((block, i) => {
    if (block.type === "li") {
      list.push(block.text);
    } else {
      flush(`ul-${i}`);
      out.push(
        <p key={i} className={out.length ? "mt-3" : undefined}>
          {block.text}
        </p>,
      );
    }
  });
  flush("ul-end");
  return <div className={className}>{out}</div>;
}

function SectionHeading({ kicker, title }: { kicker: string; title: string }) {
  return (
    <div className="text-center">
      <p className="text-[11px] font-bold uppercase tracking-[0.34em] text-sky-300">
        {kicker}
      </p>
      <h2 className="mt-2.5 font-reader text-[30px] font-bold leading-tight text-white sm:text-[38px]">
        {title}
      </h2>
      <div aria-hidden="true" className="mx-auto mt-4 flex max-w-[180px] items-center gap-2.5">
        <span className="h-px flex-1 bg-white/25" />
        <span className="h-1.5 w-1.5 rotate-45 bg-ice" />
        <span className="h-px flex-1 bg-white/25" />
      </div>
    </div>
  );
}

/** Navbar Tentang Kami saja (navbar utama disembunyikan
 *  AppShell di /tentang/*): logo balik Beranda + Home/Visi &
 *  Misi/Admin/Explore. Sticky pill kaca, HP link bisa geser. */
function TentangNav({ page }: { page: TentangPage }) {
  return (
    <nav
      aria-label="Halaman Tentang AKSPEN RUSA"
      className="tk-page-in sticky top-3 z-40 mx-auto flex w-full max-w-4xl flex-col items-stretch gap-1.5 rounded-[32px] sm:flex-row sm:items-center sm:gap-3 sm:rounded-full bg-white/80 p-1.5 shadow-[0_20px_48px_-20px_rgba(10,31,77,0.45)] ring-1 ring-ink/[0.08] backdrop-blur-2xl dark:bg-[#0d1526]/85 dark:ring-white/10 sm:top-5 sm:gap-3 sm:p-2"
    >
      <Link
        href="/"
        aria-label="AKSPEN RUSA — balik ke Beranda"
        className="flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-full py-0.5 pl-1.5 pr-1 sm:justify-start sm:py-1 transition-colors hover:bg-ice/[0.08] focus-visible:outline focus-visible:outline-2 focus-visible:outline-ice sm:gap-2.5 sm:pl-2 sm:pr-2"
      >
        <LogoMark className="h-9 w-9 shrink-0 sm:h-11 sm:w-11" />
        <span className="flex flex-col leading-none">
          <span className="font-reader text-[13px] font-bold tracking-[0.14em] text-[#0a1f4d] dark:text-white sm:text-[15px]">
            AKSPEN
          </span>
          <span className="mt-1 text-[9px] font-bold tracking-[0.42em] text-ice-deep dark:text-sky-300 sm:text-[10px]">
            RUSA
          </span>
        </span>
      </Link>
      <span aria-hidden="true" className="hidden h-7 w-px shrink-0 bg-ink/10 dark:bg-white/12 sm:block" />
      <ul className="flex w-full min-w-0 flex-1 items-center gap-0.5 rounded-full bg-ink/[0.045] p-1 dark:bg-white/[0.06] sm:w-auto sm:gap-1">
        {TENTANG_NAV.map((item) => {
          const active = item.page === page;
          return (
            <li key={item.page} className="min-w-0 flex-1">
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-[40px] items-center justify-center whitespace-nowrap rounded-full px-1 text-[12.5px] font-bold tracking-tight transition-all duration-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ice min-[420px]:text-[13px] sm:min-h-[44px] sm:px-3 sm:text-sm sm:tracking-normal ${
                  active
                    ? "bg-[#0a1f4d] text-white shadow-[0_10px_24px_-10px_rgba(10,31,77,0.85)] dark:bg-white dark:text-[#0a1f4d]"
                    : "text-ink/60 hover:bg-white/70 hover:text-[#0a1f4d] dark:text-white/60 dark:hover:bg-white/10 dark:hover:text-white"
                }`}
              >
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Kepala halaman navy ringkas untuk visi-misi/admin/explore. */
function PageHeader({
  kicker,
  title,
  intro,
}: {
  kicker: string;
  title: string;
  intro: string;
}) {
  return (
    <header className="tk-hero-in relative mt-5 overflow-hidden rounded-[36px] sm:mt-7 bg-[#0a1f4d] px-6 py-11 text-center text-white shadow-[0_24px_60px_-24px_rgba(10,31,77,0.55)] sm:px-10 sm:py-12">
      <div
        aria-hidden="true"
        className="tk-ring pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full border border-white/10"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -left-16 h-56 w-56 rounded-full border border-white/[0.07]"
      />
      {["left-[10%] top-[22%]", "right-[14%] top-[30%]", "left-[24%] bottom-[18%]"].map(
        (pos, i) => (
          <span
            key={pos}
            aria-hidden="true"
            className={`tk-star pointer-events-none absolute h-1.5 w-1.5 rounded-full bg-white ${pos}`}
            style={{ animationDelay: `${i * 0.5}s` }}
          />
        ),
      )}
      <div className="relative">
        <LogoMark className="tk-float mx-auto h-[72px] w-[72px] drop-shadow-[0_14px_28px_rgba(0,0,0,0.45)] sm:h-20 sm:w-20" />
        {kicker ? (
          <p className="mt-5 text-[11px] font-bold uppercase tracking-[0.34em] text-sky-300/90">
            {kicker}
          </p>
        ) : null}
        <h1 className="mt-4 font-reader text-[34px] font-bold leading-[1.08] tracking-[0.02em] sm:text-[48px]">
          {title}
        </h1>
        {intro ? (
          <p className="mx-auto mt-3 max-w-xl text-[15px] font-medium leading-7 text-white/80">
            {intro}
          </p>
        ) : null}
      </div>
    </header>
  );
}

function ExploreIcon({
  icon,
  className = "h-6 w-6",
}: {
  icon: AkspenAboutExploreIcon;
  className?: string;
}) {
  const paths: Record<AkspenAboutExploreIcon, ReactNode> = {
    instagram: (
      <>
        <rect x="3" y="3" width="18" height="18" rx="5" />
        <circle cx="12" cy="12" r="4" />
        <circle cx="17.2" cy="6.8" r="0.6" fill="currentColor" />
      </>
    ),
    whatsapp: (
      <>
        <path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 21l2-5.4A8.5 8.5 0 1 1 21 11.5z" />
        <path d="M9 9.5c.5 2.5 3 5 5.5 5.5l1-1.5 2.5 1c-.3 1.5-1.5 2-3 1.8C10.5 15.5 8.5 13.5 7.7 9c-.2-1.5.3-2.7 1.8-3l1 2.5L9 9.5z" />
      </>
    ),
    youtube: (
      <>
        <rect x="2.5" y="5" width="19" height="14" rx="4" />
        <path d="M10 9.5v5l4.5-2.5z" fill="currentColor" stroke="none" />
      </>
    ),
    tiktok: (
      <>
        <path d="M9 18V6l10-2v11" />
        <circle cx="6.5" cy="18" r="2.5" />
        <circle cx="16.5" cy="15" r="2.5" />
      </>
    ),
    facebook: <path d="M15 3h-2.5A3.5 3.5 0 0 0 9 6.5V9H6.5v3H9v9h3v-9h2.5l.5-3H12V6.8c0-.5.4-.8.8-.8H15z" />,
    x: (
      <>
        <path d="M4 4l16 16" />
        <path d="M20 4L4 20" />
      </>
    ),
    telegram: (
      <>
        <path d="M21 3L10.5 13.5" />
        <path d="M21 3l-6.5 18-4-7.5L3 9.5z" />
      </>
    ),
    discord: (
      <>
        <path d="M5 6.5A14 14 0 0 1 12 5a14 14 0 0 1 7 1.5c1.2 3.6 1.6 7.2 1.3 10.6A14.6 14.6 0 0 1 16 19l-.7-1.4a10 10 0 0 0 2-1c-.3-.2-.6-.4-.9-.7a11.6 11.6 0 0 1-8.8 0c-.3.3-.6.5-.9.7a10 10 0 0 0 2 1L8 19a14.6 14.6 0 0 1-4.3-1.9C3.4 13.7 3.8 10.1 5 6.5z" />
        <circle cx="9" cy="13" r="0.8" fill="currentColor" />
        <circle cx="15" cy="13" r="0.8" fill="currentColor" />
      </>
    ),
    website: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3c2.5 2.6 3.8 5.7 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.7-3.8-9S9.5 5.6 12 3z" />
      </>
    ),
    email: (
      <>
        <rect x="3" y="5" width="18" height="14" rx="3" />
        <path d="M4 7l8 6 8-6" />
      </>
    ),
    link: (
      <>
        <path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 1 0-6-6l-1.5 1.5" />
        <path d="M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 1 0 6 6l1.5-1.5" />
      </>
    ),
  };
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      {paths[icon]}
    </svg>
  );
}

function adminInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join("");
}

function AdminPhoto({
  admin,
  className,
  textClassName = "text-4xl",
}: {
  admin: AkspenAboutAdmin;
  className: string;
  textClassName?: string;
}) {
  if (admin.photo_url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={akspenImageUrl(admin.photo_url)}
        alt={admin.photo_alt || admin.name}
        className={`${className} object-cover`}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`${className} flex items-center justify-center bg-[#0a1f4d] font-display font-bold text-white ${textClassName}`}
    >
      {adminInitials(admin.name)}
    </span>
  );
}

/** Popup perkenalan admin: 100% solid terang/gelap, klik luar
 *  / X / Esc menutup, scroll latar dikunci selama terbuka. */
function AdminPopup({
  admin,
  onClose,
}: {
  admin: AkspenAboutAdmin;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Perkenalan ${admin.name}`}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 sm:items-center"
      onClick={onClose}
    >
      <div
        className="tk-popup-in max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-[28px] bg-white p-6 shadow-2xl dark:bg-[#141a2e] sm:p-7"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-4">
          <AdminPhoto
            admin={admin}
            className="h-20 w-20 shrink-0 rounded-[20px] ring-1 ring-ink/10 dark:ring-white/15"
            textClassName="text-2xl"
          />
          <div className="min-w-0 flex-1 pt-1">
            <h2 className="font-display text-[22px] font-bold leading-tight">
              {admin.name}
            </h2>
            {admin.role ? (
              <p className="mt-2 inline-flex rounded-full bg-ice/10 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-ice-deep ring-1 ring-ice/20 dark:text-ice-bright">
                {admin.role}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            aria-label="Tutup perkenalan"
            onClick={onClose}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink/[0.06] text-ink/70 transition-colors hover:bg-ink/10 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ice dark:bg-white/10 dark:text-white/70 dark:hover:bg-white/15 dark:hover:text-white"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              className="h-5 w-5"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        {admin.intro ? (
          <BodyText
            body={admin.intro}
            className="mt-5 text-[15px] leading-7 text-ink/80 dark:text-white/80"
          />
        ) : (
          <p className="mt-5 text-[15px] leading-7 text-ink/60 dark:text-white/60">
            Perkenalan belum ditulis.
          </p>
        )}
      </div>
    </div>
  );
}

const TK_PARTICLES: [number, number, number][] = [
  [4, 0, 12], [11, 3.2, 8], [18, 1.4, 13], [26, 5.1, 9],
  [34, 0.7, 11], [42, 4.4, 8], [50, 2.1, 12], [58, 6, 9],
  [66, 1, 11], [73, 3.8, 8], [80, 0.3, 13], [87, 5.5, 9],
  [94, 2.7, 11], [8, 6.8, 8], [46, 7.4, 9], [70, 8.1, 8],
  [22, 8.8, 10], [90, 9.3, 8],
];

/** Animasi latar full layar /tentang/*, pilihan panel admin
 * (sakura bawaan). Ringan: maks 18 partikel, HP 10, mati di
 * prefers-reduced-motion, tidak menghalangi klik. */
function TentangAnimasi({ animation }: { animation: AkspenAboutAnimation }) {
  if (animation === "mati") return null;
  return (
    <span aria-hidden="true" className="tk-anim">
      {TK_PARTICLES.map(([left, delay, size], i) => {
        if (animation === "hujan")
          return <span key={i} className="tk-rain" style={{ left: `${left}%`, animationDelay: `${delay * 0.18}s` }} />;
        if (animation === "salju")
          return <span key={i} className="tk-snow" style={{ left: `${left}%`, animationDelay: `${delay}s`, width: size * 0.55, height: size * 0.55 }} />;
        if (animation === "bintang")
          return <span key={i} className="tk-anim-star" style={{ left: `${left}%`, top: `${6 + ((i * 17) % 84)}%`, animationDelay: `${delay * 0.4}s`, width: 3 + size * 0.25, height: 3 + size * 0.25 }} />;
        if (animation === "kembang-api")
          return i % 3 === 0 ? <span key={i} className="tk-firework" style={{ left: `${left}%`, top: `${14 + ((i * 19) % 55)}%`, animationDelay: `${delay * 0.6}s` }} /> : null;
        return <span key={i} className="tk-petal" style={{ left: `${left}%`, animationDelay: `${delay}s`, width: size, height: size * 0.72 }} />;
      })}
    </span>
  );
}

export function TentangKami({ page }: { page: TentangPage }) {
  const [config, setConfig] = useState<AkspenAboutConfig>(DEFAULT_AKSPEN_ABOUT);
  const [popupAdmin, setPopupAdmin] = useState<AkspenAboutAdmin | null>(null);

  useEffect(() => {
    let alive = true;
    fetchAkspenAbout()
      .then((c) => {
        if (alive) setConfig(c);
      })
      .catch(() => {
        // API belum bisa dibaca: isi bawaan poster tetap tampil.
      });
    return () => {
      alive = false;
    };
  }, []);

  const logoItems = config.logo_items.filter((i) => i.visible);
  const sections = config.sections.filter((s) => s.visible);
  const admins = config.admins.filter((a) => a.visible && a.name);
  const exploreLinks = config.explore_links.filter((l) => l.visible && l.url);
  const ctaExternal = config.cta_button_link.startsWith("https://");

  return (
    <div className="relative mx-auto w-full max-w-5xl px-4 pb-20 pt-4 sm:px-6 sm:pt-6">
      <style>{TK_STYLE}</style>
      {/* Background full gambar (admin upload, kosong = hero
          AKSPEN bawaan) + overlay navy; sakura di atasnya. */}
      <div aria-hidden="true" className="fixed inset-0 z-0 overflow-hidden">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={config.background_image_url ? akspenImageUrl(config.background_image_url) : "/tentang-background.webp"}
          alt=""
          className="h-full w-full object-cover object-center"
        />
        <span className="absolute inset-0 bg-[#071633]/[0.78] dark:bg-[#050f26]/[0.86]" />
      </div>
      <TentangAnimasi animation={config.animation} />
      <TentangNav page={page} />

      {page === "home" ? (
        <div key="home" className="tk-page-in relative z-10">
          {/* Hero navy flat ala poster, pill kicker blur, emblem
              melayang + cincin bintang halus. */}
          <header className="tk-hero-in relative mt-6 overflow-hidden rounded-[36px] bg-[#0a1f4d]/55 text-white ring-1 ring-white/15 backdrop-blur-md shadow-[0_24px_60px_-24px_rgba(10,31,77,0.55)]">
            <div
              aria-hidden="true"
              className="tk-ring pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full border border-white/10"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-32 -left-20 h-72 w-72 rounded-full border border-white/[0.07]"
            />
            {[
              "left-[8%] top-[18%]",
              "left-[46%] top-[10%]",
              "right-[12%] top-[26%]",
              "left-[20%] bottom-[16%]",
              "right-[34%] bottom-[12%]",
            ].map((pos, i) => (
              <span
                key={pos}
                aria-hidden="true"
                className={`tk-star pointer-events-none absolute h-1.5 w-1.5 rounded-full bg-white ${pos}`}
                style={{ animationDelay: `${i * 0.45}s` }}
              />
            ))}
            <div className="relative px-6 py-11 text-center sm:px-10 sm:py-14">
              {config.hero_image_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={akspenImageUrl(config.hero_image_url)}
                  alt={config.hero_image_alt || config.hero_title}
                  className="tk-float mx-auto aspect-[4/3] w-full max-w-sm rounded-[24px] object-cover ring-1 ring-white/25"
                />
              ) : (
                <LogoMark className="tk-float mx-auto h-40 w-40 drop-shadow-[0_22px_44px_rgba(0,0,0,0.5)] sm:h-52 sm:w-52" />
              )}
              {config.hero_kicker ? (
                <p className="mt-7 text-[11px] font-bold uppercase tracking-[0.34em] text-sky-300/90 sm:text-xs">
                  {config.hero_kicker}
                </p>
              ) : null}
              <h1 className="mt-3 font-reader text-[33px] min-[420px]:text-[42px] font-bold leading-[1.05] tracking-[0.04em] sm:text-[64px]">
                {config.hero_title}
              </h1>
              <div aria-hidden="true" className="mx-auto mt-5 flex max-w-xs items-center gap-3">
                <span className="h-px flex-1 bg-white/25" />
                <span className="h-1.5 w-1.5 rotate-45 bg-sky-300" />
                <span className="h-px flex-1 bg-white/25" />
              </div>
              {config.hero_subtitle ? (
                <p className="mx-auto mt-5 max-w-xl text-[15px] font-medium leading-7 text-white/85 sm:text-base">
                  {config.hero_subtitle}
                </p>
              ) : null}
              {config.slogan_visible &&
              (config.slogan_line1 || config.slogan_line2) ? (
                <div className="mx-auto mt-8 max-w-lg border-t border-white/12 pt-7">
                  {config.slogan_line1 ? (
                    <p className="font-reader text-lg font-semibold italic leading-7 sm:text-[22px] sm:leading-8">
                      {config.slogan_line1}
                    </p>
                  ) : null}
                  {config.slogan_line2 ? (
                    <p className="mt-1.5 text-sm leading-6 text-white/75 sm:text-[15px]">
                      {config.slogan_line2}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          </header>

          {config.intro_title || config.intro_body ? (
            <Reveal className="mt-14 sm:mt-20">
              <section aria-label={config.intro_title || "Pengantar"}>
                <SectionHeading kicker="AKSPEN RUSA" title={config.intro_title} />
                <BodyText
                  body={config.intro_body}
                  className="mx-auto mt-5 max-w-2xl text-center text-[15px] leading-7 text-white/85 sm:text-base sm:leading-8"
                />
              </section>
            </Reveal>
          ) : null}

          {/* Makna logo ringkas: satu kartu daftar padat, bukan
              kartu-kartu besar landing lama. */}
          {config.logo_visible && logoItems.length > 0 ? (
            <Reveal className="mt-14 sm:mt-20">
              <section aria-label={config.logo_title || "Makna Logo"}>
                <SectionHeading
                  kicker="AKSPEN RUSA"
                  title={config.logo_title || "Makna Logo"}
                />
                <div className="tk-card mt-8 grid gap-8 rounded-[28px] p-7 sm:p-10 lg:grid-cols-[auto_1fr] lg:gap-12">
                  <div className="flex justify-center lg:items-center">
                    {config.logo_image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={akspenImageUrl(config.logo_image_url)}
                        alt={config.logo_image_alt || config.logo_title}
                        className="h-32 w-32 rounded-[24px] object-contain ring-1 ring-ink/10 dark:ring-white/15 sm:h-40 sm:w-40"
                      />
                    ) : (
                      <LogoMark className="tk-float h-32 w-32 sm:h-40 sm:w-40" />
                    )}
                  </div>
                  <ol className="grid content-center gap-x-8 gap-y-4 sm:grid-cols-2">
                    {logoItems.map((item, i) => (
                      <li key={`${item.title}-${i}`} className="flex gap-3">
                        <span
                          aria-hidden="true"
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ice/10 font-display text-[11px] font-bold tabular-nums text-ice-deep ring-1 ring-ice/20 dark:text-ice-bright"
                        >
                          {String(i + 1).padStart(2, "0")}
                        </span>
                        <div className="min-w-0">
                          <h3 className="font-display text-[15px] font-bold leading-5">
                            {item.title}
                          </h3>
                          {item.text ? (
                            <p className="mt-0.5 text-sm leading-6 text-ink/70 dark:text-white/70">
                              {item.text}
                            </p>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ol>
                </div>
              </section>
            </Reveal>
          ) : null}

          {sections.map((section, i) => (
            <Reveal key={section.id || `${section.title}-${i}`} className="mt-14 sm:mt-20">
              <section
                id={section.id || undefined}
                aria-label={section.title}
                className="scroll-mt-28"
              >
                <div
                  className={`grid items-center gap-7 ${
                    section.image_url ? "lg:grid-cols-2" : ""
                  }`}
                >
                  <div className={i % 2 === 1 && section.image_url ? "lg:order-2" : ""}>
                    <SectionHeading kicker="AKSPEN RUSA" title={section.title} />
                    <BodyText
                      body={section.body}
                      className="mt-4 max-w-3xl text-[15px] leading-7 text-ink/75 dark:text-white/75 sm:text-base sm:leading-8"
                    />
                  </div>
                  {section.image_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={akspenImageUrl(section.image_url)}
                      alt={section.image_alt || section.title}
                      className={`aspect-[4/3] w-full rounded-[24px] object-cover ring-1 ring-ink/10 transition-transform duration-500 hover:scale-[1.015] dark:ring-white/15 ${
                        i % 2 === 1 ? "lg:order-1" : ""
                      }`}
                    />
                  ) : null}
                </div>
              </section>
            </Reveal>
          ))}

          {config.cta_visible && (config.cta_title || config.cta_text) ? (
            <Reveal className="mt-14 sm:mt-20">
              <section
                aria-label={config.cta_title || "Ikuti AKSPEN RUSA"}
                className="relative overflow-hidden rounded-[28px] bg-[#0a1f4d] px-6 py-10 text-center text-white shadow-[0_24px_60px_-24px_rgba(10,31,77,0.55)] sm:px-10"
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -left-16 -top-16 h-48 w-48 rounded-full border border-white/10"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -bottom-20 -right-12 h-56 w-56 rounded-full border border-white/[0.07]"
                />
                <div className="relative">
                  {config.cta_title ? (
                    <h2 className="font-display text-[26px] font-bold leading-tight sm:text-[32px]">
                      {config.cta_title}
                    </h2>
                  ) : null}
                  {config.cta_text ? (
                    <p className="mx-auto mt-2.5 max-w-xl text-sm leading-6 text-white/80 sm:text-[15px]">
                      {config.cta_text}
                    </p>
                  ) : null}
                  {config.cta_button_label && config.cta_button_link ? (
                    <a
                      href={config.cta_button_link}
                      {...(ctaExternal
                        ? { target: "_blank", rel: "noopener noreferrer" }
                        : {})}
                      className="mt-6 inline-flex min-h-[48px] items-center gap-2 rounded-full bg-white px-6 text-sm font-bold text-[#0a1f4d] shadow-lg transition-transform duration-300 hover:-translate-y-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                    >
                      <ExploreIcon icon="instagram" className="h-5 w-5" />
                      {config.cta_button_label}
                    </a>
                  ) : null}
                </div>
              </section>
            </Reveal>
          ) : null}
        </div>
      ) : null}

      {page === "visi-misi" ? (
        <div key="visi-misi" className="tk-page-in relative z-10">
          <PageHeader
            kicker={config.hero_kicker || "Tentang Kami"}
            title={config.visi_misi_title || "Visi & Misi"}
            intro={config.visi_misi_intro || config.hero_subtitle}
          />
          {(config.visi_visible && config.visi_body) ||
          (config.misi_visible && config.misi_items.length > 0) ? (
            <div className="mt-8 grid gap-5 sm:mt-10 lg:grid-cols-2">
              {config.visi_visible && config.visi_body ? (
                <Reveal>
                  <section
                    aria-label={config.visi_title || "Visi"}
                    className="relative h-full overflow-hidden rounded-[28px] bg-[#0a1f4d] p-7 text-white shadow-[0_24px_56px_-24px_rgba(10,31,77,0.65)] ring-1 ring-white/10 sm:p-9"
                  >
                    <p className="inline-flex rounded-full bg-white/10 px-3.5 py-1 text-[11px] font-bold uppercase tracking-[0.18em] text-white/85 ring-1 ring-white/20 backdrop-blur">
                      {config.visi_title || "Visi"}
                    </p>
                    <BodyText
                      body={config.visi_body}
                      className="mt-5 font-reader text-[17px] leading-8 text-white/92 sm:text-[19px] sm:leading-9"
                    />
                  </section>
                </Reveal>
              ) : null}
              {config.misi_visible && config.misi_items.length > 0 ? (
                <Reveal delay={120}>
                  <section
                    aria-label={config.misi_title || "Misi"}
                    className="tk-card h-full p-7 sm:p-9"
                  >
                    <p className="inline-flex rounded-full bg-ice/10 px-3.5 py-1 text-[11px] font-bold uppercase tracking-[0.18em] text-ice-deep ring-1 ring-ice/20 dark:text-ice-bright">
                      {config.misi_title || "Misi"}
                    </p>
                    <ol className="mt-5 space-y-5">
                      {config.misi_items.map((item, i) => (
                        <li key={i} className="flex gap-3.5">
                          <span
                            aria-hidden="true"
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#0a1f4d] font-display text-sm font-bold text-white dark:bg-white dark:text-[#0a1f4d]"
                          >
                            {item.label || String(i + 1)}
                          </span>
                          <p className="min-w-0 text-[15px] leading-7 text-ink/80 dark:text-white/80">
                            {item.text}
                          </p>
                        </li>
                      ))}
                    </ol>
                  </section>
                </Reveal>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {page === "admin" ? (
        <div key="admin" className="tk-page-in relative z-10">
          <PageHeader
            kicker={config.hero_kicker || "Tentang Kami"}
            title={config.admin_title || "Para Admin"}
            intro={config.admin_intro}
          />
          {admins.length > 0 ? (
            <div className="mt-8 grid grid-cols-2 gap-4 sm:mt-10 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4">
              {admins.map((admin, i) => (
                <Reveal key={`${admin.name}-${i}`} delay={(i % 4) * 90}>
                  <button
                    type="button"
                    onClick={() => setPopupAdmin(admin)}
                    aria-label={`Lihat perkenalan ${admin.name}`}
                    className="tk-card group block h-full w-full overflow-hidden text-left transition-transform duration-300 hover:-translate-y-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ice"
                  >
                    <AdminPhoto
                      admin={admin}
                      className="aspect-[4/3] w-full transition-transform duration-500 group-hover:scale-[1.03]"
                    />
                    <span className="block p-4 sm:p-5">
                      <span className="block font-display text-base font-bold leading-6 sm:text-lg">
                        {admin.name}
                      </span>
                      {admin.role ? (
                        <span className="mt-2 inline-flex rounded-full bg-ice/10 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-ice-deep ring-1 ring-ice/20 dark:text-ice-bright">
                          {admin.role}
                        </span>
                      ) : null}
                      {admin.intro ? (
                        <span className="mt-2.5 line-clamp-3 block text-sm leading-6 text-ink/70 dark:text-white/70">
                          {admin.intro}
                        </span>
                      ) : null}
                      <span className="mt-3 block text-[13px] font-bold text-ice-deep dark:text-ice-bright">
                        Lihat Perkenalan
                      </span>
                    </span>
                  </button>
                </Reveal>
              ))}
            </div>
          ) : (
            <Reveal className="mt-8 sm:mt-10">
              <section
                aria-label={config.admin_empty_title || "Para admin belum ditampilkan"}
                className="tk-card px-6 py-12 text-center sm:py-16"
              >
                <LogoMark className="tk-float mx-auto h-[72px] w-[72px] opacity-90" />
                <h2 className="mt-5 font-display text-[22px] font-bold leading-tight sm:text-[26px]">
                  {config.admin_empty_title || "Para admin belum ditampilkan"}
                </h2>
                {config.admin_empty_text ? (
                  <p className="mx-auto mt-2.5 max-w-md text-sm leading-6 text-ink/65 dark:text-white/65 sm:text-[15px]">
                    {config.admin_empty_text}
                  </p>
                ) : null}
              </section>
            </Reveal>
          )}
        </div>
      ) : null}

      {page === "explore" ? (
        <div key="explore" className="tk-page-in relative z-10">
          <PageHeader
            kicker={config.hero_kicker || "Tentang Kami"}
            title={config.explore_title || "Explore"}
            intro={config.explore_intro}
          />
          {exploreLinks.length > 0 ? (
            <div className="mx-auto mt-8 flex max-w-3xl flex-wrap justify-center gap-4 sm:mt-10">
              {exploreLinks.map((link, i) => {
                const external = link.url.startsWith("https://");
                return (
                  <Reveal key={`${link.label}-${i}`} delay={(i % 2) * 100} className="w-full max-w-md sm:w-[calc(50%-8px)]">
                    <a
                      href={link.url}
                      {...(external
                        ? { target: "_blank", rel: "noopener noreferrer" }
                        : {})}
                      className="tk-card group flex h-full items-center gap-4 p-5 transition-transform duration-300 hover:-translate-y-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ice sm:p-6"
                    >
                      <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[#0a1f4d] text-white shadow-[0_12px_28px_-12px_rgba(10,31,77,0.8)] transition-transform duration-300 group-hover:scale-105 dark:bg-white dark:text-[#0a1f4d]">
                        <ExploreIcon icon={link.icon} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-display text-lg font-bold leading-6">
                          {link.label}
                        </span>
                        {link.handle ? (
                          <span className="mt-0.5 block truncate text-sm text-ink/65 dark:text-white/65">
                            {link.handle}
                          </span>
                        ) : null}
                      </span>
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="h-5 w-5 shrink-0 text-ink/35 transition-transform duration-300 group-hover:translate-x-1 group-hover:text-ice-deep dark:text-white/35 dark:group-hover:text-ice-bright"
                      >
                        <path d="M5 12h14M13 6l6 6-6 6" />
                      </svg>
                    </a>
                  </Reveal>
                );
              })}
            </div>
          ) : (
            <Reveal className="mt-8 sm:mt-10">
              <section
                aria-label="Tautan belum ditampilkan"
                className="tk-card mx-auto max-w-3xl px-6 py-12 text-center"
              >
                <h2 className="font-display text-[22px] font-bold leading-tight">
                  Tautan belum ditampilkan
                </h2>
                <p className="mx-auto mt-2.5 max-w-md text-sm leading-6 text-ink/65 dark:text-white/65">
                  Media sosial dan web AKSPEN RUSA akan tampil di sini.
                </p>
              </section>
            </Reveal>
          )}
        </div>
      ) : null}

      {popupAdmin ? (
        <AdminPopup admin={popupAdmin} onClose={() => setPopupAdmin(null)} />
      ) : null}
    </div>
  );
}
