"use client";

// Shared marketplace UI pieces: labels, badges, terms line, error mapping.
// Style: white + ice blue in light mode, graphite gray + ice blue in dark.

import { Alert, StateBlock } from "@/components/UiPrimitives";
import { useSlidingIndicator } from "@/components/SlidingIndicator";
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useStudioHost } from "@/components/useStudioHost";
import { ApiError } from "@/lib/api";
import { chapterTooShortDetail } from "@/lib/chapterPublish";
import { formatCount, formatDecimal, useI18n, type Dict, type UiLanguage } from "@/lib/i18n";
import type {
  BidStatus,
  ContractStatus,
  JobStatus,
  JobType,
  MilestoneStatus,
  Rating,
  Scheme,
  Terms,
} from "@/lib/marketplace";

export const inputClass = "aks-input";
/** Filter selects share the one input style (40px, hairline);
 *  the chevron comes from the global select rule in globals.css,
 *  so no inline SVG copy to drift out of sync. */
export const filterSelectClass = "aks-input font-semibold";
export const labelClass = "aks-label";
export const primaryButtonClass = "aks-btn-primary";
export const secondaryButtonClass = "aks-btn-secondary";
export const ghostButtonClass = "aks-btn-ghost";
// Dead aliases removed 2026-12-16 (dangerButtonClass, pillClass,
// pillActiveClass, smallButtonClass, iconButtonClass, cardPadClass
// had zero usages): write the aks-* class directly, or use
// UiPrimitives. The aliases above survive only because hundreds of
// call sites import them; new code writes aks-btn-*/aks-input.

/**
 * Underline tabs (audit UI konsistensi 2026-12-16): satu pola tab
 * untuk Pekerjaan (Lowongan|Talenta) dan Kontrak
 * (Pekerjaan|Pesan|Dokumen) — sama rupa dengan sub-tab Studio.
 * Panel tetap mounted (hidden) supaya form/pesan tak hilang saat
 * pindah tab. Panah kiri/kanan berpindah tab.
 */
