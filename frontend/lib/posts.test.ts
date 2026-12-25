// Community post helpers: wire normalization, pagination merge,
// optimistic like, rate-limit detection, admin report payloads.
// Run: node --test lib/posts.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  adminPostStatusBody,
  isPostRateLimited,
  mergePostPage,
  openPostReportCount,
  postImageProblem,
  postReportResolveBody,
  postSharePath,
  toAdminPostReports,
  toCommunityPost,
  toPostPage,
  togglePostLike,
} from "./posts.ts";

const wirePost = {
  id: "p1",
  author: {
    id: "u1",
    display_name: "Sari",
    username: "sari",
    avatar_url: "/uploads/a.png",
    classification: "creator",
  },
  body: "Novel ini bagus",
  image_url: "/uploads/post.png",
  novel: {
    slug: "senja",
    title: "Senja",
    cover_url: null,
    author_name: "Bima",
    genre: "romance",
    like_rating: 4.6,
  },
  like_count: 3,
  comment_count: 2,
  liked_by_me: true,
  created_at: "2026-12-17T00:00:00Z",
  mine: false,
};

test("toCommunityPost maps the contract shape", () => {
  const post = toCommunityPost(wirePost);
  assert.ok(post);
  assert.equal(post.author.displayName, "Sari");
  assert.equal(post.author.classification, "creator");
  assert.equal(post.novel?.slug, "senja");
  assert.equal(post.novel?.likeRating, 4.6);
  assert.equal(post.likeCount, 3);
  assert.equal(post.likedByMe, true);
  assert.equal(toCommunityPost({ body: "no id" }), null);
  assert.equal(toCommunityPost(null), null);
  const bare = toCommunityPost({ id: "p2", author: { id: "u2" }, novel: null });
  assert.equal(bare?.novel, null);
  const noRating = toCommunityPost({
    id: "p3",
    author: { id: "u3" },
    novel: { slug: "x", title: "X", like_rating: null },
  });
  assert.equal(noRating?.novel?.likeRating, null);
  assert.equal(bare?.imageUrl, null);
  assert.equal(bare?.likeCount, 0);
});

test("toPostPage reads has_more/total and drops malformed rows", () => {
  const page = toPostPage(
    { posts: [wirePost, { nope: true }], has_more: true, total: 9 },
    "posts",
    toCommunityPost,
  );
  assert.equal(page.items.length, 1);
  assert.equal(page.hasMore, true);
  assert.equal(page.total, 9);
  const inferred = toPostPage({ posts: [wirePost], total: 5 }, "posts", toCommunityPost);
  assert.equal(inferred.hasMore, true);
});

test("mergePostPage dedupes by id", () => {
  const a = [{ id: "1" }, { id: "2" }];
  assert.deepEqual(
    mergePostPage(a, [{ id: "2" }, { id: "3" }]).map((x) => x.id),
    ["1", "2", "3"],
  );
});

test("togglePostLike flips and floors the count at zero", () => {
  const post = toCommunityPost({ ...wirePost, liked_by_me: false, like_count: 0 })!;
  const liked = togglePostLike(post);
  assert.equal(liked.likedByMe, true);
  assert.equal(liked.likeCount, 1);
  const unliked = togglePostLike({ ...post, likedByMe: true, likeCount: 0 });
  assert.equal(unliked.likeCount, 0);
});

test("share path + rate limit + image guard", () => {
  assert.equal(postSharePath("a b"), "/id/komunitas?post=a%20b");
  assert.equal(postSharePath("a b", "en"), "/en/komunitas?post=a%20b");
  assert.ok(
    isPostRateLimited({ status: 429, data: { error: "post_rate_limited" } }),
  );
  assert.ok(!isPostRateLimited({ status: 429, data: { error: "other" } }));
  assert.ok(!isPostRateLimited(new Error("x")));
  assert.equal(postImageProblem({ type: "text/plain", size: 1 }), "type");
  // Backend accepts JPG/PNG/WebP only (saveImageUpload coverTypes):
  // GIF/HEIC must fail here with the specific message, not at upload.
  assert.equal(postImageProblem({ type: "image/gif", size: 1 }), "type");
  assert.equal(postImageProblem({ type: "image/heic", size: 1 }), "type");
  assert.equal(
    postImageProblem({ type: "image/png", size: 6 * 1024 * 1024 }),
    "size",
  );
  assert.equal(postImageProblem({ type: "image/png", size: 10 }), null);
});

test("admin reports normalize defensively + resolve bodies", () => {
  const reports = toAdminPostReports({
    reports: [
      {
        id: "r1",
        post_id: "p1",
        comment_id: "c1",
        reason: "spam",
        status: "open",
        reporter: { display_name: "Dewi" },
        post: wirePost,
      },
      { id: "r2", post_id: "p2", reason: "x", status: "resolved" },
      { reason: "no id" },
    ],
  });
  assert.equal(reports.length, 2);
  assert.equal(reports[0].reporterName, "Dewi");
  assert.equal(reports[0].commentId, "c1");
  assert.equal(reports[0].post?.id, "p1");
  assert.equal(openPostReportCount(reports), 1);
  assert.deepEqual(postReportResolveBody("hide"), {
    status: "actioned",
    action: "hide_post",
  });
  assert.deepEqual(postReportResolveBody("hide_comment"), {
    status: "actioned",
    action: "hide_comment",
  });
  assert.deepEqual(postReportResolveBody("dismiss"), {
    status: "dismissed",
    action: "none",
  });
  assert.deepEqual(adminPostStatusBody("hidden"), { status: "hidden" });
});

test("fansart/cosplay + adult lock normalization", () => {
  const locked = toCommunityPost({
    ...wirePost,
    kind: "fansart",
    is_adult: true,
    image_url: null,
    has_image: true,
    image_locked: true,
    gift_coins: 25,
  });
  assert.equal(locked?.kind, "fansart");
  assert.equal(locked?.isAdult, true);
  assert.equal(locked?.imageUrl, null);
  assert.equal(locked?.hasImage, true);
  assert.equal(locked?.imageLocked, true);
  assert.equal(locked?.giftCoins, 25);
  const plain = toCommunityPost(wirePost);
  assert.equal(plain?.kind, "post");
  assert.equal(plain?.isAdult, false);
  assert.equal(plain?.giftCoins, 0);
});
