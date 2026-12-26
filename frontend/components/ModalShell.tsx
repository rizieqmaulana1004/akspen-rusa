"use client";

// Shared modal shell for conditionally-mounted dialogs (Publish,
// Import, …). Root cause of the invisible-dialog P0: those dialogs
// reused `.aks-drawer-backdrop`, whose CSS defaults to
// opacity:0/pointer-events:none until [data-open="true"] — a state
// only the always-mounted drawers set. This shell is visible by
// construction, portals to <body> (no ancestor transform/overflow
// can clip or bury it), closes on Esc and backdrop click, and never
// persists its open state anywhere (reload = closed).

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

// Tumpukan modal (sheet admin di atas popup, konfirmasi di atas
// sheet, dst): hanya lapisan teratas yang menjawab Escape/Tab,
// kunci scroll body dihitung refcount supaya menutup lapisan
// dalam tidak membuka scroll saat lapisan luar masih terbuka.
const modalStack: string[] = [];

// Background inert (area C 2026-12-27): selama modal terbuka,
// semua saudara portal di <body> (termasuk modal lapisan bawah)
// dibuat inert supaya klik/Tab/screen-reader tidak menembus ke
// belakang. Refcount per elemen: modal bertumpuk tidak membuka
// inert lapisan luar saat lapisan dalam ditutup.
const inertCounts = new WeakMap<HTMLElement, number>();
function setBackgroundInert(root: HTMLElement): () => void {
  const targets = Array.from(document.body.children).filter(
    (el): el is HTMLElement => el instanceof HTMLElement && el !== root,
  );
  for (const el of targets) {
    inertCounts.set(el, (inertCounts.get(el) ?? 0) + 1);
    el.inert = true;
  }
  return () => {
    for (const el of targets) {
      const next = (inertCounts.get(el) ?? 1) - 1;
      inertCounts.set(el, Math.max(0, next));
      if (next <= 0) el.inert = false;
    }
  };
}
let bodyLockCount = 0;
let bodyLockPrevOverflow = "";

