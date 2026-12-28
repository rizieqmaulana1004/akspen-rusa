"use client";

import { useConfirm } from "@/components/ConfirmDialog";

// Admin console sections as real routes /admin/<section> (inbox
// at /admin): work inbox (waiting queues first, canonical
// monitoring queue top items, merged overview counters, platform
// totals + trend below), monitoring, events, moderation,
// post-reports, taxonomy, integrations, admins, and anti-abuse,
// inside AdminShell. Legacy /admin?section=… redirects to the
// real route. Owner-only sections are hidden from employees and
// any 403 from the API is surfaced as-is instead of hidden.

import Link from "@/components/LocaleLink";
import { useRouter } from "next/navigation";
import { useStudioHost } from "@/components/useStudioHost";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useAuth } from "@/lib/auth";
import {
  formatCount,
  useI18n,
  type Dict,
  type UiLanguage,
} from "@/lib/i18n";
import { humanizeKey, pickString, type ApiRecord } from "@/lib/apiShape";
import {
  AdminBadge,
  AdminEmptyNote,
  AdminIconButton,
  AdminGuard,
  AdminLoadingRows,
  AdminSectionError,
  AdminSheet,
  AdminShell,
  AdminShowMore,
  AdminTableWrap,
  AdminToolbar,
  useVisibleCount,
  SuperOnlyNote,
  adminErrorMessage,
  formatAdminDate,
  type AdminSection,
} from "@/components/AdminUi";
import {
  AdminsSection,
  AntiAbuseSection,
  IntegrationsSection,
  ModerationSection,
  TaxonomySection,
} from "@/components/AdminDynamicSections";
import { AdminAchievementsSection } from "@/components/AdminAchievementsSection";
import { AdminMonitoringSection } from "@/components/AdminMonitoringSection";
import { AdminPostReportsSection } from "@/components/AdminPostReportsSection";
import { overviewCounters } from "@/components/AdminOperationsClient";
import { legacyAdminRedirect } from "@/lib/adminRoutes";
import { adminOverview, type AdminOverview } from "@/lib/platformApi";
import { adminUploadHeroBanner, resolveCoverUrl } from "@/lib/api";
import { imageStorageErrorMessage } from "@/lib/chapterImage";
import { kindLabel } from "@/components/StudioUi";
import {
  ErrorBox,
  SuccessBox,
  inputClass,
  labelClass,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/MarketplaceUi";
import {
  adminCreateEvent,
  adminDeleteEvent,
  adminListEvents,
  adminUpdateEvent,
  fetchAdminDashboard,
  type AdminEvent,
  type AdminDashboard,
  type EventInput,
} from "@/lib/adminConsoleApi";
import { fetchEventContest, type ContestEntry } from "@/lib/eventsApi";

// Shared admin helpers live in AdminUi (also used by
// AdminDynamicSections); local aliases keep call sites short.
const formatDate = formatAdminDate;
const SectionError = AdminSectionError;
const EmptyNote = AdminEmptyNote;
const LoadingRows = AdminLoadingRows;

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

const QUEUE_STATUS_KEYS: Record<string, keyof Dict> = {
  open: "admx.queueStatusOpen",
  pending: "admx.queueStatusPending",
  in_review: "admx.queueStatusInReview",
  reviewing: "admx.queueStatusInReview",
  resolved: "admx.queueStatusResolved",
  rejected: "admx.queueStatusRejected",
  escalated: "admx.queueStatusEscalated",
  closed: "admx.queueStatusClosed",
};

const QUEUE_REASON_KEYS: Record<string, keyof Dict> = {
  plagiarism: "admx.queueReasonPlagiarism",
  copyright: "admx.queueReasonCopyright",
  spam: "admx.queueReasonSpam",
  harassment: "admx.queueReasonHarassment",
  payment: "admx.queueReasonPayment",
  delivery: "admx.queueReasonDelivery",
  quality: "admx.queueReasonQuality",
  other: "admx.queueReasonOther",
};

function queueRowLabel(
  t: Dict,
  lang: UiLanguage,
  row: ApiRecord,
  kind: "reports" | "disputes",
): { title: string; meta: string } {
  const reasonRaw = pickString(row, "reason", "kind", "category");
  const reasonKey = QUEUE_REASON_KEYS[reasonRaw.toLowerCase()];
  const title =
    pickString(row, "title", "novel_title", "target_title") ||
    (reasonKey ? t[reasonKey] : reasonRaw) ||
    pickString(row, "id");
  const statusRaw = pickString(row, "status");
  const statusKey = QUEUE_STATUS_KEYS[statusRaw.toLowerCase()];
  const person = pickString(
    row,
    "reporter_name",
    "opened_by_name",
    "display_name",
  );
  const createdAt = pickString(row, "created_at");
  const meta = [
    statusKey ? t[statusKey] : statusRaw,
    person
      ? (kind === "reports"
          ? t["admx.queueReportedBy"]
          : t["admx.queueOpenedBy"]
        ).replace("{name}", person)
      : "",
    createdAt ? formatDate(createdAt, lang) : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return { title, meta };
}

function DashboardSection() {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const isOwner = user?.role === "super_admin";
  const [data, setData] = useState<AdminDashboard | null>(null);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    setError(null);
    // Overview counters merged in from the old /admin/overview
    // page; a failure there never blanks the inbox.
    const [dashboardR, overviewR] = await Promise.allSettled([
      fetchAdminDashboard(),
      adminOverview(),
    ]);
    if (dashboardR.status === "fulfilled") setData(dashboardR.value);
    else setError(dashboardR.reason);
    if (overviewR.status === "fulfilled") setOverview(overviewR.value);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (error && !data) return <SectionError error={error} onRetry={() => void load()} />;
  if (!data) return <LoadingRows />;

  const holdsRaw = overview?.dispute_holds as
    | { holds?: unknown }
    | undefined;
  const holds = typeof holdsRaw?.holds === "number" ? holdsRaw.holds : 0;

  // Work first: only queues that actually wait on someone.
  const waiting: { href: string; label: string; count: number }[] = [
    { href: "/admin/reports", label: t.admNavReports, count: data.totals.reportsOpen },
    { href: "/admin/disputes", label: t.admDisputes, count: data.totals.disputesOpen },
    { href: "/admin/holds", label: t.admNavHoldsFlags, count: holds },
    {
      href: "/admin/monitoring",
      label: t["admx.navMonitoring"],
      count: data.totals.abuseFlagsOpen,
    },
  ].filter((row) => row.count > 0);

  const totals: [string, string][] = [
    [t["admx.totalsUsers"], formatCount(data.totals.users, lang)],
    [t["admx.totalsNovels"], formatCount(data.totals.novels, lang)],
    [t["admx.totalsChapters"], formatCount(data.totals.chapters, lang)],
    [t["admx.totalsEventsActive"], formatCount(data.totals.eventsActive, lang)],
    // Merged overview counters (old Ringkasan page).
    ...overviewCounters(overview, t, lang),
  ];
  const series = data.series.slice(-14);
  const maxValue = Math.max(
    1,
    ...series.map((day) => day.signups),
  );

  return (
    <div>
      <section aria-label={t["admx.inboxQueueTitle"]}>
        <h2 className="aks-h2">{t["admx.inboxQueueTitle"]}</h2>
        {waiting.length === 0 ? (
          <EmptyNote text={t["admx.inboxAllClear"]} />
        ) : (
          <ul className="mt-2 border-t border-ink/10 dark:border-white/10">
            {waiting.map((row) => (
              <li key={row.href} className="border-b border-ink/[0.07] dark:border-white/[0.07]">
                <Link
                  href={row.href}
                  className="group flex min-h-[52px] items-center gap-4 py-2"
                >
                  <span className="aks-stat-num min-w-[2.5rem] text-right">
                    {formatCount(row.count, lang)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="aks-h3 block transition group-hover:text-ice-deep dark:group-hover:text-ice-bright">
                      {`${row.label} `}
                    </span>
                    <span className="aks-meta block">{t["admx.inboxOpenQueue"]}</span>
                  </span>
                  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-ink/35 transition group-hover:text-ice-deep dark:text-white/35 dark:group-hover:text-ice-bright">
                    <path d="m9 6 6 6-6 6" />
                  </svg>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Canonical monitoring queue, top items; full queue at
          /admin/monitoring. */}
      <div className="mt-10">
        <AdminMonitoringSection variant="inbox" />
      </div>

      <section aria-label={t["admx.queuesTitle"]} className="mt-10">
        <h2 className="aks-h2">{t["admx.queuesTitle"]}</h2>
        <div className="mt-3 grid gap-x-10 gap-y-6 lg:grid-cols-2">
          {(
            [
              [t["admx.queueReports"], data.queues.reports, "/admin/reports", "reports"],
              [t["admx.queueDisputes"], data.queues.disputes, "/admin/disputes", "disputes"],
            ] as const
          ).map(([label, rows, href, queueKind]) => (
            <div key={label}>
              <h3 className="aks-h3">
                <Link
                  href={href}
                  className="underline-offset-4 transition hover:text-ice-deep hover:underline dark:hover:text-ice-bright"
                >
                  {label}
                </Link>
              </h3>
              {rows.length === 0 ? (
                <EmptyNote text={t["admx.queueEmpty"]} />
              ) : (
                <ul className="mt-1 divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
                  {rows.slice(0, 8).map((row, i) => {
                    const { title, meta } = queueRowLabel(t, lang, row, queueKind);
                    return (
                      <li key={pickString(row, "id") || i} className="min-w-0 py-3">
                        <Link href={href} className="block">
                          <span className="block truncate text-sm font-semibold text-ink dark:text-white" title={title}>
                            {title}
                          </span>
                          {meta && <span className="aks-meta mt-0.5 block truncate">{meta}</span>}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ))}
        </div>
      </section>

      <section aria-label={t["admx.groupOverview"]} className="mt-10">
        <h2 className="aks-h2">{t["admx.groupOverview"]}</h2>
        <dl className="mt-3 grid grid-cols-2 gap-x-6 border-y border-ink/10 dark:border-white/10 lg:grid-cols-4">
          {totals.map(([label, value]) => (
            <div key={label} className="min-w-0 py-4">
              <dt className="aks-stat-label">{label}</dt>
              <dd className="aks-stat-num mt-1 break-words">{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-label={t["admx.seriesTitle"]} className="mt-10">
        <h2 className="aks-h2">{t["admx.seriesTitle"]}</h2>
        {series.length === 0 ? (
          <EmptyNote text={t["admx.seriesEmpty"]} />
        ) : (
          <>
            <p className="aks-meta mt-2 flex flex-wrap gap-x-5 gap-y-1 font-semibold">
              <span className="inline-flex items-center gap-2">
                <span aria-hidden="true" className="h-2 w-2 rounded-[2px] bg-ice-calm" />
                {`${t["admx.seriesSignups"]} `}
              </span>
            </p>
            <ul className="mt-3 divide-y divide-ink/[0.07] border-y border-ink/10 dark:divide-white/[0.07] dark:border-white/10">
              {series.map((day) => (
                <li
                  key={day.date}
                  className="grid grid-cols-[7rem_minmax(0,1fr)] items-center gap-3 py-2 sm:grid-cols-[9rem_minmax(0,1fr)]"
                >
                  <span className="aks-meta truncate font-semibold">
                    {formatDate(day.date, lang)}
                  </span>
                  <span className="grid gap-1">
                    <span className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="h-2 min-w-0 rounded-[2px] bg-ice-calm"
                        style={{ width: `${(day.signups / maxValue) * 100}%` }}
                      />
                      <span className="shrink-0 text-[13px] font-semibold tabular-nums text-ink dark:text-white">
                        {formatCount(day.signups, lang)}
                      </span>
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

const emptyEventForm: EventInput = {
  title_id: "",
  title_en: "",
  description_id: "",
  description_en: "",
  terms_id: "",
  terms_en: "",
  type: "read_chapters",
  category: "",
  genre: "",
  banner_url: "",
  audience: "reader",
  template: "card",
  recurrence: "none",
  max_participants: 0,
  contest_metric: "likes",
  contest_novel_id: "",
  winner_count: 1,
  target: 1,
  starts_at: "",
  ends_at: "",
  active: true,
};

function EventsSection() {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  // Create/edit/toggle are super_admin-only on the server;
  // employees read the list (no buttons that 403).
  const isOwner = user?.role === "super_admin";
  const confirm = useConfirm();
  const [events, setEvents] = useState<AdminEvent[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [form, setForm] = useState<EventInput>(emptyEventForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [bannerUploading, setBannerUploading] = useState(false);
  const [ranking, setRanking] = useState<{
    event: AdminEvent;
    entries: ContestEntry[];
  } | null>(null);
  const eventPages = useVisibleCount(20);

  async function onBannerFile(file: File | null) {
    if (!file) return;
    setBannerUploading(true);
    setFormError(null);
    try {
      // Same upload mechanism as hero banners (own-upload path).
      const url = await adminUploadHeroBanner(file);
      setForm((prev) => ({ ...prev, banner_url: url }));
    } catch (err) {
      setFormError(imageStorageErrorMessage(err) ?? t["admx.eventBannerError"]);
    } finally {
      setBannerUploading(false);
    }
  }

  const load = useCallback(async () => {
    setError(null);
    try {
      setEvents(await adminListEvents());
    } catch (err) {
      setError(err);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    setFormError(null);
    try {
      const input: EventInput = {
        ...form,
        recurrence:
          form.type === "fansart_contest" ? "none" : form.recurrence,
        contest_metric:
          form.type === "fansart_contest" ? form.contest_metric : "",
        starts_at: form.starts_at
          ? new Date(form.starts_at).toISOString()
          : "",
        ends_at: form.ends_at ? new Date(form.ends_at).toISOString() : "",
      };
      if (editingId) await adminUpdateEvent(editingId, input);
      else await adminCreateEvent(input);
      setForm(emptyEventForm);
      setEditingId(null);
      setFormOpen(false);
      setNotice(`${t["admx.eventSaved"]} ${form.title_id.trim()}`);
      await load();
    } catch (err) {
      // Inside the sheet, never behind the modal.
      setFormError(adminErrorMessage(t, err));
    } finally {
      setSaving(false);
    }
  }

  async function onToggleActive(event: AdminEvent) {
    if (
      event.active &&
      !(await confirm(
        t["admx.eventConfirmDeactivate"].replace(
          "{title}",
          lang === "id" ? event.titleId : event.titleEn,
        ),
        { destructive: true },
      ))
    ) {
      return;
    }
    setBusyId(event.id);
    setNotice(null);
    setActionError(null);
    try {
      await adminUpdateEvent(event.id, { active: !event.active });
      setNotice(
        `${lang === "id" ? event.titleId : event.titleEn}: ${!event.active ? t.adminActive : t.adminInactive}`,
      );
      await load();
    } catch (err) {
      setActionError(adminErrorMessage(t, err));
    } finally {
      setBusyId(null);
    }
  }

  function startEdit(event: AdminEvent) {
    setFormError(null);
    setFormOpen(true);
    setEditingId(event.id);
    setForm({
      title_id: event.titleId,
      title_en: event.titleEn,
      description_id: event.descriptionId,
      description_en: event.descriptionEn,
      terms_id: event.termsId,
      terms_en: event.termsEn,
      type: event.type,
      category: event.category,
      genre: event.genre,
      banner_url: event.bannerUrl,
      audience: event.audience,
      template: event.template,
      recurrence: event.recurrence,
      max_participants: event.maxParticipants ?? 0,
      contest_metric: event.contestMetric || "likes",
      contest_novel_id: event.contestNovelId,
      winner_count: event.winnerCount,
      target: event.target,
          starts_at: event.startsAt ? event.startsAt.slice(0, 16) : "",
      ends_at: event.endsAt ? event.endsAt.slice(0, 16) : "",
      active: event.active,
    });
  }

  async function onDelete(event: AdminEvent) {
    const title = lang === "id" ? event.titleId : event.titleEn;
    if (
      !(await confirm(
        t["admx.eventConfirmDelete"].replace("{title}", title),
        { destructive: true },
      ))
    ) {
      return;
    }
    setBusyId(event.id);
    setNotice(null);
    setActionError(null);
    try {
      const result = await adminDeleteEvent(event.id);
      setNotice(
        result.deleted
          ? `${title}: ${t["admx.eventDeleted"]}`
          : `${title}: ${t["admx.eventDeactivatedOnly"]}`,
      );
      await load();
    } catch (err) {
      setActionError(adminErrorMessage(t, err));
    } finally {
      setBusyId(null);
    }
  }

  function onDuplicate(event: AdminEvent) {
    // Adakan lagi: form terisi konfigurasi lama, admin tinggal
    // atur periode baru lalu simpan sebagai campaign baru.
    startEdit(event);
    setEditingId(null);
    setForm((prev) => ({ ...prev, starts_at: "", ends_at: "", active: true }));
  }

  async function onShowRanking(event: AdminEvent) {
    setBusyId(event.id);
    setActionError(null);
    try {
      setRanking({
        event,
        entries: await fetchEventContest(event.id, true),
      });
    } catch (err) {
      setActionError(adminErrorMessage(t, err));
    } finally {
      setBusyId(null);
    }
  }

  const textField = (
    label: string,
    key: "title_id" | "title_en",
    required = false,
  ) => (
    <div>
      <label className={labelClass} htmlFor={`event-${key}`}>
        {label}
      </label>
      <input
        id={`event-${key}`}
        className={inputClass}
        value={form[key]}
        required={required}
        onChange={(e) => setForm((prev) => ({ ...prev, [key]: e.target.value }))}
      />
    </div>
  );

  return (
    <div>
      {notice && <SuccessBox message={notice} />}
      {actionError && <ErrorBox message={actionError} />}
      {!isOwner && <SuperOnlyNote />}
      {error !== null && events === null ? (
        <SectionError error={error} onRetry={() => void load()} />
      ) : (
        <>
          {error !== null && (
            <SectionError error={error} onRetry={() => void load()} />
          )}
          {isOwner && (
            <AdminToolbar>
              <button
                type="button"
                onClick={() => {
                  setEditingId(null);
                  setForm(emptyEventForm);
                  setFormError(null);
                  setFormOpen(true);
                }}
                className={primaryButtonClass}
              >
                {t["admx.eventNew"]}
              </button>
            </AdminToolbar>
          )}
          <AdminSheet
            open={formOpen && isOwner}
            title={editingId ? `${t.adminEdit} — ${t["admx.eventsTitle"]}` : t["admx.eventNew"]}
            onClose={() => setFormOpen(false)}
          >
          <form onSubmit={onSubmit} className="grid gap-4">
            {formError && <ErrorBox message={formError} />}
            <div className="grid gap-4 sm:grid-cols-2">
              {textField(t["admx.eventTitleId"], "title_id", true)}
              {textField(t["admx.eventTitleEn"], "title_en", true)}
              <div>
                <label className={labelClass} htmlFor="event-description_id">
                  {t["admx.eventDescId"]}
                </label>
                <textarea
                  id="event-description_id"
                  className={`${inputClass} min-h-[80px] resize-y`}
                  value={form.description_id}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, description_id: e.target.value }))
                  }
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="event-description_en">
                  {t["admx.eventDescEn"]}
                </label>
                <textarea
                  id="event-description_en"
                  className={`${inputClass} min-h-[80px] resize-y`}
                  value={form.description_en}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, description_en: e.target.value }))
                  }
                />
              </div>
              <div className="sm:col-span-2">
                <label className={labelClass} htmlFor="event-terms_id">
                  {t["admx.eventTermsId"]}
                </label>
                <textarea
                  id="event-terms_id"
                  className={`${inputClass} min-h-[120px] resize-y`}
                  value={form.terms_id}
                  placeholder={t["admx.eventTermsHint"]}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, terms_id: e.target.value }))
                  }
                />
              </div>
              <div className="sm:col-span-2">
                <label className={labelClass} htmlFor="event-terms_en">
                  {t["admx.eventTermsEn"]}
                </label>
                <textarea
                  id="event-terms_en"
                  className={`${inputClass} min-h-[120px] resize-y`}
                  value={form.terms_en}
                  placeholder={t["admx.eventTermsHint"]}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, terms_en: e.target.value }))
                  }
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="event-type">
                  {t["admx.eventType"]}
                </label>
                <select
                  id="event-type"
                  className={inputClass}
                  value={form.type}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, type: e.target.value }))
                  }
                >
                  <option value="read_chapters">{t["admx.eventTypeRead"]}</option>
                  <option value="give_likes">{t["admx.eventTypeLike"]}</option>
                  <option value="write_comments">{t["admx.eventTypeComment"]}</option>
                  <option value="post_fanwork">{t["admx.eventTypeFanwork"]}</option>
                  <option value="fansart_contest">{t["admx.eventTypeContest"]}</option>
                </select>
              </div>
              <div>
                <label className={labelClass} htmlFor="event-audience">
                  {t["admx.eventAudience"]}
                </label>
                <select
                  id="event-audience"
                  className={inputClass}
                  value={form.audience}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, audience: e.target.value }))
                  }
                >
                  <option value="reader">{t["admx.eventAudienceReader"]}</option>
                  <option value="creator">{t["admx.eventAudienceCreator"]}</option>
                </select>
              </div>
              <div>
                <label className={labelClass} htmlFor="event-template">
                  {t["admx.eventTemplate"]}
                </label>
                <select
                  id="event-template"
                  className={inputClass}
                  value={form.template}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, template: e.target.value }))
                  }
                >
                  <option value="card">{t["admx.eventTemplateCard"]}</option>
                  <option value="banner">{t["admx.eventTemplateBanner"]}</option>
                  <option value="row">{t["admx.eventTemplateRow"]}</option>
                </select>
              </div>
              <div>
                <label className={labelClass} htmlFor="event-recurrence">
                  {t["admx.eventRecurrence"]}
                </label>
                <select
                  id="event-recurrence"
                  className={inputClass}
                  value={form.recurrence}
                  disabled={form.type === "fansart_contest"}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, recurrence: e.target.value }))
                  }
                >
                  <option value="none">{t["admx.eventRecurrenceNone"]}</option>
                  <option value="daily">{t["admx.eventRecurrenceDaily"]}</option>
                  <option value="weekly">{t["admx.eventRecurrenceWeekly"]}</option>
                  <option value="monthly">{t["admx.eventRecurrenceMonthly"]}</option>
                </select>
              </div>
              {form.type === "fansart_contest" && (
                <>
                  <div>
                    <label className={labelClass} htmlFor="event-contest-metric">
                      {t["admx.eventContestMetric"]}
                    </label>
                    <select
                      id="event-contest-metric"
                      className={inputClass}
                      value={form.contest_metric}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          contest_metric: e.target.value,
                        }))
                      }
                    >
                      <option value="likes">{t["ev.metricLikes"]}</option>
                      <option value="comments">{t["ev.metricComments"]}</option>
                      <option value="shares">{t["ev.metricShares"]}</option>
                      <option value="gifts">{t["ev.metricGifts"]}</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="event-winner-count">
                      {t["admx.eventWinnerCount"]}
                    </label>
                    <input
                      id="event-winner-count"
                      type="number"
                      min={1}
                      max={100}
                      className={inputClass}
                      value={form.winner_count}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          winner_count: Number(e.target.value) || 1,
                        }))
                      }
                    />
                  </div>
                </>
              )}
              {(form.type === "fansart_contest" ||
                form.type === "post_fanwork") && (
                <div>
                  <label className={labelClass} htmlFor="event-contest-novel">
                    {t["admx.eventContestNovel"]}
                  </label>
                  <input
                    id="event-contest-novel"
                    className={inputClass}
                    value={form.contest_novel_id}
                    autoComplete="off"
                    aria-describedby="event-contest-novel-hint"
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        contest_novel_id: e.target.value,
                      }))
                    }
                  />
                  <p id="event-contest-novel-hint" className="aks-meta mt-1.5">
                    {t["admx.eventContestNovelHint"]}
                  </p>
                </div>
              )}
              <div>
                <label className={labelClass} htmlFor="event-max-participants">
                  {t["admx.eventMaxParticipants"]}
                </label>
                <input
                  id="event-max-participants"
                  type="number"
                  min={0}
                  className={inputClass}
                  value={form.max_participants}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      max_participants: Number(e.target.value) || 0,
                    }))
                  }
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="event-category">
                  {t["admx.eventCategory"]}
                </label>
                <input
                  id="event-category"
                  className={inputClass}
                  value={form.category}
                  placeholder="lomba"
                  autoComplete="off"
                  aria-describedby="event-category-hint"
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, category: e.target.value }))
                  }
                />
                <p id="event-category-hint" className="aks-meta mt-1.5">
                  {t["admx.eventCategoryHint"]}
                </p>
              </div>
              <div>
                <label className={labelClass} htmlFor="event-genre">
                  {t["admx.eventGenre"]}
                </label>
                <input
                  id="event-genre"
                  className={inputClass}
                  value={form.genre}
                  placeholder="fantasi"
                  autoComplete="off"
                  aria-describedby="event-genre-hint"
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, genre: e.target.value }))
                  }
                />
                <p id="event-genre-hint" className="aks-meta mt-1.5">
                  {t["admx.eventGenreHint"]}
                </p>
              </div>
              <div>
                <label className={labelClass} htmlFor="event-target">
                  {t["admx.eventTarget"]}
                </label>
                <input
                  id="event-target"
                  type="number"
                  min={1}
                  required
                  className={inputClass}
                  value={form.target}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, target: Number(e.target.value) || 0 }))
                  }
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="event-starts">
                  {t["admx.eventStartsAt"]}
                </label>
                <input
                  id="event-starts"
                  type="datetime-local"
                  className={inputClass}
                  value={form.starts_at}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, starts_at: e.target.value }))
                  }
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="event-ends">
                  {t["admx.eventEndsAt"]}
                </label>
                <input
                  id="event-ends"
                  type="datetime-local"
                  className={inputClass}
                  value={form.ends_at}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, ends_at: e.target.value }))
                  }
                />
              </div>
            </div>
            <div>
              <span className={labelClass}>{t["admx.eventBanner"]}</span>
              {form.banner_url && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={resolveCoverUrl(form.banner_url) ?? form.banner_url}
                  alt={t["admx.eventBanner"]}
                  className="mt-2 aspect-[16/7] w-full max-w-md rounded-lg border border-ink/10 object-cover dark:border-white/10"
                />
              )}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <label className={`${secondaryButtonClass} cursor-pointer`}>
                  {bannerUploading
                    ? t["admx.eventBannerUploading"]
                    : t["admx.eventBannerUpload"]}
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    aria-label={t["admx.eventBannerUpload"]}
                    disabled={bannerUploading}
                    onChange={(e) => void onBannerFile(e.target.files?.[0] ?? null)}
                  />
                </label>
                {form.banner_url && (
                  <button
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, banner_url: "" }))}
                    className="aks-btn-ghost aks-btn-sm text-danger dark:text-danger-bright"
                  >
                    {t["admx.eventBannerRemove"]}
                  </button>
                )}
              </div>
              <p className="aks-meta mt-1.5">{t["admx.eventBannerHint"]}</p>
            </div>
            <label className="flex min-h-[38px] cursor-pointer items-center gap-2.5 text-sm font-semibold text-ink/85 dark:text-white/85">
              <input
                type="checkbox"
                checked={form.active}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, active: e.target.checked }))
                }
                className="h-4 w-4 shrink-0 accent-ice-deep"
              />
              {t.adminActive}
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={saving} className={primaryButtonClass}>
                {saving ? t.submitting : t["admx.eventSave"]}
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingId(null);
                  setForm(emptyEventForm);
                  setFormOpen(false);
                }}
                className={secondaryButtonClass}
              >
                {t.cancel}
              </button>
            </div>
          </form>
          </AdminSheet>

          {events === null ? (
            <LoadingRows />
          ) : events.length === 0 ? (
            <EmptyNote text={t["admx.eventsEmpty"]} />
          ) : (
            <AdminTableWrap className="mt-6 min-w-0">
              <table className="aks-table aks-admin-table">
                <thead>
                  <tr>
                    <th scope="col">{t["admx.eventsTitle"]}</th>
                    <th scope="col">{t.admStatusLabel}</th>
                    <th scope="col" className="text-right">
                      <span className="sr-only">{t.adminEdit}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
              {events.slice(0, eventPages.visible).map((event) => (
                <tr key={event.id}>
                  <td className="min-w-0">
                      <strong className="font-semibold text-ink dark:text-white">
                        {lang === "id" ? event.titleId : event.titleEn}
                      </strong>
                    <span className="aks-meta mt-0.5 block">
                      {humanizeKey(event.type, lang)}
                      {event.category &&
                        ` · ${t["ev.filterCategory"]}: ${humanizeKey(event.category, lang)}`}
                      {event.genre &&
                        ` · ${t["ev.filterGenre"]}: ${humanizeKey(event.genre, lang)}`}
                      {` · ${event.audience === "creator" ? t["admx.eventAudienceCreator"] : t["admx.eventAudienceReader"]}`}
                      {event.recurrence !== "none" &&
                        ` · ${event.recurrence}`}
                      {event.type === "fansart_contest" &&
                        ` · ${event.contestMetric}`}
                      {event.target > 0 &&
                        ` · ${t["admx.eventTarget"]} ${formatCount(event.target, lang)}`}
                      {event.endsAt &&
                        ` · ${t["cn.eventEnds"].replace("{date}", formatDate(event.endsAt, lang))}`}
                    </span>
                  </td>
                  <td className="align-middle" data-label={t.admStatusLabel}>
                      <AdminBadge
                        label={event.active ? t.adminActive : t.adminInactive}
                        tone={event.active ? "green" : "muted"}
                      />
                  </td>
                  <td
                    className="text-right align-middle"
                    data-label={t["admx.userActions"]}
                  >
                  {isOwner && (
                    <span className="inline-flex flex-wrap justify-end gap-1">
                      <AdminIconButton
                        icon="edit"
                        label={`${t.adminEdit}: ${lang === "id" ? event.titleId : event.titleEn}`}
                        onClick={() => startEdit(event)}
                      />
                      <AdminIconButton
                        icon={event.active ? "deactivate" : "activate"}
                        label={`${event.active ? t["admx.eventDeactivate"] : t["admx.eventActivate"]}: ${lang === "id" ? event.titleId : event.titleEn}`}
                        busy={busyId === event.id}
                        onClick={() => void onToggleActive(event)}
                      />
                      <AdminIconButton
                        icon="plus"
                        label={`${t["admx.eventDuplicate"]}: ${lang === "id" ? event.titleId : event.titleEn}`}
                        onClick={() => onDuplicate(event)}
                      />
                      <AdminIconButton
                        icon="delete"
                        label={`${t["admx.eventDelete"]}: ${lang === "id" ? event.titleId : event.titleEn}`}
                        busy={busyId === event.id}
                        onClick={() => void onDelete(event)}
                      />
                      {event.type === "fansart_contest" && (
                        <>
                          <button
                            type="button"
                            disabled={busyId === event.id}
                            onClick={() => void onShowRanking(event)}
                            className="aks-btn-ghost aks-btn-sm"
                          >
                            {t["admx.eventRanking"]}
                          </button>
                        </>
                      )}
                    </span>
                  )}
                  </td>
                </tr>
              ))}
                </tbody>
              </table>
              <AdminShowMore total={events.length} visible={eventPages.visible} onShowMore={eventPages.showMore} />
            </AdminTableWrap>
          )}
          <AdminSheet
            open={ranking !== null}
            title={`${t["ev.rankingTitle"]} — ${ranking ? (lang === "id" ? ranking.event.titleId : ranking.event.titleEn) : ""}`}
            onClose={() => setRanking(null)}
          >
            {ranking && ranking.entries.length === 0 ? (
              <EmptyNote text={t["ev.rankingEmpty"]} />
            ) : (
              <ul className="space-y-2">
                {(ranking?.entries ?? []).slice(0, 10).map((entry) => (
                  <li
                    key={entry.postId}
                    className="flex items-center gap-3 rounded-2xl border border-ink/10 px-3.5 py-2.5 dark:border-white/10"
                  >
                    <span
                      className={`w-7 shrink-0 text-center font-reader text-[20px] font-bold tabular-nums ${
                        entry.rank === 1
                          ? "text-[#d99a00]"
                          : entry.rank === 2
                            ? "text-[#8b98a5]"
                            : entry.rank === 3
                              ? "text-[#b06a35]"
                              : "text-ink/30 dark:text-white/30"
                      }`}
                    >
                      {entry.rank}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-ink dark:text-white">
                        {entry.authorName}
                      </span>
                      <span className="block truncate text-xs text-ink/60 dark:text-white/60">
                        {entry.novelTitle}
                        {""}
                      </span>
                    </span>
                    <span className="shrink-0 text-sm font-bold tabular-nums text-ink dark:text-white">
                      {formatCount(entry.metricValue, lang)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </AdminSheet>
        </>
      )}
    </div>
  );
}

const SECTIONS: Record<
  string,
  { section: AdminSection; titleKey: string; subtitleKey: string }
> = {
  dashboard: {
    section: "dashboard",
    titleKey: "admx.dashboard",
    subtitleKey: "admx.dashboardSubtitle",
  },
  monitoring: {
    section: "monitoring",
    titleKey: "mon.title",
    subtitleKey: "admx.monitoringSubtitle",
  },
  "events": {
    section: "events",
    titleKey: "admx.eventsTitle",
    subtitleKey: "admx.eventsSubtitle",
  },
  moderation: {
    section: "moderation",
    titleKey: "admx.moderationTitle",
    subtitleKey: "admx.moderationSubtitle",
  },
  "post-reports": {
    section: "post-reports",
    titleKey: "post.adminTitle",
    subtitleKey: "post.adminSubtitle",
  },
  taxonomy: {
    section: "taxonomy",
    titleKey: "admx.taxonomyTitle",
    subtitleKey: "admx.taxonomySubtitle",
  },
  integrations: {
    section: "integrations",
    titleKey: "admx.integrationsTitle",
    subtitleKey: "admx.integrationsSubtitle",
  },
  admins: {
    section: "admins",
    titleKey: "admx.adminsTitle",
    subtitleKey: "admx.adminsSubtitle",
  },
  "anti-abuse": {
    section: "anti-abuse",
    titleKey: "admx.antiAbuseTitle",
    subtitleKey: "admx.antiAbuseSubtitle",
  },
};

function AdminConsoleInner({ section }: { section: AdminSection }) {
  const { t } = useI18n();
  const config = SECTIONS[section] ?? SECTIONS.dashboard;
  const title = t[config.titleKey as keyof typeof t];
  const subtitle = t[config.subtitleKey as keyof typeof t];
  return (
    <AdminShell active={config.section} title={title} subtitle={subtitle}>
      {config.section === "dashboard" && <DashboardSection />}
      {config.section === "monitoring" && <AdminMonitoringSection />}
      {config.section === "events" && <EventsSection />}
      {config.section === "moderation" && <ModerationSection />}
      {config.section === "post-reports" && <AdminPostReportsSection />}
      {config.section === "taxonomy" && (<><TaxonomySection /><AdminAchievementsSection /></>)}
      {config.section === "integrations" && <IntegrationsSection />}
      {config.section === "admins" && <AdminsSection />}
      {config.section === "anti-abuse" && <AntiAbuseSection />}
    </AdminShell>
  );
}

export function AdminDashboardClient({
  section = "dashboard",
}: {
  section?: AdminSection;
}) {
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();
  // Legacy /admin?section=… -> real /admin/<section> route.
  useEffect(() => {
    if (section !== "dashboard") return;
    const target = legacyAdminRedirect("/admin", window.location.search);
    if (target) router.replace(localizedHref(target));
  }, [router, localizedHref, section]);
  return (
    <AdminGuard>
      <AdminConsoleInner section={section} />
    </AdminGuard>
  );
}