export function UnderlineTabs<T extends string>({
  idPrefix,
  label,
  tabs,
  active,
  onChange,
  trailing,
  fullWidth = false,
  variant = "underline",
}: {
  idPrefix: string;
  label: string;
  tabs: readonly { key: T; label: string; icon?: string }[];
  active: T;
  onChange: (key: T) => void;
  /** Ikon aksi di ujung kanan baris tab (filter/search tab aktif,
   *  Maulana 2026-12-17). Tanpa prop ini tampilan persis seperti
   *  sebelumnya (Kontrak tidak berubah). */
  trailing?: ReactNode;
  /** Tab rata selebar halaman (Rizieq 2026-12-18, Studio Penulis):
   *  tiap tab sama lebar mengisi penuh kolom konten, ikon+label
   *  rata tengah, indikator aktif selebar tabnya. Tanpa prop ini
   *  tab selebar isinya rata kiri seperti sebelumnya, jadi
   *  Job/Event/Chat/Kontrak tidak berubah. */
  fullWidth?: boolean;
  /** Pill melayang (Rizieq 2026-12-20, Event varian A): bar
   *  rounded-full berbingkai + bayangan, tab aktif ice blue
   *  terisi, trailing filter/search di kanan dalam bar yang
   *  sama. Default underline: pemakai lain tidak berubah. */
  variant?: "underline" | "pill";
}) {
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);
  // Sliding indicator (2026-12-20): the active pill/underline is
  // one measured element sprung between tabs, not a background
  // snapping on/off per button.
  const activeIndex = Math.max(0, tabs.findIndex((tab) => tab.key === active));
  const slide = useSlidingIndicator(activeIndex);
  const indicator =
    variant === "pill" ? (
      <span
        aria-hidden="true"
        className="aks-slide-indicator pointer-events-none absolute left-0 top-0 rounded-full bg-ice-calm shadow-card"
        style={slide.indicatorStyle}
      />
    ) : (
      <span
        aria-hidden="true"
        className="aks-slide-indicator pointer-events-none absolute bottom-0 left-0 h-[2px] rounded-full bg-ice-calm dark:bg-ice"
        style={
          slide.box
            ? {
                transform: `translateX(${slide.box.x}px)`,
                width: slide.box.w,
                opacity: 1,
                transition: slide.ready ? undefined : "none",
              }
            : { opacity: 0, transition: "none" }
        }
      />
    );
  const onKeyDown = (event: KeyboardEvent, index: number) => {
    let next: number | null = null;
    if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft")
      next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    if (next === null) return;
    event.preventDefault();
    onChange(tabs[next].key);
    buttonRefs.current[next]?.focus();
  };
  const tabButtons = tabs.map((tab, index) => {
    const isActive = tab.key === active;
    return (
      <button
        key={tab.key}
        ref={(el) => {
          buttonRefs.current[index] = el;
          slide.itemRef(index)(el);
        }}
        type="button"
        role="tab"
        id={`${idPrefix}-tab-${tab.key}`}
        aria-selected={isActive}
        aria-controls={`${idPrefix}-panel-${tab.key}`}
        tabIndex={isActive ? 0 : -1}
        onClick={() => onChange(tab.key)}
        onKeyDown={(event) => onKeyDown(event, index)}
        className={
          variant === "pill"
            ? `relative z-10 inline-flex min-h-[44px] min-w-0 flex-1 basis-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-1 text-[13px] font-bold transition min-[420px]:text-sm ${fullWidth ? "sm:px-4" : "sm:flex-none sm:px-4"} ${
                isActive
                  ? "text-white"
                  : "text-ink/60 hover:bg-ink/[0.05] hover:text-ink dark:text-white/60 dark:hover:bg-white/10 dark:hover:text-white"
              }`
            : `relative z-10 -mb-px inline-flex min-h-[44px] items-center gap-1 whitespace-nowrap border-b-2 text-sm sm:gap-1.5 sm:px-3.5 transition ${
                fullWidth
                  ? "min-w-0 flex-1 basis-0 justify-center px-1 text-center"
                  : "shrink-0 px-2.5"
              } ${
                isActive
                  ? "border-transparent font-semibold text-ice-deep dark:text-ice-bright"
                  : "border-transparent font-semibold text-ink/60 hover:border-ink/25 hover:text-ink dark:text-white/60 dark:hover:border-white/25 dark:hover:text-white"
              }`
        }
      >
        {tab.icon && (
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`h-[18px] w-[18px] shrink-0 ${
              // With trailing filter/search icons pinned right, the
              // decorative tab icons are what pushes the second tab
              // off a 320px phone (Berlangsung|Mendatang + 2x44px
              // toolbar > 288px content): drop them under 420px so
              // both labels stay fully visible, no sideways scroll.
              trailing ? "hidden min-[420px]:block" : ""
            }`}
          >
            <path d={tab.icon} />
          </svg>
        )}
        {tab.label}
      </button>
    );
  });
  if (variant === "pill") {
    return (
      <div className="flex items-center gap-1 rounded-full border border-ink/10 bg-white p-1.5 shadow-card dark:border-white/10 dark:bg-graphite-surface">
        <div
          ref={slide.containerRef}
          role="tablist"
          aria-label={label}
          className="aks-no-scrollbar relative flex min-w-0 flex-1 gap-1 overflow-x-auto overflow-y-hidden"
        >
          {indicator}
          {tabButtons}
        </div>
        {trailing && (
          <div className="flex shrink-0 items-center gap-1">{trailing}</div>
        )}
      </div>
    );
  }
  if (!trailing) {
    return (
      <div
        ref={slide.containerRef}
        role="tablist"
        aria-label={label}
        className={`relative flex border-b border-ink/10 dark:border-white/10 ${
          fullWidth
            ? "w-full gap-0"
            : "aks-no-scrollbar gap-1 overflow-x-auto overflow-y-hidden"
        }`}
      >
        {indicator}
        {tabButtons}
      </div>
    );
  }
  return (
    <div className="flex items-stretch border-b border-ink/10 dark:border-white/10">
      <div
        ref={slide.containerRef}
        role="tablist"
        aria-label={label}
        className={`relative -mb-px flex min-w-0 flex-1 ${
          fullWidth ? "gap-0" : "aks-no-scrollbar gap-1 overflow-x-auto overflow-y-hidden"
        }`}
      >
        {indicator}
        {tabButtons}
      </div>
      <div className="flex shrink-0 items-center">{trailing}</div>
    </div>
  );
}

