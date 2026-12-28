"use client";

// Shared admin UI: the one console shell for every /admin surface
// (single nav: desktop collapsible column, phone bottom bar +
// sheet), client-side role guard (UX only — the API enforces the
// employee / owner permission matrix on every endpoint), role
// badges, list-detail/form-sheet primitives, and localized admin
// error messages. Flat ice blue / graphite, no gradients.

import Link from "@/components/LocaleLink";
import { usePathname } from "next/navigation";
import { stripLocalePrefix } from "@/lib/locale";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  ApiError,
  isAdminRole,
  type Role,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n, type Dict, type UiLanguage } from "@/lib/i18n";
import { ErrorBox, errorCode, primaryButtonClass, secondaryButtonClass } from "@/components/MarketplaceUi";
import { ModalShell } from "@/components/ModalShell";
import { useConfirm } from "@/components/ConfirmDialog";
import {
  adminSectionHref,
  isAdminSection,
  type AdminSectionKey,
} from "@/lib/adminRoutes";
import { computeAdminBadges } from "@/lib/adminBadges";
import {
  fetchAdminDashboard,
} from "@/lib/adminConsoleApi";
import {
  adminOverview,
  adminPlagiarismOpenCount,
} from "@/lib/platformApi";
import { adminOpenPostReportCount } from "@/lib/postsApi";

// AKSPEN roles only (2026-12-25): a member is Pembaca +
// Penulis. Inherited worker/partner roles in backend payloads
// never label themselves — they read as Pembaca here.
export function roleLabel(t: Dict, role: Role): string {
  switch (role) {
    case "creator":
    case "author":
      return t.roleAuthor;
    case "admin":
      return t.roleAdmin;
    case "super_admin":
      return t.roleSuperAdmin;
    default:
      return t.roleReader;
  }
}

export type AdminBadgeTone = "green" | "navy" | "ice" | "red" | "muted";

const ADMIN_BADGE_TONES: Record<AdminBadgeTone, string> = {
  green:
    "bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200",
  navy: "bg-ice-soft text-navy dark:bg-white/10 dark:text-white",
  ice: "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright",
  red: "bg-danger-soft text-danger dark:bg-danger/15 dark:text-danger-bright",
  muted: "bg-ink/[0.06] text-ink/60 dark:bg-white/[0.08] dark:text-white/60",
};

/** Compact console badge (.aks-badge): small, flat, no ring box. */
export function AdminBadge({
  label,
  tone,
}: {
  label: string;
  tone: AdminBadgeTone;
}) {
  return (
    <span className={`aks-badge shrink-0 whitespace-nowrap ${ADMIN_BADGE_TONES[tone]}`}>
      {label}
    </span>
  );
}

export function RoleBadge({ role }: { role: Role }) {
  const { t } = useI18n();
  const tone: AdminBadgeTone =
    role === "super_admin" ? "ice" : role === "admin" ? "navy" : role === "author" ? "green" : "muted";
  return <AdminBadge label={roleLabel(t, role)} tone={tone} />;
}

/**
 * Simple user classification: Pembaca vs Penulis (the member
 * is both; "creator" in the payload is the writer). Staff stay
 * Admin/Super Admin.
 */
export function classificationLabel(
  t: Dict,
  classification: string,
): string {
  switch (classification) {
    case "creator":
    case "author":
      return t.roleAuthor;
    case "admin":
      return t.roleAdmin;
    case "super_admin":
      return t.roleSuperAdmin;
    default:
      return t.admClassReader;
  }
}

export function ClassificationBadge({
  classification,
}: {
  classification: string;
}) {
  const { t } = useI18n();
  const tone: AdminBadgeTone =
    classification === "super_admin"
      ? "ice"
      : classification === "admin"
        ? "navy"
        : classification === "creator"
          ? "green"
          : "muted";
  return (
    <AdminBadge label={classificationLabel(t, classification)} tone={tone} />
  );
}

/** Capability badge label: only Penulis exists in AKSPEN.
 *  Inherited worker/partner capabilities label nothing ("")
 *  and render sites filter them out. */
export function capabilityLabel(
  t: Dict,
  capability: string,
  _lang: UiLanguage = "id",
): string {
  switch (capability) {
    case "creator":
    case "author":
      return t.admCapAuthor;
    default:
      return "";
  }
}

/** Human-readable, localized message for an admin API failure. */
export function adminErrorMessage(t: Dict, err: unknown): string {
  const code = errorCode(err);
  if (code === null) {
    return err instanceof ApiError ? t.errGeneric : t.errApiDown;
  }
  switch (code) {
    case "cannot_change_own_role":
      return t.errCannotChangeOwnRole;
    case "cannot_suspend_self":
      return t.admErrSuspendSelf;
    case "cannot_change_own_partner":
      return t.admErrPartnerSelf;
    case "facet_has_tags":
      return t["admx.taxErrFacetHasTags"];
    case "tag_in_use":
      return t["admx.taxErrTagInUse"];
    // Console actions must explain themselves: these codes used to
    // collapse into a generic error + code, so a click looked dead
    // (audit konsol 2026-12-16).
    case "moderation_reason_required":
      return t["admx.errReasonRequired"];
    case "invalid_state":
      return t["admx.errInvalidState"];
    case "flag_not_found":
      return t["admx.errFlagNotFound"];
    case "content_not_found":
      return t["admx.errContentNotFound"];
    case "no_throttle_signal":
      return t["admx.errNoThrottleSignal"];
    case "timeout":
      return t["admx.errTimeout"];
    case "facet_exists":
      return t["admx.errFacetExists"];
    case "tag_exists":
      return t["admx.errTagExists"];
    case "facet_is_system":
      return t["admx.errFacetSystem"];
    case "facet_not_found":
      return t["admx.errFacetNotFound"];
    case "email_taken":
      return t["admx.errEmailTaken"];
    case "invalid_permission":
      return t["admx.errInvalidPermission"];
    case "reject_reason_required":
      return t["admx.errRejectReason"];
    case "smtp_not_configured":
      return t["admx.errSmtpNotConfigured"];
    case "smtp_send_failed":
      return t["admx.errSmtpSendFailed"];
    case "whatsapp_not_configured":
      return t["admx.errWhatsappNotConfigured"];
    case "whatsapp_send_failed":
      return t["admx.errWhatsappSendFailed"];
    case "order_not_paid":
      return t["admx.errOrderNotPaid"];
    case "chargeback_debt":
      return t["admx.errChargebackDebt"];
    case "package_code_taken":
      return t["admx.errPackageCodeTaken"];
    case "event_not_found":
      return t["admx.errEventNotFound"];
    case "report_not_found":
      return t["admx.errReportNotFound"];
    case "user_not_found":
      return t["admx.errUserNotFound"];
    case "invalid_role":
      return t.errInvalidRole;
    case "forbidden":
      return t.errForbidden;
    case "unauthorized":
    case "no_refresh_token":
    case "invalid_token":
      return t.errUnauthorized;
    case "not_found":
      return t.errNotFound;
    default:
      if (code.startsWith("invalid") || code.startsWith("validation")) {
        return `${t.errValidation} (${code})`;
      }
      return `${t.errGeneric} (${code})`;
  }
}



