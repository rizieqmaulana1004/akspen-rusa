// Ikuti penulis: normalisasi respons follow + daftar diikuti.
// Run: node --test lib/akspenFollowCore.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  followerCountFrom,
  followingByMeFrom,
  isNewChapterNotificationKind,
  toAuthorFollowResult,
  toFollowedAuthors,
} from "./akspenFollowCore.ts";

test("balasan toggle follow: following_by_me + follower_count", () => {
  assert.deepEqual(
    toAuthorFollowResult(
      { following_by_me: true, follower_count: 12 },
      false,
    ),
    { following: true, followerCount: 12 },
  );
  assert.deepEqual(
    toAuthorFollowResult(
      { following_by_me: false, follower_count: 11 },
      true,
    ),
    { following: false, followerCount: 11 },
  );
  // Field absen: jatuh ke state yang diminta, count null.
  assert.deepEqual(toAuthorFollowResult({}, true), {
    following: true,
    followerCount: null,
  });
  // Alias warisan tetap terbaca.
  assert.deepEqual(
    toAuthorFollowResult(
      { is_following: true, stats: { followers: 3 } },
      false,
    ),
    { following: true, followerCount: 3 },
  );
});

test("following_by_me/follower_count dari author kartu/detail", () => {
  assert.equal(followingByMeFrom({ following_by_me: true }), true);
  assert.equal(followingByMeFrom({}), null);
  assert.equal(followerCountFrom({ follower_count: 7 }), 7);
  assert.equal(followerCountFrom({}), null);
});

test("daftar penulis diikuti: amplop authors, dedupe, alias", () => {
  const authors = toFollowedAuthors({
    authors: [
      {
        id: "u1",
        display_name: "Sari",
        username: "sari",
        pen_name: "Sari Hujan",
        avatar_url: "/uploads/a.webp",
        follower_count: 5,
        novels_count: 2,
        followed_at: "2026-12-29T00:00:00Z",
        latest_chapter_published_at: "2026-12-28T00:00:00Z",
      },
      { id: "u1", display_name: "Duplikat" },
      { display_name: "Tanpa ID" },
    ],
    total: 1,
  });
  assert.equal(authors.length, 1);
  assert.equal(authors[0].displayName, "Sari");
  assert.equal(authors[0].penName, "Sari Hujan");
  assert.equal(authors[0].followerCount, 5);
  assert.equal(authors[0].followedAt, "2026-12-29T00:00:00Z");
  assert.equal(
    authors[0].latestChapterPublishedAt,
    "2026-12-28T00:00:00Z",
  );
  assert.deepEqual(toFollowedAuthors(null), []);
  assert.equal(
    toFollowedAuthors({ following: [{ author_id: "u2", name: "Bima" }] })[0]
      .id,
    "u2",
  );
});

test("kind notifikasi bab baru penulis diikuti", () => {
  assert.equal(isNewChapterNotificationKind("akspen_chapter_new"), true);
  assert.equal(isNewChapterNotificationKind("author_new_chapter"), true);
  assert.equal(
    isNewChapterNotificationKind("followed_author_new_chapter"),
    true,
  );
  // Warisan Novelovia tetap mati.
  assert.equal(isNewChapterNotificationKind("chapter_new"), false);
  assert.equal(isNewChapterNotificationKind("comment_new"), false);
});
