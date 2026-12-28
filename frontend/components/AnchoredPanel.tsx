"use client";

// Panel menu yang nempel ke pemicu (profil, notifikasi) tapi
// di-portal ke <body> (audit 2026-12-27). Alasan: pemicu hidup
// di dalam pill header yang ber-backdrop-blur — backdrop-filter
// membuat pill jadi backdrop-root sekaligus containing block,
// jadi blur panel di dalamnya cuma mengaburkan isi pill dan
// teks halaman di belakang panel tembus tajam lewat permukaan
// popup. Di body, blur 64px aturan pusat globals benar-benar
// mengaburkan halaman. Posisi fixed dihitung dari rect pemicu
// dan dihitung ulang saat resize/scroll; HP panel melebar
// inset-x-3 di bawah header supaya tidak pernah keluar layar.
// Tutup klik-luar/Escape tetap milik pemanggil (handler-nya
// harus memeriksa panelRef juga, panel tidak lagi di dalam
// root pemicu).

import {
  useLayoutEffect,
  useState,
  type CSSProperties,
  type KeyboardEventHandler,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";

export function AnchoredPanel({
  anchorRef,
  panelRef,
  label,
  role = "menu",
  width = 320,
  className = "",
  onKeyDown,
  children,
}: {
  /** Tombol pemicu; panel rata kanan ke tombol ini. */
  anchorRef: RefObject<HTMLElement | null>;
  panelRef?: RefObject<HTMLDivElement | null>;
  label: string;
  /** "menu" buat menu murni (profil); panel campuran isi
   *  (notifikasi + preferensi) pakai "dialog" supaya struktur
   *  ARIA jujur. */
  role?: "menu" | "dialog";
  /** Lebar panel di >=sm; HP selalu inset-x-3 penuh. */
  width?: number;
  className?: string;
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>;
  children: ReactNode;
}) {
  const [style, setStyle] = useState<CSSProperties | null>(null);

  useLayoutEffect(() => {
    function place() {
      const anchor = anchorRef.current;
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      const top = Math.round(rect.bottom + 8);
      const next: CSSProperties =
        window.innerWidth < 640
          ? { top, left: 12, right: 12 }
          : {
              top,
              right: Math.max(
                16,
                Math.round(window.innerWidth - rect.right),
              ),
              width: Math.min(width, window.innerWidth - 32),
            };
      setStyle((prev) =>
        prev &&
        prev.top === next.top &&
        prev.left === next.left &&
        prev.right === next.right &&
        prev.width === next.width
          ? prev
          : next,
      );
    }
    place();
    window.addEventListener("resize", place);
    // Scroll halaman: header sticky, rect pemicu stabil, tapi
    // scroll di dalam kontainer lain bisa menggesernya.
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [anchorRef, width]);

  return createPortal(
    <div
      ref={panelRef}
      role={role}
      aria-label={label}
      onKeyDown={onKeyDown}
      style={style ?? { visibility: "hidden" }}
      className={`aks-dropdown fixed z-[70] border border-ink/10 bg-white/90 shadow-[0_12px_32px_-16px_rgba(16,24,40,0.30)] backdrop-blur-xl dark:border-white/10 dark:bg-graphite-surface/90 ${className}`}
    >
      {children}
    </div>,
    document.body,
  );
}