export type AdminIconName =
  | "edit"
  | "delete"
  | "deactivate"
  | "activate"
  | "tag"
  | "plus";

const ADMIN_ICON_PATHS: Record<AdminIconName, ReactNode> = {
  edit: (
    <>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </>
  ),
  delete: (
    <>
      <path d="M4 7h16" />
      <path d="M9 7V5h6v2" />
      <path d="M6 7l1 13h10l1-13" />
      <path d="M10 11v6M14 11v6" />
    </>
  ),
  deactivate: (
    <>
      <path d="M12 3v8" />
      <path d="M6.3 6.5a8 8 0 1 0 11.4 0" />
    </>
  ),
  activate: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m8.5 12.5 2.5 2.5 4.5-5" />
    </>
  ),
  tag: (
    <>
      <path d="M3 12V4h8l9 9-8 8-9-9Z" />
      <circle cx="7.5" cy="7.5" r="1" fill="currentColor" stroke="none" />
      <path d="M15.5 15.5h.01" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
};

/**
 * Icon-only console row action (Maulana, 2026-12-16): Ubah /
 * Nonaktifkan / Hapus / Tag Baru and friends render as a 40x40
 * icon button (.aks-icon-btn) with the full "action: name" label
 * as both tooltip (title) and aria-label, so touch target and
 * screen-reader name never depend on visible text.
 */
export function AdminIconButton({
  icon,
  label,
  onClick,
  disabled = false,
  busy = false,
}: {
  icon: AdminIconName;
  /** Full label, e.g. "Ubah: Genre" — tooltip + aria-label. */
  label: string;
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-busy={busy || undefined}
      disabled={disabled || busy}
      onClick={onClick}
      className={`aks-icon-btn ${icon === "delete" ? "text-danger hover:bg-danger-soft hover:text-danger dark:text-danger-bright dark:hover:bg-danger/10 dark:hover:text-danger-bright" : ""} ${busy ? "animate-pulse" : ""}`}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="h-5 w-5"
      >
        {ADMIN_ICON_PATHS[icon]}
      </svg>
    </button>
  );
}

/** Shared date formatting for admin lists. */
export function formatAdminDate(iso: string, lang: UiLanguage): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(lang === "id" ? "id-ID" : "en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

/** Honest section-level error: 403 / 404 get plain explanations. */
export function AdminSectionError({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry: () => void;
}) {
  const { t } = useI18n();
  if (error instanceof ApiError && error.status === 403) {
    return (
      <p
        role="alert"
        className="mt-6 border-l-2 border-gold bg-gold-soft/60 px-3.5 py-2.5 text-sm font-semibold leading-6 text-ink dark:border-gold-bright dark:bg-gold/10 dark:text-gold-bright"
      >
        {t["admx.forbiddenSection"]}
      </p>
    );
  }
  if (error instanceof ApiError && error.status === 404) {
    return (
      <p
        role="alert"
        className="mt-6 border-l-2 border-gold bg-gold-soft/60 px-3.5 py-2.5 text-sm font-semibold leading-6 text-ink dark:border-gold-bright dark:bg-gold/10 dark:text-gold-bright"
      >
        {t["admx.apiUnavailable"].replace("{code}", `404 ${error.code}`)}
      </p>
    );
  }
  return (
    <ErrorBox
      message={`${t["admx.loadError"]} ${adminErrorMessage(t, error)}`}
      onRetry={onRetry}
    />
  );
}

export function AdminEmptyNote({ text }: { text: string }) {
  return (
    <div className="aks-empty mt-4">
      <p className="aks-empty-title">{text}</p>
    </div>
  );
}

export function AdminLoadingRows() {
  return (
    <div
      aria-busy="true"
      className="mt-4 divide-y divide-ink/[0.07] border-y border-ink/10 dark:divide-white/[0.07] dark:border-white/10"
    >
      {[0, 1, 2].map((row) => (
        <div key={row} className="flex items-center gap-4 py-3.5">
          <div className="aks-skeleton h-4 w-40 max-w-[40%]" />
          <div className="aks-skeleton h-4 w-24 max-w-[25%]" />
          <div className="aks-skeleton ml-auto h-4 w-16" />
        </div>
      ))}
    </div>
  );
}

/**
 * Bounded list rendering for long console pages (audit HP:
 * taxonomy ±12.900px, audit log ±6.000px). Shows `pageSize` rows,
 * then an explicit "show more" — never an unbounded stack.
 * Phones start at 10 rows (stacked table rows / cards are tall
 * there, so 20-25 rows is already a very long page); the clamp
 * runs after mount so SSR/hydration markup still matches, and it
 * never shrinks a list the admin already expanded.
 */
export function useVisibleCount(pageSize = 25) {
  const mobilePageSize = Math.min(pageSize, 10);
  const [step, setStep] = useState(pageSize);
  const [visible, setVisible] = useState(pageSize);
  const expandedRef = useRef(false);
  useEffect(() => {
    if (
      !expandedRef.current &&
      window.matchMedia("(max-width: 639px)").matches
    ) {
      setStep(mobilePageSize);
      setVisible(mobilePageSize);
    }
  }, [mobilePageSize]);
  return {
    visible,
    showMore: () => {
      expandedRef.current = true;
      setVisible((count) => count + step);
    },
    reset: () => {
      expandedRef.current = false;
      setVisible(step);
    },
  };
}

/**
 * Controlled-scroll wrapper for every console table. On phones the
 * table itself stacks into ruled rows (.aks-admin-table in
 * globals.css, data-label per cell), so this only ever scrolls
 * sideways for genuinely unbreakable content — columns are never
 * silently clipped by the page's overflow-x: clip (audit HP:
 * console tables cut off at 390px with actions unreachable).
 */
export function AdminTableWrap({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`max-w-full overflow-x-auto overscroll-x-contain ${className}`}
    >
      {children}
    </div>
  );
}

