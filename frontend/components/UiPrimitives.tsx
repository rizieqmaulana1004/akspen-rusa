"use client";

// Shared UI primitives (audit konsistensi 2026-12-16, PRIMITIF+P2).
//
// One language for every floating/state surface so a reader who
// learns one dialog has learned them all:
//
//   Modal    — centered dialog (bottom sheet on phones), z-modal.
//              Built on ModalShell (portal, Esc, focus trap, back
//              button). Title is always .aks-dialog-title (22px
//              Newsreader) with a 40px close button; body padding
//              comes from the shell — never add p-5 inside again
//              (the old Gift double-padding bug).
//   Drawer   — edge panel (left/right/bottom), z-drawer, same dim
//              and Esc/backdrop behaviour as Modal.
//   Popover  — anchored panel, z-popover, outside-click + Esc
//              dismiss, .aks-panel surface. For menus/filters that
//              belong to a trigger, not the whole screen.
//   StateBlock — empty / login / error / loading in one ruled
//              frame (.aks-state). Loading = skeleton rows + sr-only
//              status, never a lone "Memuat…" line.
//   Alert    — inline message, semantic tones only (info/success/
//              warning/danger), role=alert for danger.
//   PageHeader — kicker? + title + sub + actions, hairline below,
//              one back-link shape.
//   Badge    — aks-badge + semantic tone.
//
// Z-scale (tailwind.config.ts): raised 10 · sticky 30 · header 40 ·
// popover 50 · drawer 60 · sheet 70 · modal 80 · toast 90 ·
// confirm 100. Use the named utilities; never numeric one-offs.
// Radius: 4 badge · 6 chip · 8 card/button/dialog · full pill only.
// Buttons: 40px (48 .aks-btn-lg); card padding aks-card-pad /
// aks-card-pad-compact. Touch targets are floored at 40px on
// coarse pointers in globals.css — primitives never go below it.

import Link from "@/components/LocaleLink";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { ModalShell } from "@/components/ModalShell";

/* ------------------------------------------------------------------ */
/* Modal                                                               */
/* ------------------------------------------------------------------ */

export function Modal({
  title,
  onClose,
  closeLabel = "Tutup",
  closeDisabled = false,
  closeOnBack = true,
  panelClassName = "max-w-md",
  children,
  footer,
}: {
  title: string;
  onClose: () => void;
  closeLabel?: string;
  closeDisabled?: boolean;
  closeOnBack?: boolean;
  panelClassName?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <ModalShell
      label={title}
      onClose={onClose}
      closeDisabled={closeDisabled}
      closeOnBack={closeOnBack}
      panelClassName={panelClassName}
    >
      <div className="flex items-start justify-between gap-4">
        <h2 className="aks-dialog-title min-w-0">{title}</h2>
        <button
          type="button"
          onClick={onClose}
          disabled={closeDisabled}
          aria-label={closeLabel}
          className="aks-icon-btn -mr-2 -mt-2 shrink-0"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="h-5 w-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      <div className="mt-3">{children}</div>
      {footer && (
        <div className="mt-6 flex flex-wrap items-center justify-end gap-2">
          {footer}
        </div>
      )}
    </ModalShell>
  );
}

/* ------------------------------------------------------------------ */
/* Drawer                                                              */
/* ------------------------------------------------------------------ */

