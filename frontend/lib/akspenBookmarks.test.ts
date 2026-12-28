// Bookmark gabungan card profil: novel + materi satu daftar
// urut terbaru disimpan.
// Run: node --test lib/akspenBookmarks.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  materialBookmarkItem,
  mergeAkspenBookmarks,
  novelBookmarkItem,
} from "./akspenBookmarks.ts";

test("gabungan urut terbaru disimpan, jenis tercampur", () => {
  const items = mergeAkspenBookmarks([
    novelBookmarkItem({
      slug: "novel-a",
      title: "Novel A",
      coverUrl: null,
      author: { displayName: "Penulis A" },
      bookmarkedAt: "2026-12-28T01:00:00Z",
    }),
    materialBookmarkItem(
      {
        slug: "materi-a",
        title: "Materi A",
        theme: "Dialog",
        type_name: "Kepenulisan",
        image_url: "/uploads/a.webp",
        bookmarked_at: "2026-12-28T03:00:00Z",
      },
      (url) => `https://api.test${url}`,
    ),
    novelBookmarkItem({
      slug: "novel-b",
      title: "Novel B",
      coverUrl: "https://api.test/b.webp",
      author: { displayName: "Penulis B", penName: "Nama Pena" },
      bookmarkedAt: "2026-12-28T02:00:00Z",
    }),
  ]);
  assert.deepEqual(
    items.map((i) => `${i.kind}:${i.slug}`),
    ["materi:materi-a", "novel:novel-b", "novel:novel-a"],
  );
  assert.equal(items[0].href, "/materi/materi-a");
  assert.equal(items[0].subtitle, "Kepenulisan · Dialog");
  assert.equal(items[0].coverUrl, "https://api.test/uploads/a.webp");
  assert.equal(items[1].href, "/novel/novel-b");
  assert.equal(items[1].subtitle, "Nama Pena");
});

test("waktu kosong/rusak jatuh ke bawah, urutan asal stabil", () => {
  const base = {
    title: "X",
    coverUrl: null,
    author: { displayName: "A" },
  };
  const items = mergeAkspenBookmarks([
    novelBookmarkItem({ ...base, slug: "tanpa-waktu", bookmarkedAt: null }),
    novelBookmarkItem({
      ...base,
      slug: "berwaktu",
      bookmarkedAt: "2026-12-28T01:00:00Z",
    }),
    novelBookmarkItem({ ...base, slug: "rusak", bookmarkedAt: "bukan-iso" }),
  ]);
  assert.deepEqual(
    items.map((i) => i.slug),
    ["berwaktu", "tanpa-waktu", "rusak"],
  );
});

test("materi tanpa tipe/cover tetap jadi baris jujur", () => {
  const item = materialBookmarkItem(
    {
      slug: "m",
      title: "M",
      theme: "",
      type_name: null,
      image_url: "",
      bookmarked_at: "",
    },
    (url) => url,
  );
  assert.equal(item.subtitle, "Materi");
  assert.equal(item.coverUrl, null);
});
