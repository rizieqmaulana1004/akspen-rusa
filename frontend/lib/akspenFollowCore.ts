// Ikuti penulis AKSPEN RUSA: tipe + normalisasi respons API.
// Modul polos tanpa impor browser supaya bisa diuji node --test;
// klien fetch-nya di lib/akspenFollow.ts.
//
// Kontrak final backend (2026-12-29; pola toggle sama seperti
// suka/bookmark novel: POST menambah, DELETE melepas):
//   GET/POST/DELETE /api/v1/akspen-novels/authors/{id}/follow
//     -> { author_id, following_by_me, follower_count }
//   GET    /api/v1/me/following
//     -> { authors: [{ id, display_name, username, pen_name,
//          avatar_url, follower_count, novels_count,
//          followed_at, latest_chapter_published_at }], total }
// Field following_by_me + follower_count juga diasumsikan ikut
// di author kartu/detail novel dan profil penulis. Alias lama
// warisan Novelovia (is_following, stats.followers) tetap
// diterima defensif, tapi yang dikirim frontend selalu bentuk
// kontrak di atas.

export interface FollowedAuthor {
  id: string;
  displayName: string;
  username: string | null;
  penName: string;
  avatarUrl: string | null;
  followerCount: number | null;
  followingCount: number | null;
  followingByMe: boolean;
  novelsCount: number | null;
  followedAt: string | null;
  latestChapterPublishedAt: string | null;
  latestNovelTitle: string;
  latestChapterNumber: number | null;
}

export interface AuthorFollowResult {
  following: boolean;
  followerCount: number | null;
}

type Rec = Record<string, unknown>;

function rec(value: unknown): Rec {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Rec)
    : {};
}

function str(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) {
      return String(value);
    }
  }
  return "";
}

function nullableNum(...values: unknown[]): number | null {
  for (const value of values) {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim()) {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

function boolOrNull(...values: unknown[]): boolean | null {
  for (const value of values) {
    if (typeof value === "boolean") return value;
    if (value === 1 || value === "true") return true;
    if (value === 0 || value === "false") return false;
  }
  return null;
}

/** State ikuti dari payload apa pun (author kartu/detail/profil
 *  atau balasan toggle). null = backend tidak mengirim fieldnya. */
export function followingByMeFrom(raw: unknown): boolean | null {
  const r = rec(raw);
  return boolOrNull(
    r.following_by_me,
    r.followingByMe,
    r.is_following,
    r.isFollowing,
    r.following,
  );
}

/** Jumlah pengikut dari payload apa pun; null bila tidak dikirim. */
export function followerCountFrom(raw: unknown): number | null {
  const r = rec(raw);
  const stats = rec(r.stats);
  return nullableNum(
    r.follower_count,
    r.followerCount,
    r.followers_count,
    r.followersCount,
    r.followers,
    stats.follower_count,
    stats.followers_count,
    stats.followers,
  );
}

/** Balasan POST/DELETE follow -> state pasti dari backend,
 *  jatuh ke state yang diminta bila fieldnya absen. */
export function toAuthorFollowResult(
  data: unknown,
  fallbackFollowing: boolean,
): AuthorFollowResult {
  const root = rec(data);
  const author = rec(root.author);
  return {
    following:
      followingByMeFrom(root) ??
      followingByMeFrom(author) ??
      fallbackFollowing,
    followerCount: followerCountFrom(root) ?? followerCountFrom(author),
  };
}

export function toFollowedAuthor(raw: unknown): FollowedAuthor | null {
  const a = rec(raw);
  const id = str(a.id, a.author_id, a.user_id);
  if (!id) return null;
  return {
    id,
    displayName:
      str(a.display_name, a.displayName, a.pen_name, a.penName, a.name) ||
      "Member AKSPEN RUSA",
    username: str(a.username) || null,
    penName: str(a.pen_name, a.penName),
    avatarUrl: str(a.avatar_url, a.avatarUrl) || null,
    followerCount: followerCountFrom(a),
    followingCount: nullableNum(a.following_count, a.followingCount),
    followingByMe: followingByMeFrom(a) ?? false,
    novelsCount: nullableNum(
      a.novels_count,
      a.novelsCount,
      rec(a.stats).novels_count,
      rec(a.stats).novels,
    ),
    followedAt: str(a.followed_at, a.followedAt) || null,
    latestChapterPublishedAt:
      str(a.latest_chapter_published_at, a.latestChapterPublishedAt) ||
      null,
    latestNovelTitle: str(a.latest_novel_title, a.latestNovelTitle),
    latestChapterNumber: nullableNum(
      a.latest_chapter_number,
      a.latestChapterNumber,
    ),
  };
}

/** Daftar penulis diikuti dari amplop respons apa pun yang masuk
 *  akal: {authors}, {following}, {items}, {data}, atau array. */
export function toFollowedAuthors(data: unknown): FollowedAuthor[] {
  const root = rec(data);
  const rows = Array.isArray(data)
    ? data
    : Array.isArray(root.authors)
      ? root.authors
      : Array.isArray(root.following)
        ? root.following
        : Array.isArray(root.items)
          ? root.items
          : Array.isArray(root.data)
            ? root.data
            : [];
  const seen = new Set<string>();
  const authors: FollowedAuthor[] = [];
  for (const row of rows) {
    const author = toFollowedAuthor(row);
    if (!author || seen.has(author.id)) continue;
    seen.add(author.id);
    authors.push(author);
  }
  return authors;
}

/** Jenis notifikasi bab baru dari penulis yang diikuti.
 *  Nama final backend: "akspen_chapter_new"; alias sekeluarga
 *  diterima supaya teks
 *  + tautan lonceng tetap benar bila backend memilih nama
 *  lain. "chapter_new"/"new_chapter" sengaja TIDAK masuk:
 *  itu baris warisan Novelovia yang href novelnya memang
 *  harus tetap dialihkan (lib/notificationHref.ts). */
export function isNewChapterNotificationKind(kind: string): boolean {
  return (
    kind === "akspen_chapter_new" ||
    kind === "author_new_chapter" ||
    kind === "followed_author_new_chapter" ||
    kind === "akspen_novel_new_chapter"
  );
}