export function Drawer({
  title,
  onClose,
  side = "right",
  closeLabel = "Tutup",
  panelClassName = "",
  children,
}: {
  title: string;
  onClose: () => void;
  side?: "left" | "right" | "bottom";
  closeLabel?: string;
  panelClassName?: string;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    function onKeyDown(e: KeyboardEvent) {
      // Abaikan Escape sintetis: tap bukan tombol Escape.
      if (e.key === "Escape" && e.isTrusted) {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab" || !panelRef.current) return;
      // Focus trap sama seperti ModalShell: Tab tidak boleh
      // lari ke halaman di belakang drawer.
      const focusables = Array.from(
        panelRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.getClientRects().length > 0);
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
    window.addEventListener("keydown", onKeyDown, true);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.focus({ preventScroll: true });
    // Background inert: saudara portal drawer di <body>.
    const root = panelRef.current?.parentElement ?? null;
    const inertTargets = Array.from(document.body.children).filter(
      (el): el is HTMLElement => el instanceof HTMLElement && el !== root,
    );
    const wasInert = inertTargets.map((el) => el.inert);
    inertTargets.forEach((el) => { el.inert = true; });
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      document.body.style.overflow = prevOverflow;
      inertTargets.forEach((el, i) => { el.inert = wasInert[i]; });
      if (previouslyFocused?.isConnected) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, []);

  if (typeof document === "undefined") return null;
  const placement =
    side === "bottom"
      ? "inset-x-0 bottom-0 max-h-[85dvh] rounded-t-lg border-t"
      : side === "left"
        ? "inset-y-0 left-0 w-80 max-w-[85vw] border-r"
        : "inset-y-0 right-0 w-80 max-w-[85vw] border-l";
  return createPortal(
    <div className="fixed inset-0 z-drawer" role="dialog" aria-modal="true" aria-label={title}>
      <button
        type="button"
        aria-label={closeLabel}
        className="aks-backdrop aks-fade-in absolute inset-0 h-full w-full cursor-default"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        className={`aks-drawer-panel ${side === "bottom" ? "aks-sheet-in" : side === "left" ? "aks-slide-left-in" : "aks-slide-right-in"} absolute ${placement} overflow-y-auto overscroll-contain border-ink/10 bg-white/90 p-5 backdrop-blur-xl pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-lift outline-none dark:border-white/10 dark:bg-graphite-surface/90 ${panelClassName}`}
      >
        <div className="flex items-start justify-between gap-4">
          <h2 className="aks-dialog-title min-w-0">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            className="aks-icon-btn -mr-2 -mt-2 shrink-0"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <div className="mt-3">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

/* ------------------------------------------------------------------ */
/* Popover                                                             */
/* ------------------------------------------------------------------ */

export function Popover({
  label,
  trigger,
  align = "start",
  panelClassName = "w-72 max-w-[calc(100vw-32px)]",
  children,
}: {
  label: string;
  /** Rendered inside the trigger button; keep it text/icon only. */
  trigger: ReactNode;
  align?: "start" | "end";
  panelClassName?: string;
  children: ReactNode | ((close: () => void) => ReactNode);
}) {
  const [open, setOpen] = useState(false);
  // Closing keeps the panel mounted for the 160ms exit animation
  // (aks-menu-out); reopening cancels the pending unmount.
  const [closing, setClosing] = useState(false);
  const closeTimer = useRef<number | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => {
    setClosing((was) => {
      if (was) return was;
      closeTimer.current = window.setTimeout(() => {
        setOpen(false);
        setClosing(false);
      }, 160);
      return true;
    });
  }, []);
  const toggle = useCallback(() => {
    if (open && !closing) {
      close();
      return;
    }
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    setClosing(false);
    setOpen(true);
  }, [open, closing, close]);
  useEffect(
    () => () => {
      if (closeTimer.current) window.clearTimeout(closeTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        close();
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      // Escape sintetis (tap) bukan perintah tutup.
      if (e.key === "Escape" && e.isTrusted) close();
    }
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, close]);

  return (
    <div ref={rootRef} className="relative inline-block">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open && !closing}
        onClick={toggle}
        className="aks-btn-secondary"
      >
        {trigger}
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={label}
          className={`aks-popover ${closing ? "aks-menu-out" : ""} aks-panel aks-menu-panel absolute top-[calc(100%+8px)] z-popover p-4 ${
            align === "end" ? "right-0" : "left-0"
          } ${panelClassName}`}
        >
          {typeof children === "function" ? children(close) : children}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* AccordionPanel — smooth open/close disclosure body                  */
/* ------------------------------------------------------------------ */

/**
 * Animated accordion body (2026-12-20): content stays mounted so
 * closing springs shut instead of snapping, and is inert +
 * aria-hidden while shut so nothing inside is reachable. The
 * grid-rows animation lives in globals.css (.aks-accordion).
 */
export function AccordionPanel({
  open,
  id,
  className = "",
  children,
}: {
  open: boolean;
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      id={id}
      data-open={open}
      inert={!open}
      className="aks-accordion"
    >
      <div className={className}>{children}</div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Alert                                                               */
/* ------------------------------------------------------------------ */

export type AlertTone = "info" | "success" | "warning" | "danger";

export function Alert({
  tone = "info",
  className = "",
  children,
}: {
  tone?: AlertTone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={`aks-alert aks-alert-${tone} ${className}`}
    >
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* StateBlock — empty / login / error / loading, one frame             */
/* ------------------------------------------------------------------ */

export interface StateAction {
  label: string;
  href?: string;
  onClick?: () => void;
}

export function StateBlock({
  kind = "empty",
  title,
  description,
  primary,
  secondary,
  compact = false,
  leading,
  children,
  className = "",
}: {
  kind?: "empty" | "login" | "error" | "loading";
  title: string;
  description?: ReactNode;
  primary?: StateAction;
  secondary?: StateAction;
  compact?: boolean;
  /** Optional illustration node, left of the text. */
  leading?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  if (kind === "loading") {
    return (
      <div
        role="status"
        aria-label={title}
        aria-busy="true"
        className={`py-6 ${className}`}
      >
        <span className="sr-only">{title}</span>
        <div aria-hidden="true" className="max-w-md space-y-3">
          <div className="aks-skeleton h-6 w-2/5" />
          <div className="aks-skeleton h-4 w-full" />
          <div className="aks-skeleton h-4 w-4/6" />
        </div>
      </div>
    );
  }
  const action = (a: StateAction, cls: string) =>
    a.href ? (
      <Link href={a.href} className={cls}>
        {a.label}
      </Link>
    ) : (
      <button type="button" onClick={a.onClick} className={cls}>
        {a.label}
      </button>
    );
  return (
    <div
      role={kind === "error" ? "alert" : undefined}
      className={`aks-state ${compact ? "aks-state-compact" : ""} ${className}`}
    >
      <div className="flex flex-wrap items-center gap-4">
        {leading}
        <div className="min-w-0 flex-1 basis-56">
          <p className="aks-empty-title">{title}</p>
          {description && <p className="aks-empty-sub">{description}</p>}
        </div>
      </div>
      {children}
      {(primary || secondary) && (
        <div className="aks-state-actions">
          {secondary && action(secondary, "aks-btn-secondary")}
          {primary && action(primary, "aks-btn-primary")}
        </div>
      )}
    </div>
  );
}

/** The one empty state (alias kept for readable call sites). */
export function EmptyState(props: Omit<Parameters<typeof StateBlock>[0], "kind">) {
  return <StateBlock kind="empty" {...props} />;
}

/** The one loading state: skeleton rows + sr-only status label. */
export function LoadingState({
  label,
  className = "",
}: {
  label: string;
  className?: string;
}) {
  return <StateBlock kind="loading" title={label} className={className} />;
}

/* ------------------------------------------------------------------ */
/* PageHeader                                                          */
/* ------------------------------------------------------------------ */

export function PageHeader({
  kicker,
  title,
  sub,
  actions,
  className = "",
}: {
  /** Small label above the title; must not repeat the title. */
  kicker?: string;
  title: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header className={`aks-page-header ${className}`}>
      <div className="aks-page-header-row">
        <div className="min-w-0">
          {kicker && <p className="aks-kicker">{kicker}</p>}
          <h1 className="aks-page-title break-words">{title}</h1>
          {sub && <p className="aks-page-sub">{sub}</p>}
        </div>
        {actions && (
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        )}
      </div>
    </header>
  );
}

/* ------------------------------------------------------------------ */
/* Badge                                                               */
/* ------------------------------------------------------------------ */

export type BadgeTone = "success" | "warning" | "danger" | "ice" | "muted";

export function Badge({
  tone = "muted",
  children,
}: {
  tone?: BadgeTone;
  children: ReactNode;
}) {
  return <span className={`aks-badge aks-badge-${tone}`}>{children}</span>;
}