/**
 * Ikon filter + search di ujung kanan navbar tab (Maulana,
 * 2026-12-17): mengontrol tab yang sedang aktif saja. Panel
 * filter/form search tetap dirender pemakai di bawah navbar.
 */
export function TabToolbarIcons({
  filterLabel,
  searchLabel,
  filterOpen,
  searchOpen,
  hasFilters,
  onToggleFilter,
  onToggleSearch,
  pill = false,
}: {
  filterLabel: string;
  searchLabel: string;
  filterOpen: boolean;
  searchOpen: boolean;
  hasFilters: boolean;
  onToggleFilter: () => void;
  onToggleSearch: () => void;
  /** Tombol bulat penuh di dalam pill tab bar Event. */
  pill?: boolean;
}) {
  const icon = (d: string) => (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-5 w-5 shrink-0"
    >
      <path d={d} />
    </svg>
  );
  const activeClass =
    "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright";
  return (
    <>
      <button
        type="button"
        onClick={onToggleFilter}
        aria-expanded={filterOpen}
        aria-label={filterLabel}
        title={filterLabel}
        className={`aks-icon-btn relative ${pill ? "h-11 w-11 rounded-full border border-ink/10 dark:border-white/10" : "h-11 w-11"} ${filterOpen || hasFilters ? activeClass : ""}`}
      >
        {icon("M4 5h16M7 12h10M10 19h4")}
        {hasFilters && (
          <span
            aria-hidden="true"
            className="absolute right-2 top-2 h-2 w-2 rounded-full bg-ice-calm dark:bg-ice"
          />
        )}
      </button>
      <button
        type="button"
        onClick={onToggleSearch}
        aria-expanded={searchOpen}
        aria-label={searchLabel}
        title={searchLabel}
        className={`aks-icon-btn ${pill ? "h-11 w-11 rounded-full border border-ink/10 dark:border-white/10" : "h-11 w-11"} ${searchOpen ? activeClass : ""}`}
      >
        {icon("M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm9 16-3.8-3.8")}
      </button>
    </>
  );
}

/** Panel tab: tetap mounted, disembunyikan saat tab lain aktif. */
export function TabPanel({
  idPrefix,
  tabKey,
  active,
  children,
}: {
  idPrefix: string;
  tabKey: string;
  active: string;
  children: ReactNode;
}) {
  return (
    <div
      role="tabpanel"
      id={`${idPrefix}-panel-${tabKey}`}
      aria-labelledby={`${idPrefix}-tab-${tabKey}`}
      hidden={tabKey !== active}
    >
      {children}
    </div>
  );
}

/** Localized language name for an ISO code, e.g. "ja" -> "Jepang"/"Japanese". */
export function languageName(
  code: string | null | undefined,
  lang: UiLanguage,
): string {
  // A job payload without a language must degrade to an em dash,
  // never crash the whole marketplace list (audit 2026-12-16).
  if (!code) return "—";
  try {
    return (
      new Intl.DisplayNames([lang === "id" ? "id-ID" : "en-US"], {
        type: "language",
      }).of(code) ?? code.toUpperCase()
    );
  } catch {
    return code.toUpperCase();
  }
}

export function typeLabel(t: Dict, type: JobType): string {
  return type === "editor" ? t.mpTypeEditor : t.mpTypeTranslation;
}

export function schemeLabel(t: Dict, scheme: Scheme): string {
  switch (scheme) {
    case "direct":
      return t.mpSchemeDirect;
    case "revenue_share":
      return t.mpSchemeRevenueShare;
    case "bidding":
      return t.mpSchemeBidding;
  }
}

export function jobStatusLabel(t: Dict, status: JobStatus): string {
  switch (status) {
    case "open":
      return t.mpStatusOpen;
    case "filled":
      return t.mpStatusFilled;
    case "cancelled":
      return t.mpStatusCancelled;
  }
}