export function AdminShowMore({
  total,
  visible,
  onShowMore,
}: {
  total: number;
  visible: number;
  onShowMore: () => void;
}) {
  const { lang } = useI18n();
  if (visible >= total) return null;
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <button type="button" onClick={onShowMore} className={secondaryButtonClass}>
        {lang === "id" ? "Tampilkan Lebih Banyak" : "Show More"}
      </button>
      <span className="aks-meta">
        {`${Math.min(visible, total)}/${total}`}
      </span>
    </div>
  );
}

/** Plain note for owner-only sections opened by an employee. */
export function SuperOnlyNote() {
  const { t } = useI18n();
  return (
    <p
      role="note"
      className="mt-2 border-l-2 border-gold bg-gold-soft/60 px-3.5 py-2.5 text-sm font-semibold leading-6 text-ink dark:border-gold-bright dark:bg-gold/10 dark:text-gold-bright"
    >
      {t["admx.superOnlyNote"]}
    </p>
  );
}

function AdminLoading() {
  const { t } = useI18n();
  return (
    <div className="py-10" aria-busy="true">
      <p className="aks-kicker">{t.navAdmin}</p>
      <p className="aks-meta mt-2 font-semibold">{t.adminLoading}</p>
      <AdminLoadingRows />
    </div>
  );
}

function AdminForbidden({
  loggedIn,
  ownerOnly = false,
}: {
  loggedIn: boolean;
  /** Employee hit an owner-only route: say so plainly, offer operations. */
  ownerOnly?: boolean;
}) {
  const { t } = useI18n();
  const pathname = usePathname();
  return (
    <div className="aks-empty mx-auto my-14 max-w-md">
      <svg
        aria-hidden="true"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="text-ice-deep dark:text-ice-bright"
      >
        <rect x="4" y="11" width="16" height="10" rx="2" />
        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
      </svg>
      <p className="aks-empty-title mt-3">{t.adminForbiddenTitle}</p>
      <p className="aks-empty-sub">
        {ownerOnly ? t.admOwnerOnlyNote : t.adminForbiddenBody}
      </p>
      <div className="mt-5 flex flex-wrap gap-2">
        {!loggedIn && (
          <Link
            href={`/login?next=${encodeURIComponent(pathname)}`}
            className={primaryButtonClass}
          >
            {t.login}
          </Link>
        )}
        {ownerOnly && (
          <Link href="/admin" className={primaryButtonClass}>
            {t.admBackToOperations}
          </Link>
        )}
        <Link
          href="/"
          className={secondaryButtonClass}
        >
          {t.backHome}
        </Link>
      </div>
    </div>
  );
}

/**
 * Renders children only for admin/super_admin (or super_admin alone with
 * requireSuperAdmin). While auth resolves, shows a loading state; anyone
 * else gets a clean forbidden card. This is UX only — never rely on it
 * for security, the API checks the role server-side.
 */
export function AdminGuard({
  requireSuperAdmin = false,
  children,
}: {
  requireSuperAdmin?: boolean;
  children: ReactNode;
}) {
  const { user, loading } = useAuth();
  if (loading) return <AdminLoading />;
  const allowed = requireSuperAdmin
    ? user?.role === "super_admin"
    : isAdminRole(user?.role);
  if (!allowed) {
    return (
      <AdminForbidden
        loggedIn={Boolean(user)}
        ownerOnly={requireSuperAdmin && user?.role === "admin"}
      />
    );
  }
  return <>{children}</>;
}

export type AdminSection = AdminSectionKey;

export type AdminNavItem = { section: AdminSection; href: string; label: string };
export type AdminNavGroupKey =
  | "overview"
  | "moderation"
  | "catalog"
  | "system";
export type AdminNavGroup = {
  key: AdminNavGroupKey;
  label: string;
  items: AdminNavItem[];
};

/**
 * The one grouped admin navigation (audit UI konsistensi
 * 2026-12-16): rendered only by AdminShell — desktop collapsible
 * column, phone bottom bar + labelled sheet. There is no second
 * nav in the app drawer and no icon rail anymore. Every href is
 * the real route /admin/<section> (inbox = /admin). Employees
 * never see owner-only entries; the API enforces the permission
 * matrix regardless.
 */
