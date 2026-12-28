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
import { relativeTime, useI18n } from "@/lib/i18n";
import { notificationHref } from "@/lib/notificationHref";
import { isNewChapterNotificationKind } from "@/lib/akspenFollow";
import { focusMenuItem, handleMenuKeyDown } from "@/components/menuKeyboard";
import { AnchoredPanel } from "@/components/AnchoredPanel";

// AKSPEN saja: komentar materi, praktik, + info sistem
// (kategori backend "materi"/"praktik"/"system"). Kategori
// warisan Novelovia (bab, komunitas, kontrak, marketplace,
// fanfic, cover, audiobook, saran editor) tidak pernah
// ditawarkan sebagai preferensi dan baris lamanya generik.
const CATEGORIES: NotificationCategory[] = ["materi", "praktik", "system"];


// Category icon + soft tone per notification kind (panel A).
function notifIcon(kind: string): { path: React.ReactNode; tone: string } {
  const chat = <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>;
  const bell = (<><path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></>);
  if (kind.startsWith("comment") || kind.startsWith("material_comment")) {
    return { path: chat, tone: "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright" };
  }
  if (isNewChapterNotificationKind(kind)) {
    const book = <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V4a1 1 0 0 0-1-1H6.5A2.5 2.5 0 0 0 4 5.5v14ZM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>;
    return { path: book, tone: "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright" };
  }
  if (kind.startsWith("practice_")) {
    const check = (<><path d="M5 4h14v16H5z"/><path d="m9 13 2 2 4-4"/></>);
    return { path: check, tone: "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright" };
  }
  return { path: bell, tone: "bg-ink/[0.06] text-ink/70 dark:bg-white/10 dark:text-white/70" };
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
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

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
    const onCloseRequest = () => setOpen(false);
    window.addEventListener("akspen:close-notifications", onCloseRequest);
    return () =>
      window.removeEventListener("akspen:close-notifications", onCloseRequest);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onClick = (event: PointerEvent) => {
      // Panel portal di body: klik di panel bukan klik luar.
      const target = event.target as Node;
      if (
        !rootRef.current?.contains(target) &&
        !panelRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && event.isTrusted) {
        setOpen(false);
        triggerRef.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener("pointerdown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!user) return null;

  const labelFor = (n: AppNotification): string => {
    // Hanya jenis yang hidup di AKSPEN yang punya copy khusus.
    // Baris lama warisan platform novel
    // tidak ditampilkan dengan copy fitur yang sudah dihapus:
    // pesan staf bila ada, selain itu generik AKSPEN.
    const templates: Record<string, string> = {
      comment_new: t.notifCommentNew,
      comment_reply: t.notifCommentReply,
      material_comment: t.notifMaterialComment,
      material_comment_reply: t.notifMaterialCommentReply,
      practice_submitted: t.notifPracticeSubmitted,
      practice_reviewed:
        n.payload.passed === true
          ? t.notifPracticeReviewedPassed
          : n.payload.passed === false
            ? t.notifPracticeReviewedFailed
            : t.notifPracticeReviewed,
      abuse_warning: t.notifAbuseWarning,
      content_takedown: t.notifContentTakedown,
      akspen_novel_admin_review:
        "Novelmu sudah dinilai admin. Lihat penilaian admin di halaman novelmu.",
      akspen_novel_takedown:
        "Novelmu diturunkan admin dari katalog. Alasannya ada di halaman novelmu.",
      akspen_novel_restored:
        "Novelmu dipulihkan admin. Kamu bisa menerbitkannya lagi dari Studio Sastra.",
      account_suspended: t.notifAccountSuspended,
    };
    const message = (n.payload.message ?? n.payload.reason ?? "").trim();
    // Bab baru penulis yang diikuti: teks dari payload
    // (penulis + judul novel + nomor/judul bab), pesan backend
    // jadi cadangan bila payload-nya tipis.
    if (isNewChapterNotificationKind(n.kind)) {
      const author = (n.payload.author_name ?? n.payload.actor_name ?? "").trim();
      const novelTitle = (n.payload.novel_title ?? "").trim();
      const chapter =
        typeof n.payload.chapter_number === "number" &&
        n.payload.chapter_number >= 1
          ? `Bab ${n.payload.chapter_number}${n.payload.chapter_title ? `: ${n.payload.chapter_title}` : ""}`
          : (n.payload.chapter_title ?? "").trim();
      const parts = [
        author ? `${author} menerbitkan bab baru` : "Bab baru terbit",
        novelTitle ? `di ${novelTitle}` : "",
        chapter ? `(${chapter})` : "",
      ].filter(Boolean);
      return novelTitle || chapter ? `${parts.join(" ")}.` : message || `${parts.join(" ")}.`;
    }
    const template = templates[n.kind];
    if (!template) return message || t.notifGeneric;
    const until = n.payload.suspended_until
      ? new Intl.DateTimeFormat(lang === "id" ? "id-ID" : "en-US", {
          dateStyle: "medium",
          timeStyle: "short",
        }).format(new Date(n.payload.suspended_until))
      : "—";
    return template
      .replace("{actor}", () => n.payload.actor_name ?? "—")
      .replace("{material}", () => n.payload.material_title ?? "materi")
      .replace("{until}", () => until)
      .replace("{message}", () => message)
      .replace(/:\s*$/, "")
      .trim();
  };

  const categoryLabel = (category: NotificationCategory): string =>
    category === "materi"
      ? t.notifCatMateri
      : category === "praktik"
        ? t.notifCatPraktik
        : t.notifCatSystem;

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
        ref={triggerRef}
        type="button"
        onClick={() => {
          setOpen((prev) => !prev);
          void refresh();
        }}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
          e.preventDefault();
          const where = e.key === "ArrowDown" ? "first" : "last";
          if (open) {
            focusMenuItem(panelRef.current, where);
          } else {
            setOpen(true);
            void refresh();
            requestAnimationFrame(() =>
              focusMenuItem(panelRef.current, where),
            );
          }
        }}
        aria-label={
          unread > 0
            ? `${t.notifications} — ${t.notifUnreadLabel.replace("{count}", String(unread))}`
            : t.notifications
        }
        aria-haspopup="dialog"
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
        <AnchoredPanel
          role="dialog"
          anchorRef={triggerRef}
          panelRef={panelRef}
          label={t.notifications}
          width={360}
          onKeyDown={(e) =>
            handleMenuKeyDown(e, panelRef.current, {
              onClose: () => setOpen(false),
              trigger: triggerRef.current,
            })
          }
          className="flex max-h-[calc(100dvh-84px)] flex-col overflow-hidden rounded-[18px] shadow-[0_14px_36px_rgba(15,44,66,0.14)] sm:max-h-[calc(100dvh-80px)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-ink/[0.08] px-4 py-2 dark:border-white/10">
            <p className="text-[15px] font-bold text-ink dark:text-white">
              {t.notifications}
            </p>
            <div className="ml-auto flex flex-wrap gap-1">
              {unread > 0 && (
                <button
                  type="button"
                  data-menu-item
                  className="min-h-[44px] rounded-md px-2.5 text-[13px] font-semibold text-ice-deep transition-colors hover:bg-ice-soft dark:text-ice-bright dark:hover:bg-white/10"
                  onClick={async () => {
                    setActionError(false);
                    try {
                      setUnread(await markNotificationsRead("all"));
                      setItems((prev) =>
                        prev.map((n) => ({ ...n, read: true })),
                      );
                      // Tombol ini hilang setelah semua terbaca:
                      // fokus jangan jatuh ke body.
                      requestAnimationFrame(() =>
                        focusMenuItem(panelRef.current, "first"),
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
                    data-menu-item
                      onClick={() => void loadPrefs()}
                    className="min-h-[44px] rounded-md px-2.5 font-semibold text-ice-deep hover:bg-ice-soft dark:text-ice-bright dark:hover:bg-white/10"
                  >
                    {t.retry}
                  </button>
                </p>
              ) : (
                <p role="status" className="text-[13px] text-ink/70 dark:text-white/65">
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
                      data-menu-item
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
                      className="h-6 w-6 shrink-0 accent-ice-deep"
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
              <p className="mt-1 max-w-[32ch] text-[13px] leading-5 text-ink/70 dark:text-white/65">
                {t.notifEmptyHint}
              </p>
            </div>
          ) : (
            <ul className="min-h-0 flex-1 divide-y divide-ink/[0.06] overflow-y-auto overscroll-contain dark:divide-white/[0.07]">
              {items.map((n) => (
                <li key={n.id}>
                  <Link
                    data-menu-item
                      href={creatorHref(notificationHref(n))}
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
                        className="mt-0.5 block text-xs font-normal text-ink/70 dark:text-white/65"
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
            data-menu-item
            aria-expanded={showPrefs}
            onClick={() => void togglePrefs()}
            className="min-h-[44px] shrink-0 border-t border-ink/[0.08] px-4 text-center text-[13px] font-medium text-ink/70 transition-colors hover:text-ice-deep dark:border-white/10 dark:text-white/65 dark:hover:text-ice-bright"
          >
            {t.notifPreferences}
          </button>
        </AnchoredPanel>
      )}
    </div>
  );
}
