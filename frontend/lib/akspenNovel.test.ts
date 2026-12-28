// Novel member: normalisasi respons /api/v1/akspen-novels.
// Run: node --test lib/akspenNovel.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  akspenChapterStatus,
  formatAkspenScheduleWib,
  novelGenreLabel,
  novelLanguageLabel,
  sortAkspenNovels,
  toAkspenAuthorProfile,
  toAkspenNovel,
  toAkspenNovelAdminReview,
  toAkspenNovelList,
  toChapter,
  toChapterList,
  toNovelComments,
} from "./akspenNovelCore.ts";

test("novel snake_case ternormalisasi, state penonton ikut", () => {
  const novel = toAkspenNovel({
    id: "n1",
    slug: "hujan-di-ujung-jalan",
    title: "Hujan di Ujung Jalan",
    synopsis: "Tentang pulang.",
    genre: "romance",
    cover_url: "/uploads/cover.webp",
    status: "ongoing",
    language: "id",
    is_adult: false,
    author: {
      id: "u1",
      display_name: "Sari",
      username: "sari",
      pen_name: "Sari Hujan",
      avatar_url: null,
    },
    tags: [
      { slug: "hujan", facet: "tema", label_id: "Hujan", label_en: "Rain" },
      { slug: "pulang", facet: "tema", label_id: "Pulang", label_en: "Home" },
    ],
    chapter_count: 12,
    reads_count: 340,
    likes_count: 21,
    bookmarks_count: 5,
    comments_count: 3,
    rating_avg: 4.6,
    rating_count: 9,
    liked_by_me: true,
    bookmarked_by_me: false,
    my_rating: 5,
    latest_chapter_number: 12,
    latest_chapter_title: "Pulang",
    latest_chapter_published_at: "2026-12-28T00:00:00Z",
    published_at: "2026-12-20T00:00:00Z",
    updated_at: "2026-12-28T00:00:00Z",
  });
  assert.ok(novel);
  assert.equal(novel.author.displayName, "Sari");
  assert.equal(novel.author.penName, "Sari Hujan");
  assert.deepEqual(novel.tags, ["Hujan", "Pulang"]);
  assert.deepEqual(
    novel.tagItems.map((t) => t.slug),
    ["hujan", "pulang"],
  );
  // Katalog publik tanpa publication_status = terbit.
  assert.equal(novel.publicationStatus, null);
  assert.equal(novel.isPublic, true);
  assert.equal(novel.latestChapterNumber, 12);
  assert.equal(novel.chapterCount, 12);
  assert.equal(novel.liked, true);
  assert.equal(novel.myRating, 5);
  assert.equal(novelGenreLabel(novel.genre), "Romansa");
});

test("daftar menerima amplop novels/items dan membuang baris rusak", () => {
  const rows = toAkspenNovelList({
    novels: [
      { slug: "a", title: "A" },
      { slug: "", title: "Tanpa slug" },
      null,
      {
        id: "b",
        title: "B",
        status: "tamat",
        publication_status: "taken_down",
        takedown_at: "2026-12-28T00:00:00Z",
        takedown_reason: "Melanggar aturan.",
        rating_avg: null,
        my_rating: null,
      },
    ],
  });
  assert.deepEqual(rows.map((n) => n.slug), ["a", "b"]);
  // Tanpa publication_status di katalog publik = terbit.
  assert.equal(rows[0].isPublic, true);
  assert.equal(rows[1].isPublic, false);
  assert.equal(rows[1].publicationStatus, "taken_down");
  assert.equal(rows[1].takedownReason, "Melanggar aturan.");
  assert.equal(rows[1].ratingAvg, 0);
  assert.equal(rows[1].myRating, null);
  assert.equal(rows[1].status, "completed");
});

test("bab: daftar terurut, isi dari body atau paragraphs", () => {
  const chapters = toChapterList({
    chapters: [
      {
        number: 2,
        title: "Dua",
        word_count: 800,
        published: false,
        published_at: null,
        scheduled_at: "2026-12-28T12:00:00Z",
        comments_count: 0,
      },
      {
        number: 1,
        chapter_label: "Bab",
        title: "Satu",
        published: true,
        comments_count: 4,
      },
      { number: 0, title: "Rusak" },
    ],
  });
  assert.deepEqual(chapters.map((c) => c.number), [1, 2]);
  assert.equal(chapters[0].published, true);
  assert.equal(chapters[0].commentsCount, 4);
  assert.equal(chapters[0].scheduledAt, null);
  assert.equal(chapters[1].published, false);
  assert.equal(chapters[1].scheduledAt, "2026-12-28T12:00:00Z");
  assert.equal(
    akspenChapterStatus(chapters[1].published, chapters[1].scheduledAt),
    "scheduled",
  );
  assert.equal(akspenChapterStatus(true, chapters[1].scheduledAt), "published");
  assert.equal(akspenChapterStatus(false, null), "draft");
  // 12.00 UTC = 19.00 WIB.
  assert.match(
    formatAkspenScheduleWib(chapters[1].scheduledAt),
    /19[.:]00 WIB$/,
  );
  const chapter = toChapter({
    number: 1,
    title: "Satu",
    paragraphs: ["Paragraf satu.", "Paragraf dua."],
  });
  assert.equal(chapter?.body, "Paragraf satu.\nParagraf dua.");
});

