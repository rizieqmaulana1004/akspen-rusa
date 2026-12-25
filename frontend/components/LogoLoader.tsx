"use client";

// Novelovia loading rule (Maulana, 2026-12-17):
//   navigation / route load -> LoadingOverlay: blurred overlay +
//                              AKSPEN RUSA logo + "Memuat..." below
//                              (never a small spinner beside nav
//                              text)
//   full-area load          -> PageLoader (logo + label)
//   in-panel / list load    -> skeleton rows shaped like the
//                              content (SkeletonLines here, or
//                              LoadingState in UiPrimitives) with
//                              an sr-only status label
// LogoMark is theme-aware (graphite light, white dark).

import { LogoMark } from "@/components/Logo";
import { useI18n } from "@/lib/i18n";

export function LogoLoader({
  className = "h-20 w-20",
  label,
}: {
  className?: string;
  label?: string;
}) {
  const { t } = useI18n();
  // Callers pass dict strings that already end in "…" — strip it so
  // the rendered label never doubles up ("Memuat editor……").
  const text = (label ?? t.mpLoading).replace(/…|\.\.\./g, "");
  return (
    <span
      role="status"
      aria-label={label ?? t.mpLoading}
      className="inline-flex flex-col items-center gap-2"
    >
      <LogoMark className={className} />
      {label !== "" && (
        <span className="text-sm font-semibold text-ink/60 dark:text-white/60">
          {text}…
        </span>
      )}
    </span>
  );
}

/** Full-area centered loader for route/data loading states. */
export function PageLoader({ label }: { label?: string }) {
  return (
    <div className="flex min-h-[calc(100dvh-3.5rem)] items-center justify-center py-16" aria-busy="true">
      <LogoLoader label={label} />
    </div>
  );
}

/**
 * Navigation pending overlay: the page behind goes slightly
 * blurred under a translucent wash, AKSPEN RUSA logo centered with
 * "Memuat..." underneath. Visual only (pointer-events-none) so it
 * can never trap the tap that started the navigation.
 */
export function LoadingOverlay({ label }: { label?: string }) {
  const { t } = useI18n();
  const text = (label ?? t.mpLoading).replace(/…|\.\.\./g, "");
  return (
    <div
      role="status"
      aria-label={label ?? t.mpLoading}
      aria-busy="true"
      className="pointer-events-none fixed inset-0 z-toast flex flex-col items-center justify-center gap-3 bg-white/45 backdrop-blur-[3px] dark:bg-black/45"
    >
      <LogoMark className="h-20 w-20 animate-pulse" />
      <span className="text-sm font-semibold text-ink/70 dark:text-white/70">
        {text}...
      </span>
    </div>
  );
}

const SKELETON_WIDTHS = ["w-2/5", "w-3/5", "w-1/2", "w-2/3"];

/**
 * In-panel loading state: label + skeleton bars in the same style
 * as StudioUi's LoadingCards, for panels/forms too small for the logo.
 */
export function SkeletonLines({
  label,
  lines = 3,
  className = "",
}: {
  label?: string;
  lines?: number;
  className?: string;
}) {
  const { t } = useI18n();
  const text = label ?? t.mpLoading;
  return (
    <div role="status" aria-label={text} aria-busy="true" className={className}>
      <span className="sr-only">{text}</span>
      <div aria-hidden="true" className="space-y-2.5">
        {Array.from({ length: lines }, (_, i) => (
          <div
            key={i}
            className={`aks-skeleton h-3.5 ${SKELETON_WIDTHS[i % SKELETON_WIDTHS.length]}`}
          />
        ))}
      </div>
    </div>
  );
}
