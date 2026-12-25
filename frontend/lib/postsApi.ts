"use client";

// Community posts API client (Komunitas). Contract under /api/v1:
// guests may read the feed; posting/liking/commenting/reporting
// require login (the UI asks guests to log in before calling).
// Reads go through authFetch so liked_by_me/mine are correct when
// signed in; a dead session (401 with tokens cleared by authFetch)
// retries once anonymously instead of breaking the public feed.

import { ApiError, authFetch, resolveCoverUrl } from "./api";
import {
  adminPostStatusBody,
  openPostReportCount,
  postReportResolveBody,
  toAdminPostReports,
  toCommunityPost,
  toPostComment,
  toPostPage,
  type AdminPostReport,
  type CommunityPost,
  type PostComment,
  type PostKind,
  type PostPage,
  type PostReportAction,
} from "./posts";

export type {
  AdminPostReport,
  CommunityPost,
  PostAuthor,
  PostComment,
  PostKind,
  PostNovel,
  PostPage,
  PostReportAction,
} from "./posts";

/** Uploaded post images/avatars/covers are served by the API origin. */
function resolvePostUrls(post: CommunityPost): CommunityPost {
  return {
    ...post,
    imageUrl: resolveCoverUrl(post.imageUrl),
    author: {
      ...post.author,
      avatarUrl: resolveCoverUrl(post.author.avatarUrl),
    },
    novel: post.novel
      ? { ...post.novel, coverUrl: resolveCoverUrl(post.novel.coverUrl) }
      : null,
  };
}

function resolveCommentUrls(comment: PostComment): PostComment {
  return {
    ...comment,
    author: {
      ...comment.author,
      avatarUrl: resolveCoverUrl(comment.author.avatarUrl),
    },
  };
}

async function publicRead<T>(path: string): Promise<T> {
  try {
    return await authFetch<T>(path);
  } catch (err) {
    // Expired session that could not refresh: authFetch cleared the
    // tokens, so one anonymous retry reads the public feed as guest.
    if (err instanceof ApiError && err.status === 401) {
      return authFetch<T>(path);
    }
    throw err;
  }
}

export async function fetchPosts(input: {
  limit?: number;
  offset?: number;
  authorId?: string;
  q?: string;
  novelId?: string;
  kind?: PostKind | "fanwork";
  /** Feed variation seed: same seed = stable pagination. */
  seed?: string;
}): Promise<PostPage<CommunityPost>> {
  const params = new URLSearchParams();
  params.set("limit", String(input.limit ?? 20));
  params.set("offset", String(input.offset ?? 0));
  if (input.authorId) params.set("author_id", input.authorId);
  if (input.q?.trim()) params.set("q", input.q.trim());
  if (input.novelId) params.set("novel_id", input.novelId);
  if (input.kind) params.set("kind", input.kind);
  if (input.seed) params.set("seed", input.seed);
  const data = await publicRead<unknown>(`/api/v1/posts?${params}`);
  const page = toPostPage(data, "posts", toCommunityPost);
  return { ...page, items: page.items.map(resolvePostUrls) };
}

export async function fetchPost(id: string): Promise<CommunityPost> {
  const data = await publicRead<{ post?: unknown }>(
    `/api/v1/posts/${encodeURIComponent(id)}`,
  );
  const post = toCommunityPost(data.post ?? data);
  if (!post) throw new ApiError(404, { error: "post_not_found" });
  return resolvePostUrls(post);
}

/** Upload one post image; returns the stored image_url for create. */
export async function uploadPostImage(file: File): Promise<string> {
  const form = new FormData();
  form.append("image", file);
  const data = await authFetch<{ image_url: string }>("/api/v1/posts/image", {
    method: "POST",
    body: form,
  });
  return data.image_url;
}

export async function createPost(input: {
  body: string;
  imageUrl?: string | null;
  novelSlug?: string | null;
  kind?: PostKind;
  isAdult?: boolean;
}): Promise<CommunityPost> {
  const data = await authFetch<{ post?: unknown }>("/api/v1/posts", {
    method: "POST",
    body: JSON.stringify({
      body: input.body,
      ...(input.imageUrl ? { image_url: input.imageUrl } : {}),
      ...(input.novelSlug ? { novel_slug: input.novelSlug } : {}),
      ...(input.kind && input.kind !== "post" ? { kind: input.kind } : {}),
      ...(input.isAdult ? { is_adult: true } : {}),
    }),
  });
  const post = toCommunityPost(data.post ?? data);
  if (!post) throw new ApiError(500, { error: "post_create_failed" });
  return resolvePostUrls(post);
}

