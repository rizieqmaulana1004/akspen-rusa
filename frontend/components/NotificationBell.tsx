"use client";

// Notification bell: unread badge, dropdown list with deep links,
// mark-all-read, and per-category preferences. Polls lightly while
// signed in; copy comes from i18n templates keyed by event kind.

import Link from "@/components/LocaleLink";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError,
  fetchNotificationPreferences,
  fetchNotifications,
  markNotificationsRead,
  updateNotificationPreference,
  type AppNotification,
  type NotificationCategory,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useStudioHost } from "@/components/useStudioHost";
import { formatCount, relativeTime, useI18n } from "@/lib/i18n";
import { notificationHref } from "@/lib/notificationHref";

// AKSPEN surfaces only: novel chapters, comments, community,
// suggestions, system. Legacy contract/marketplace/fanfic/cover/
// audiobook categories are never offered as preferences.
const CATEGORIES: NotificationCategory[] = [
  "chapters",
  "comments",
  "community",
  "suggestions",
  "system",
];


// Category icon + soft tone per notification kind (panel A).
function notifIcon(kind: string): { path: React.ReactNode; tone: string } {
  const book = (<><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></>);
  const heart = <path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3.4 1-4.5 2.5C10.9 4 9.3 3 7.5 3A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z"/>;
  const chat = <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>;
  const gift = (<><rect x="3" y="8" width="18" height="4"/><path d="M12 8v13M5 12v9h14v-9M12 8a3 3 0 1 1 3-3c0 2-3 3-3 3zM12 8a3 3 0 1 0-3-3c0 2 3 3 3 3z"/></>);
  const brief = (<><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/></>);
  const bell = (<><path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></>);
  const star = <path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21 7 14.2 2 9.3l6.9-1z"/>;
  if (kind.startsWith("chapter")) return { path: book, tone: "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright" };
  if (kind.includes("like") || kind.includes("gift")) return { path: kind.includes("gift") ? gift : heart, tone: "bg-warning-soft text-warning dark:bg-warning/15 dark:text-warning-bright" };
  if (kind.startsWith("comment") || kind.startsWith("post_comment") || kind.startsWith("chat")) return { path: chat, tone: "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright" };
  if (kind.startsWith("contract") || kind.startsWith("bid") || kind.startsWith("job") || kind.startsWith("talent") || kind.startsWith("retainer") || kind.startsWith("milestone") || kind.startsWith("dispute")) return { path: brief, tone: "bg-success-soft text-success dark:bg-success/15 dark:text-success-bright" };
  if (kind.startsWith("rating")) return { path: star, tone: "bg-warning-soft text-warning dark:bg-warning/15 dark:text-warning-bright" };
  return { path: bell, tone: "bg-ink/[0.06] text-ink/60 dark:bg-white/10 dark:text-white/65" };
}

