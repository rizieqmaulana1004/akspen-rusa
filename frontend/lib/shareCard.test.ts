import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_SHARE_CARD,
  MAX_SHARE_HEADLINE,
  MAX_SHARE_QUOTE,
  SHARE_CARD_PALETTES,
  briefSynopsis,
  facebookShareUrl,
  isCustomShareCard,
  normalizeShareCard,
  novelShareUrl,
  shareText,
  truncateText,
  whatsappShareUrl,
  xShareUrl,
} from "./shareCard.ts";

// Run: node --test lib/shareCard.test.ts

test("normalizeShareCard: backend lama tanpa share_card -> default", () => {
  for (const raw of [undefined, null, "", 42, [], {}]) {
    assert.deepEqual(normalizeShareCard(raw), DEFAULT_SHARE_CARD);
  }
});

test("normalizeShareCard: payload valid dipertahankan, teks di-trim", () => {
  assert.deepEqual(
    normalizeShareCard({
      headline: "  Kisah yang bikin begadang  ",
      quote: "“Aku menunggu,” katanya.",
      theme: "rose",
      layout: "bold",
    }),
    {
      headline: "Kisah yang bikin begadang",
      quote: "“Aku menunggu,” katanya.",
      theme: "rose",
      layout: "bold",
    },
  );
});

test("normalizeShareCard: enum asing + tipe salah jatuh ke default", () => {
  assert.deepEqual(
    normalizeShareCard({
      headline: 123,
      quote: null,
      theme: "ungu-gradasi",
      layout: "diagonal",
    }),
    DEFAULT_SHARE_CARD,
  );
});

test("normalizeShareCard: headline/quote dipotong ke batas kontrak", () => {
  const card = normalizeShareCard({
    headline: "a".repeat(MAX_SHARE_HEADLINE + 40),
    quote: "b".repeat(MAX_SHARE_QUOTE + 40),
    theme: "paper",
    layout: "minimal",
  });
  assert.equal(card.headline.length, MAX_SHARE_HEADLINE);
  assert.equal(card.quote.length, MAX_SHARE_QUOTE);
  assert.equal(card.theme, "paper");
  assert.equal(card.layout, "minimal");
});

test("normalizeShareCard: payload terbungkus {share_card} dibuka", () => {
  const card = normalizeShareCard({
    share_card: { headline: "Halo", theme: "graphite", layout: "classic" },
  });
  assert.equal(card.headline, "Halo");
  assert.equal(card.theme, "graphite");
  assert.equal(card.quote, "");
});

test("isCustomShareCard membedakan default vs custom", () => {
  assert.equal(isCustomShareCard({ ...DEFAULT_SHARE_CARD }), false);
  assert.equal(
    isCustomShareCard({ ...DEFAULT_SHARE_CARD, theme: "graphite" }),
    true,
  );
  assert.equal(
    isCustomShareCard({ ...DEFAULT_SHARE_CARD, headline: "Halo" }),
    true,
  );
});

test("setiap tema punya palet flat lengkap", () => {
  for (const theme of ["ice", "graphite", "paper", "rose"] as const) {
    const palette = SHARE_CARD_PALETTES[theme];
    for (const key of [
      "bg",
      "surface",
      "text",
      "muted",
      "accent",
      "onAccent",
      "border",
      "logoInk",
    ] as const) {
      assert.match(palette[key], /^#[0-9A-F]{6}$/i, `${theme}.${key}`);
    }
  }
});

test("truncateText memotong di batas kata dengan elipsis", () => {
  assert.equal(truncateText("  halo   dunia  ", 140), "halo dunia");
  const long = "satu dua tiga empat lima enam tujuh delapan sembilan sepuluh";
  const cut = truncateText(long, 24);
  assert.ok(cut.length <= 24, cut);
  assert.ok(cut.endsWith("…"), cut);
  assert.ok(!cut.slice(0, -1).endsWith(" "), cut);
  assert.equal(briefSynopsis(""), "");
});

test("shareText mengikuti format Indonesia yang disepakati", () => {
  const text = shareText({
    title: "Senja di Pelabuhan Sunda",
    authorName: "Ratna Kumala",
    synopsis: "Peti surat kuningan membuka rahasia keluarga juru arsip.",
    url: "https://akspenrusa.example/novel/senja-di-pelabuhan-sunda",
  });
  assert.equal(
    text,
    "Senja di Pelabuhan Sunda oleh Ratna Kumala — Peti surat kuningan membuka rahasia keluarga juru arsip. Baca selengkapnya di AKSPEN RUSA: https://akspenrusa.example/novel/senja-di-pelabuhan-sunda",
  );
});

test("shareText: headline custom menang, sinopsis kosong tetap utuh, EN", () => {
  const withHeadline = shareText({
    title: "Judul",
    authorName: "Penulis",
    synopsis: "Sinopsis panjang yang seharusnya kalah.",
    headline: "Hook dari penulis",
    url: "https://x.example/novel/judul",
  });
  assert.match(withHeadline, /— Hook dari penulis Baca selengkapnya/);
  assert.doesNotMatch(withHeadline, /Sinopsis panjang/);

  const bare = shareText({
    title: "Judul",
    authorName: "Penulis",
    url: "https://x.example/novel/judul",
  });
  assert.equal(
    bare,
    "Judul oleh Penulis. Baca selengkapnya di AKSPEN RUSA: https://x.example/novel/judul",
  );

  const en = shareText({
    title: "Title",
    authorName: "Author",
    synopsis: "A brief hook.",
    url: "https://x.example/novel/title",
    lang: "en",
  });
  assert.equal(
    en,
    "Title by Author — A brief hook. Read more on AKSPEN RUSA: https://x.example/novel/title",
  );
});

test("URL intent WhatsApp/X/Facebook ter-encode benar", () => {
  const text = "Judul & penulis — baca: https://x.example/novel/a?b=1";
  assert.equal(
    whatsappShareUrl(text),
    `https://wa.me/?text=${encodeURIComponent(text)}`,
  );
  assert.equal(
    xShareUrl(text),
    `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`,
  );
  assert.equal(
    facebookShareUrl("https://x.example/novel/a"),
    "https://www.facebook.com/sharer/sharer.php?u=https%3A%2F%2Fx.example%2Fnovel%2Fa",
  );
  assert.match(
    facebookShareUrl("https://x.example/novel/a", "Kutipan & hook"),
    /&quote=Kutipan%20%26%20hook$/,
  );
});

test("novelShareUrl merapikan origin dan meng-encode slug", () => {
  assert.equal(
    novelShareUrl("https://akspenrusa.example/", "senja-di-pelabuhan"),
    "https://akspenrusa.example/novel/senja-di-pelabuhan",
  );
});
