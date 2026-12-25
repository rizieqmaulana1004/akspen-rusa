"use client";

// Admin console: Laporan Postingan (Komunitas moderation).
// Reports queue (GET /admin/posts/reports) with hide / delete /
// dismiss via POST .../reports/{id}/resolve, plus recent posts
// (GET /admin/posts) with hide / restore / delete via
// POST /admin/posts/{id}/status. "Open post" expands the snapshot
// in-console — staff accounts cannot open the ordinary /komunitas
// surface, so no dead link there.

import { useCallback, useEffect, useState } from "react";
import {
  AdminEmptyNote,
  AdminLoadingRows,
  AdminSectionError,
  formatAdminDate,
} from "@/components/AdminUi";
import { useConfirm } from "@/components/ConfirmDialog";
import { PostAvatar } from "@/components/PostCard";
import { useI18n } from "@/lib/i18n";
import type {
  AdminPostReport,
  CommunityPost,
  PostReportAction,
} from "@/lib/posts";
import {
  adminListPostReports,
  adminListPosts,
  adminResolvePostReport,
  adminSetPostStatus,
  fetchPost,
} from "@/lib/postsApi";

const PAGE_SIZE = 20;

function StatusBadge({ status }: { status: string }) {
  const { t } = useI18n();
  const label =
    status === "hidden"
      ? t["post.adminHidden"]
      : status === "deleted"
        ? t["post.adminDeleted"]
        : status === "resolved" || status === "actioned"
          ? t["post.adminStatusResolved"]
          : status === "dismissed"
            ? t["post.adminStatusDismissed"]
            : status === "visible" || status === "published"
              ? t["post.adminVisible"]
              : t["post.adminStatusOpen"];
  const tone =
    status === "hidden" || status === "deleted"
      ? "bg-danger-soft text-danger dark:bg-danger/15 dark:text-danger-bright"
      : status === "resolved" || status === "actioned" || status === "visible" || status === "published"
        ? "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
        : "bg-ink/[0.05] text-ink/55 dark:bg-white/[0.07] dark:text-white/55";
  return (
    <span className={`aks-badge normal-case tracking-normal ${tone}`}>
      {label}
    </span>
  );
}

function PostSnapshot({ post }: { post: CommunityPost }) {
  const { t } = useI18n();
  return (
    <div className="mt-3 rounded-lg border border-ink/10 bg-ink/[0.02] p-3 dark:border-white/10 dark:bg-white/[0.03]">
      <div className="flex items-center gap-2.5">
        <PostAvatar
          name={post.author.displayName}
          avatarUrl={post.author.avatarUrl}
          className="h-8 w-8 text-xs"
        />
        <span className="min-w-0">
          <span className="block truncate text-sm font-bold text-ink dark:text-white">
            {post.author.displayName}
          </span>
          <span className="aks-meta block truncate">
            {post.author.username ? `@${post.author.username}` : post.author.id}
          </span>
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          {post.kind !== "post" && (
            <span className="aks-badge bg-ice-soft normal-case tracking-normal text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
              {post.kind === "fansart"
                ? t["post.kindFansart"]
                : t["post.kindCosplay"]}
            </span>
          )}
          {post.isAdult && (
            <span className="aks-badge bg-danger normal-case tracking-normal text-white">
              {t["post.adultBadge"]}
            </span>
          )}
          {post.status && <StatusBadge status={post.status} />}
        </span>
      </div>
      <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-ink/85 dark:text-white/85">
        {post.body || t["post.adminNoBody"]}
      </p>
      {post.imageUrl && (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={post.imageUrl}
          alt={t["post.imageAlt"]}
          loading="lazy"
          className="mt-2 max-h-[320px] w-full rounded-lg object-cover"
        />
      )}
      {post.novel && (
        <p className="aks-meta mt-2 truncate">
          {`${t["post.attachedNovel"]}: ${post.novel.title}`}
        </p>
      )}
    </div>
  );
}