export function adminNavGroups(t: Dict, isOwner: boolean): AdminNavGroup[] {
  const item = (section: AdminSection, label: string): AdminNavItem => ({
    section,
    href: adminSectionHref(section),
    label,
  });
  return [
    {
      key: "overview",
      label: t["admx.groupOverview"],
      items: [
        item("dashboard", t["admx.dashboard"]),
      ],
    },
    {
      key: "moderation",
      label: t["admx.groupModeration"],
      items: [
        // The one canonical monitoring queue; anti-abuse and
        // plagiarism below are its specialised workbenches.
        item("monitoring", t["admx.navMonitoring"]),
        item("reports", t.admNavReports),
        item("disputes", t.admDisputes),
        item("holds", t.admNavHoldsFlags),
        item("moderation", t["admx.navModeration"]),
        item("post-reports", t["post.adminNav"]),
        item("anti-abuse", t["admx.navAntiAbuse"]),
        item("plagiarism", t["plag.nav"]),
      ],
    },
    {
      key: "catalog",
      label: t["admx.groupCatalog"],
      items: [
        item("taxonomy", t["admx.navTaxonomy"]),
        item("hero", t.adminHeroCardTitle),
        item("home", t["home.adminTitle"]),
      ],
    },
    {
      key: "system",
      label: t["admx.groupSystem"],
      items: [
        // Integrations/admins are owner-only server-side:
        // employees never see the entries.
        ...(isOwner
          ? [
              item("integrations", t["admx.navIntegrations"]),
              item("admins", t["admx.navAdmins"]),
            ]
          : []),
        item("users", t.adminUsersCardTitle),
        item("audit", t.admAuditLog),
      ],
    },
  ];
}

/* ---------- one nav: icons, badges, desktop column, phone bar ---------- */

function AdminNavIcon({ path, className = "h-5 w-5" }: { path: ReactNode; className?: string }) {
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

const ADMIN_ICONS: Record<AdminSection, ReactNode> = {
  dashboard: <path d="M3 13h5l2 3h4l2-3h5M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" />,
  chat: (
    <path d="M21 12a8 8 0 0 1-8 8H4l-1 1V12a8 8 0 0 1 8-8h2a8 8 0 0 1 8 8zM8 11h8M8 14.5h5" />
  ),
  monitoring: <path d="M3 12h4l2.5-6 4 12L16 12h5" />,
  reports: <path d="M5 21V4h11l-2 4 2 4H5" />,
  disputes: (
    <path d="M12 3v18M5 7l7-4 7 4M3 13l2-6 2 6a3.5 3.5 0 0 1-4 0zM17 13l2-6 2 6a3.5 3.5 0 0 1-4 0z" />
  ),
  holds: (
    <>
      <path d="M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6z" />
      <path d="M12 8v5M12 16.5h.01" />
    </>
  ),
  moderation: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.8-3.8M8.5 11h5" />
    </>
  ),
  "post-reports": (
    <>
      <path d="M21 12a8 8 0 0 1-8 8H4l-1 1V12a8 8 0 0 1 8-8h2a8 8 0 0 1 8 8z" />
      <path d="M12 8v4M12 15.5h.01" />
    </>
  ),
  "anti-abuse": (
    <>
      <path d="M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6z" />
      <path d="m9 9 6 6M15 9l-6 6" />
    </>
  ),
  plagiarism: (
    <>
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
    </>
  ),
  taxonomy: (
    <path d="M20.6 13.4 11 3.8A2 2 0 0 0 9.6 3.2H4a1 1 0 0 0-1 1v5.6c0 .5.2 1 .6 1.4l9.6 9.6a2 2 0 0 0 2.8 0l4.6-4.6a2 2 0 0 0 0-2.8zM7.5 7.5h.01" />
  ),
  hero: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <circle cx="9" cy="10" r="2" />
      <path d="m5 19 5-5 3 3 3-3 3 3" />
    </>
  ),
  home: (
    <path d="M3 11.5 12 4l9 7.5M5.5 10v10h13V10M9.5 20v-6h5v6" />
  ),
  events: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </>
  ),
  integrations: (
    <>
      <path d="M9 7V3M15 7V3M7 7h10v4a5 5 0 0 1-10 0zM12 16v5" />
    </>
  ),
  admins: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c.5-3.5 3.2-5.5 6.5-5.5s6 2 6.5 5.5M16 5.5a3.5 3.5 0 0 1 0 6M18.5 14.7c1.7.8 2.7 2.4 3 5.3" />
    </>
  ),
  users: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5" />
    </>
  ),
  audit: (
    <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5" />
      <path d="m9 15 2 2 4-4" />
    </>
  ),
};

/** Open-case counts per section; absent = source failed or zero. */
export type AdminBadges = Partial<Record<AdminSection, number>>;

// Module cache: AdminShell remounts per section page, and hopping
// sections must not refetch four endpoints every click (that
// helped 429 the console). 30s freshness + 60s interval refresh.
let badgeCache: { at: number; badges: AdminBadges } | null = null;

function useAdminBadges(enabled: boolean): AdminBadges {
  const [badges, setBadges] = useState<AdminBadges>(badgeCache?.badges ?? {});
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    async function load(force = false) {
      if (!force && badgeCache && Date.now() - badgeCache.at < 30_000) {
        setBadges(badgeCache.badges);
        return;
      }
      // No abuse-queue fetch: flag count comes from dashboard
      // totals; dedupe rule lives in computeAdminBadges.
      const [dashboard, overview, plagiarism, postReports] =
        await Promise.allSettled([
          fetchAdminDashboard(),
          adminOverview(),
          adminPlagiarismOpenCount(),
          adminOpenPostReportCount(),
        ]);
      if (cancelled) return;
      const holds =
        overview.status === "fulfilled"
          ? (overview.value.dispute_holds as { holds?: unknown } | undefined)
          : undefined;
      const next = computeAdminBadges({
        dashboard:
          dashboard.status === "fulfilled" ? dashboard.value.totals : null,
        disputeHolds: typeof holds?.holds === "number" ? holds.holds : null,
        plagiarismOpen:
          plagiarism.status === "fulfilled" ? plagiarism.value : null,
        chatUnread: null,
        postReportsOpen:
          postReports.status === "fulfilled" ? postReports.value : null,
      });
      badgeCache = { at: Date.now(), badges: next };
      setBadges(next);
    }
    void load();
    const timer = window.setInterval(() => {
      if (!document.hidden) void load(true);
    }, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [enabled]);
  return badges;
}