test("komentar bersarang + total", () => {
  const { comments, total } = toNovelComments({
    comments: [
      {
        id: "c1",
        body: "Bagus!",
        created_at: "2026-12-28T01:00:00Z",
        mine: true,
        author: { id: "u2", display_name: "Bima", username: "bima" },
        replies: [
          {
            id: "c2",
            parent_id: "c1",
            body: "Makasih!",
            author: { id: "u1", display_name: "Sari" },
          },
        ],
      },
    ],
  });
  assert.equal(total, 2);
  assert.equal(comments[0].replies[0].body, "Makasih!");
});

test("sort katalog: populer, rating, judul, terbaru", () => {
  const novels = toAkspenNovelList([
    { slug: "a", title: "Beta", reads_count: 10, rating_avg: 5, rating_count: 1, updated_at: "2026-12-20" },
    { slug: "b", title: "Alfa", reads_count: 99, rating_avg: 4, rating_count: 8, updated_at: "2026-12-28" },
  ]);
  assert.deepEqual(sortAkspenNovels(novels, "populer").map((n) => n.slug), ["b", "a"]);
  assert.deepEqual(sortAkspenNovels(novels, "rating").map((n) => n.slug), ["a", "b"]);
  assert.deepEqual(sortAkspenNovels(novels, "judul").map((n) => n.slug), ["b", "a"]);
  assert.deepEqual(sortAkspenNovels(novels, "terbaru").map((n) => n.slug), ["b", "a"]);
});

test("profil penulis: author + stats + novels kontrak authors", () => {
  const profile = toAkspenAuthorProfile({
    author: {
      id: "u1",
      display_name: "Sari",
      username: "sari",
      pen_name: "Sari Hujan",
      bio: "Penulis hujan.",
      avatar_url: null,
      banner_url: null,
      joined_at: "2026-01-01T00:00:00Z",
    },
    stats: {
      novels_count: 2,
      reads_count: 500,
      likes_count: 40,
      rating_avg: 4.5,
      rating_count: 8,
    },
    novels: [{ slug: "hujan", title: "Hujan" }],
  });
  assert.ok(profile);
  assert.equal(profile.author.penName, "Sari Hujan");
  assert.equal(profile.stats.novelsCount, 2);
  assert.equal(profile.stats.ratingAvg, 4.5);
  assert.equal(profile.novels[0].slug, "hujan");
  assert.equal(toAkspenAuthorProfile({ author: {} }), null);
});