export function AdminPostReportsSection() {
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  const [reports, setReports] = useState<AdminPostReport[] | null>(null);
  const [posts, setPosts] = useState<CommunityPost[] | null>(null);
  const [postsHasMore, setPostsHasMore] = useState(false);
  const [postsOffset, setPostsOffset] = useState(0);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [openReportId, setOpenReportId] = useState<string | null>(null);
  const [fetchedPosts, setFetchedPosts] = useState<
    Record<string, CommunityPost | "error">
  >({});
  const [loadingMore, setLoadingMore] = useState(false);
  const [modReason, setModReason] = useState("");

  const load = useCallback(async () => {
    setError(null);
    try {
      const [reportList, postPage] = await Promise.all([
        adminListPostReports(),
        adminListPosts({ limit: PAGE_SIZE, offset: 0 }),
      ]);
      setReports(reportList);
      setPosts(postPage.items);
      setPostsOffset(postPage.items.length);
      setPostsHasMore(postPage.hasMore);
    } catch (err) {
      setError(err);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggleOpenReport(report: AdminPostReport) {
    const opening = openReportId !== report.id;
    setOpenReportId(opening ? report.id : null);
    if (
      opening &&
      !report.post &&
      report.postId &&
      !fetchedPosts[report.postId]
    ) {
      try {
        const post = await fetchPost(report.postId);
        setFetchedPosts((prev) => ({ ...prev, [report.postId]: post }));
      } catch {
        setFetchedPosts((prev) => ({ ...prev, [report.postId]: "error" }));
      }
    }
  }

  async function resolveReport(
    report: AdminPostReport,
    action: PostReportAction,
  ) {
    const message =
      action === "hide"
        ? t["post.adminConfirmHide"]
        : action === "delete"
          ? t["post.adminConfirmDelete"]
          : t["post.adminConfirmDismiss"];
    const ok = await confirm(message, {
      destructive: action === "delete",
      confirmLabel:
        action === "hide"
          ? t["post.adminHide"]
          : action === "delete"
            ? t["post.adminDelete"]
            : t["post.adminDismiss"],
    });
    if (!ok) return;
    setBusyId(report.id);
    setActionError("");
    try {
      await adminResolvePostReport(
        report.id,
        action === "hide" && report.commentId ? "hide_comment" : action,
      );
      setReports((prev) =>
        (prev ?? []).map((r) =>
          r.id === report.id
            ? { ...r, status: action === "dismiss" ? "dismissed" : "actioned" }
            : r,
        ),
      );
      if (action !== "dismiss" && !report.commentId && report.postId) {
        setPosts((prev) =>
          (prev ?? []).map((p) =>
            p.id === report.postId
              ? { ...p, status: action === "hide" ? "hidden" : "deleted" }
              : p,
          ),
        );
      }
      setNotice(t["post.adminActionDone"]);
    } catch {
      setActionError(t["post.adminActionError"]);
    } finally {
      setBusyId(null);
    }
  }

  async function setPostStatus(
    post: CommunityPost,
    status: "visible" | "hidden" | "deleted",
  ) {
    if (status !== "visible" && modReason.trim().length < 3) {
      setActionError(t["post.adminReasonRequired"]);
      return;
    }
    const ok = await confirm(
      status === "hidden"
        ? t["post.adminConfirmHide"]
        : status === "deleted"
          ? t["post.adminConfirmDelete"]
          : t["post.adminConfirmRestore"],
      {
        destructive: status === "deleted",
        confirmLabel:
          status === "hidden"
            ? t["post.adminHide"]
            : status === "deleted"
              ? t["post.adminDelete"]
              : t["post.adminRestore"],
      },
    );
    if (!ok) return;
    setBusyId(post.id);
    setActionError("");
    try {
      await adminSetPostStatus(post.id, status, modReason.trim() || undefined);
      setPosts((prev) =>
        (prev ?? []).map((p) => (p.id === post.id ? { ...p, status } : p)),
      );
      setNotice(t["post.adminActionDone"]);
    } catch {
      setActionError(t["post.adminActionError"]);
    } finally {
      setBusyId(null);
    }
  }

  async function loadMorePosts() {
    if (loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await adminListPosts({
        limit: PAGE_SIZE,
        offset: postsOffset,
      });
      setPostsOffset((prev) => prev + page.items.length);
      setPosts((prev) => {
        const seen = new Set((prev ?? []).map((p) => p.id));
        return [...(prev ?? []), ...page.items.filter((p) => !seen.has(p.id))];
      });
      setPostsHasMore(page.hasMore);
    } catch {
      setActionError(t["post.adminLoadError"]);
    } finally {
      setLoadingMore(false);
    }
  }

  if (error && reports === null) {
    return <AdminSectionError error={error} onRetry={() => void load()} />;
  }
  if (reports === null || posts === null) return <AdminLoadingRows />;

  const openReports = reports.filter(
    (r) => r.status === "open" || r.status === "pending" || r.status === "",
  );
  const closedReports = reports.filter((r) => !openReports.includes(r));

  const reportRow = (report: AdminPostReport) => {
    const snapshot =
      report.post ??
      (report.postId && fetchedPosts[report.postId] !== "error"
        ? (fetchedPosts[report.postId] as CommunityPost | undefined)
        : undefined);
    const isOpen = report.status === "open" || report.status === "pending" || report.status === "";
    return (
      <li
        key={report.id}
        className="border-b border-ink/[0.07] py-4 dark:border-white/[0.07]"
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className="aks-badge bg-ice-soft normal-case tracking-normal text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
            {report.commentId
              ? t["post.adminCommentReport"]
              : t["post.adminPostReport"]}
          </span>
          <StatusBadge status={report.status} />
          {report.postKind !== "post" && (
            <span className="aks-badge bg-ice-soft normal-case tracking-normal text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
              {report.postKind === "fansart"
                ? t["post.kindFansart"]
                : t["post.kindCosplay"]}
            </span>
          )}
          {report.postIsAdult && (
            <span className="aks-badge bg-danger normal-case tracking-normal text-white">
              {t["post.adultBadge"]}
            </span>
          )}
          <span className="aks-meta">
            {formatAdminDate(report.createdAt, lang)}
          </span>
        </div>
        <p className="mt-2 break-words text-[15px] leading-6 text-ink/90 dark:text-white/90">
          <span className="font-semibold">{`${t["post.adminReason"]}: `}</span>
          {report.reason || "—"}
        </p>
        <p className="aks-meta mt-0.5">
          {t["post.adminReportedBy"].replace(
            "{name}",
            report.reporterName || t["post.adminUnknownAuthor"],
          )}
        </p>
        {report.commentBody && (
          <p className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-ink/[0.035] px-3 py-2 text-sm leading-6 text-ink/85 dark:bg-white/[0.05] dark:text-white/85">
            {report.commentBody}
          </p>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => void toggleOpenReport(report)}
            aria-expanded={openReportId === report.id}
            className="aks-btn-ghost"
          >
            {t["post.adminOpenPost"]}
          </button>
          {isOpen && (
            <>
              <button
                type="button"
                disabled={busyId === report.id}
                onClick={() => void resolveReport(report, "hide")}
                className="aks-btn-secondary aks-btn-sm"
              >
                {t["post.adminHide"]}
              </button>
              <button
                type="button"
                disabled={busyId === report.id}
                onClick={() => void resolveReport(report, "delete")}
                className="aks-btn-danger aks-btn-sm"
              >
                {t["post.adminDelete"]}
              </button>
              <button
                type="button"
                disabled={busyId === report.id}
                onClick={() => void resolveReport(report, "dismiss")}
                className="aks-btn-ghost"
              >
                {t["post.adminDismiss"]}
              </button>
            </>
          )}
        </div>
        {openReportId === report.id &&
          (snapshot ? (
            <PostSnapshot post={snapshot} />
          ) : (
            <p className="aks-meta mt-3">
              {fetchedPosts[report.postId] === "error"
                ? t["post.adminLoadError"]
                : t["post.loading"]}
              {report.postId ? ` · ${report.postId}` : ""}
            </p>
          ))}
      </li>
    );
  };

  return (
    <div className="min-w-0">
      <div aria-live="polite">
        {notice && (
          <p className="mb-4 rounded-lg border border-ice/30 bg-ice-soft px-4 py-3 text-sm font-medium text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
            {notice}
          </p>
        )}
        {actionError && (
          <p
            role="alert"
            className="mb-4 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger dark:bg-danger/10 dark:text-danger-bright"
          >
            {actionError}
          </p>
        )}
      </div>

      {reports.length === 0 ? (
        <AdminEmptyNote text={t["post.adminReportsEmpty"]} />
      ) : (
        <ul className="border-t border-ink/10 dark:border-white/10">
          {[...openReports, ...closedReports].map(reportRow)}
        </ul>
      )}

      <section aria-label={t["post.adminPostsTitle"]} className="mt-10">
        <h2 className="aks-section-title">{t["post.adminPostsTitle"]}</h2>
        <label className="mt-3 block max-w-xl">
          <span className="aks-label">{t["post.adminReasonRequired"]}</span>
          <input
            value={modReason}
            onChange={(e) => setModReason(e.target.value)}
            maxLength={500}
            className="aks-input mt-1 w-full"
            placeholder={t["post.adminReasonPlaceholder"]}
          />
        </label>
        {posts.length === 0 ? (
          <AdminEmptyNote text={t["post.adminPostsEmpty"]} />
        ) : (
          <>
            <ul className="mt-4 border-t border-ink/10 dark:border-white/10">
              {posts.map((post) => (
                <li
                  key={post.id}
                  className="border-b border-ink/[0.07] py-4 dark:border-white/[0.07]"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <PostAvatar
                      name={post.author.displayName}
                      avatarUrl={post.author.avatarUrl}
                      className="h-9 w-9 text-xs"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="truncate text-sm font-bold text-ink dark:text-white">
                          {post.author.displayName}
                        </span>
                        {post.status && <StatusBadge status={post.status} />}
                        <span className="aks-meta">
                          {formatAdminDate(post.createdAt, lang)}
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-3 whitespace-pre-wrap break-words text-sm leading-6 text-ink/80 dark:text-white/80">
                        {post.body || t["post.adminNoBody"]}
                      </p>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1 pl-12">
                    {post.status !== "hidden" && post.status !== "deleted" && (
                      <button
                        type="button"
                        disabled={busyId === post.id}
                        onClick={() => void setPostStatus(post, "hidden")}
                        className="aks-btn-secondary aks-btn-sm"
                      >
                        {t["post.adminHide"]}
                      </button>
                    )}
                    {(post.status === "hidden" || post.status === "deleted") && (
                      <button
                        type="button"
                        disabled={busyId === post.id}
                        onClick={() => void setPostStatus(post, "visible")}
                        className="aks-btn-secondary aks-btn-sm"
                      >
                        {t["post.adminRestore"]}
                      </button>
                    )}
                    {post.status !== "deleted" && (
                      <button
                        type="button"
                        disabled={busyId === post.id}
                        onClick={() => void setPostStatus(post, "deleted")}
                        className="aks-btn-danger aks-btn-sm"
                      >
                        {t["post.adminDelete"]}
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            {postsHasMore && (
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void loadMorePosts()}
                className="aks-btn-secondary mt-5"
              >
                {loadingMore ? t["post.loadingMore"] : t["post.loadMore"]}
              </button>
            )}
          </>
        )}
      </section>
    </div>
  );
}
