"use client";

// ReportButton: one quiet text action + reason form in a modal
// (ModalShell: portal, Esc/backdrop close, focus trap + return)
// for comments, novels, chapters, and user profiles
// (POST /api/v1/reports). Dulu form-nya popover/inline yang
// gampang kepotong tepi layar HP dan menggeser layout; sekarang
// modal di semua permukaan. Logged-out readers get a login link
// with a return path instead of a form that would 401. Mounted
// on the novel detail page and on reader comments; chapter
// mounting can reuse it as-is:
//   <ReportButton targetType="chapter" targetId={chapter.id} />

import Link from "@/components/LocaleLink";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ModalShell } from "@/components/ModalShell";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { submitReport, type ReportTargetType } from "@/lib/platformApi";

function ReportIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" className="h-4 w-4 shrink-0 text-danger dark:text-danger-bright">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v6" />
      <path d="M12 16.5h.01" />
    </svg>
  );
}

export function ReportButton({
  targetType,
  targetId,
  className = "",
  withIcon = false,
  onDark = false,
  menuItem = false,
  label,
  controlledOpen,
  onOpenChange,
}: {
  targetType: ReportTargetType;
  targetId: string;
  className?: string;
  withIcon?: boolean;
  /** Render the trigger as a ⋯ menu row (novel detail header). */
  menuItem?: boolean;
  /** Trigger text override (e.g. "Laporkan profil" on a profile). */
  label?: string;
  /** Controlled form visibility (menu closes, form opens). */
  controlledOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /**
   * Trigger sits on a dark ground in both themes (novel detail
   * anime header backdrop): white trigger text. The form itself
   * is a modal now, so it needs no anchor positioning.
   */
  onDark?: boolean;
}) {
  const { t } = useI18n();
  const { user } = useAuth();
  const pathname = usePathname();
  const [innerOpen, setInnerOpen] = useState(false);
  const open = controlledOpen ?? innerOpen;
  const setOpen = (v: boolean) => {
    setInnerOpen(v);
    onOpenChange?.(v);
  };
  const [reason, setReason] = useState("");
  const [state, setState] = useState<
    "idle" | "sending" | "sent" | "error" | "tooShort"
  >("idle");
  const reasonRef = useRef<HTMLTextAreaElement>(null);

  // ModalShell focuses its panel on mount; move focus into the
  // reason field once the modal is up so typing can start at
  // once (focus still returns to the trigger on close).
  useEffect(() => {
    if (open && state !== "sent") {
      reasonRef.current?.focus({ preventScroll: true });
    }
  }, [open, state]);

  const triggerClass = onDark
    ? "text-white/75 hover:text-white"
    : "text-ink/55 hover:text-ice-deep dark:text-white/55 dark:hover:text-ice-bright";
  const triggerButtonClass = menuItem
    ? `flex min-h-[44px] w-full items-center gap-2.5 rounded-md px-2.5 text-left text-sm font-semibold text-danger transition-colors duration-150 hover:bg-danger-soft dark:text-danger-bright dark:hover:bg-danger/10 ${className}`
    : `inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold underline-offset-4 transition hover:underline ${triggerClass} ${className}`;

  if (state === "sent") {
    return (
      <p
        role="status"
        className={`min-w-0 basis-full text-sm font-semibold sm:basis-auto ${
          onDark ? "text-ice-bright" : "text-ice-deep dark:text-ice-bright"
        } ${className}`}
      >
        {t.reportSent}
      </p>
    );
  }

  if (!user) {
    return (
      <Link
        href={`/login?next=${encodeURIComponent(pathname)}`}
        className={triggerButtonClass}
      >
        {withIcon && <ReportIcon />}
        {label ?? t.report}
      </Link>
    );
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (reason.trim().length < 10) {
      setState("tooShort");
      return;
    }
    setState("sending");
    try {
      await submitReport({ targetType, targetId, reason: reason.trim() });
      // Sent replaces the modal with the status line in place;
      // deliberately no setOpen(false) here — a controlled
      // parent would unmount this instance and the confirmation
      // would never be seen.
      setState("sent");
    } catch {
      setState("error");
    }
  }

  return (
    <>
      {/* Trigger stays mounted while the modal is open so
          ModalShell can return focus to it on close. */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={triggerButtonClass}
      >
        {withIcon && <ReportIcon />}
        {label ?? t.report}
      </button>
      {open && (
        <ModalShell
          label={t.reportTitle}
          onClose={() => setOpen(false)}
          closeDisabled={state === "sending"}
          closeOnBack
        >
          <h2 className="aks-dialog-title">{t.reportTitle}</h2>
          <form onSubmit={onSubmit} className="mt-3">
            <label
              htmlFor={`report-reason-${targetType}-${targetId}`}
              className="aks-label"
            >
              {t.reportReasonLabel}
            </label>
            <textarea
              ref={reasonRef}
              id={`report-reason-${targetType}-${targetId}`}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value.slice(0, 1000));
                if (state === "tooShort" || state === "error") setState("idle");
              }}
              placeholder={t.reportReasonPlaceholder}
              rows={4}
              className="aks-input"
            />
            {state === "tooShort" && (
              <p role="alert" className="mt-1.5 text-sm font-semibold text-danger dark:text-danger-bright">
                {t.reportReasonTooShort}
              </p>
            )}
            {state === "error" && (
              <p role="alert" className="mt-1.5 text-sm font-semibold text-danger dark:text-danger-bright">
                {t.reportError}
              </p>
            )}
            <div className="mt-5 flex gap-2.5">
              <button
                type="button"
                disabled={state === "sending"}
                onClick={() => setOpen(false)}
                className="aks-btn-secondary flex-1"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                disabled={state === "sending"}
                className="aks-btn-primary flex-1"
              >
                {state === "sending" ? t.submitting : t.reportSubmit}
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </>
  );
}