export function bidStatusLabel(t: Dict, status: BidStatus): string {
  switch (status) {
    case "pending":
      return t.mpBidStatusPending;
    case "accepted":
      return t.mpBidStatusAccepted;
    case "rejected":
      return t.mpBidStatusRejected;
    case "withdrawn":
      return t.mpBidStatusWithdrawn;
  }
}

export function contractStatusLabel(t: Dict, status: ContractStatus): string {
  switch (status) {
    case "active":
      return t.ctStatusActive;
    case "completed":
      return t.ctStatusCompleted;
    case "cancelled":
      return t.ctStatusCancelled;
    case "disputed":
      return t.ctStatusDisputed;
    case "payment_failed":
      return t.ctStatusPaymentFailed;
  }
}

export function milestoneStatusLabel(t: Dict, status: MilestoneStatus): string {
  switch (status) {
    case "delivered":
      return t.ctMilestoneDelivered;
    case "accepted":
      return t.ctMilestoneAccepted;
    case "rejected":
      return t.ctMilestoneRejected;
  }
}

type Tone = "green" | "navy" | "ice" | "red" | "muted";

const TONE_CLASSES: Record<Tone, string> = {
  green: "aks-badge-success",
  navy: "bg-ice-soft dark:bg-white/10 text-ink dark:text-white",
  ice: "aks-badge-ice",
  red: "aks-badge-danger",
  muted: "aks-badge-muted",
};

export function StatusBadge({ label, tone }: { label: string; tone: Tone }) {
  return (
    <span
      className={`aks-badge ${TONE_CLASSES[tone]}`}
    >
      {label}
    </span>
  );
}

export function jobStatusTone(status: JobStatus): Tone {
  return status === "open" ? "green" : status === "filled" ? "navy" : "muted";
}

export function contractStatusTone(status: ContractStatus): Tone {
  switch (status) {
    case "active":
      return "green";
    case "completed":
      return "navy";
    case "disputed":
    case "payment_failed":
      return "red";
    case "cancelled":
      return "muted";
  }
}

export function bidStatusTone(status: BidStatus): Tone {
  switch (status) {
    case "pending":
      return "ice";
    case "accepted":
      return "green";
    case "rejected":
      return "red";
    case "withdrawn":
      return "muted";
  }
}

export function milestoneStatusTone(status: MilestoneStatus): Tone {
  switch (status) {
    case "delivered":
      return "ice";
    case "accepted":
      return "green";
    case "rejected":
      return "red";
  }
}

/** "50 koin / 1.000 kata · 20% bagi hasil · 5 koin / bulan retainer" */
export function termsText(t: Dict, terms: Terms, lang: UiLanguage = "id"): string {
  const parts: string[] = [];
  if (terms.pricePer1000Words !== null) {
    parts.push(`${formatCount(terms.pricePer1000Words, lang)} ${t.mpPer1000}`);
  }
  if (terms.revenueSharePercent !== null) {
    parts.push(`${terms.revenueSharePercent}% ${t.mpRevenueShare}`);
  }
  if (terms.retainerCoinsPerMonth !== null && terms.retainerCoinsPerMonth > 0) {
    parts.push(`${formatCount(terms.retainerCoinsPerMonth, lang)} ${t.mpRetainerPerMonth}`);
  }
  return parts.join(" · ");
}

/** Milestone reject category -> localized label (never raw "accuracy"). */
export function rejectCategoryLabel(t: Dict, category: string): string {
  switch (category) {
    case "accuracy":
      return t.ctRejectCatAccuracy;
    case "terminology":
      return t.ctRejectCatTerminology;
    case "fluency":
      return t.ctRejectCatFluency;
    case "format":
      return t.ctRejectCatFormat;
    case "other":
      return t.ctRejectCatOther;
    default:
      return category;
  }
}

export function RatingText({ rating }: { rating: Rating }) {
  const { t, lang } = useI18n();
  if (rating.count === 0) return <span>{t.mpNoRating}</span>;
  return (
    <span>
      {`★ ${formatDecimal(rating.average, lang)} (${formatCount(rating.count, lang)} ${t.mpReviews})`}
    </span>
  );
}