export async function deletePost(id: string): Promise<void> {
  await authFetch(`/api/v1/posts/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function togglePostLikeApi(
  id: string,
): Promise<{ liked: boolean; likeCount: number }> {
  const data = await authFetch<{ liked?: boolean; like_count?: number }>(
    `/api/v1/posts/${encodeURIComponent(id)}/like`,
    { method: "POST", body: JSON.stringify({}) },
  );
  return {
    liked: data.liked === true,
    likeCount:
      typeof data.like_count === "number" && data.like_count >= 0
        ? data.like_count
        : 0,
  };
}

/** Count one real share press server-side; returns the new total. */
export async function sharePostApi(id: string): Promise<number> {
  const data = await authFetch<{ share_count?: number }>(
    `/api/v1/posts/${encodeURIComponent(id)}/share`,
    { method: "POST", body: JSON.stringify({}) },
  );
  return typeof data.share_count === "number" && data.share_count >= 0
    ? data.share_count
    : 0;
}

export async function fetchPostComments(
  postId: string,
  input: { limit?: number; offset?: number } = {},
): Promise<PostPage<PostComment>> {
  const params = new URLSearchParams({
    limit: String(input.limit ?? 20),
    offset: String(input.offset ?? 0),
  });
  const data = await publicRead<unknown>(
    `/api/v1/posts/${encodeURIComponent(postId)}/comments?${params}`,
  );
  const page = toPostPage(data, "comments", toPostComment);
  return { ...page, items: page.items.map(resolveCommentUrls) };
}

export async function createPostComment(
  postId: string,
  body: string,
): Promise<PostComment> {
  const data = await authFetch<{ comment?: unknown }>(
    `/api/v1/posts/${encodeURIComponent(postId)}/comments`,
    { method: "POST", body: JSON.stringify({ body }) },
  );
  const comment = toPostComment(data.comment ?? data);
  if (!comment) throw new ApiError(500, { error: "comment_create_failed" });
  return resolveCommentUrls(comment);
}

export async function deletePostComment(
  postId: string,
  commentId: string,
): Promise<void> {
  await authFetch(
    `/api/v1/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`,
    { method: "DELETE" },
  );
}

export async function reportPost(
  postId: string,
  input: { reason: string; commentId?: string },
): Promise<void> {
  await authFetch(`/api/v1/posts/${encodeURIComponent(postId)}/report`, {
    method: "POST",
    body: JSON.stringify({
      reason: input.reason,
      ...(input.commentId ? { comment_id: input.commentId } : {}),
    }),
  });
}

/** Gift a fansart/cosplay post; split is server-side. */
export async function giftPost(
  postId: string,
  input: { amount: number; message?: string; idempotencyKey: string },
): Promise<{ balance: number; granted: boolean }> {
  const data = await authFetch<{ balance: number; granted: boolean }>(
    `/api/v1/posts/${encodeURIComponent(postId)}/gift`,
    {
      method: "POST",
      body: JSON.stringify({
        amount: input.amount,
        message: input.message ?? "",
        idempotency_key: input.idempotencyKey,
      }),
    },
  );
  return { balance: data.balance, granted: data.granted };
}

/* ------------------------------------------------------------------ */
/* Admin moderation                                                    */
/* ------------------------------------------------------------------ */

export async function adminListPostReports(): Promise<AdminPostReport[]> {
  const data = await authFetch<unknown>("/api/v1/admin/posts/reports");
  return toAdminPostReports(data).map((report) => ({
    ...report,
    post: report.post ? resolvePostUrls(report.post) : null,
  }));
}

/** Open post-report count for the console nav badge. */
export async function adminOpenPostReportCount(): Promise<number> {
  return openPostReportCount(await adminListPostReports());
}

export async function adminResolvePostReport(
  reportId: string,
  action: PostReportAction,
): Promise<void> {
  await authFetch(
    `/api/v1/admin/posts/reports/${encodeURIComponent(reportId)}/resolve`,
    { method: "POST", body: JSON.stringify(postReportResolveBody(action)) },
  );
}

export async function adminListPosts(
  input: { limit?: number; offset?: number } = {},
): Promise<PostPage<CommunityPost>> {
  const params = new URLSearchParams({
    limit: String(input.limit ?? 20),
    offset: String(input.offset ?? 0),
  });
  const data = await authFetch<unknown>(`/api/v1/admin/posts?${params}`);
  const page = toPostPage(data, "posts", toCommunityPost);
  return { ...page, items: page.items.map(resolvePostUrls) };
}

export async function adminSetPostStatus(
  postId: string,
  status: "visible" | "hidden" | "deleted",
  reason?: string,
): Promise<void> {
  await authFetch(
    `/api/v1/admin/posts/${encodeURIComponent(postId)}/status`,
    {
      method: "POST",
      body: JSON.stringify(adminPostStatusBody(status, reason)),
    },
  );
}