test("klien API persis kontrak: endpoint + metode", () => {
  const client = readFileSync(
    new URL("./akspenNovel.ts", import.meta.url),
    "utf8",
  );
  // Komentar per bab, bukan per novel.
  assert.match(client, /chapters\/\$\{chapterNumber\}\/comments/);
  assert.doesNotMatch(client, /chapter_number[^s]/);
  // Jadwal bab: POST schedule {scheduled_at}, DELETE batalkan.
  assert.match(client, /chapters\/\$\{number\}\/schedule/);
  assert.match(client, /scheduled_at: scheduledAtIso/);
  assert.match(client, /scheduled_chapters/);
  // Like/bookmark POST tambah, DELETE lepas (bukan toggle).
  assert.match(client, /method: nextActive \? "POST" : "DELETE"/);
  assert.match(client, /liked_by_me/);
  // Rating PUT + DELETE hapus.
  assert.match(client, /\/rating`,\s*\n\s*\{ method: "PUT"/);
  assert.match(client, /\/rating`,\s*\n\s*\{ method: "DELETE"/);
  // mine/bookmarks/authors, bukan ?bookmarked=1 / ?author=.
  assert.match(client, /\/mine\?/);
  assert.match(client, /\/bookmarks\?/);
  assert.match(client, /\/authors\//);
  assert.doesNotMatch(client, /bookmarked.*1|set\("author"/);
  // Katalog limit maks 60 + author_id/tag/sort kontrak.
  assert.match(client, /author_id/);
  assert.doesNotMatch(client, /limit: "200"/);
  // Admin takedown/restore, bukan publish/unpublish admin.
  assert.match(client, /admin\/akspen-novels\/\$\{encodeURIComponent\(slug\)\}\/takedown/);
  assert.match(client, /admin\/akspen-novels\/\$\{encodeURIComponent\(slug\)\}\/restore/);
  assert.doesNotMatch(client, /adminSetAkspenNovelPublished/);
});

test("penilaian admin: admin_review terparse, absen = null", () => {
  const novel = toAkspenNovel({
    slug: "hujan",
    title: "Hujan",
    language: "en",
    admin_review: {
      rubric: [
        { aspect: "Alur & Konflik", score: 18, max: 20 },
        { aspect: "Tokoh", score: 16, max: 20 },
      ],
      total: 34,
      max_total: 40,
      strengths: "Alurnya rapi.",
      problems: "Dialog kaku.",
      suggestions: "Longgarkan dialog.",
      reviewer_name: "Admin Sari",
      published: true,
      updated_at: "2026-12-28T00:00:00Z",
    },
  });
  assert.ok(novel?.adminReview);
  assert.equal(novel.adminReview.total, 34);
  assert.equal(novel.adminReview.maxTotal, 40);
  assert.equal(novel.adminReview.rubric[0].aspect, "Alur & Konflik");
  assert.equal(novel.adminReview.reviewerName, "Admin Sari");
  assert.equal(novel.adminReview.published, true);
  assert.equal(novelLanguageLabel(novel.language), "Bahasa Inggris");
  assert.equal(novelLanguageLabel("id"), "Bahasa Indonesia");
  // Tanpa admin_review / null = belum dinilai.
  assert.equal(toAkspenNovel({ slug: "a", title: "A" })?.adminReview, null);
  assert.equal(
    toAkspenNovel({ slug: "a", title: "A", admin_review: null })
      ?.adminReview,
    null,
  );
  assert.equal(toAkspenNovelAdminReview(null), null);
  // total/max_total absen jatuh ke jumlah rubrik.
  const fallback = toAkspenNovelAdminReview({
    rubric: [{ aspect: "Dialog", score: 12 }],
    published: false,
  });
  assert.equal(fallback?.total, 12);
  assert.equal(fallback?.maxTotal, 20);
  assert.equal(fallback?.published, false);
});

test("klien penilaian admin: GET/PUT/DELETE admin-review", () => {
  const client = readFileSync(
    new URL("./akspenNovel.ts", import.meta.url),
    "utf8",
  );
  assert.match(
    client,
    /admin\/akspen-novels\/\$\{encodeURIComponent\(slug\)\}\/admin-review/,
  );
  assert.match(client, /adminGetAkspenNovelReview/);
  assert.match(client, /adminSaveAkspenNovelReview[\s\S]*?method: "PUT"/);
  assert.match(client, /adminDeleteAkspenNovelReview[\s\S]*?method: "DELETE"/);
});

test("daftar bab detail + sheet reader scroll-in-box, tanpa pagination", () => {
  const component = readFileSync(
    new URL("../components/AkspenNovel.tsx", import.meta.url),
    "utf8",
  );
  // Detail: semua bab hasil filter dalam kotak bounded,
  // judul + cari di luar kotak scroll.
  assert.match(component, /filteredChapters\.map\(\(chapter\)/);
  assert.match(
    component,
    /max-h-\[min\(440px,62dvh\)\] overflow-y-auto overscroll-contain[^"]*lg:max-h-\[min\(600px,72dvh\)\]/,
  );
  assert.doesNotMatch(
    component,
    /chapterPage|visibleChapters|paginationWindow|setChapterPage/,
  );
  // Sheet reader: panel flex-col tidak ikut scroll, judul +
  // cari shrink-0 diam di atas, nav daftar bab yang scroll
  // dan auto-scroll ke bab aktif saat dibuka.
  assert.match(
    component,
    /aria-label="Daftar Bab" className="aks-modal-panel[^"]*flex max-h-\[85dvh\] flex-col overflow-hidden/,
  );
  assert.match(
    component,
    /<nav ref=\{chapterSheetListRef\} aria-label="Daftar Bab" className="mt-2 min-h-0 flex-1 overflow-y-auto overscroll-contain/,
  );
  assert.match(component, /querySelector<HTMLElement>\(\s*'\[aria-current="page"\]'/);
});
