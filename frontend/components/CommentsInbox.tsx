"use client";

// Reader-comments inbox for authors (props-driven, no API calls):
// unread dot + filter, per-comment reply box, mark read / mark all read.

import { useMemo, useState } from "react";
import { formatCount, relativeTime, useI18n } from "@/lib/i18n";
import { StudioEmptyState, useStudio2Text } from "./StudioEmptyState";
import { PendingLink } from "./PendingLink";

export interface StudioInboxComment {
  id: string;
  authorName: string;
  authorAvatarUrl?: string | null;
  body: string;
  createdAt: string;
  isRead: boolean;
  novelTitle?: string;
  /** e.g. "Bab 12" — parent formats label + number. */
  chapterLabel?: string;
  chapterTitle?: string;
  /** Quoted paragraph the comment hangs on, if paragraph-level. */
  paragraphExcerpt?: string;
  replyCount?: number;
  replies?: { id: string; authorName: string; body: string; createdAt: string }[];
  /** Deep link to the chapter + comment (reader highlights it). */
  href?: string;
}

export interface CommentsInboxProps {
  comments: StudioInboxComment[];
  onReply: (
    comment: StudioInboxComment,
    text: string,
  ) => void | Promise<void>;
  onMarkRead: (comment: StudioInboxComment) => void | Promise<void>;
  onMarkAllRead?: () => void | Promise<void>;
  /** Jump to the chapter/paragraph in context. */
  onOpenComment?: (comment: StudioInboxComment) => void;
  /** Parent already shows a comments heading + hint; keep only
   *  the unread badge / mark-all row, no second title. */
  hideTitle?: boolean;
}