/** Server error code from an ApiError, or null for network/other failures. */
export function errorCode(err: unknown): string | null {
  if (err instanceof ApiError && typeof err.data.error === "string") {
    return err.data.error;
  }
  return null;
}

/** Human-readable, localized message for a marketplace API failure. */
export function marketplaceErrorMessage(t: Dict, err: unknown): string {
  const code = errorCode(err);
  if (code === null) {
    // Network failure / timeout / abort — API unreachable.
    return err instanceof ApiError ? t.errGeneric : t.errApiDown;
  }
  switch (code) {
    case "capability_required":
      return t.errCapabilityRequired;
    case "insufficient_balance":
      return t.errInsufficientBalance;
    case "already_rated":
      return t.errAlreadyRated;
    case "not_found":
    case "job_not_found":
    case "contract_not_found":
    case "bid_not_found":
      return t.errNotFound;
    case "novel_not_found":
      return t.errNovelNotFound;
    case "forbidden":
    case "not_your_novel":
    case "not_a_party":
      return t.errForbidden;
    case "unauthorized":
    case "no_refresh_token":
    case "invalid_token":
    case "session_expired":
      return t.errUnauthorized;
    case "staff_console_only":
      return t.errStaffConsoleOnly;
    case "job_not_open":
    case "job_closed":
      return t.errJobNotOpen;
    case "already_bid":
    case "duplicate_bid":
      return t.errAlreadyBid;
    case "contract_not_active":
      return t.errContractNotActive;
    case "invalid_state":
      // 409 state conflict (e.g. accepting a milestone that is no
      // longer "delivered") — NOT a form-validation problem, so it
      // must not fall into the invalid* -> errValidation bucket.
      return t.errInvalidState;
    case "revisions_exhausted":
      return t.errRevisionsExhausted;
    case "sketch_not_approved":
      return t.errSketchNotApproved;
    case "extension_pending":
      return t.errExtensionPending;
    case "already_accepted":
      return t.errAlreadyAccepted;
    case "chapter_too_short": {
      // Publish floor (700 words) hit on milestone acceptance:
      // name the actual counts the server sent, never a bare code.
      const detail = chapterTooShortDetail(err);
      return detail ? `${t.errChapterTooShort} ${detail}` : t.errChapterTooShort;
    }
    default:
      // Never append the raw machine code: readers saw
      // "Terjadi kesalahan (staff_console_only)" in the audit.
      if (code.startsWith("invalid") || code.startsWith("validation")) {
        return t.errValidation;
      }
      return t.errGeneric;
  }
}

export function LoginPrompt({
  next,
  redirect = false,
  title,
  description,
}: {
  next: string;
  /** Why login is needed, shown instead of an unexplained redirect. */
  title?: string;
  description?: string;
  /** Account-only surfaces (Event/Studio/Kontrak/post job): guests
   *  go straight to login like the nav does, instead of landing on
   *  an empty shell/prompt when opening the URL directly. The
   *  prompt below stays as the no-JS/slow fallback. */
  redirect?: boolean;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();
  useEffect(() => {
    if (redirect) router.replace(localizedHref(`/login?next=${encodeURIComponent(next)}`));
  }, [redirect, next, router, localizedHref]);
  return (
    <StateBlock
      kind="login"
      title={title ?? t.mpLoginRequired}
      description={description ?? t.noAccount}
      className="mx-auto my-16 max-w-md"
      primary={{
        label: t.login,
        href: `/login?next=${encodeURIComponent(next)}`,
      }}
      secondary={{
        label: t.register,
        href: `/register?next=${encodeURIComponent(next)}`,
      }}
    />
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t } = useI18n();
  return (
    <Alert tone="danger" className="mt-6">
      <p>{message}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="aks-btn-danger mt-3 bg-white dark:bg-transparent">
          {t.retry}
        </button>
      )}
    </Alert>
  );
}

export function SuccessBox({ message }: { message: string }) {
  return (
    <Alert tone="success" className="mt-6">
      {message}
    </Alert>
  );
}
