"use client";

// Community post card (Komunitas feed + public profile posts):
// author header, body, optional image (click to enlarge), optional
// attached-novel card, Like / Comment / Share bar. Like is
// optimistic with rollback; comments expand inline with pagination;
// the ⋯ menu carries delete (own post) / report (others), both via
// real dialogs — never window.confirm/prompt. Guests may read;
// liking/commenting/reporting sends them to login with a return path.

import Link from "@/components/LocaleLink";
import { profileHref } from "@/lib/profileHref";
import {
  useRouter } from "next/navigation";
import { useStudioHost } from "@/components/useStudioHost";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useConfirm } from "@/components/ConfirmDialog";
import { ModalShell } from "@/components/ModalShell";
import { NovelCover } from "@/components/NovelCover";
import { CoinIcon, GiftButton } from "@/components/GiftButton";
import { FramedAvatar, NameBadges } from "@/components/AchievementBadge";
import { ApiError, blockChatUser, isAdminRole } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatCount, formatDecimal, genreLabel, relativeTime, useI18n } from "@/lib/i18n";
import type { Genre } from "@/lib/mock";
import {
  isPostRateLimited,
  mergePostPage,
  postSharePath,
  togglePostLike,
  type CommunityPost,
  type PostComment,
} from "@/lib/posts";
import {
  createPostComment,
  deletePost,
  deletePostComment,
  fetchPostComments,
  reportPost,
  sharePostApi,
  togglePostLikeApi,
} from "@/lib/postsApi";

function Icon({ children, filled = false }: { children: ReactNode; filled?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-5 w-5 shrink-0"
    >
      {children}
    </svg>
  );
}

const ICONS = {
  heart: (
    <path d="M12 20.5C7 16.5 3.5 13.3 3.5 9.6A4.6 4.6 0 0 1 12 6.7a4.6 4.6 0 0 1 8.5 2.9c0 3.7-3.5 6.9-8.5 10.9z" />
  ),
  comment: (
    <path d="M21 12a8 8 0 0 1-8 8H4l-1 1V12a8 8 0 0 1 8-8h2a8 8 0 0 1 8 8z" />
  ),
  share: (
    <>
      <circle cx="6" cy="12" r="2.5" />
      <circle cx="18" cy="6" r="2.5" />
      <circle cx="18" cy="18" r="2.5" />
      <path d="m8.2 10.8 7.6-3.6M8.2 13.2l7.6 3.6" />
    </>
  ),
  dots: (
    <>
      <circle cx="5" cy="12" r="1" fill="currentColor" />
      <circle cx="12" cy="12" r="1" fill="currentColor" />
      <circle cx="19" cy="12" r="1" fill="currentColor" />
    </>
  ),
  flag: <path d="M5 21V4h11l-2 4 2 4H5" />,
  trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />,
  book: (
    <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" />
  ),
  close: <path d="M6 6l12 12M18 6L6 18" />,
  chevron: <path d="m9 6 6 6-6 6" />,
};

export function PostAvatar({
  name,
  avatarUrl,
  className = "h-10 w-10 text-sm",
  achievements,
}: {
  name: string;
  avatarUrl: string | null;
  className?: string;
  achievements?: import("@/lib/achievements").AchievementSummary | null;
}) {
  if (avatarUrl) {
    return (
      <FramedAvatar summary={achievements}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={avatarUrl}
        alt=""
        className={`${className} shrink-0 rounded-full object-cover`}
      />
      </FramedAvatar>
    );
  }
  return (
    <FramedAvatar summary={achievements}>
    <span
      aria-hidden="true"
      className={`${className} flex shrink-0 items-center justify-center rounded-full bg-ice-soft font-bold text-ice-deep dark:bg-ice/15 dark:text-ice-bright`}
    >
      {(name.trim()[0] ?? "?").toUpperCase()}
    </span>
    </FramedAvatar>
  );
}

function loginHref(): string {
  const next =
    typeof window !== "undefined"
      ? `${window.location.pathname}${window.location.search}`
      : "/komunitas";
  return `/login?next=${encodeURIComponent(next)}`;
}

/** Teks user tidak pernah HTML. URL dirender sebagai tautan
 *  dengan domain tujuan tampil jelas; tautan luar Novelovia
 *  wajib konfirmasi peringatan phishing sebelum dibuka. */
