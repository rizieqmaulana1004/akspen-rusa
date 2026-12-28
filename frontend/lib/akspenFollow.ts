// Klien API ikuti penulis AKSPEN RUSA. Kontrak yang
// diasumsikan + pola toggle persis suka/bookmark novel
// (POST menambah, DELETE melepas, mutasi lewat authFetch
// CSRF + refresh sekali):
//
//   GET/POST/DELETE /api/v1/akspen-novels/authors/{id}/follow
//     -> { author_id, following_by_me, follower_count }
//   GET    /api/v1/me/following          penulis yang saya ikuti
//     -> { authors: [{ id, display_name, username, pen_name,
//          avatar_url, follower_count, novels_count,
//          followed_at, latest_chapter_published_at }], total }
//
// Catatan pola existing: endpoint warisan Novelovia
// POST/DELETE /users/{id}/follow + is_following di profil
// sudah dimatikan backend AKSPEN (featureGone), jadi frontend
// memakai jalur akspen-novels/authors di atas (API final
// 2026-12-29); parser di akspenFollowCore
// tetap menerima alias lama secara defensif.

import { authFetch, resolveCoverUrl } from "./api";
import {
  toAuthorFollowResult,
  toFollowedAuthors,
  type AuthorFollowResult,
  type FollowedAuthor,
} from "./akspenFollowCore";

export * from "./akspenFollowCore";

/** Ikuti / berhenti mengikuti penulis (id = UUID penulis). */
export async function setAuthorFollowing(
  authorId: string,
  nextFollowing: boolean,
): Promise<AuthorFollowResult> {
  const data = await authFetch<Record<string, unknown>>(
    `/api/v1/akspen-novels/authors/${encodeURIComponent(authorId)}/follow`,
    { method: nextFollowing ? "POST" : "DELETE" },
  );
  return toAuthorFollowResult(data, nextFollowing);
}

/** Daftar Pengikut/Mengikuti profil (ala IG, popup profil). */
export async function fetchUserFollowList(
  userId: string,
  kind: "followers" | "following",
): Promise<FollowedAuthor[]> {
  const data = await authFetch<unknown>(
    `/api/v1/users/${encodeURIComponent(userId)}/${kind}?limit=60`,
  );
  return toFollowedAuthors(data).map((author) => ({
    ...author,
    avatarUrl: resolveCoverUrl(author.avatarUrl),
  }));
}

/** Penulis yang saya ikuti (cache ikon orang+). */
export async function fetchMyFollowing(): Promise<FollowedAuthor[]> {
  const data = await authFetch<unknown>("/api/v1/me/following");
  return toFollowedAuthors(data).map((author) => ({
    ...author,
    avatarUrl: resolveCoverUrl(author.avatarUrl),
  }));
}