function lockBodyScroll() {
  if (bodyLockCount === 0) {
    bodyLockPrevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  bodyLockCount += 1;
}

function unlockBodyScroll() {
  bodyLockCount = Math.max(0, bodyLockCount - 1);
  if (bodyLockCount === 0) {
    document.body.style.overflow = bodyLockPrevOverflow;
  }
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusablesIn(panel: HTMLElement): HTMLElement[] {
  return Array.from(
    panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  ).filter((el) => el.getClientRects().length > 0);
}

export function ModalShell({
  label,
  onClose,
  closeDisabled = false,
  closeOnBack = false,
  closeOnBackdrop = true,
  layer = "modal",
  panelClassName = "max-w-md",
  backdropClassName,
  barePanel = false,
  frosted = false,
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
  /** Override backdrop tint/blur (popup pengumuman gambar:
   *  blur tipis saja, Rizieq 2026-12-26). */
  backdropClassName?: string;
  /** Panel polos tanpa padding/kartu: isi (gambar popup)
   *  memenuhi panel apa adanya. */
  barePanel?: boolean;
  /** iPhone-style frosted glass: blurred backdrop + translucent
   *  panel (create-choice modal, Rizieq 2026-12-23). */
  frosted?: boolean;
  /** Parent keeps the shell mounted ~180ms for the exit
   *  animation (aks-modal-out); input is ignored meanwhile. */
  closing?: boolean;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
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
  const closingRef = useRef(closing);
  closingRef.current = closing;
  const stackId = useId();

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    modalStack.push(stackId);
    const isTop = () => modalStack[modalStack.length - 1] === stackId;
    function onKeyDown(e: KeyboardEvent) {
      // Bertumpuk: hanya lapisan teratas yang menjawab. Tanpa
      // ini satu Escape menutup semua lapisan sekaligus dan
      // trap lapisan bawah ikut menarik fokus.
      if (!isTop()) return;
      // Escape sintetis (isTrusted=false) tidak boleh menutup:
      // dulu handler global menembaknya tiap tap dan popup
      // kedip ilang-ilangan di HP.
      if (e.key === "Escape" && e.isTrusted) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (!closeDisabledRef.current && !closingRef.current) {
          onCloseRef.current();
        }
        return;
      }
      if (e.key !== "Tab" || !panelRef.current) return;
      // Focus trap: aria-modal dialogs must keep Tab inside,
      // termasuk saat fokus sempat lari keluar panel.
      const focusables = focusablesIn(panelRef.current);
      if (focusables.length === 0) {
        e.preventDefault();
        panelRef.current.focus({ preventScroll: true });
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;
      const inside = active !== null && panelRef.current.contains(active);
      if (!inside) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus({ preventScroll: true });
      } else if (e.shiftKey && (active === first || active === panelRef.current)) {
        e.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus({ preventScroll: true });
      }
    }
    // Capture phase: Esc must close the modal even when focus sits
    // in an input inside it or another handler would swallow it.
    window.addEventListener("keydown", onKeyDown, true);
    lockBodyScroll();

    // Back-button integration (opt-in, see closeOnBack): mark a
    // same-URL history entry; a popstate that lands on an entry
    // without our marker means the user pressed Back past the
    // dialog, so close instead of leaving the page. Hanya
    // lapisan teratas yang menutup: Back sekali = tutup satu.
    const marker = closeOnBackRef.current
      ? `akspen-modal-${Math.random().toString(36).slice(2)}`
      : null;
    let onPopState: (() => void) | null = null;
    if (marker) {
      const state =
        window.history.state && typeof window.history.state === "object"
          ? window.history.state
          : {};
      window.history.pushState(
        { ...state, akspenModal: marker },
        "",
        window.location.href,
      );
      onPopState = () => {
        const current = window.history.state as
          | { akspenModal?: string }
          | null;
        if (
          isTop() &&
          current?.akspenModal !== marker &&
          !closeDisabledRef.current
        ) {
          onCloseRef.current();
        }
      };
      window.addEventListener("popstate", onPopState);
    }

    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      const at = modalStack.indexOf(stackId);
      if (at >= 0) modalStack.splice(at, 1);
      unlockBodyScroll();
      // Fokus balik ke pemicu hanya bila fokus masih di dalam
      // panel ini (atau hilang ke body): menutup lapisan dalam
      // mengembalikan fokus ke elemen lapisan luar, dan fokus
      // yang sudah pindah sendiri tidak dirampas.
      const active = document.activeElement as HTMLElement | null;
      const focusWasInside =
        active === null ||
        active === document.body ||
        (panelRef.current?.contains(active) ?? false);
      if (
        focusWasInside &&
        previouslyFocused &&
        previouslyFocused !== document.body &&
        previouslyFocused.isConnected
      ) {
        previouslyFocused.focus({ preventScroll: true });
      }
      if (marker && onPopState) {
        window.removeEventListener("popstate", onPopState);
        // Closed via UI while our entry is still current: strip
        // the marker in place. Never history.back() here — an
        // apply action may already have pushed a new URL on top,
        // and backing up would undo it. (Trade-off: one extra
        // same-URL entry remains; Back once after a UI close is
        // a no-op instead of leaving the site.)
        const current = window.history.state as
          | { akspenModal?: string }
          | null;
        if (current?.akspenModal === marker) {
          const { akspenModal: _dropped, ...rest } =
            window.history.state as Record<string, unknown>;
          window.history.replaceState(rest, "", window.location.href);
        }
      }
    };
    // stackId stabil per mount (useId).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fokus awal setelah portal benar-benar terpasang. Effect
  // utama jalan sebelum portal ada (mounted=false di render
  // pertama), jadi panelRef masih null di sana dan fokus tidak
  // pernah masuk dialog. autoFocus di isi dialog menang: panel
  // hanya difokuskan bila fokus masih di luar.
  useEffect(() => {
    if (!mounted || !panelRef.current) return;
    const active = document.activeElement as HTMLElement | null;
    if (!active || active === document.body || !panelRef.current.contains(active)) {
      panelRef.current.focus({ preventScroll: true });
    }
  }, [mounted]);

  // Inert dipasang sesudah portal benar-benar di DOM; root
  // modal sendiri tidak pernah inert.
  useEffect(() => {
    if (!mounted || !rootRef.current) return;
    return setBackgroundInert(rootRef.current);
  }, [mounted]);

  if (!mounted) return null;
  return createPortal(
    <div
      ref={rootRef}
      className={`${closing ? "aks-modal-out" : "aks-modal-backdrop"} fixed inset-0 ${layer === "confirm" ? "z-confirm" : "z-modal"} flex items-center justify-center overflow-y-auto p-3 sm:p-6 ${backdropClassName ?? "bg-ink/50 backdrop-blur-lg dark:bg-black/65"}`}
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
      <div
        ref={panelRef}
        tabIndex={-1}
        className={barePanel
          ? `aks-modal-panel aks-modal-bare relative max-h-[calc(100dvh-1.5rem)] w-auto overflow-visible bg-transparent outline-none sm:max-h-[92dvh] ${panelClassName}`
          : `aks-modal-panel relative max-h-[calc(100dvh-1.5rem)] w-full overflow-y-auto overscroll-contain border border-ink/10 p-5 ${frosted ? "rounded-[28px] bg-white/70 backdrop-blur-2xl dark:bg-graphite-surface/70" : "rounded-[24px] bg-white/70 backdrop-blur-2xl dark:bg-graphite-surface/70"} pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-lift outline-none dark:border-white/10 sm:max-h-[92dvh] sm:p-6 sm:pb-[max(1.5rem,env(safe-area-inset-bottom))] [@media(max-height:600px)]:my-auto [@media(max-height:600px)]:max-h-[calc(100dvh-1.5rem)] [@media(max-height:600px)]:p-4 [@media(max-height:600px)]:pb-[max(1rem,env(safe-area-inset-bottom))] ${panelClassName}`}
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