function SafeLinkText({ text }: { text: string }) {
  const { t } = useI18n();
  const confirm = useConfirm();
  const parts = text.split(/(\b(?:https?:\/\/|www\.)[^\s<>"']+)/gi);
  return (
    <>
      {parts.map((part, i) => {
        if (!/^(?:https?:\/\/|www\.)/i.test(part)) {
          return <span key={i}>{part}</span>;
        }
        const href = /^www\./i.test(part) ? `https://${part}` : part;
        let host = "";
        try {
          host = new URL(href).hostname;
        } catch {
          return <span key={i}>{part}</span>;
        }
        const official =
          host === "novelovia.com" ||
          host.endsWith(".novelovia.com") ||
          host === "dunianaskah.my.id" ||
          host.endsWith(".dunianaskah.my.id") ||
          host === window.location.hostname;
        return (
          <a
            key={i}
            href={href}
            target="_blank"
            rel="noopener noreferrer nofollow ugc"
            className="font-semibold text-ice-deep underline decoration-ice/50 underline-offset-2 break-all dark:text-ice-bright"
            onClick={async (e) => {
              if (official) return;
              e.preventDefault();
              const ok = await confirm(
                t["post.externalLinkBody"].replace("{domain}", host),
                {
                  title: t["post.externalLinkTitle"],
                  confirmLabel: t["post.externalLinkOpen"].replace(
                    "{domain}",
                    host,
                  ),
                },
              );
              if (ok) window.open(href, "_blank", "noopener,noreferrer");
            }}
          >
            {part}
            {!official && (
              <span className="ml-1 rounded-full bg-ink/[0.06] px-1.5 py-0.5 align-middle text-[11px] font-bold text-ink/60 no-underline dark:bg-white/[0.08] dark:text-white/60">
                {host}
              </span>
            )}
          </a>
        );
      })}
    </>
  );
}

const menuItemClass =
  "flex min-h-[44px] w-full items-center gap-2.5 rounded-md px-2.5 text-left text-sm font-semibold text-ink/85 transition-colors hover:bg-ink/[0.04] dark:text-white/85 dark:hover:bg-white/[0.06] [&>svg]:h-[18px] [&>svg]:w-[18px]";

export function PostCard({
  post: initialPost,
  highlighted = false,
  defaultCommentsOpen = false,
  onDeleted,
}: {
  post: CommunityPost;
  highlighted?: boolean;
  defaultCommentsOpen?: boolean;
  onDeleted?: (postId: string) => void;
}) {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();
  const confirm = useConfirm();
  const [post, setPost] = useState(initialPost);
  const [menuOpen, setMenuOpen] = useState(false);
  const [likePending, setLikePending] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [imageOpen, setImageOpen] = useState(false);
  const [adultRevealed, setAdultRevealed] = useState(false);
  const [reportTarget, setReportTarget] = useState<
    { commentId?: string } | null
  >(null);
  const [commentsOpen, setCommentsOpen] = useState(defaultCommentsOpen);
  const [comments, setComments] = useState<PostComment[] | null>(null);
  const [commentsHasMore, setCommentsHasMore] = useState(false);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentsError, setCommentsError] = useState(false);
  const [commentBody, setCommentBody] = useState("");
  const [commentSending, setCommentSending] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLElement>(null);

  // A different post in this slot (list refresh) resets local state.
  useEffect(() => {
    setPost(initialPost);
    setAdultRevealed(false);
    setComments(null);
    setCommentsOpen(defaultCommentsOpen);
    setNotice("");
    setError("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPost.id]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (highlighted) {
      rootRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }, [highlighted]);

  const isStaff = isAdminRole(user?.role);
  const requireLogin = () => {
    router.push(localizedHref(loginHref()));
  };

  async function loadComments(offset: number) {
    setCommentsLoading(true);
    setCommentsError(false);
    try {
      const page = await fetchPostComments(post.id, { limit: 20, offset });
      setComments((prev) =>
        offset === 0 ? page.items : mergePostPage(prev ?? [], page.items),
      );
      setCommentsHasMore(page.hasMore);
    } catch {
      setCommentsError(true);
    } finally {
      setCommentsLoading(false);
    }
  }

  useEffect(() => {
    if (commentsOpen && comments === null && !commentsLoading) {
      void loadComments(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commentsOpen]);

  async function onLike() {
    if (!user) return requireLogin();
    if (likePending || isStaff) return;
    const before = post;
    setPost(togglePostLike(post));
    setLikePending(true);
    setError("");
    try {
      const result = await togglePostLikeApi(post.id);
      setPost((prev) => ({
        ...prev,
        likedByMe: result.liked,
        likeCount: result.likeCount,
      }));
    } catch (err) {
      setPost(before); // rollback the optimistic toggle
      if (err instanceof ApiError && err.status === 401) requireLogin();
      else setError(t["post.loadError"]);
    } finally {
      setLikePending(false);
    }
  }

  /** Copy the share link; false (with the error shown) on failure.
   *  The textarea fallback covers insecure contexts where
   *  navigator.clipboard does not exist. */
  async function copyLink(url: string): Promise<boolean> {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const area = document.createElement("textarea");
        area.value = url;
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        const ok = document.execCommand("copy");
        area.remove();
        if (!ok) throw new Error("copy failed");
      }
    } catch {
      setError(t["post.copyFailed"]);
      return false;
    }
    setNotice(t.linkCopied);
    return true;
  }

  async function onShare() {
    const url = `${window.location.origin}${postSharePath(post.id, lang)}`;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ url });
      } catch (err) {
        // Cancelled sheet: nothing shared, nothing counted.
        if (err instanceof DOMException && err.name === "AbortError") return;
        // Share sheet unavailable after all: fall through to copy.
        if (!(await copyLink(url))) return;
      }
    } else if (!(await copyLink(url))) {
      return;
    }
    setError("");
    // Count the share server-side; optimistic +1, reconciled with
    // the server total, rolled back if the count call fails (the
    // link is still copied either way).
    setPost((prev) => ({ ...prev, shareCount: prev.shareCount + 1 }));
    try {
      const shareCount = await sharePostApi(post.id);
      setPost((prev) => ({ ...prev, shareCount }));
    } catch {
      setPost((prev) => ({
        ...prev,
        shareCount: Math.max(0, prev.shareCount - 1),
      }));
    }
  }

  async function onDeletePost() {
    setMenuOpen(false);
    const ok = await confirm(t["post.deleteConfirmBody"], {
      title: t["post.deleteConfirmTitle"],
      destructive: true,
      confirmLabel: t["post.deletePost"],
    });
    if (!ok) return;
    try {
      await deletePost(post.id);
      onDeleted?.(post.id);
    } catch {
      setError(t["post.deleteError"]);
    }
  }

  async function onBlockAuthor() {
    setMenuOpen(false);
    if (!user) return requireLogin();
    const ok = await confirm(t["post.blockAuthorBody"], {
      title: t["post.blockAuthorTitle"],
      destructive: true,
      confirmLabel: t["post.blockAuthor"],
    });
    if (!ok) return;
    try {
      await blockChatUser(post.author.id);
      setNotice(t["post.blockAuthorDone"]);
      onDeleted?.(post.id);
    } catch {
      setError(t["post.deleteError"]);
    }
  }

  async function onSubmitComment(e: FormEvent) {
    e.preventDefault();
    const body = commentBody.trim();
    if (!body || commentSending) return;
    if (!user) return requireLogin();
    setCommentSending(true);
    setError("");
    try {
      const comment = await createPostComment(post.id, body);
      setComments((prev) => mergePostPage(prev ?? [], [comment]));
      setPost((prev) => ({ ...prev, commentCount: prev.commentCount + 1 }));
      setCommentBody("");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) requireLogin();
      else if (isPostRateLimited(err)) setError(t["post.rateLimited"]);
      else setError(t["post.commentError"]);
    } finally {
      setCommentSending(false);
    }
  }

  async function onDeleteComment(comment: PostComment) {
    const ok = await confirm(t["post.deleteCommentConfirm"], {
      destructive: true,
      confirmLabel: t.deleteComment,
    });
    if (!ok) return;
    try {
      await deletePostComment(post.id, comment.id);
      setComments((prev) => (prev ?? []).filter((c) => c.id !== comment.id));
      setPost((prev) => ({
        ...prev,
        commentCount: Math.max(0, prev.commentCount - 1),
      }));
    } catch {
      setError(t["post.deleteError"]);
    }
  }

  const authorHref = post.author.id
    ? profileHref(post.author.username, post.author.id)
    : null;
  return (
    <article
      ref={rootRef}
      aria-label={highlighted ? t["post.highlighted"] : undefined}
      className={`aks-card min-w-0 rounded-2xl shadow-card ${
        highlighted
          ? "border-ice-deep/50 ring-2 ring-ice/40 dark:border-ice/50"
          : ""
      }`}
    >
      <div className="aks-card-pad pb-3 sm:pb-3">
        <header className="flex items-start gap-3">
          {authorHref ? (
            <Link
              href={authorHref}
              aria-label={post.author.displayName}
              className="shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice"
            >
              <PostAvatar
                name={post.author.displayName}
                avatarUrl={post.author.avatarUrl}
                achievements={post.author.achievements}
              />
            </Link>
          ) : (
            <PostAvatar
              name={post.author.displayName}
              avatarUrl={post.author.avatarUrl}
              achievements={post.author.achievements}
            />
          )}
          <div className="min-w-0 flex-1">
            <p className="flex min-w-0 items-center gap-2">
              {authorHref ? (
                <Link
                  href={authorHref}
                  className="min-w-0 truncate text-[15px] font-bold leading-6 text-ink hover:text-ice-deep dark:text-white dark:hover:text-ice-bright"
                >
                  {post.author.displayName}
                </Link>
              ) : (
                <span className="min-w-0 truncate text-[15px] font-bold leading-6 text-ink dark:text-white">
                  {post.author.displayName}
                </span>
              )}
              <NameBadges summary={post.author.achievements} />
              {post.kind !== "post" && (
                <span className="shrink-0 rounded-full bg-ice-soft px-2 py-0.5 text-[11px] font-bold text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
                  {post.kind === "fansart"
                    ? t["post.kindFansart"]
                    : t["post.kindCosplay"]}
                </span>
              )}
              {post.isAdult && (
                <span className="shrink-0 rounded-full bg-danger px-2 py-0.5 text-[11px] font-bold text-white">
                  {t["post.adultBadge"]}
                </span>
              )}
            </p>
            <p className="aks-meta truncate">
              {[
                post.author.username ? `@${post.author.username}` : "",
                relativeTime(post.createdAt, lang),
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
          <div ref={menuRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label={t.moreActions}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              className="aks-icon-btn -mr-2 -mt-1"
            >
              <Icon>{ICONS.dots}</Icon>
            </button>
            {menuOpen && (
              <div
                role="menu"
                aria-label={t.moreActions}
                className="aks-dropdown aks-menu-panel absolute right-0 top-[calc(100%+4px)] z-popover w-56 max-w-[calc(100vw-32px)] rounded-lg border border-ink/10 bg-white p-1.5 shadow-lift dark:border-white/10 dark:bg-graphite-surface"
              >
                {post.mine ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void onDeletePost()}
                    className={`${menuItemClass} text-danger hover:bg-danger-soft dark:text-danger-bright dark:hover:bg-danger/10`}
                  >
                    <Icon>{ICONS.trash}</Icon>
                    {t["post.deletePost"]}
                  </button>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      if (!user) requireLogin();
                      else setReportTarget({});
                    }}
                    className={menuItemClass}
                  >
                    <Icon>{ICONS.flag}</Icon>
                    {t["post.reportPost"]}
                  </button>
                )}
                {!post.mine && !isStaff && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void onBlockAuthor()}
                    className={`${menuItemClass} text-danger hover:bg-danger-soft dark:text-danger-bright dark:hover:bg-danger/10`}
                  >
                    <Icon>{ICONS.flag}</Icon>
                    {t["post.blockAuthor"]}
                  </button>
                )}
              </div>
            )}
          </div>
        </header>

        {post.body && (
          <p className="mt-3 whitespace-pre-wrap break-words text-[15px] leading-[1.65] text-ink/90 dark:text-white/90">
            <SafeLinkText text={post.body} />
          </p>
        )}

        {post.novel && (
          <Link
            href={`/novel/${encodeURIComponent(post.novel.id || post.novel.slug)}`}
            className="mt-3 flex min-w-0 items-center gap-3 rounded-2xl border border-ink/10 bg-white p-3 shadow-card transition-colors hover:border-ice-deep/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice dark:border-white/10 dark:bg-graphite dark:hover:border-ice/50"
          >
            <NovelCover
              title={post.novel.title}
              author={post.novel.authorName}
              genre={post.novel.genre}
              coverUrl={post.novel.coverUrl}
              coverTone=""
              compact
              className="aspect-[2/3] w-[44px] shrink-0"
            />
            <span className="min-w-0 grow basis-0">
              <span className="aks-kicker block uppercase tracking-[0.1em] text-ice-deep dark:text-ice-bright">
                <span className="mr-1.5 inline-block align-[-2px] [&>svg]:h-3.5 [&>svg]:w-3.5">
                  <Icon>{ICONS.book}</Icon>
                </span>
                {t["post.attachedNovel"]}
              </span>
              <span className="mt-0.5 block truncate font-reader text-lead font-semibold leading-snug text-ink dark:text-white">
                {post.novel.title}
              </span>
              <span className="aks-meta block truncate">
                {[
                  post.novel.authorName,
                  post.novel.genre
                    ? genreLabel(t, post.novel.genre as Genre)
                    : "",
                  post.novel.likeRating !== null
                    ? `★ ${formatDecimal(post.novel.likeRating, lang)}`
                    : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
            <span aria-hidden="true" className="shrink-0 text-ink/40 dark:text-white/40">
              <Icon>{ICONS.chevron}</Icon>
            </span>
          </Link>
        )}
      </div>

      {post.hasImage && post.imageLocked && (
        <div
          role="img"
          aria-label={`${t["post.adultLockedTitle"]}. ${t["post.adultLockedHint"]}`}
          className="flex min-h-[220px] w-full flex-col items-center justify-center gap-2 bg-graphite px-6 py-10 text-center text-white"
        >
          <span className="rounded-full bg-danger px-3 py-1 text-sm font-extrabold">
            {t["post.adultBadge"]}
          </span>
          <p className="text-base font-bold">{t["post.adultLockedTitle"]}</p>
          <p className="max-w-sm text-sm leading-6 text-white/70">
            {t["post.adultLockedHint"]}
          </p>
        </div>
      )}
      {post.imageUrl && post.isAdult && !adultRevealed && (
        <button
          type="button"
          onClick={() => setAdultRevealed(true)}
          aria-label={`${t["post.adultLockedTitle"]}. ${t["post.adultTapToReveal"]}`}
          className="relative block w-full overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ice"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={post.imageUrl}
            alt=""
            aria-hidden="true"
            loading="lazy"
            className="max-h-[520px] w-full scale-110 bg-ink/[0.03] object-cover blur-2xl dark:bg-white/[0.04]"
          />
          <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-graphite/45 px-6 text-center text-white">
            <span className="rounded-full bg-danger px-3 py-1 text-sm font-extrabold">
              {t["post.adultBadge"]}
            </span>
            <span className="text-base font-bold">
              {t["post.adultLockedTitle"]}
            </span>
            <span className="text-sm font-semibold text-white/85">
              {t["post.adultTapToReveal"]}
            </span>
          </span>
        </button>
      )}
      {post.imageUrl && (!post.isAdult || adultRevealed) && (
        <div className="relative">
          <button
            type="button"
            onClick={() => setImageOpen(true)}
            aria-label={t["post.enlargeImage"]}
            className="block w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ice"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={post.imageUrl}
              alt={t["post.imageAlt"]}
              loading="lazy"
              className="max-h-[520px] w-full bg-ink/[0.03] object-cover dark:bg-white/[0.04]"
            />
          </button>
          {post.isAdult && (
            <button
              type="button"
              onClick={() => setAdultRevealed(false)}
              className="absolute right-3 top-3 min-h-[44px] rounded-full bg-graphite/75 px-3.5 text-[13px] font-bold text-white"
            >
              {t["post.adultHide"]}
            </button>
          )}
        </div>
      )}

      <div className="px-2 py-1 sm:px-3">
        <div
          className={`grid border-t border-ink/[0.08] dark:border-white/10 ${
            post.kind !== "post" ? "grid-cols-4" : "grid-cols-3"
          }`}
        >
          <button
            type="button"
            onClick={() => void onLike()}
            aria-pressed={post.likedByMe}
            aria-label={`${t["post.like"]} (${formatCount(post.likeCount, lang)})`}
            title={t["post.like"]}
            className={`flex min-h-[44px] min-w-0 items-center justify-center gap-1.5 rounded-lg px-1 text-sm font-semibold transition-colors hover:bg-ink/[0.04] dark:hover:bg-white/[0.06] ${
              post.likedByMe
                ? "text-ice-deep dark:text-ice-bright"
                : "text-ink/65 dark:text-white/65"
            }`}
          >
            <Icon filled={post.likedByMe}>{ICONS.heart}</Icon>
            <span className="tabular-nums">{formatCount(post.likeCount, lang)}</span>
          </button>
          <button
            type="button"
            onClick={() => setCommentsOpen((v) => !v)}
            aria-expanded={commentsOpen}
            aria-label={`${t["post.comment"]} (${formatCount(post.commentCount, lang)})`}
            title={t["post.comment"]}
            className="flex min-h-[44px] min-w-0 items-center justify-center gap-1.5 rounded-lg px-1 text-sm font-semibold text-ink/65 transition-colors hover:bg-ink/[0.04] dark:text-white/65 dark:hover:bg-white/[0.06]"
          >
            <Icon>{ICONS.comment}</Icon>
            <span className="tabular-nums">
              {formatCount(post.commentCount, lang)}
            </span>
          </button>
          <button
            type="button"
            onClick={() => void onShare()}
            aria-label={`${t["post.share"]} (${formatCount(post.shareCount, lang)})`}
            title={t["post.share"]}
            className="flex min-h-[44px] min-w-0 items-center justify-center gap-1.5 rounded-lg px-1 text-sm font-semibold text-ink/65 transition-colors hover:bg-ink/[0.04] dark:text-white/65 dark:hover:bg-white/[0.06]"
          >
            <Icon>{ICONS.share}</Icon>
            <span className="tabular-nums">
              {formatCount(post.shareCount, lang)}
            </span>
          </button>
          {post.kind !== "post" &&
            (post.mine || isStaff ? (
              <span
                aria-label={t["post.giftCoins"].replace(
                  "{count}",
                  formatCount(post.giftCoins, lang),
                )}
                className="flex min-h-[44px] min-w-0 items-center justify-center gap-1.5 px-1 text-sm font-semibold text-ink/65 dark:text-white/65"
              >
                <CoinIcon className="h-5 w-5 shrink-0" />
                <span className="tabular-nums">
                  {formatCount(post.giftCoins, lang)}
                </span>
              </span>
            ) : (
              <GiftButton
                iconOnlyMobile
                postId={post.id}
                authorId={post.author.id}
                authorName={post.author.displayName}
                className="flex min-h-[44px] min-w-0 items-center justify-center gap-1.5 rounded-lg px-1 text-sm font-semibold text-ink/65 transition-colors hover:bg-ink/[0.04] dark:text-white/65 dark:hover:bg-white/[0.06]"
              />
            ))}
        </div>
        {post.kind !== "post" && post.giftCoins > 0 && !post.mine && !isStaff && (
          <p className="px-2 pb-1 text-center text-[12px] font-medium text-ink/50 dark:text-white/50">
            {t["post.giftCoins"].replace(
              "{count}",
              formatCount(post.giftCoins, lang),
            )}
          </p>
        )}

        <div aria-live="polite">
          {notice && (
            <p className="px-2 pb-2 text-[13px] font-medium text-ice-deep dark:text-ice-bright">
              {notice}
            </p>
          )}
          {error && (
            <p role="alert" className="px-2 pb-2 text-[13px] font-medium text-danger dark:text-danger-bright">
              {error}
            </p>
          )}
        </div>

        {commentsOpen && (
          <section
            aria-label={t["post.comment"]}
            className="border-t border-ink/[0.08] px-2 py-3 dark:border-white/10 sm:px-3"
          >
            {comments === null && commentsLoading && (
              <div role="status" aria-label={t["post.loading"]} aria-busy="true">
                <span className="sr-only">{t["post.loading"]}</span>
                <div aria-hidden="true" className="space-y-3">
                  {[0, 1].map((i) => (
                    <div key={i} className="flex gap-2.5">
                      <div className="aks-skeleton h-8 w-8 shrink-0 rounded-full" />
                      <div className="min-w-0 flex-1">
                        <div className="aks-skeleton h-4 w-32 max-w-full" />
                        <div className="aks-skeleton mt-1.5 h-4 w-4/5" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {commentsError && comments === null && (
              <div className="flex flex-wrap items-center gap-3">
                <p role="alert" className="text-sm text-ink/70 dark:text-white/70">
                  {t["post.commentsLoadError"]}
                </p>
                <button
                  type="button"
                  onClick={() => void loadComments(0)}
                  className="aks-btn-secondary aks-btn-sm"
                >
                  {t.retry}
                </button>
              </div>
            )}
            {comments !== null && comments.length === 0 && (
              <p className="text-sm text-ink/55 dark:text-white/55">
                {t["post.commentsEmpty"]}
              </p>
            )}
            {comments !== null && comments.length > 0 && (
              <ul className="space-y-3">
                {comments.map((comment) => (
                  <li key={comment.id} className="flex min-w-0 gap-2.5">
                    <PostAvatar
                      name={comment.author.displayName}
                      avatarUrl={comment.author.avatarUrl}
                      achievements={comment.author.achievements}
                      className="h-8 w-8 text-xs"
                    />
                    <div className="min-w-0 flex-1 rounded-lg bg-ink/[0.035] px-3 py-2 dark:bg-white/[0.05]">
                      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                        {comment.author.id ? (
                          <Link
                            href={profileHref(comment.author.username, comment.author.id)}
                            className="min-w-0 truncate text-sm font-bold text-ink hover:text-ice-deep dark:text-white dark:hover:text-ice-bright"
                          >
                            {comment.author.displayName}
                          </Link>
                        ) : (
                          <span className="text-sm font-bold text-ink dark:text-white">
                            {comment.author.displayName}
                          </span>
                        )}
                        <NameBadges summary={comment.author.achievements} />
                        <span className="aks-meta">
                          {relativeTime(comment.createdAt, lang)}
                        </span>
                      </div>
                      <p className="whitespace-pre-wrap break-words text-sm leading-6 text-ink/85 dark:text-white/85">
                        <SafeLinkText text={comment.body} />
                      </p>
                      {!isStaff && (
                        <p className="-mb-1 mt-0.5 flex flex-wrap">
                          {comment.mine ? (
                            <button
                              type="button"
                              onClick={() => void onDeleteComment(comment)}
                              className="inline-flex min-h-[44px] items-center rounded-md px-2 text-[13px] font-semibold text-danger hover:bg-danger-soft dark:text-danger-bright dark:hover:bg-danger/10"
                            >
                              {t.deleteComment}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                if (!user) requireLogin();
                                else setReportTarget({ commentId: comment.id });
                              }}
                              className="inline-flex min-h-[44px] items-center rounded-md px-2 text-[13px] font-semibold text-ink/55 hover:bg-ink/[0.05] dark:text-white/55 dark:hover:bg-white/[0.07]"
                            >
                              {t["post.reportComment"]}
                            </button>
                          )}
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {commentsHasMore && (
              <button
                type="button"
                disabled={commentsLoading}
                onClick={() => void loadComments(comments?.length ?? 0)}
                className="aks-btn-ghost mt-2"
              >
                {commentsLoading ? t["post.loadingMore"] : t["post.commentsLoadMore"]}
              </button>
            )}

            {user && !isStaff ? (
              <form onSubmit={onSubmitComment} className="mt-3 flex items-start gap-2.5">
                <PostAvatar
                  name={user.displayName}
                  avatarUrl={user.avatarUrl ?? null}
                  className="h-8 w-8 text-xs"
                />
                <label className="min-w-0 flex-1">
                  <span className="sr-only">{t["post.commentLabel"]}</span>
                  <input
                    value={commentBody}
                    onChange={(e) => setCommentBody(e.target.value)}
                    placeholder={t["post.commentPlaceholder"]}
                    maxLength={1000}
                    className="aks-input mt-0 rounded-full px-4"
                  />
                </label>
                <button
                  type="submit"
                  disabled={!commentBody.trim() || commentSending}
                  className="aks-btn-primary aks-btn-sm shrink-0"
                >
                  {commentSending ? t["post.commentSending"] : t["post.commentSend"]}
                </button>
              </form>
            ) : (
              !isStaff && (
                <Link href={loginHref()} className="aks-btn-secondary mt-3">
                  {t.loginToComment}
                </Link>
              )
            )}
          </section>
        )}
      </div>

      {imageOpen && post.imageUrl && (
        <ModalShell
          label={t["post.imageAlt"]}
          onClose={() => setImageOpen(false)}
          closeOnBack
          panelClassName="max-w-3xl"
        >
          <div className="mb-3 flex items-center justify-end">
            <button
              type="button"
              onClick={() => setImageOpen(false)}
              aria-label={t["post.closeImage"]}
              className="aks-icon-btn"
            >
              <Icon>{ICONS.close}</Icon>
            </button>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={post.imageUrl}
            alt={t["post.imageAlt"]}
            className="max-h-[75dvh] w-full rounded-lg object-contain"
          />
        </ModalShell>
      )}

      {reportTarget && (
        <ReportDialog
          title={
            reportTarget.commentId
              ? t["post.reportComment"]
              : t["post.reportPost"]
          }
          onClose={() => setReportTarget(null)}
          onSubmit={async (reason) => {
            await reportPost(post.id, {
              reason,
              commentId: reportTarget.commentId,
            });
            setNotice(t["post.reportSent"]);
            setError("");
          }}
        />
      )}
    </article>
  );
}

function ReportDialog({
  title,
  onClose,
  onSubmit,
}: {
  title: string;
  onClose: () => void;
  onSubmit: (reason: string) => Promise<void>;
}) {
  const { t } = useI18n();
  const reasons = [
    t["post.reportReasonSpam"],
    t["post.reportReasonHarassment"],
    t["post.reportReasonInappropriate"],
    t["post.reportReasonAdultUnmarked"],
    t["post.reportReasonPlagiarism"],
    t["post.reportReasonOther"],
  ];
  const [selected, setSelected] = useState(reasons[0]);
  const [detail, setDetail] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const detailRequired = selected === t["post.reportReasonOther"];

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (sending || (detailRequired && !detail.trim())) return;
    setSending(true);
    setError("");
    try {
      await onSubmit(
        detail.trim() ? `${selected}: ${detail.trim()}` : selected,
      );
      onClose();
    } catch {
      setError(t["post.reportError"]);
      setSending(false);
    }
  }

  return (
    <ModalShell label={title} onClose={onClose} closeOnBack closeDisabled={sending}>
      <h2 className="aks-dialog-title">{title}</h2>
      <form onSubmit={submit} className="mt-4">
        <fieldset>
          <legend className="aks-label">{t["post.reportReasonLabel"]}</legend>
          <div className="mt-2 space-y-1">
            {reasons.map((reason) => (
              <label
                key={reason}
                className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border px-3 text-sm font-medium transition-colors ${
                  selected === reason
                    ? "border-ice-deep/50 bg-ice-soft text-ice-deep dark:border-ice/50 dark:bg-ice/15 dark:text-ice-bright"
                    : "border-ink/10 text-ink/80 hover:border-ink/25 dark:border-white/10 dark:text-white/80 dark:hover:border-white/25"
                }`}
              >
                <input
                  type="radio"
                  name="report-reason"
                  value={reason}
                  checked={selected === reason}
                  onChange={() => setSelected(reason)}
                  className="h-4 w-4 shrink-0 accent-[#0369a1]"
                />
                <span className="min-w-0 break-words">{reason}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <label className="mt-4 block">
          <span className="aks-label">{t["post.reportReasonPlaceholder"]}</span>
          <textarea
            value={detail}
            onChange={(e) => setDetail(e.target.value)}
            rows={3}
            maxLength={Math.max(0, 1000 - selected.length - 2)}
            required={detailRequired}
            className="aks-input resize-y"
          />
        </label>
        {error && (
          <p role="alert" className="mt-3 text-sm font-medium text-danger dark:text-danger-bright">
            {error}
          </p>
        )}
        <div className="mt-6 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={sending}
            className="aks-btn-secondary"
          >
            {t.cancel}
          </button>
          <button
            type="submit"
            disabled={sending || (detailRequired && !detail.trim())}
            className="aks-btn-primary"
          >
            {sending ? t["post.reportSending"] : t["post.reportSubmit"]}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
