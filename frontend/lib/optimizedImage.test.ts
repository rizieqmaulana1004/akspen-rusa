// Varian optimizer hanya untuk unggahan sendiri; URL luar
// tidak pernah diteruskan ke /_next/image.
// Run: node --test lib/optimizedImage.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  isOwnImageUrl,
  optimizedImageSrc,
  optimizedSrcSet,
  uploadsPath,
  variantImageSrc,
  variantSrcSet,
} from "./optimizedImage.ts";

const NAME = "a".repeat(32);

test("uploads sendiri jadi varian optimizer", () => {
  const url = `/uploads/banners/${NAME}.png`;
  assert.equal(uploadsPath(url), url);
  assert.equal(
    optimizedImageSrc(url, 256),
    `/_next/image?url=${encodeURIComponent(url)}&w=256&q=75`,
  );
  assert.match(optimizedSrcSet(url, [192, 384]) ?? "", /192w, .*384w$/);
});

test("URL absolut host sendiri dinormalkan ke path uploads", () => {
  assert.equal(
    uploadsPath(`https://akspenrusa.my.id/uploads/banners/${NAME}.webp`),
    `/uploads/banners/${NAME}.webp`,
  );
  assert.equal(
    uploadsPath(`http://localhost:8080/uploads/covers/${NAME}.jpg`),
    `/uploads/covers/${NAME}.jpg`,
  );
});

test("URL luar / traversal / data URI ditolak", () => {
  assert.equal(uploadsPath(`https://cdn.example.com/uploads/banners/${NAME}.png`), null);
  assert.equal(uploadsPath("/uploads/banners/../../etc/passwd"), null);
  assert.equal(uploadsPath("data:image/png;base64,AAAA"), null);
  assert.equal(optimizedImageSrc("https://example.com/x.png", 256), null);
  assert.equal(optimizedSrcSet("https://example.com/x.png", [256]), undefined);
});

test("varian WebP backend dari unggahan sendiri", () => {
  const url = `/uploads/banners/${NAME}.jpg`;
  assert.equal(variantImageSrc(url, 480), `/uploads/banners/${NAME}-480.webp`);
  assert.equal(variantImageSrc(url, 0), `/uploads/banners/${NAME}.webp`);
  assert.equal(
    variantSrcSet(url, [480, 960], 1600),
    `/uploads/banners/${NAME}-480.webp 480w, ` +
      `/uploads/banners/${NAME}-960.webp 960w, ` +
      `/uploads/banners/${NAME}.webp 1600w`,
  );
  // Origin API dipertahankan untuk URL absolut host sendiri.
  assert.equal(
    variantImageSrc(`https://akspenrusa.my.id/uploads/avatars/${NAME}.png`, 160),
    `https://akspenrusa.my.id/uploads/avatars/${NAME}-160.webp`,
  );
  // URL luar tidak pernah jadi varian kita.
  assert.equal(variantImageSrc("https://cdn.example.com/x.png", 480), null);
  assert.equal(variantSrcSet("https://cdn.example.com/x.png", [480], 1600), undefined);
});

test("URL R2 media: varian + srcset sama seperti /uploads", () => {
  const cover = `https://media.akspenrusa.my.id/covers/${NAME}.webp`;
  assert.equal(isOwnImageUrl(cover), true);
  // Bukan path lokal: uploadsPath tetap null, varian tetap jalan.
  assert.equal(uploadsPath(cover), null);
  assert.equal(
    variantImageSrc(cover, 400),
    `https://media.akspenrusa.my.id/covers/${NAME}-400.webp`,
  );
  assert.equal(variantImageSrc(cover, 0), cover);
  assert.equal(
    variantSrcSet(cover, [400, 800], 1200),
    `https://media.akspenrusa.my.id/covers/${NAME}-400.webp 400w, ` +
      `https://media.akspenrusa.my.id/covers/${NAME}-800.webp 800w, ` +
      `${cover} 1200w`,
  );
  // Subdir lain (banner/avatar/materi) pola yang sama.
  assert.equal(
    variantSrcSet(
      `https://media.akspenrusa.my.id/banners/${NAME}.webp`,
      [480, 960],
      1600,
    ),
    `https://media.akspenrusa.my.id/banners/${NAME}-480.webp 480w, ` +
      `https://media.akspenrusa.my.id/banners/${NAME}-960.webp 960w, ` +
      `https://media.akspenrusa.my.id/banners/${NAME}.webp 1600w`,
  );
  assert.equal(
    variantImageSrc(`https://media.akspenrusa.my.id/avatars/${NAME}.webp`, 160),
    `https://media.akspenrusa.my.id/avatars/${NAME}-160.webp`,
  );
  // Optimizer Next menerima URL penuh media (remotePatterns).
  assert.equal(
    optimizedImageSrc(cover, 384),
    `/_next/image?url=${encodeURIComponent(cover)}&w=384&q=75`,
  );
  assert.match(optimizedSrcSet(cover, [256, 384]) ?? "", /256w, .*384w$/);
});

test("URL mirip R2 tapi bukan kontrak ditolak", () => {
  const bad = [
    // http bukan https, host lain, subdir bertingkat, nama bukan
    // 32 hex, ekstensi bukan webp, path /uploads di host media.
    `http://media.akspenrusa.my.id/covers/${NAME}.webp`,
    `https://media.akspenrusa.my.id.evil.example/covers/${NAME}.webp`,
    `https://media.akspenrusa.my.id/covers/sub/${NAME}.webp`,
    `https://media.akspenrusa.my.id/covers/abc.webp`,
    `https://media.akspenrusa.my.id/covers/${NAME}.png`,
    `https://media.akspenrusa.my.id/uploads/covers/${NAME}.webp`,
    `https://media.akspenrusa.my.id/covers/${NAME}-480.webp`,
  ];
  for (const url of bad) {
    assert.equal(isOwnImageUrl(url), false, url);
    assert.equal(variantImageSrc(url, 480), null, url);
    assert.equal(variantSrcSet(url, [480], 1600), undefined, url);
    assert.equal(optimizedImageSrc(url, 256), null, url);
  }
  // Lokal lama tetap unggahan sendiri.
  assert.equal(isOwnImageUrl(`/uploads/covers/${NAME}.jpg`), true);
});