export function CommentsInbox({
  comments,
  onReply,
  onMarkRead,
  onMarkAllRead,
  onOpenComment,
  hideTitle = false,
}: CommentsInboxProps) {
  const { t, lang } = useI18n();
  const s2 = useStudio2Text();
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [replyOpenId, setReplyOpenId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [errorId, setErrorId] = useState<string | null>(null);
  const [sentId, setSentId] = useState<string | null>(null);
  // Mark-read used to fire-and-forget: a failed request left the
  // unread dot in place with no explanation (and an unhandled
  // rejection), and mark-all could be double-fired.
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const [markError, setMarkError] = useState(false);

  async function handleMarkRead(comment: StudioInboxComment) {
    if (markingId) return;
    setMarkingId(comment.id);
    setMarkError(false);
    try {
      await onMarkRead(comment);
    } catch {
      setMarkError(true);
    } finally {
      setMarkingId(null);
    }
  }

  async function handleMarkAllRead() {
    if (!onMarkAllRead || markingAll) return;
    setMarkingAll(true);
    setMarkError(false);
    try {
      await onMarkAllRead();
    } catch {
      setMarkError(true);
    } finally {
      setMarkingAll(false);
    }
  }

  const unreadCount = comments.filter((c) => !c.isRead).length;
  const visible = useMemo(
    () =>
      [...comments]
        .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
        .filter((c) => filter === "all" || !c.isRead),
    [comments, filter],
  );

  async function handleReply(comment: StudioInboxComment) {
    const text = (drafts[comment.id] ?? "").trim();
    if (!text) return;
    setSendingId(comment.id);
    setErrorId(null);
    try {
      await onReply(comment, text);
      setDrafts((prev) => ({ ...prev, [comment.id]: "" }));
      setReplyOpenId(null);
      setSentId(comment.id);
      // The reply already landed; a mark-read failure must not
      // surface as an unhandled rejection or undo the sent state.
      if (!comment.isRead) {
        try {
          await onMarkRead(comment);
        } catch {
          setMarkError(true);
        }
      }
    } catch {
      setErrorId(comment.id);
    } finally {
      setSendingId(null);
    }
  }

  const tabClass = (active: boolean) =>
    `aks-pill px-4 text-sm ${active ? "aks-pill-active" : ""}`;

  return (
    <section
      className="border-t aks-divider pt-5"
      aria-label={s2("commentsInboxTitle", "Kotak Komentar", "Comments Inbox")}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {hideTitle && unreadCount > 0 && (
            <span className="aks-badge bg-ice-calm text-white">
              {formatCount(unreadCount, lang)}
            </span>
          )}
          {!hideTitle && (
          <>
          <h2 className="aks-h2">
            {s2("commentsInboxTitle", "Kotak Komentar", "Comments Inbox")}
            {unreadCount > 0 && (
              <span className="aks-badge ml-2 bg-ice-calm align-middle text-white">
                {formatCount(unreadCount, lang)}
              </span>
            )}
          </h2>
          <p className="aks-meta mt-1 max-w-2xl">
            {s2(
              "commentsInboxHint",
              "Komentar pembaca di semua novelmu. Balas langsung dari sini.",
              "Reader comments across all your novels. Reply right from here.",
            )}
          </p>
          </>
          )}
        </div>
        {onMarkAllRead && unreadCount > 0 && (
          <button
            type="button"
            disabled={markingAll}
            onClick={() => void handleMarkAllRead()}
            className="aks-btn-secondary"
          >
            {s2("commentsMarkAllRead", "Tandai Semua Dibaca", "Mark All Read")}
          </button>
        )}
      </div>
      {markError && (
        <p
          role="alert"
          className="aks-popover mt-3 rounded-full border border-danger/25 bg-danger-soft/80 px-4 py-2.5 text-sm font-semibold text-danger backdrop-blur dark:border-danger-bright/30 dark:bg-danger/10 dark:text-danger-bright"
        >
          {s2(
            "commentsMarkReadError",
            "Gagal menandai dibaca. Coba lagi.",
            "Failed to mark as read. Try again.",
          )}
        </p>
      )}

      <div className="mt-4 flex flex-wrap gap-2" role="tablist" aria-label={s2("commentsFilterLabel", "Saring komentar", "Filter comments")}>
        <button
          type="button"
          role="tab"
          aria-selected={filter === "all"}
          onClick={() => setFilter("all")}
          className={tabClass(filter === "all")}
        >
          {s2("commentsFilterAll", "Semua", "All")} ({formatCount(comments.length, lang)})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === "unread"}
          onClick={() => setFilter("unread")}
          className={tabClass(filter === "unread")}
        >
          {s2("commentsFilterUnread", "Belum Dibaca", "Unread")} ({formatCount(unreadCount, lang)})
        </button>
      </div>

      {visible.length === 0 ? (
        <div className="mt-4">
          <StudioEmptyState
            compact
            title={
              filter === "unread"
                ? s2(
                    "commentsUnreadEmpty",
                    "Semua komentar sudah dibaca",
                    "All comments are read",
                  )
                : s2(
                    "commentsEmpty",
                    "Belum ada komentar pembaca",
                    "No reader comments yet",
                  )
            }
            hint={s2(
              "commentsEmptyHint",
              "Komentar baru akan muncul di sini begitu pembaca menuliskannya.",
              "New comments will appear here as readers post them.",
            )}
          />
        </div>
      ) : (
        <ul className="aks-stagger aks-stagger-in mt-4 divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
          {visible.map((comment) => {
            const replyOpen = replyOpenId === comment.id;
            const draft = drafts[comment.id] ?? "";
            const sending = sendingId === comment.id;
            const context = [
              comment.novelTitle,
              [comment.chapterLabel, comment.chapterTitle]
                .filter(Boolean)
                .join(" — ") || undefined,
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <li
                key={comment.id}
                className={`border-l-[3px] py-4 pl-3 pr-1 ${
                  comment.isRead
                    ? "border-transparent"
                    : "border-ice-calm bg-ice-soft/40 dark:border-ice dark:bg-ice/[0.07]"
                }`}
              >
                <div className="flex items-start gap-3">
                  {comment.authorAvatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={comment.authorAvatarUrl}
                      alt=""
                      loading="lazy"
                      className="h-10 w-10 shrink-0 rounded-full object-cover"
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ice-soft font-reader text-base font-semibold text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
                    >
                      {comment.authorName.charAt(0).toUpperCase() || "?"}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-2 text-[15px] font-semibold text-ink dark:text-white">
                      {!comment.isRead && (
                        <span
                          role="img"
                          aria-label={s2("commentUnread", "Belum dibaca", "Unread")}
                          className="h-2.5 w-2.5 shrink-0 rounded-full bg-ice"
                        />
                      )}
                      <span className="truncate">{`${comment.authorName} `}</span>
                      <span className="aks-meta font-semibold">
                        {relativeTime(comment.createdAt, lang)}
                      </span>
                    </p>
                    {context && (
                      <p className="aks-meta break-words font-semibold text-ice-deep dark:text-ice-bright">
                        {context}
                      </p>
                    )}
                    {comment.paragraphExcerpt && (
                      <blockquote className="mt-2 border-l-2 border-ink/20 pl-3 font-reader text-[15px] italic leading-relaxed text-ink/70 dark:border-white/20 dark:text-white/70">
                        {comment.paragraphExcerpt}
                      </blockquote>
                    )}
                    <p className="mt-1.5 whitespace-pre-wrap break-words text-[15px] leading-relaxed text-ink/90 dark:text-white/90">
                      {comment.body}
                    </p>
                    {(comment.replies ?? []).length > 0 && (
                      <ul className="mt-3 space-y-2 border-l-2 border-ice/40 pl-3">
                        {(comment.replies ?? []).map((reply) => (
                          <li key={reply.id} className="text-sm leading-relaxed">
                            <strong className="font-semibold text-ink dark:text-white">{`${reply.authorName} `}</strong>
                            <span className="aks-meta">{relativeTime(reply.createdAt, lang)}</span>
                            <p className="whitespace-pre-wrap break-words text-ink/90 dark:text-white/90">{reply.body}</p>
                          </li>
                        ))}
                      </ul>
                    )}
                    {sentId === comment.id && !replyOpen && (
                      <p className="mt-2 text-sm font-semibold text-ice-deep dark:text-ice-bright">
                        {s2("commentReplySent", "Balasan terkirim.", "Reply sent.")}
                      </p>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        aria-expanded={replyOpen}
                        onClick={() => {
                          setReplyOpenId(replyOpen ? null : comment.id);
                          setSentId(null);
                        }}
                        className="aks-btn-secondary aks-btn-sm"
                      >
                        {s2("commentReply", "Balas", "Reply")}
                        {comment.replyCount != null && comment.replyCount > 0
                          ? ` (${formatCount(comment.replyCount, lang)})`
                          : ""}
                      </button>
                      {!comment.isRead && (
                        <button
                          type="button"
                          disabled={markingId === comment.id}
                          onClick={() => void handleMarkRead(comment)}
                          className="aks-btn-secondary aks-btn-sm"
                        >
                          {s2("commentMarkRead", "Tandai Dibaca", "Mark Read")}
                        </button>
                      )}
                      {comment.href ? (
                        <PendingLink
                          href={comment.href}
                          className="aks-btn-secondary aks-btn-sm"
                        >
                          {s2("commentOpenContext", "Lihat di Bab", "View in Chapter")}
                        </PendingLink>
                      ) : onOpenComment ? (
                        <button
                          type="button"
                          onClick={() => onOpenComment(comment)}
                          className="aks-btn-secondary aks-btn-sm"
                        >
                          {s2("commentOpenContext", "Lihat di Bab", "View in Chapter")}
                        </button>
                      ) : null}
                    </div>
                    {replyOpen && (
                      <div className="mt-3">
                        <label className="sr-only" htmlFor={`reply-${comment.id}`}>
                          {s2(
                            "commentReplyLabel",
                            "Balasan untuk {name}",
                            "Reply to {name}",
                            { name: comment.authorName },
                          )}
                        </label>
                        <textarea
                          id={`reply-${comment.id}`}
                          className="aks-input min-h-[88px] resize-y leading-relaxed"
                          value={draft}
                          maxLength={2000}
                          placeholder={s2(
                            "commentReplyPlaceholder",
                            "Tulis balasanmu…",
                            "Write your reply…",
                          )}
                          onChange={(e) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [comment.id]: e.target.value,
                            }))
                          }
                        />
                        {errorId === comment.id && (
                          <p role="alert" className="mt-2 text-sm font-semibold text-danger dark:text-danger-bright">
                            {s2(
                              "commentReplyError",
                              "Balasan gagal terkirim. Coba lagi.",
                              "Reply failed to send. Try again.",
                            )}
                          </p>
                        )}
                        <div className="mt-2 flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={sending || draft.trim().length === 0}
                            onClick={() => void handleReply(comment)}
                            className="aks-btn-primary aks-btn-sm"
                          >
                            {sending ? t.postingComment : t.postComment}
                          </button>
                          <button
                            type="button"
                            disabled={sending}
                            onClick={() => setReplyOpenId(null)}
                            className="aks-btn-secondary aks-btn-sm"
                          >
                            {t.studioCancel}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