export function NotificationBell({ icon, onOpenChange }: { icon: React.ReactNode; onOpenChange?: (open: boolean) => void }) {
  const { t, lang } = useI18n();
  const { href: creatorHref } = useStudioHost();
  const L = (id: string, en: string) => (lang === "id" ? id : en);
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  useEffect(() => { onOpenChange?.(open); }, [open, onOpenChange]);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [showPrefs, setShowPrefs] = useState(false);
  const [prefs, setPrefs] = useState<Record<NotificationCategory, boolean> | null>(null);
  const [prefsLoading, setPrefsLoading] = useState(false);
  const [prefsError, setPrefsError] = useState(false);
  const [actionError, setActionError] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // Sesi mati (401 definitif): berhenti polling selamanya di
  // mount ini — tamu/sesi basi tidak menembak API tiap menit
  // dan console tidak merah berulang (Rizieq, 2026-12-26).
  const [sessionDead, setSessionDead] = useState(false);
  const refresh = useCallback(async () => {
    if (!user || sessionDead) return;
    try {
      const data = await fetchNotifications();
      setItems(data.notifications);
      setUnread(data.unreadCount);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setSessionDead(true);
      }
      // Transient API failure: bell stays quiet, next poll retries.
    }
  }, [user, sessionDead]);

  useEffect(() => {
    void refresh();
    if (!user || sessionDead) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [refresh, user, sessionDead]);

  useEffect(() => {
    if (!open) return;
    const onClick = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!user) return null;

  const labelFor = (n: AppNotification): string => {
    const templates: Record<string, string> = {
      comment_new: t.notifCommentNew,
      comment_reply: t.notifCommentReply,
      // Profile gifts carry no novel — the novel template would
      // hang on "…untuk" with nothing after it.
      gift_received:
        n.payload.novel_title || n.payload.novel_slug
          ? t.notifGiftReceived
          : t.notifGiftReceivedProfile,
      bid_new: t.notifBidNew,
      contract_started: t.notifContractStarted,
      milestone_delivered: t.notifMilestoneDelivered,
      milestone_accepted: t.notifMilestoneAccepted,
      milestone_rejected: t.notifMilestoneRejected,
      contract_completed: t.notifContractCompleted,
      contract_cancelled: t.notifContractCancelled,
      contract_disputed: t.notifContractDisputed,
      audio_delivered: t.notifAudioDelivered,
      audio_accepted: t.notifAudioAccepted,
      audio_revision: t.notifAudioRevision,
      contract_message: t.notifContractMessage,
      editor_review_submitted: t.notifEditorReviewSubmitted,
      editor_review_accepted: t.notifEditorReviewAccepted,
      editor_review_revision: t.notifEditorReviewRevision,
      cover_sketch_submitted: t.notifCoverSketchSubmitted,
      cover_sketch_revision: t.notifCoverSketchRevision,
      cover_sketch_approved: t.notifCoverSketchApproved,
      cover_accepted: t.notifCoverAccepted,
      contract_extension: t.notifContractExtension,
      contract_extension_decided: t.notifContractExtensionDecided,
      cover_delivered: t.notifCoverDelivered,
      cover_revision_requested: t.notifCoverRevisionRequested,
      suggestion_new: t.notifSuggestionNew,
      target_comment_new: t.notifTargetCommentNew,
      dispute_resolved: t.notifDisputeResolved,
      job_alert: t.notifJobAlert,
      talent_invited: t.notifTalentInvited,
      rating_new: t.notifRatingNew,
      post_like: t.notifPostLike,
      post_comment: t.notifPostComment,
      chat_message: t.notifChatMessage,
      chapter_new: t.notifChapterNew,
      fanfic_offer_new: t.notifFanficOfferNew,
      fanfic_offer_accepted: t.notifFanficOfferAccepted,
      fanfic_offer_rejected: t.notifFanficOfferRejected,
      fanfic_offer_countered: t.notifFanficOfferCountered,
      retainer_failed: t.notifRetainerFailed,
      // Staff-action kinds (abuse.go / plagiarism.go): the reason
      // staff recorded travels in payload.message / payload.reason.
      abuse_warning: t.notifAbuseWarning,
      content_takedown: t.notifContentTakedown,
      account_suspended: t.notifAccountSuspended,
      plagiarism_confirmed: t.notifPlagiarismConfirmed,
      plagiarism_takedown: t.notifPlagiarismTakedown,
      plagiarism_claim_rejected: t.notifPlagiarismClaimRejected,
    };
    const template = templates[n.kind] ?? t.notifGeneric;
    const message = n.payload.message ?? n.payload.reason ?? "";
    const amount = n.payload.amount ?? undefined;
    const until = n.payload.suspended_until
      ? new Intl.DateTimeFormat(lang === "id" ? "id-ID" : "en-US", {
          dateStyle: "medium",
          timeStyle: "short",
        }).format(new Date(n.payload.suspended_until))
      : "—";
    const fill = (text: string, token: string, value: string) =>
      text.replace(token, () => value);
    let out = template;
    out = fill(out, "{actor}", n.payload.actor_name ?? "—");
    out = fill(
      out,
      "{novel}",
      n.payload.novel_title ?? n.payload.novel_slug ?? "—",
    );
    out = fill(out, "{chapter}", String(n.payload.chapter_number ?? "—"));
    out = fill(
      out,
      "{amount}",
      amount === undefined ? "—" : formatCount(amount, lang),
    );
    out = fill(out, "{until}", until);
    out = fill(out, "{message}", message);
    return out.replace(/:\s*$/, "").trim();
  };

  const categoryLabel = (category: NotificationCategory): string => {
    const labels: Record<NotificationCategory, string> = {
      comments: t.notifCatComments,
      contracts: t.notifCatContracts,
      marketplace: t.notifCatMarketplace,
      fanfic: t.notifCatFanfic,
      suggestions: t.notifCatSuggestions,
      cover: t.notifCatCover,
      audiobook: t.notifCatAudiobook,
      chapters: t.notifCatChapters,
      community: t.notifCatCommunity,
      system: t.notifCatSystem,
    };
    return labels[category];
  };

  const loadPrefs = async () => {
    setPrefsLoading(true);
    setPrefsError(false);
    try {
      setPrefs(await fetchNotificationPreferences());
    } catch {
      setPrefsError(true);
    } finally {
      setPrefsLoading(false);
    }
  };

  const togglePrefs = async () => {
    const next = !showPrefs;
    setShowPrefs(next);
    if (next && !prefs && !prefsLoading) void loadPrefs();
  };

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => {
          setOpen((prev) => !prev);
          void refresh();
        }}
        aria-label={
          unread > 0
            ? `${t.notifications} — ${t.notifUnreadLabel.replace("{count}", String(unread))}`
            : t.notifications
        }
        aria-haspopup="menu"
        aria-expanded={open}
        className="aks-icon-btn relative h-11 w-11 rounded-full lg:rounded-lg"
      >
        {icon}
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 grid min-h-[18px] min-w-[18px] place-items-center rounded-full bg-danger px-1 text-[10px] font-semibold tabular-nums text-white ring-2 ring-white dark:ring-graphite">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div
          role="menu"
          aria-label={t.notifications}
          className="aks-dropdown fixed inset-x-3 top-[72px] z-popover flex max-h-[calc(100dvh-84px)] w-auto flex-col overflow-hidden rounded-[18px] border border-ink/10 bg-white/85 shadow-[0_14px_36px_rgba(15,44,66,0.14)] backdrop-blur-xl dark:border-white/10 dark:bg-graphite-surface/85 sm:absolute sm:inset-x-auto sm:right-0 sm:top-[calc(100%+8px)] sm:max-h-[calc(100dvh-80px)] sm:w-[360px] sm:max-w-[calc(100vw-32px)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-ink/[0.08] px-4 py-2 dark:border-white/10">
            <p className="text-[15px] font-bold text-ink dark:text-white">
              {t.notifications}
            </p>
            <div className="ml-auto flex flex-wrap gap-1">
              {unread > 0 && (
                <button
                  type="button"
                  className="min-h-[44px] rounded-md px-2.5 text-[13px] font-semibold text-ice-deep transition-colors hover:bg-ice-soft dark:text-ice-bright dark:hover:bg-white/10"
                  onClick={async () => {
                    setActionError(false);
                    try {
                      setUnread(await markNotificationsRead("all"));
                      setItems((prev) =>
                        prev.map((n) => ({ ...n, read: true })),
                      );
                    } catch {
                      setActionError(true);
                    }
                  }}
                >
                  {t.notifMarkAllRead}
                </button>
              )}
            </div>
          </div>

          {actionError && (
            <p
              role="alert"
              className="border-b border-ink/[0.08] px-2.5 py-2 text-[13px] font-medium text-danger dark:border-white/10 dark:text-danger-bright"
            >
              {t.notifActionError}
            </p>
          )}

          {showPrefs && !prefs && (
            <div className="border-b border-ink/[0.08] px-2.5 py-3 dark:border-white/10">
              {prefsError ? (
                <p role="alert" className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-danger dark:text-danger-bright">
                  {t.notifPrefsError}
                  <button
                    type="button"
                    onClick={() => void loadPrefs()}
                    className="min-h-[44px] rounded-md px-2.5 font-semibold text-ice-deep hover:bg-ice-soft dark:text-ice-bright dark:hover:bg-white/10"
                  >
                    {t.retry}
                  </button>
                </p>
              ) : (
                <p role="status" className="text-[13px] text-ink/55 dark:text-white/55">
                  {t.mpLoading}
                </p>
              )}
            </div>
          )}

          {showPrefs && prefs && (
            <ul className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-b border-ink/[0.08] px-3 py-1.5 dark:border-white/10">
              {CATEGORIES.map((category) => (
                <li key={category}>
                  <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-md px-1 text-sm font-medium text-ink transition-colors hover:bg-ink/[0.03] dark:text-white dark:hover:bg-white/[0.04]">
                    {categoryLabel(category)}
                    <input
                      type="checkbox"
                      checked={prefs[category] ?? true}
                      onChange={async (event) => {
                        const enabled = event.target.checked;
                        setPrefs((prev) =>
                          prev ? { ...prev, [category]: enabled } : prev,
                        );
                        setActionError(false);
                        try {
                          await updateNotificationPreference(category, enabled);
                        } catch {
                          setPrefs((prev) =>
                            prev ? { ...prev, [category]: !enabled } : prev,
                          );
                          setActionError(true);
                        }
                      }}
                      className="h-[18px] w-[18px] shrink-0 accent-ice-deep"
                    />
                  </label>
                </li>
              ))}
            </ul>
          )}

          {items.length === 0 ? (
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-7 text-left">
              <p className="font-reader text-[17px] font-semibold text-ink dark:text-white">
                {t.notifEmpty}
              </p>
              <p className="mt-1 max-w-[32ch] text-[13px] leading-5 text-ink/55 dark:text-white/55">
                {t.notifEmptyHint}
              </p>
            </div>
          ) : (
            <ul className="min-h-0 flex-1 divide-y divide-ink/[0.06] overflow-y-auto overscroll-contain dark:divide-white/[0.07]">
              {items.map((n) => (
                <li key={n.id}>
                  <Link
                    href={
                      // Empty stored href must not dump a reader
                      // notification into the Studio gate.
                      n.href ? creatorHref(notificationHref(n)) : "/"
                    }
                    onClick={async () => {
                      setOpen(false);
                      if (!n.read) {
                        try {
                          setUnread(await markNotificationsRead([n.id]));
                          setItems((prev) =>
                            prev.map((item) =>
                              item.id === n.id
                                ? { ...item, read: true }
                                : item,
                            ),
                          );
                        } catch {
                          // Navigation already happened; the next
                          // poll reconciles the badge.
                        }
                      }
                    }}
                    className={`flex items-start gap-3 px-4 py-3 text-sm leading-5 transition-colors hover:bg-ink/[0.04] dark:hover:bg-white/[0.06] ${
                      n.read
                        ? "font-medium text-ink/70 dark:text-white/70"
                        : "bg-ice-soft/50 font-semibold text-ink dark:bg-ice/10 dark:text-white"
                    }`}
                  >
                    <span aria-hidden="true" className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${notifIcon(n.kind).tone}`}>
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">{notifIcon(n.kind).path}</svg>
                    </span>
                    <span className="min-w-0 flex-1 break-words">
                      {`${labelFor(n)} `}
                      <span
                        className="mt-0.5 block text-xs font-normal text-ink/50 dark:text-white/50"
                        title={new Intl.DateTimeFormat(
                          lang === "id" ? "id-ID" : "en-US",
                          { dateStyle: "medium", timeStyle: "short" },
                        ).format(new Date(n.createdAt))}
                      >
                        {relativeTime(n.createdAt, lang)}
                      </span>
                    </span>
                    {!n.read && <span aria-hidden="true" className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-ice-calm dark:bg-ice" />}
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            aria-expanded={showPrefs}
            onClick={() => void togglePrefs()}
            className="min-h-[44px] shrink-0 border-t border-ink/[0.08] px-4 text-center text-[13px] font-medium text-ink/55 transition-colors hover:text-ice-deep dark:border-white/10 dark:text-white/55 dark:hover:text-ice-bright"
          >
            {t.notifPreferences}
          </button>
        </div>
      )}
    </div>
  );
}
