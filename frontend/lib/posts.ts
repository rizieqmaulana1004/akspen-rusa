// Community posts (Komunitas) — pure helpers + wire normalization.
// Contract (backend, /api/v1): GET /posts?limit&offset&author_id=&q=
// -> {posts, has_more, total}; post {id, author{id, display_name,
// username, avatar_url, classification}, body, image_url,
// novel{id,slug,title,cover_url,author_name,genre,like_rating}|null, like_count,
// comment_count, liked_by_me, created_at, mine}. Admin report/post
// payloads are normalized defensively (several plausible key names)
// so the console keeps working if the backend names a field
// slightly differently. Pure module: node --test covers it.

import {
  toAchievementSummary,
  type AchievementSummary,
} from "./achievements.ts";

import { DEFAULT_LOCALE, withLocale, type Locale } from "./locale.ts";

export interface PostAuthor {
  id: string;
  displayName: string;
  username: string | null;
  avatarUrl: string | null;
  classification: string | null;
  achievements?: AchievementSummary | null;
}

export interface PostNovel {
  /** Public URL key (/novel/<id>); slug is display/API-internal. */
  id: string;
  slug: string;
  title: string;
  coverUrl: string | null;
  authorName: string;
  genre: string;
  /** 5-point like rating; null when the novel has no readers. */
  likeRating: number | null;
}

export type PostKind = "post" | "fansart" | "cosplay";

export interface CommunityPost {
  id: string;
  author: PostAuthor;
  body: string;
  kind: PostKind;
  isAdult: boolean;
  hasImage: boolean;
  /** 18+ image withheld by the server for this viewer. */
  imageLocked: boolean;
  imageUrl: string | null;
  giftCoins: number;
  novel: PostNovel | null;
  likeCount: number;
  commentCount: number;
  shareCount: number;
  likedByMe: boolean;
  createdAt: string;
  mine: boolean;
  /** Admin list only: visible | hidden | deleted | "" when unknown. */
  status: string;
}

export interface PostComment {
  id: string;
  author: PostAuthor;
  body: string;
  createdAt: string;
  mine: boolean;
}

export interface PostPage<T> {
  items: T[];
  hasMore: boolean;
  total: number;
}

