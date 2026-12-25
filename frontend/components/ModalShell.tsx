"use client";

// Shared modal shell for conditionally-mounted dialogs (Publish,
// Import, …). Root cause of the invisible-dialog P0: those dialogs
// reused `.aks-drawer-backdrop`, whose CSS defaults to
// opacity:0/pointer-events:none until [data-open="true"] — a state
// only the always-mounted drawers set. This shell is visible by
// construction, portals to <body> (no ancestor transform/overflow
// can clip or bury it), closes on Esc and backdrop click, and never
// persists its open state anywhere (reload = closed).

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

export function ModalShell({
  label,
  onClose,
  closeDisabled = false,
  closeOnBack = false,
  closeOnBackdrop = true,
  layer = "modal",
  panelClassName = "max-w-md",
  frosted = false,
  aboveFloatingNav = false,
  closing = false,
  children,
}: {
  label: string;
  onClose: () => void;
  closeDisabled?: boolean;
  /**
   * Phone back button closes the dialog instead of leaving the
   * site (audit HP: Filter dialog). Pushes a same-URL history
   * entry on open; popstate back past it closes. Closing via UI
   * only strips the marker from the current entry (replaceState,
   * no navigation) so an apply-action that pushed its own URL
   * (Filter "Terapkan") is never undone by history.back().
   */
  closeOnBack?: boolean;
  /** False: klik backdrop tidak menutup (popup ujian — tap di
   *  HP sering meleset ke backdrop dan popup terasa
   *  ilang-ilangan). Tutup hanya lewat X/Tutup/Escape/back. */
  closeOnBackdrop?: boolean;
  /**
   * Official z-scale layer (tailwind.config.ts): "modal" (80) for
   * ordinary dialogs, "confirm" (100) for the confirmation that
   * can sit above a modal. No other values — popovers/drawers use
   * their own primitives in UiPrimitives.
   */
  layer?: "modal" | "confirm";
  panelClassName?: string;
  /** iPhone-style frosted glass: blurred backdrop + translucent
   *  panel (create-choice modal, Rizieq 2026-12-23). */
  frosted?: boolean;
  /**
   * HP: panel melayang di atas floating pill, bukan sheet
   * nempel bawah layar (Rizieq, 2026-12-23). Jarak bawah =
   * tinggi pill + tombol + tengah yang menonjol + celah aman
   * dari tombol bawaan HP (safe-area). sm+ tetap di tengah.
   * Backdrop blur/dim hanya di belakang modal, berhenti di
   * atas pill: pill tetap tajam dan terlihat, tidak ikut
   * burem. Area pill tetap tertutup lapisan transparan
   * penutup modal, jadi pill tidak bisa diklik saat modal
   * terbuka. lg+ tidak ada pill, backdrop penuh lagi.
   */
  aboveFloatingNav?: boolean;
  /** Parent keeps the shell mounted ~180ms for the exit
   *  animation (aks-modal-out); input is ignored meanwhile. */
  closing?: boolean;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  // Portal only after mount: a dialog that starts open (register
  // account-type chooser) otherwise portals on the first client
  // render where SSR rendered null — hydration mismatch (#418).
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const closeDisabledRef = useRef(closeDisabled);
  closeDisabledRef.current = closeDisabled;
  const closeOnBackRef = useRef(closeOnBack);
  closeOnBackRef.current = closeOnBack;

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    function onKeyDown(e: KeyboardEvent) {
      // Escape sintetis (isTrusted=false) tidak boleh menutup:
      // dulu handler global menembaknya tiap tap dan popup
      // kedip ilang-ilangan di HP.
      if (e.key === "Escape" && e.isTrusted && !closeDisabledRef.current) {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab" || !panelRef.current) return;
      // Focus trap: aria-modal dialogs must keep Tab inside.
      const focusables = panelRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    // Capture phase: Esc must close the modal even when focus sits
    // in an input inside it or another handler would swallow it.
    window.addEventListener("keydown", onKeyDown, true);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.focus({ preventScroll: true });

    // Back-button integration (opt-in, see closeOnBack): mark a
    // same-URL history entry; a popstate that lands on an entry
    // without our marker means the user pressed Back past the
    // dialog, so close instead of leaving the page.
    const marker = closeOnBackRef.current
      ? `novelovia-modal-${Math.random().toString(36).slice(2)}`
      : null;
    let onPopState: (() => void) | null = null;
    if (marker) {
      const state =
        window.history.state && typeof window.history.state === "object"
          ? window.history.state
          : {};
      window.history.pushState(
        { ...state, noveloviaModal: marker },
        "",
        window.location.href,
      );
      onPopState = () => {
        const current = window.history.state as
          | { noveloviaModal?: string }
          | null;
        if (current?.noveloviaModal !== marker && !closeDisabledRef.current) {
          onCloseRef.current();
        }
      };
      window.addEventListener("popstate", onPopState);
    }

    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      document.body.style.overflow = prevOverflow;
      previouslyFocused?.focus?.();
      if (marker && onPopState) {
        window.removeEventListener("popstate", onPopState);
        // Closed via UI while our entry is still current: strip
        // the marker in place. Never history.back() here — an
        // apply action may already have pushed a new URL on top,
        // and backing up would undo it. (Trade-off: one extra
        // same-URL entry remains; Back once after a UI close is
        // a no-op instead of leaving the site.)
        const current = window.history.state as
          | { noveloviaModal?: string }
          | null;
        if (current?.noveloviaModal === marker) {
          const { noveloviaModal: _dropped, ...rest } =
            window.history.state as Record<string, unknown>;
          window.history.replaceState(rest, "", window.location.href);
        }
      }
    };
  }, []);

  if (!mounted) return null;
  return createPortal(
    <div
      className={`${closing ? "aks-modal-out" : "aks-modal-backdrop"} fixed inset-0 ${layer === "confirm" ? "z-confirm" : "z-modal"} flex items-end justify-center ${aboveFloatingNav ? "" : `bg-ink/45 dark:bg-black/60 ${frosted ? "backdrop-blur-md" : ""}`} ${aboveFloatingNav ? "px-3 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-3" : "p-2"} sm:items-center sm:p-6 [@media(max-height:600px)]:items-start [@media(max-height:600px)]:overflow-y-auto ${aboveFloatingNav ? "" : "[@media(max-height:600px)]:p-2"}`}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      onClick={(e) => {
        // Hanya klik yang benar-benar di backdrop, bukan yang
        // merambat dari isi panel.
        if (e.target !== e.currentTarget) return;
        if (closeOnBackdrop && !closeDisabled && !closing) onClose();
      }}
    >
      {aboveFloatingNav && (
        <div
          aria-hidden="true"
          className={`absolute inset-x-0 top-0 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] bg-ink/45 dark:bg-black/60 lg:bottom-0 ${frosted ? "backdrop-blur-md" : ""}`}
        />
      )}
      <div
        ref={panelRef}
        tabIndex={-1}
        className={`aks-modal-panel relative max-h-[calc(100dvh-1rem)] w-full overflow-y-auto overscroll-contain border border-ink/10 p-5 ${frosted ? "rounded-[28px] bg-white/85 backdrop-blur-2xl dark:bg-graphite-surface/85" : "rounded-lg bg-white dark:bg-graphite-surface"} pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-lift outline-none dark:border-white/10 sm:max-h-[92dvh] sm:p-6 sm:pb-[max(1.5rem,env(safe-area-inset-bottom))] [@media(max-height:600px)]:my-auto [@media(max-height:600px)]:max-h-[calc(100dvh-1rem)] [@media(max-height:600px)]:p-4 [@media(max-height:600px)]:pb-[max(1rem,env(safe-area-inset-bottom))] ${panelClassName}`}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        style={{ touchAction: "manipulation" }}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
