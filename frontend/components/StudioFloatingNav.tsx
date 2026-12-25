"use client";

// Navigasi Studio (Rizieq, 2026-12-23): HP floating pill bawah
// sama kayak Beranda — ikon only, tab kebuka ada labelnya,
// hide scroll ke bawah / muncul scroll ke atas. PC jangan pill:
// sidebar kayak gerbang masuk Studio (item pill, aktif
// ice-soft). PC: tombol + paling atas (di tengah tidak rata)
// dengan tempat khusus sendiri — jarak + garis pemisah halus
// dari Home/item lain (Rizieq, 2026-12-23) — lalu Beranda ·
// Karya/Pekerjaan · Statistik · Penawaran.
// Sidebar PC accordion: klik di luar sidebar -> ikon only,
// klik salah satu ikon -> kebuka lagi (Rizieq, 2026-12-23).
// Tombol + = aksi utama peran (modal Novel/Fanfic Baru untuk
// Penulis, Terima Job Baru untuk peran lain).
import { useEffect, useRef, useState } from "react";
import { PendingLink } from "./PendingLink";

export interface StudioFloatingItem {
  key: string;
  label: string;
  icon: string;
  active: boolean;
  badge?: number;
  onClick: () => void;
}

function NavIcon({ d, className = "h-5 w-5" }: { d: string; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`${className} shrink-0`}
    >
      <path d={d} />
    </svg>
  );
}