function rec(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function strOrNull(value: unknown): string | null {
  const s = str(value).trim();
  return s ? s : null;
}

function num(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export function toPostAuthor(raw: unknown): PostAuthor {
  const a = rec(raw);
  return {
    id: str(a.id),
    displayName: str(a.display_name) || str(a.name) || "Novelovia",
    username: strOrNull(a.username),
    avatarUrl: strOrNull(a.avatar_url),
    classification: strOrNull(a.classification),
    achievements: toAchievementSummary(a.achievements),
  };
}

export function toCommunityPost(raw: unknown): CommunityPost | null {
  const p = rec(raw);
  const id = str(p.id);
  if (!id) return null;
  const novelRaw = p.novel ? rec(p.novel) : null;
  const novelSlug = novelRaw ? str(novelRaw.slug) : "";
  const kind: PostKind =
    p.kind === "fansart" || p.kind === "cosplay" ? p.kind : "post";
  return {
    id,
    author: toPostAuthor(p.author),
    body: str(p.body),
    kind,
    isAdult: p.is_adult === true,
    hasImage: p.has_image === true || strOrNull(p.image_url) !== null,
    imageLocked: p.image_locked === true,
    imageUrl: strOrNull(p.image_url),
    giftCoins: num(p.gift_coins),
    novel:
      novelRaw && novelSlug
        ? {
            id: str(novelRaw.id),
            slug: novelSlug,
            title: str(novelRaw.title),
            coverUrl: strOrNull(novelRaw.cover_url),
            authorName: str(novelRaw.author_name),
            genre: str(novelRaw.genre),
            likeRating:
              typeof novelRaw.like_rating === "number" &&
              Number.isFinite(novelRaw.like_rating)
                ? novelRaw.like_rating
                : null,
          }
        : null,
    likeCount: num(p.like_count),
    commentCount: num(p.comment_count),
    shareCount: num(p.share_count),
    likedByMe: p.liked_by_me === true,
    createdAt: str(p.created_at),
    mine: p.mine === true,
    status: str(p.status),
  };
}

export function toPostComment(raw: unknown): PostComment | null {
  const c = rec(raw);
  const id = str(c.id);
  if (!id) return null;
  return {
    id,
    author: toPostAuthor(c.author),
    body: str(c.body),
    createdAt: str(c.created_at),
    mine: c.mine === true,
  };
}

/** Normalize a {posts|comments|items, has_more, total} page payload. */
export function toPostPage<T>(
  raw: unknown,
  listKey: string,
  map: (item: unknown) => T | null,
): PostPage<T> {
  const data = rec(raw);
  const list = Array.isArray(data[listKey])
    ? (data[listKey] as unknown[])
    : Array.isArray(data.items)
      ? (data.items as unknown[])
      : [];
  const items = list
    .map(map)
    .filter((item): item is T => item !== null);
  const total = num(data.total) || items.length;
  return {
    items,
    hasMore:
      typeof data.has_more === "boolean"
        ? data.has_more
        : items.length > 0 && items.length < total,
    total,
  };
}

/** Append a page without duplicating ids (offset drift guard). */
export function mergePostPage<T extends { id: string }>(
  current: T[],
  next: T[],
): T[] {
  const seen = new Set(current.map((item) => item.id));
  return [...current, ...next.filter((item) => !seen.has(item.id))];
}

/** Optimistic like toggle; the caller rolls back to the input on error. */
export function togglePostLike(post: CommunityPost): CommunityPost {
  const liked = !post.likedByMe;
  return {
    ...post,
    likedByMe: liked,
    likeCount: Math.max(0, post.likeCount + (liked ? 1 : -1)),
  };
}

/** Deep link that opens/highlights one post in the feed. */
export function postSharePath(
  postId: string,
  locale: Locale = DEFAULT_LOCALE,
): string {
  return `${withLocale("/komunitas", locale)}?post=${encodeURIComponent(postId)}`;
}

/** True for the backend anti-spam 429 on POST /posts (and comments). */
export function isPostRateLimited(err: unknown): boolean {
  const e = rec(err);
  const data = rec(e.data);
  return (
    e.status === 429 &&
    (data.error === "post_rate_limited" ||
      data.error === "rate_limited" ||
      e.code === "post_rate_limited")
  );
}

/** Client-side image guard before upload. Mirrors the backend
 *  saveImageUpload contract exactly (coverTypes + maxCoverBytes):
 *  JPG/PNG/WebP only, 5MB — a GIF/HEIC or a 6MB photo used to pass
 *  here and fail at upload with a generic error. */
export const POST_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const POST_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
export function postImageProblem(file: {
  type: string;
  size: number;
}): "type" | "size" | null {
  if (!POST_IMAGE_TYPES.includes(file.type)) return "type";
  if (file.size > POST_IMAGE_MAX_BYTES) return "size";
  return null;
}

/* ------------------------------------------------------------------ */
/* Admin moderation                                                    */
/* ------------------------------------------------------------------ */

export type PostReportAction = "hide" | "delete" | "dismiss" | "hide_comment";

export interface AdminPostReport {
  id: string;
  postId: string;
  commentId: string | null;
  reason: string;
  status: string;
  reporterName: string;
  createdAt: string;
  /** Embedded post snapshot when the backend includes one. */
  post: CommunityPost | null;
  commentBody: string;
  postKind: PostKind;
  postIsAdult: boolean;
}

export function toAdminPostReport(raw: unknown): AdminPostReport | null {
  const r = rec(raw);
  const id = str(r.id);
  if (!id) return null;
  const post = r.post ? toCommunityPost(r.post) : null;
  const comment = r.comment ? rec(r.comment) : null;
  const reporter = rec(r.reporter ?? r.reported_by ?? r.author);
  return {
    id,
    postId: str(r.post_id) || post?.id || "",
    commentId:
      strOrNull(r.comment_id) || (comment ? strOrNull(comment.id) : null),
    reason: str(r.reason),
    status: str(r.status) || "open",
    reporterName:
      str(reporter.display_name) ||
      str(r.reporter_name) ||
      str(r.reported_by_name),
    createdAt: str(r.created_at),
    post,
    commentBody: comment ? str(comment.body) : str(r.comment_body),
    postKind:
      r.post_kind === "fansart" || r.post_kind === "cosplay"
        ? r.post_kind
        : (post?.kind ?? "post"),
    postIsAdult: r.post_is_adult === true || post?.isAdult === true,
  };
}

export function toAdminPostReports(raw: unknown): AdminPostReport[] {
  const data = rec(raw);
  const list = Array.isArray(data.reports)
    ? data.reports
    : Array.isArray(data.items)
      ? data.items
      : Array.isArray(raw)
        ? raw
        : [];
  return (list as unknown[])
    .map(toAdminPostReport)
    .filter((r): r is AdminPostReport => r !== null);
}

/** Open (unresolved) report count for the console badge. */
export function openPostReportCount(reports: AdminPostReport[]): number {
  return reports.filter(
    (r) => r.status === "open" || r.status === "pending" || r.status === "",
  ).length;
}

/**
 * POST /admin/posts/reports/{id}/resolve body. Dismissing closes the
 * report as dismissed with no content action; hide/delete resolve it
 * with that action applied to the post.
 */
export function postReportResolveBody(action: PostReportAction): {
  status: string;
  action: string;
} {
  // Backend contract: status actioned|dismissed, action
  // hide_post|delete_post|hide_comment|none.
  if (action === "dismiss") return { status: "dismissed", action: "none" };
  if (action === "hide") return { status: "actioned", action: "hide_post" };
  if (action === "hide_comment")
    return { status: "actioned", action: "hide_comment" };
  return { status: "actioned", action: "delete_post" };
}

/** POST /admin/posts/{id}/status body for hide / restore / delete. */
export function adminPostStatusBody(
  status: "visible" | "hidden" | "deleted",
  reason?: string,
): { status: string; reason?: string } {
  // Backend: open|hidden|deleted, reason required for hidden/deleted.
  const mapped = status === "visible" ? "open" : status;
  return reason ? { status: mapped, reason } : { status: mapped };
}