function AdminCountBadge({
  count,
  className = "",
}: {
  count: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex min-h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-semibold leading-none tabular-nums text-white ${className}`}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}

// Active = lit tint + accent text, no side bar (Maulana,
// 2026-12-16), matching the main nav and Studio.
const adminNavLinkClass = (active: boolean) =>
  active
    ? "bg-ice-soft font-semibold text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
    : "font-semibold text-ink/70 hover:bg-ink/[0.04] hover:text-ink dark:text-white/70 dark:hover:bg-white/[0.06] dark:hover:text-white";

function AdminNavLink({
  item,
  active,
  badge,
  collapsed = false,
  onNavigate,
}: {
  item: AdminNavItem;
  active: boolean;
  badge?: number;
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const { t } = useI18n();
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      aria-label={
        badge
          ? `${item.label} — ${t.admOpenCases.replace("{count}", String(badge))}`
          : collapsed
            ? item.label
            : undefined
      }
      title={collapsed ? item.label : undefined}
      className={`relative flex items-center gap-2.5 rounded-lg text-sm transition-colors duration-150 ${
        collapsed
          ? "!min-h-7 h-7 justify-center px-0"
          : "min-h-[44px] px-3"
      } ${adminNavLinkClass(active)}`}
    >
      <AdminNavIcon
        path={ADMIN_ICONS[item.section]}
        className={collapsed ? "h-[15px] w-[15px]" : "h-[19px] w-[19px]"}
      />
      {!collapsed && <span className="min-w-0 flex-1 break-words">{item.label}</span>}
      {badge ? (
        <AdminCountBadge
          count={badge}
          className={collapsed ? "absolute -right-0.5 -top-0.5 min-h-3.5 min-w-3.5 px-[2px] text-[8px]" : ""}
        />
      ) : null}
    </Link>
  );
}

const ADMIN_NAV_COLLAPSED_KEY = "novelovia-admin-nav-collapsed";

/** One icon per nav category for the icon-only accordion. */
const ADMIN_GROUP_ICONS: Record<AdminNavGroupKey, ReactNode> = {
  overview: (
    <path d="M3 13h5l2 3h4l2-3h5M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" />
  ),
  moderation: (
    <>
      <path d="M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  catalog: (
    <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V4a1 1 0 0 0-1-1H6.5A2.5 2.5 0 0 0 4 5.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" />
  ),
  system: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5 5l2.1 2.1M16.9 16.9 19 19M19 5l-2.1 2.1M7.1 16.9 5 19" />
    </>
  ),
};

/**
 * Category accordion (Maulana, 2026-12-16): one group open at a
 * time, the active section's group by default; closed groups show
 * their summed open-case badge. Icon-only mode keeps the same
 * accordion as category icons only (no section items), so the
 * whole column fits one screen without scroll — listing all 24
 * section icons overflowed past the footer.
 */
function AdminNavGroups({
  groups,
  activeSection,
  badges,
  collapsed = false,
  onNavigate,
  onExpandGroup,
}: {
  groups: AdminNavGroup[];
  activeSection?: AdminSection;
  badges: AdminBadges;
  collapsed?: boolean;
  onNavigate?: () => void;
  /** Icon-only: clicking a category icon opens the full sidebar on it. */
  onExpandGroup?: (key: AdminNavGroupKey) => void;
}) {
  const activeGroup =
    groups.find((g) => g.items.some((i) => i.section === activeSection))
      ?.key ?? groups[0]?.key;
  const [openGroup, setOpenGroup] = useState<AdminNavGroupKey | null>(
    activeGroup ?? null,
  );
  // Following navigation: the newly active group opens (one at a time).
  useEffect(() => {
    if (activeGroup) setOpenGroup(activeGroup);
  }, [activeGroup]);

  if (collapsed) {
    // Category icons only (Maulana, 2026-12-16): six 28px rows,
    // one screen, no scroll, nothing spilling over the footer.
    // Clicking a category opens the full sidebar on that group.
    return (
      <div className="flex flex-col gap-0.5">
        {groups.map((group) => {
          const groupBadge = group.items.reduce(
            (n, i) => n + (badges[i.section] ?? 0),
            0,
          );
          const hasActive = group.items.some(
            (i) => i.section === activeSection,
          );
          return (
            <button
              key={group.key}
              type="button"
              aria-label={group.label}
              title={group.label}
              onClick={() => {
                setOpenGroup(group.key);
                onExpandGroup?.(group.key);
              }}
              className={`relative flex !min-h-7 h-7 w-full items-center justify-center rounded-lg transition-colors duration-150 ${
                hasActive
                  ? "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
                  : "text-ink/55 hover:bg-ink/[0.04] hover:text-ink dark:text-white/55 dark:hover:bg-white/[0.06] dark:hover:text-white"
              }`}
            >
              <AdminNavIcon
                path={ADMIN_GROUP_ICONS[group.key]}
                className="h-4 w-4"
              />
              {groupBadge > 0 && (
                <AdminCountBadge
                  count={groupBadge}
                  className="absolute -right-0.5 -top-0.5 min-h-3.5 min-w-3.5 px-[2px] text-[8px]"
                />
              )}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      {groups.map((group) => {
        const open = openGroup === group.key;
        const groupBadge = group.items.reduce(
          (n, i) => n + (badges[i.section] ?? 0),
          0,
        );
        const hasActive = group.items.some(
          (i) => i.section === activeSection,
        );
        return (
          <div key={group.key} className="mt-1.5 first:mt-0">
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpenGroup(open ? null : group.key)}
              className={`flex !min-h-9 h-9 w-full items-center gap-2 rounded-lg px-3 text-[11px] font-semibold uppercase tracking-[0.06em] transition-colors hover:bg-ink/[0.04] dark:hover:bg-white/[0.06] ${
                hasActive
                  ? "text-ice-deep dark:text-ice-bright"
                  : "text-ink/50 dark:text-white/50"
              }`}
            >
              <AdminNavIcon
                path={ADMIN_GROUP_ICONS[group.key]}
                className="h-4 w-4"
              />
              <span className="min-w-0 flex-1 truncate text-left">
                {group.label}
              </span>
              {!open && groupBadge > 0 && (
                <AdminCountBadge count={groupBadge} />
              )}
              <AdminNavIcon
                path={<path d="m6 9 6 6 6-6" />}
                className={`h-4 w-4 transition-transform duration-200 ${open ? "rotate-180" : ""}`}
              />
            </button>
            {open && (
              <div className="mt-0.5 flex flex-col gap-0.5">
                {group.items.map((item) => (
                  <AdminNavLink
                    key={item.section}
                    item={item}
                    active={activeSection === item.section}
                    badge={badges[item.section]}
                    onNavigate={onNavigate}
                  />
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * One shell for the whole admin area (audit 2026-12-16): the
 * single console nav + page header + content. Desktop: grouped
 * column 240px, collapsible to a 64px icon column (labelled via
 * title/aria, choice persisted). Phone: no side column at all —
 * a 4-item bottom bar (Inbox, Monitoring, Pengguna, Menu) and
 * the full grouped nav in a labelled bottom sheet. The old 52px
 * icon rail + duplicate app-drawer menu are gone.
 */
export function AdminShell({
  active,
  title,
  subtitle,
  children,
}: {
  active?: AdminSection;
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const { user } = useAuth();
  const pathname = stripLocalePrefix(usePathname() ?? "/");
  const isOwner = user?.role === "super_admin";
  const groups = adminNavGroups(t, isOwner);
  const badges = useAdminBadges(isAdminRole(user?.role));
  const [collapsed, setCollapsed] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(ADMIN_NAV_COLLAPSED_KEY) === "1");
    } catch {
      // Storage unavailable: expanded default.
    }
  }, []);
  // Navigating closes the phone sheet.
  useEffect(() => {
    setSheetOpen(false);
  }, [pathname]);

  const setCollapsedPersist = (next: boolean) => {
    setCollapsed(next);
    try {
      localStorage.setItem(ADMIN_NAV_COLLAPSED_KEY, next ? "1" : "0");
    } catch {
      // Ignore storage failures.
    }
  };
  // No close arrow (Maulana, 2026-12-16): clicking anywhere
  // outside the expanded sidebar collapses it to category icons;
  // clicking a category icon opens it again on that group.
  useEffect(() => {
    if (collapsed) return;
    const onPointerDown = (event: PointerEvent) => {
      if (
        navRef.current &&
        !navRef.current.contains(event.target as Node)
      ) {
        setCollapsedPersist(true);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setCollapsedPersist(true);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
    // setCollapsedPersist is stable enough for this listener.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collapsed]);

  const activeSection: AdminSection | undefined =
    active ??
    (pathname === "/admin"
      ? "dashboard"
      : isAdminSection(pathname.replace("/admin/", ""))
        ? (pathname.replace("/admin/", "") as AdminSection)
        : undefined);

  const monitoringBadge =
    (badges["anti-abuse"] ?? 0) + (badges.plagiarism ?? 0);
  const totalBadge = Object.values(badges).reduce((n, v) => n + (v ?? 0), 0);
  const bottomItems: { section: AdminSection; label: string; badge?: number }[] = [
    { section: "dashboard", label: t["admx.dashboard"] },
    {
      section: "monitoring",
      label: t["admx.navMonitoring"],
      badge: monitoringBadge || undefined,
    },
    { section: "users", label: t.adminUsersCardTitle },
  ];

  return (
    <div className="pb-28 lg:pb-10 [&_a]:min-h-[44px] [&_button]:min-h-[44px] [&_input:not([type=checkbox]):not([type=radio])]:min-h-[44px] [&_select]:min-h-[44px] [&_input[type=checkbox]]:h-5 [&_input[type=checkbox]]:w-5 [&_input[type=radio]]:h-5 [&_input[type=radio]]:w-5">
      <div className="lg:grid lg:grid-cols-[auto_minmax(0,1fr)] lg:gap-8">
        {/* Desktop: the one nav column, 240px <-> 64px. */}
        <nav
          ref={navRef}
          aria-label={t.navAdmin}
          className={`sticky top-[76px] hidden h-[calc(100dvh-76px)] shrink-0 border-r border-ink/[0.08] py-1.5 transition-[width] duration-200 dark:border-white/[0.08] lg:block ${
            collapsed
              ? "w-12 overflow-hidden px-1.5"
              : "w-60 overflow-y-auto overscroll-contain pr-3"
          }`}
        >
          <AdminNavGroups
            groups={groups}
            activeSection={activeSection}
            badges={badges}
            collapsed={collapsed}
            onExpandGroup={() => setCollapsedPersist(false)}
          />
        </nav>

        <div className="min-w-0">
          <div className="mt-8 border-b border-ink/10 pb-5 dark:border-white/10">
            <p className="aks-kicker">{t.navAdmin}</p>
            <h1 className="aks-page-title mt-1.5">{title}</h1>
            <p className="aks-page-sub">{subtitle}</p>
            {user && (
              <p className="aks-meta mt-3.5 flex flex-wrap items-center gap-x-2 gap-y-1.5">
                <span className="font-semibold text-ink/75 dark:text-white/75">
                  {user.displayName}
                </span>
                <span aria-hidden="true" className="text-ink/30 dark:text-white/30">
                  {" · "}
                </span>
                <span className="max-w-[16rem] truncate" title={user.email}>
                  {user.email}
                </span>
                <span aria-hidden="true" className="text-ink/30 dark:text-white/30">
                  {" · "}
                </span>
                <span>{`${t.adminYourRole}: `}</span>
                <RoleBadge role={user.role} />
              </p>
            )}
          </div>
          <div className="mt-6 min-w-0">{children}</div>
        </div>
      </div>

      {/* Phone: bottom bar (4) + labelled sheet for everything. */}
      <nav
        aria-label={t.navAdmin}
        className="fixed inset-x-0 bottom-0 z-40 border-t border-ink/10 bg-white/70 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl dark:border-white/10 dark:bg-graphite/70 lg:hidden"
      >
        <div className="grid grid-cols-4">
          {bottomItems.map((item) => {
            const isActive = activeSection === item.section;
            return (
              <Link
                key={item.section}
                href={adminSectionHref(item.section)}
                aria-current={isActive ? "page" : undefined}
                aria-label={
                  item.badge
                    ? `${item.label} — ${t.admOpenCases.replace("{count}", String(item.badge))}`
                    : undefined
                }
                className={`relative flex min-h-[56px] flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-semibold ${
                  isActive
                    ? "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
                    : "text-ink/60 dark:text-white/60"
                }`}
              >
                <AdminNavIcon path={ADMIN_ICONS[item.section]} className="h-5 w-5" />
                <span className="max-w-full truncate">{item.label}</span>
                {item.badge ? (
                  <AdminCountBadge
                    count={item.badge}
                    className="absolute right-[calc(50%-22px)] top-1 min-h-4 min-w-4 px-[3px] text-[9px]"
                  />
                ) : null}
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={sheetOpen}
            aria-label={
              totalBadge
                ? `${t["admx.navMenu"]} — ${t.admOpenCases.replace("{count}", String(totalBadge))}`
                : t["admx.navMenu"]
            }
            className="relative flex min-h-[56px] flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-semibold text-ink/60 dark:text-white/60"
          >
            <AdminNavIcon
              path={<path d="M4 7h16M4 12h16M4 17h16" />}
              className="h-5 w-5"
            />
            <span>{t["admx.navMenu"]}</span>
            {totalBadge ? (
              <AdminCountBadge
                count={totalBadge}
                className="absolute right-[calc(50%-22px)] top-1 min-h-4 min-w-4 px-[3px] text-[9px]"
              />
            ) : null}
          </button>
        </div>
      </nav>

      {sheetOpen && (
        <div className="fixed inset-0 z-[70] lg:hidden">
          <button
            type="button"
            aria-label={t.menuClose}
            onClick={() => setSheetOpen(false)}
            className="aks-fade-in absolute inset-0 h-full w-full cursor-default bg-ink/45 dark:bg-black/60"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t.navAdmin}
            className="aks-drawer-panel aks-sheet-in absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto overscroll-contain rounded-t-2xl border-t border-ink/10 bg-white/90 px-4 backdrop-blur-xl pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 dark:border-white/10 dark:bg-graphite/90"
          >
            <div className="flex items-center justify-between gap-3">
              <p className="aks-h3">{t.navAdmin}</p>
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                aria-label={t.menuClose}
                className="aks-icon-btn"
              >
                <AdminNavIcon path={<path d="M6 6l12 12M18 6L6 18" />} className="h-5 w-5" />
              </button>
            </div>
            <Link
              href="/"
              onClick={() => setSheetOpen(false)}
              className="mt-2 flex min-h-[44px] items-center gap-2.5 rounded-lg px-2.5 text-sm font-semibold text-ink/85 hover:bg-ink/[0.04] dark:text-white/85 dark:hover:bg-white/[0.06]"
            >
              <AdminNavIcon path={<path d="M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z" />} className="h-5 w-5" />
              {t.navHome}
            </Link>
            <div className="mt-2">
              <AdminNavGroups
                groups={groups}
                activeSection={activeSection}
                badges={badges}
                onNavigate={() => setSheetOpen(false)}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------- list-detail / form-sheet primitives ---------- */

/**
 * Sticky section toolbar (audit: form+list+destructive stacked
 * vertically). Search/filter/new actions stay reachable while
 * the list scrolls; the form itself lives in AdminSheet.
 */
export function AdminToolbar({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`sticky top-[72px] z-30 -mx-1 flex flex-wrap lg:top-[76px] items-end gap-2 border-b border-ink/10 bg-white/70 px-1 py-3 backdrop-blur-xl dark:border-white/10 dark:bg-graphite/70 ${className}`}
    >
      {children}
    </div>
  );
}

/**
 * Form/detail sheet: bottom sheet on phones, centred panel on
 * desktop (ModalShell: portal, Esc, focus trap, back closes).
 * Create/edit forms and destructive confirmations-by-form live
 * here instead of stacking above/below the list.
 */
export function AdminSheet({
  open,
  title,
  subtitle,
  onClose,
  dirty = false,
  closeDisabled = false,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  /** Form berubah dari awal: tutup (X/Esc/backdrop/back) minta
   *  konfirmasi dulu supaya editan tidak hilang diam-diam. */
  dirty?: boolean;
  /** Sedang menyimpan: sheet tidak bisa ditutup. */
  closeDisabled?: boolean;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const confirm = useConfirm();
  if (!open) return null;
  const requestClose = () => {
    if (closeDisabled) return;
    if (!dirty) {
      onClose();
      return;
    }
    void confirm("Ada perubahan yang belum disimpan di form ini. Buang perubahan dan tutup?", {
      title: "Buang Perubahan?",
      destructive: true,
      confirmLabel: "Buang Perubahan",
    }).then((ok) => {
      if (ok) onClose();
    });
  };
  return (
    <ModalShell label={title} onClose={requestClose} closeDisabled={closeDisabled} closeOnBack panelClassName="max-w-2xl">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="aks-h2">{title}</h2>
          {subtitle && <p className="aks-meta mt-1">{subtitle}</p>}
        </div>
        <button
          type="button"
          onClick={requestClose}
          disabled={closeDisabled}
          aria-label={t.menuClose}
          className="aks-icon-btn shrink-0 disabled:opacity-50"
        >
          <AdminNavIcon path={<path d="M6 6l12 12M18 6L6 18" />} className="h-5 w-5" />
        </button>
      </div>
      <div className="mt-4">{children}</div>
    </ModalShell>
  );
}

/* ---------- dropdown kaca panel admin ---------- */

export type AdminSelectOption = { value: string; label: string; disabled?: boolean };

/**
 * Dropdown panel admin (audit 2026-12-25): bukan <select> bawaan
 * OS. Tombol pill dengan chevron yang berputar saat terbuka,
 * panel bg putih/70 (gelap: graphite/70) + backdrop-blur,
 * klik di luar / Esc menutup, panah atas-bawah + Enter memilih,
 * panel membuka ke atas bila ruang di bawah sempit (di dalam
 * AdminSheet). Nilai terpilih ditandai centang.
 */
export function AdminSelect({
  value,
  onChange,
  options,
  ariaLabel,
  id,
  disabled = false,
  className = "",
  placeholder = "Pilih…",
}: {
  value: string;
  onChange: (value: string) => void;
  options: AdminSelectOption[];
  ariaLabel: string;
  id?: string;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [keAtas, setKeAtas] = useState(false);
  const [sorot, setSorot] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  // Id opsi dari useId: ariaLabel bisa mengandung spasi.
  const opsiPrefix = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const listRef = useRef<HTMLDivElement>(null);
  const terpilih = options.find((o) => o.value === value);

  const tutup = useCallback((fokusBalik = false) => {
    setOpen(false);
    if (fokusBalik) btnRef.current?.focus({ preventScroll: true });
  }, []);

  const buka = useCallback(() => {
    if (disabled) return;
    const rect = btnRef.current?.getBoundingClientRect();
    setKeAtas(Boolean(rect && window.innerHeight - rect.bottom < 280 && rect.top > 280));
    setSorot(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  }, [disabled, options, value]);

  // Klik di luar menutup (pointerdown supaya mendahului klik
  // elemen lain); Esc menutup dan fokus balik ke tombol.
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) tutup();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        tutup(true);
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open, tutup]);

  useEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-idx="${sorot}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [open, sorot]);

  const typeaheadRef = useRef<{ text: string; at: number }>({ text: "", at: 0 });
  const pilih = (o: AdminSelectOption) => {
    if (o.disabled) return;
    onChange(o.value);
    tutup(true);
  };

  const onBtnKey = (e: React.KeyboardEvent) => {
    if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      buka();
      return;
    }
    if (!open) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const dir = e.key === "ArrowDown" ? 1 : -1;
      setSorot((prev) => {
        let next = prev;
        for (let i = 0; i < options.length; i += 1) {
          next = (next + dir + options.length) % options.length;
          if (!options[next].disabled) break;
        }
        return next;
      });
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      const urut = options.map((o, i) => ({ o, i })).filter(({ o }) => !o.disabled);
      if (urut.length > 0) setSorot(e.key === "Home" ? urut[0].i : urut[urut.length - 1].i);
    } else if (e.key === "PageDown" || e.key === "PageUp") {
      e.preventDefault();
      const lompat = e.key === "PageDown" ? 5 : -5;
      setSorot((prev) => {
        let next = Math.min(options.length - 1, Math.max(0, prev + lompat));
        while (options[next]?.disabled && next > 0 && next < options.length - 1) {
          next += lompat > 0 ? 1 : -1;
        }
        return next;
      });
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // Typeahead listbox: ketik huruf awal label buat loncat.
      const now = Date.now();
      const prev = typeaheadRef.current;
      const text = now - prev.at < 700 ? prev.text + e.key.toLowerCase() : e.key.toLowerCase();
      typeaheadRef.current = { text, at: now };
      const mulai = options.findIndex((o) => !o.disabled && o.label.toLowerCase().startsWith(text));
      if (mulai >= 0) setSorot(mulai);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      const o = options[sorot];
      if (o) pilih(o);
    } else if (e.key === "Tab") {
      tutup();
    }
  };

  return (
    <div ref={wrapRef} className={`relative ${className}`}>
      <button
        ref={btnRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-activedescendant={open && options[sorot] ? `${opsiPrefix}-opt-${sorot}` : undefined}
        onClick={() => (open ? tutup() : buka())}
        onKeyDown={onBtnKey}
        className="aks-input mt-0 flex w-full items-center gap-2 rounded-full text-left disabled:cursor-not-allowed disabled:opacity-50"
      >
        <span className={`min-w-0 flex-1 truncate ${terpilih ? "" : "text-ink/40 dark:text-white/40"}`}>
          {terpilih?.label ?? placeholder}
        </span>
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`h-4 w-4 shrink-0 text-ice-deep transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] dark:text-ice-bright ${open ? "rotate-180" : ""}`}
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open ? (
        <div
          ref={listRef}
          role="listbox"
          aria-label={ariaLabel}
          className={`aks-popover aks-panel-in absolute left-0 z-50 max-h-64 w-full min-w-[170px] max-w-[calc(100vw-2rem)] overflow-y-auto overscroll-contain rounded-[20px] border border-ink/10 bg-white/90 p-1.5 shadow-lift backdrop-blur-xl dark:border-white/15 dark:bg-graphite-raised/90 ${
            keAtas ? "bottom-full mb-1.5" : "top-full mt-1.5"
          }`}
        >
          {options.map((o, i) => {
            const aktif = o.value === value;
            return (
              <button
                key={`${o.value}-${i}`}
                id={`${opsiPrefix}-opt-${i}`}
                type="button"
                role="option"
                aria-selected={aktif}
                tabIndex={-1}
                data-idx={i}
                disabled={o.disabled}
                onMouseEnter={() => setSorot(i)}
                onClick={() => pilih(o)}
                className={`flex min-h-[44px] w-full items-center gap-2 rounded-full px-3.5 text-left text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                  aktif
                    ? "bg-ice-soft/90 font-bold text-ice-deep dark:bg-ice/20 dark:text-ice-bright"
                    : i === sorot
                      ? "bg-ink/[0.05] font-semibold text-ink dark:bg-white/[0.08] dark:text-white"
                      : "font-semibold text-ink/75 dark:text-white/75"
                }`}
              >
                <span className="min-w-0 flex-1 truncate">{o.label}</span>
                {aktif ? (
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0">
                    <path d="m5 13 4 4L19 7" />
                  </svg>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