export function StudioFloatingNav({
  label,
  left,
  right,
  centerLabel,
  centerHref,
  centerActive = false,
  onCenter,
}: {
  label: string;
  /** Dua tab kiri tombol +. */
  left: StudioFloatingItem[];
  /** Dua tab kanan tombol +. */
  right: StudioFloatingItem[];
  centerLabel: string;
  centerHref?: string;
  /** Layar + sedang terbuka: highlight milik + sendiri, bukan
   * tab Penawaran di sebelahnya. */
  centerActive?: boolean;
  onCenter?: () => void;
}) {
  const [visible, setVisible] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const sidebarRef = useRef<HTMLElement>(null);
  // Accordion sidebar PC: klik di luar sidebar menciutkannya
  // jadi ikon only; klik ikon di dalamnya membukanya lagi
  // (onClick tiap item di bawah). HP tidak ikut: pill tetap.
  useEffect(() => {
    if (!sidebarOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (window.innerWidth < 1024) return;
      if (
        sidebarRef.current &&
        !sidebarRef.current.contains(event.target as Node)
      ) {
        setSidebarOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [sidebarOpen]);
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
  // Ganti tab = mulai dari atas tab baru, bukan posisi scroll
  // tab lama yang dalam (audit 2026-12-24). Klik tab aktif
  // tidak menggeser apa-apa.
  const goItem = (it: StudioFloatingItem) => {
    const wasActive = it.active;
    it.onClick();
    if (!wasActive) {
      requestAnimationFrame(() =>
        window.scrollTo({ top: 0, behavior: "auto" }),
      );
    }
  };
  const item = (it: StudioFloatingItem) => (
    <button
      key={it.key}
      type="button"
      aria-current={it.active ? "page" : undefined}
      aria-label={it.badge ? `${it.label} (${it.badge})` : it.label}
      title={it.label}
      onClick={() => goItem(it)}
      className={`relative flex min-h-[44px] items-center justify-center gap-1.5 rounded-full text-[13px] font-semibold leading-none transition-all duration-[380ms] ease-[cubic-bezier(0.32,0.72,0,1)] ${
        it.active
          ? "shrink-0 bg-ice-soft px-3.5 text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
          : "min-w-[44px] flex-1 text-ink/55 hover:bg-ink/[0.04] hover:text-ink dark:text-white/55 dark:hover:bg-white/[0.06] dark:hover:text-white"
      }`}
    >
      {/* Badge nempel pojok ikon, bukan pojok tombol yang lebar
          (Rizieq, 2026-12-23): anchor wrapper seukuran ikon,
          absolute jadi pill tidak bergeser. */}
      <span className="relative inline-flex shrink-0">
        <NavIcon d={it.icon} />
        {it.badge ? (
          <span
            aria-hidden="true"
            className="absolute -right-2 -top-2 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-extrabold leading-none text-white ring-2 ring-white dark:ring-graphite"
          >
            {it.badge > 99 ? "99+" : it.badge}
          </span>
        ) : null}
      </span>
      {it.active && (
        <span aria-hidden="true" className="aks-panel-in whitespace-nowrap">
          {it.label}
        </span>
      )}
    </button>
  );

  const centerClass = `relative -my-2 flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-ice-calm text-white shadow-lift transition-transform duration-[380ms] ease-[cubic-bezier(0.32,0.72,0,1)] hover:scale-105 active:scale-95 dark:bg-ice-calmDark ${
    centerActive ? "ring-4 ring-ice-calm/35 dark:ring-ice/40" : ""
  }`;
  const centerIcon = (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      className="h-7 w-7"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );

  const sidebarItem = (it: StudioFloatingItem) => (
    <button
      key={it.key}
      type="button"
      aria-current={it.active ? "page" : undefined}
      aria-label={it.badge ? `${it.label} (${it.badge})` : it.label}
      title={it.label}
      onClick={() => {
        setSidebarOpen(true);
        goItem(it);
      }}
      className={`flex min-h-[44px] w-full items-center rounded-full py-2 text-sm transition active:scale-[0.99] ${
        sidebarOpen ? "gap-3 px-4 text-left" : "justify-center px-0"
      } ${
        it.active
          ? "bg-ice-soft font-bold text-ice-deep ring-1 ring-inset ring-ice-calm/25 dark:bg-ice/15 dark:text-ice-bright dark:ring-ice/30"
          : "font-semibold text-ink/70 hover:bg-ice-soft/60 hover:text-ink dark:text-white/70 dark:hover:bg-white/[0.06] dark:hover:text-white"
      }`}
    >
      <span className="relative inline-flex shrink-0">
        <NavIcon d={it.icon} />
        {!sidebarOpen && it.badge ? (
          <span
            aria-hidden="true"
            className="absolute -right-2 -top-2 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-extrabold leading-none text-white ring-2 ring-white dark:ring-graphite"
          >
            {it.badge > 99 ? "99+" : it.badge}
          </span>
        ) : null}
      </span>
      {sidebarOpen && (
        <>
          <span className="aks-panel-in min-w-0 grow truncate">{it.label}</span>
          {it.badge ? (
            <span
              aria-hidden="true"
              className="flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-extrabold leading-none text-white"
            >
              {it.badge > 99 ? "99+" : it.badge}
            </span>
          ) : null}
        </>
      )}
    </button>
  );

  // Tombol + PC tidak mendominasi (Rizieq, 2026-12-23): baris
  // ice-soft kalem, ikon + di lingkaran ice-calm kecil.
  const sidebarCenterClass = `flex min-h-[44px] w-full items-center rounded-full border py-2 text-sm font-bold transition active:scale-[0.99] ${
    centerActive
      ? "border-ice-calm bg-ice-calm text-white dark:border-ice dark:bg-ice dark:text-navy"
      : "border-ice-calm/30 bg-ice-soft/70 text-ice-deep hover:bg-ice-soft dark:border-ice/30 dark:bg-ice/10 dark:text-ice-bright dark:hover:bg-ice/15"
  } ${sidebarOpen ? "gap-3 px-4 text-left" : "justify-center px-0"}`;
  const sidebarCenterIcon = (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      className="h-4 w-4 shrink-0"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
  const sidebarCenterIconWrap = (
    <span
      aria-hidden="true"
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ice-calm text-white dark:bg-ice-calmDark"
    >
      {sidebarCenterIcon}
    </span>
  );

  return (
    <>
      {/* PC: sidebar accordion sticky di bawah navbar, tombol +
          paling atas; klik di luar -> ikon only. */}
      <aside
        ref={sidebarRef}
        className={`sticky top-24 hidden shrink-0 lg:block motion-safe:transition-[width] motion-safe:duration-[380ms] motion-safe:ease-[cubic-bezier(0.32,0.72,0,1)] ${
          sidebarOpen ? "w-[240px]" : "w-[68px]"
        }`}
      >
        <nav
          aria-label={label}
          aria-expanded={sidebarOpen}
          className="flex flex-col gap-1 rounded-[28px] border border-ink/10 bg-white/80 p-2.5 shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite/80"
        >
          {centerHref ? (
            <PendingLink
              href={centerHref}
              aria-current={centerActive ? "page" : undefined}
              aria-label={centerLabel}
              title={centerLabel}
              onClick={() => setSidebarOpen(true)}
              className={sidebarCenterClass}
            >
              {sidebarCenterIconWrap}
              {sidebarOpen && (
                <span className="aks-panel-in min-w-0 truncate">{centerLabel}</span>
              )}
            </PendingLink>
          ) : (
            <button
              type="button"
              aria-current={centerActive ? "page" : undefined}
              aria-label={centerLabel}
              title={centerLabel}
              onClick={() => {
                setSidebarOpen(true);
                onCenter?.();
              }}
              className={sidebarCenterClass}
            >
              {sidebarCenterIconWrap}
              {sidebarOpen && (
                <span className="aks-panel-in min-w-0 truncate">{centerLabel}</span>
              )}
            </button>
          )}
          {/* + punya tempat khusus sendiri di atas: pemisah
              halus + jarak ekstra dari Home/item lain, di
              keadaan kebuka maupun ciut ikon only. */}
          <div
            aria-hidden="true"
            className="mx-3 mb-2 mt-2.5 border-t border-ink/10 dark:border-white/10"
          />
          {left.map(sidebarItem)}
          {right.map(sidebarItem)}
        </nav>
      </aside>

      {/* HP: floating pill bawah, hide/show ikut arah scroll. */}
      <nav
        aria-label={label}
        aria-hidden={!visible}
        inert={!visible}
        style={{
          transform: visible
            ? "translateY(0)"
            : "translateY(calc(100% + 1rem + env(safe-area-inset-bottom)))",
        }}
        className={`fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-xl rounded-full border border-ink/10 bg-white/95 shadow-lift backdrop-blur will-change-transform dark:border-white/10 dark:bg-graphite/95 lg:hidden ${
          visible ? "" : "pointer-events-none"
        } motion-safe:transition-transform motion-safe:duration-[380ms] motion-safe:ease-[cubic-bezier(0.32,0.72,0,1)]`}
      >
        <div className="flex items-center gap-1 p-1.5">
          {left.map(item)}
          {centerHref ? (
            <PendingLink
              href={centerHref}
              aria-current={centerActive ? "page" : undefined}
              aria-label={centerLabel}
              title={centerLabel}
              className={centerClass}
            >
              {centerIcon}
            </PendingLink>
          ) : (
            <button
              type="button"
              aria-current={centerActive ? "page" : undefined}
              aria-label={centerLabel}
              title={centerLabel}
              onClick={onCenter}
              className={centerClass}
            >
              {centerIcon}
            </button>
          )}
          {right.map(item)}
        </div>
      </nav>
    </>
  );
}

export const STUDIO_NAV_ICONS = {
  home: "M3 10.5 12 3l9 7.5M5 9.5V21h14V9.5M9.5 21v-6h5v6",
  book: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5",
  briefcase:
    "M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 6V5a3 3 0 0 1 3-3h0a3 3 0 0 1 3 3v1M3 13h18",
  queue: "M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01",
  edit: "M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z",
  chart: "M3 3v18h18M8 17V9M13 17V5M18 17v-7",
  // Amplop tawaran masuk.
  offers: "M4 6h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zM3 7l9 6 9-6",
  // Praktik: papan ujian centang.
  praktik:
    "M9 4h6M9 2h6a1 1 0 0 1 1 1v2H8V3a1 1 0 0 1 1-1zM8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2M9 14l2 2 4-4",
  // Tools Belajar: kunci pas.
  tools:
    "M14.7 6.3a4.5 4.5 0 0 0-6 6L3 18l3 3 5.7-5.7a4.5 4.5 0 0 0 6-6L14 13l-3-3z",
};
