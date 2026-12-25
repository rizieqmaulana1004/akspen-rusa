// frontend/lib/mock.ts — Mock fallback data for Novelovia Fase 1.
//
// Adapted from ~/workspace/aksara-seed/mock.ts, updated to the real API shape:
//  - author is an object { id, displayName } (API: author { id, display_name })
//  - language: "id" for all 7 seed novels
//  - genres are canonical English slugs:
//      sejarah -> historical, romansa -> romance,
//      misteri -> mystery,   kontemporer -> contemporary
//  - latestChapterNumber / latestChapterTitle come from the seeded chapters:
//    each seed novel has 3 seeded chapters, so latest = chapter 3 with its
//    real seed title (from aksara-seed/000002_seed.up.sql). totalChapters is
//    therefore 3, and recently-updated cards must use the latest_* fields —
//    never totalChapters as a fake chapter number/title.
// Seed novels ship embedded cover art served from /seed-covers/
// (lib/covers.ts stays server-side; see lib/seedCovers.ts);
// user novels without covers render a flat placeholder (NovelCover).

import { seedCoverUrl } from "./seedCovers.ts";
import { DEFAULT_SHARE_CARD, type ShareCard } from "./shareCard.ts";
import { tagsOf, type NovelTag } from "./tags.ts";

export type { NovelTag, ShareCard };
export { isAdultNovel } from "./tags.ts";

/**
 * Genre slug. Admin-managed via the dashboard taxonomy (GET /tags
 * facet "genre"), so this is a loose string; GENRES below is only
 * the offline fallback list.
 */
export type Genre = string;
export type Language = "id" | "en";

// Offline fallback list (mirrors FALLBACK_GENRE_TAGS in lib/tags.ts);
// the live genre list comes from GET /tags.
export const GENRES: Genre[] = [
  "romance",
  "mystery",
  "historical",
  "contemporary",
  "fantasy",
  "science-fiction",
  "thriller",
  "horror",
  "comedy",
  "drama",
];
export const LANGUAGES: Language[] = ["id", "en"];

import type { AchievementSummary } from "./achievements.ts";

export interface Author {
  id: string;
  displayName: string;
  achievements?: AchievementSummary | null;
}

export interface Novel {
  id: string;
  slug: string;
  title: string;
  author: Author;
  genre: Genre;
  language: Language;
  /** Country of origin, ISO 3166-1 alpha-2 (e.g. "ID"). */
  country: string;
  /** Bilingual facet tags (mc_type, trope, theme, ...). */
  tags: NovelTag[];
  synopsis: string;
  /** null = no cover yet; render flat placeholder, not an empty box. */
  coverUrl: string | null;
  /** Literal Tailwind flat-tone class (written out so Tailwind finds them). */
  coverTone: string;
  status: "ongoing" | "completed" | "hiatus";
  readsCount: number;
  /** Legacy star average (kept as data; UI shows like-based rating). */
  ratingAvg: number;
  /** Likes (2026-12-13): count, whether the viewer liked it, and the
      like percentage / 5-point rating ((likes/readers)*5). Null when
      the novel has no readers yet. */
  likesCount: number;
  likedByMe: boolean;
  ratingPercent: number | null;
  likeRating: number | null;
  /** 000025: false = draft/private novel (author preview only). */
  isPublic?: boolean;
  /** 18+ story (age_rating tag "age-18"); backend `is_adult`.
   *  Undefined on older/stored objects — use isAdultNovel(). */
  isAdult?: boolean;
  totalChapters: number;
  latestChapterNumber: number | null;
  latestChapterTitle: string | null;
  latestChapterLabel?: string | null;
  latestChapterPublishedAt: string | null; // ISO 8601
  /** Fanfic licensing (Fase 3): license state as an original work,
      plus linkage when this novel is itself a fanfic. */
  fanficLicenseEnabled?: boolean;
  fanficAuthorSharePercent?: number | null;
  fanficLicenseTerms?: string;
  fanficEligible?: boolean;
  fanficOf?: { id: string; slug: string; title: string; authorName: string } | null;
  fanficStatus?: string;
  fanficAgreedSharePercent?: number | null;
  /** Author-customized share card (backend `share_card`); always
   *  present — older payloads normalize to DEFAULT_SHARE_CARD. */
  shareCard: ShareCard;
  createdAt: string; // ISO 8601
  updatedAt: string; // ISO 8601
}

/**
 * 5-point like rating: backend `like_rating`, falling back to
 * ratingPercent/20 (92% -> 4.6). Null hides rating badges.
 */
export function likeRatingOf(novel: {
  likeRating: number | null;
  ratingPercent: number | null;
}): number | null {
  // 0 means "no readers/likes yet" from the API, not a real
  // zero-star book: callers show "Belum ada rating" for null
  // instead of a misleading "0,0" (HP audit 2026-12-16).
  if (
    novel.likeRating !== null &&
    Number.isFinite(novel.likeRating) &&
    novel.likeRating > 0
  ) {
    return novel.likeRating;
  }
  if (
    novel.ratingPercent !== null &&
    Number.isFinite(novel.ratingPercent) &&
    novel.ratingPercent > 0
  ) {
    return novel.ratingPercent / 20;
  }
  return null;
}

export interface ChapterSummary {
  id: string;
  novelId: string;
  number: number;
  /** Author-chosen chapter label ("Bab", "Episode", "Prolog", …). */
  chapterLabel?: string;
  title: string;
  isLocked: boolean;
  unlockCostCoins: number;
  isPublished: boolean;
  publishedAt: string | null;
  wordCount: number;
}

export interface ContinueReading {
  novelSlug: string;
  novelTitle: string;
  chapterNumber: number;
  chapterTitle: string;
  percent: number;
  lastReadHoursAgo: number;
}

export interface HomeFeed {
  featured: Novel | null;
  popular: Novel[];
  recentlyUpdated: Novel[];
  /** Only ever present in mock fallback; null for live API data. */
  continueReading: ContinueReading | null;
  source: "api" | "mock";
}

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

function minutesAgoIso(minutes: number): string {
  return new Date(Date.now() - minutes * 60 * 1000).toISOString();
}

// Dates are relative to "now" so relative-time labels stay sensible whenever
// the mock fallback renders. Chapter-3 publish offsets mirror the seed SQL
// (Peron 12m, Tinta 40m, others in days).
const senja: Novel = {
  id: "00000000-0000-4000-8000-000000000001",
  slug: "senja-di-pelabuhan-sunda",
  title: "Senja di Pelabuhan Sunda",
  author: { id: "author-ratna-kumala", displayName: "Ratna Kumala" },
  genre: "historical",
  language: "id",
  country: "ID",
  tags: tagsOf(["quiet", "mysterious", "secret-identity", "family", "identity", "port-city", "melancholic", "heartwarming", "open-ending", "third-person", "female-lead", "ordinary", "adult", "age-13", "weekly"]),
  synopsis:
    "Peti surat kuningan dari kapal dagang yang hilang tahun 1954 membuka rahasia keluarga juru arsip pelabuhan.",
  coverUrl: seedCoverUrl("senja-di-pelabuhan-sunda"),
  coverTone: "bg-[#0A2A5E]",
  status: "ongoing",
  readsCount: 18400,
  ratingAvg: 4.7,
  likesCount: 2130,
  likedByMe: false,
  ratingPercent: null,
  likeRating: null,
  totalChapters: 3,
  latestChapterNumber: 3,
  latestChapterTitle: "Juru Arsip",
  latestChapterPublishedAt: daysAgoIso(22),
  shareCard: { ...DEFAULT_SHARE_CARD },
  createdAt: daysAgoIso(24),
  updatedAt: daysAgoIso(22),
};

const nirmala: Novel = {
  id: "00000000-0000-4000-8000-000000000002",
  slug: "surat-untuk-nirmala",
  title: "Surat untuk Nirmala",
  author: { id: "author-sekar-larasati", displayName: "Sekar Larasati" },
  genre: "romance",
  language: "id",
  country: "ID",
  tags: tagsOf(["gentle", "second-chance", "slow-burn", "love", "loss", "modern-city", "angst", "heartwarming", "happy-ending", "third-person", "female-lead", "ordinary", "adult", "age-13", "weekly"]),
  synopsis:
    "Sepucuk surat yang tak pernah terkirim membuat Nirmala menelusuri kembali janji yang ia buat sepuluh tahun lalu.",
  coverUrl: seedCoverUrl("surat-untuk-nirmala"),
  coverTone: "bg-[#1D6FA5]",
  status: "completed",
  readsCount: 12900,
  ratingAvg: 4.6,
  likesCount: 1485,
  likedByMe: false,
  ratingPercent: null,
  likeRating: null,
  totalChapters: 3,
  latestChapterNumber: 3,
  latestChapterTitle: "Yang Tak Pernah Terkirim",
  latestChapterPublishedAt: daysAgoIso(28),
  shareCard: { ...DEFAULT_SHARE_CARD },
  createdAt: daysAgoIso(30),
  updatedAt: daysAgoIso(28),
};

const arsitek: Novel = {
  id: "00000000-0000-4000-8000-000000000003",
  slug: "arsitek-hujan",
  title: "Arsitek Hujan",
  author: { id: "author-bagus-pratomo", displayName: "Bagus Pratomo" },
  genre: "contemporary",
  language: "id",
  country: "ID",
  tags: tagsOf(["quiet", "warm", "slow-burn", "identity", "love", "modern-city", "cozy", "heartwarming", "open-ending", "third-person", "male-lead", "ordinary", "adult", "age-13", "weekly"]),
  synopsis:
    "Seorang arsitek muda merancang rumah untuk orang yang tak pernah ia temui, di kota yang selalu basah setiap sore.",
  coverUrl: seedCoverUrl("arsitek-hujan"),
  coverTone: "bg-[#2A5A84]",
  status: "ongoing",
  readsCount: 9700,
  ratingAvg: 4.5,
  likesCount: 1020,
  likedByMe: false,
  ratingPercent: null,
  likeRating: null,
  totalChapters: 3,
  latestChapterNumber: 3,
  latestChapterTitle: "Fondasi",
  latestChapterPublishedAt: daysAgoIso(16),
  shareCard: { ...DEFAULT_SHARE_CARD },
  createdAt: daysAgoIso(18),
  updatedAt: daysAgoIso(16),
};

const menara: Novel = {
  id: "00000000-0000-4000-8000-000000000004",
  slug: "menara-kertas",
  title: "Menara Kertas",
  author: { id: "author-hendra-wijaya", displayName: "Hendra Wijaya" },
  genre: "mystery",
  language: "id",
  country: "ID",
  tags: tagsOf(["perfectionist", "genius", "secret-identity", "justice", "power", "modern-city", "dark", "thrilling", "open-ending", "third-person", "male-lead", "hidden-genius", "adult", "age-16", "weekly"]),
  synopsis:
    "Setiap lantai menara itu menyimpan satu kebohongan, dan penjaga arsipnya baru saja menghilang tanpa jejak.",
  coverUrl: seedCoverUrl("menara-kertas"),
  coverTone: "bg-[#06203F]",
  status: "ongoing",
  readsCount: 7200,
  ratingAvg: 4.4,
  likesCount: 690,
  likedByMe: false,
  ratingPercent: null,
  likeRating: null,
  totalChapters: 3,
  latestChapterNumber: 3,
  latestChapterTitle: "Tangga yang Berputar",
  latestChapterPublishedAt: daysAgoIso(13),
  shareCard: { ...DEFAULT_SHARE_CARD },
  createdAt: daysAgoIso(15),
  updatedAt: daysAgoIso(13),
};

const gema: Novel = {
  id: "00000000-0000-4000-8000-000000000005",
  slug: "gema-lembah-anai",
  title: "Gema Lembah Anai",
  author: { id: "author-tariq-alamsyah", displayName: "Tariq Alamsyah" },
  genre: "historical",
  language: "id",
  country: "ID",
  tags: tagsOf(["warm", "second-chance", "family", "identity", "village", "heartwarming", "melancholic", "happy-ending", "third-person", "male-lead", "ordinary", "adult", "age-13", "irregular"]),
  synopsis:
    "Gema dari lembah itu memanggil pulang seorang perantau, bersama dendang lama yang tak pernah selesai dinyanyikan.",
  coverUrl: seedCoverUrl("gema-lembah-anai"),
  coverTone: "bg-[#0E4A6E]",
  status: "completed",
  readsCount: 6100,
  ratingAvg: 4.8,
  likesCount: 845,
  likedByMe: false,
  ratingPercent: null,
  likeRating: null,
  totalChapters: 3,
  latestChapterNumber: 3,
  latestChapterTitle: "Gema",
  latestChapterPublishedAt: daysAgoIso(38),
  shareCard: { ...DEFAULT_SHARE_CARD },
  createdAt: daysAgoIso(40),
  updatedAt: daysAgoIso(38),
};

const peron: Novel = {
  id: "00000000-0000-4000-8000-000000000006",
  slug: "peron-terakhir-pukul-enam",
  title: "Peron Terakhir Pukul Enam",
  author: { id: "author-nadia-kartika", displayName: "Nadia Kartika" },
  genre: "romance",
  language: "id",
  country: "ID",
  tags: tagsOf(["cheerful", "second-chance", "childhood-friends", "love", "modern-city", "fluffy", "heartwarming", "open-ending", "third-person", "male-lead", "ordinary", "teen", "age-13", "daily"]),
  synopsis:
    "Pertemuan tak terduga di stasiun tua Bandung memaksa Raka memilih antara masa lalu atau tiket keberangkatan.",
  coverUrl: seedCoverUrl("peron-terakhir-pukul-enam"),
  coverTone: "bg-[#155E8A]",
  status: "ongoing",
  readsCount: 4300,
  ratingAvg: 4.3,
  likesCount: 388,
  likedByMe: false,
  ratingPercent: null,
  likeRating: null,
  totalChapters: 3,
  latestChapterNumber: 3,
  latestChapterTitle: "Pertemuan Tak Terduga",
  latestChapterPublishedAt: minutesAgoIso(12),
  shareCard: { ...DEFAULT_SHARE_CARD },
  createdAt: daysAgoIso(2),
  updatedAt: minutesAgoIso(12),
};

const tinta: Novel = {
  id: "00000000-0000-4000-8000-000000000007",
  slug: "tinta-di-tengah-malam",
  title: "Tinta di Tengah Malam",
  author: { id: "author-dimas-baskoro", displayName: "Dimas Baskoro" },
  genre: "mystery",
  language: "id",
  country: "ID",
  tags: tagsOf(["naive", "mysterious", "secret-identity", "power", "identity", "small-town", "dark", "thrilling", "open-ending", "third-person", "male-lead", "hidden-genius", "teen", "age-16", "daily"]),
  synopsis:
    "Setiap kalimat yang ditulis di jurnal kulit tua itu menjadi kenyataan keesokan paginya di kota kecil.",
  coverUrl: seedCoverUrl("tinta-di-tengah-malam"),
  coverTone: "bg-[#0B2E4A]",
  status: "ongoing",
  readsCount: 5400,
  ratingAvg: 4.6,
  likesCount: 590,
  likedByMe: false,
  ratingPercent: null,
  likeRating: null,
  totalChapters: 3,
  latestChapterNumber: 3,
  latestChapterTitle: "Kota Kecil",
  latestChapterPublishedAt: minutesAgoIso(40),
  shareCard: { ...DEFAULT_SHARE_CARD },
  createdAt: daysAgoIso(2),
  updatedAt: minutesAgoIso(40),
};

export const mockNovels: Novel[] = [senja, nirmala, arsitek, menara, gema, peron, tinta];

export interface MockNovelFilters {
  genre?: Genre;
  language?: Language;
  status?: "ongoing" | "completed" | "hiatus";
  country?: string;
  tags?: string[];
  sort?: "popular" | "updated" | "latest" | "rating" | "chapters";
  q?: string;
  minChapters?: number;
  updatedWithinDays?: number;
}

/** Client-side mirror of backend classification filtering (AND tags). */
export function mockFilterNovels(filters: MockNovelFilters = {}): Novel[] {
  const q = filters.q?.trim().toLowerCase();
  const filtered = mockNovels.filter(
    (n) =>
      (!filters.genre || n.genre === filters.genre) &&
      (!filters.language || n.language === filters.language) &&
      (!filters.status || n.status === filters.status) &&
      (!filters.country || n.country === filters.country) &&
      (!filters.tags?.length ||
        filters.tags.every((slug) => n.tags.some((t) => t.slug === slug))) &&
      (!q ||
        n.title.toLowerCase().includes(q) ||
        n.author.displayName.toLowerCase().includes(q)) &&
      (!filters.minChapters || n.totalChapters >= filters.minChapters) &&
      (!filters.updatedWithinDays ||
        +new Date(n.latestChapterPublishedAt ?? n.updatedAt) >=
          Date.now() - filters.updatedWithinDays * 86400000),
  );
  switch (filters.sort) {
    case "updated":
    case "latest":
      return [...filtered].sort(
        (a, b) =>
          +new Date(b.latestChapterPublishedAt ?? b.updatedAt) -
          +new Date(a.latestChapterPublishedAt ?? a.updatedAt),
      );
    case "chapters":
      return [...filtered].sort(
        (a, b) => b.totalChapters - a.totalChapters || b.readsCount - a.readsCount,
      );
    case "rating":
      return [...filtered].sort(
        (a, b) =>
          (likeRatingOf(b) ?? b.ratingAvg) - (likeRatingOf(a) ?? a.ratingAvg) ||
          b.readsCount - a.readsCount,
      );
    default:
      return [...filtered].sort((a, b) => b.readsCount - a.readsCount);
  }
}

export function mockHomeFeed(filters: MockNovelFilters = {}): HomeFeed {
  const filtered = mockFilterNovels(filters);
  const byReads = [...filtered].sort((a, b) => b.readsCount - a.readsCount);
  const byUpdated = [...filtered].sort(
    (a, b) =>
      +new Date(b.latestChapterPublishedAt ?? b.updatedAt) -
      +new Date(a.latestChapterPublishedAt ?? a.updatedAt),
  );
  const showContinue =
    !filters.genre && !filters.language && !filters.status &&
    !filters.country && !filters.tags?.length
      ? {
          novelSlug: senja.slug,
          novelTitle: senja.title,
          chapterNumber: 2,
          chapterTitle: "Kapal yang Hilang",
          percent: 62,
          lastReadHoursAgo: 2,
        }
      : null;
  return {
    featured: byReads[0] ?? null,
    popular: byReads.slice(0, 5),
    recentlyUpdated: byUpdated.slice(0, 4),
    continueReading: showContinue,
    source: "mock",
  };
}

export function mockNovelBySlug(slug: string): Novel | null {
  // Public URLs carry the novel ID; accept it here too so mock
  // fallback detail pages resolve from /novel/<uuid>.
  return mockNovels.find((n) => n.slug === slug || n.id === slug) ?? null;
}

// Seeded chapter titles/bodies (from aksara-seed/000002_seed.up.sql).
// Mock lock assumption for offline UI only: chapters 1-2 free, chapter 3
// locked at 10 coins. The live API's is_locked/unlock_cost_coins always win.
const SEED_CHAPTERS: Record<string, { title: string; body: string }[]> = {
  "senja-di-pelabuhan-sunda": [
    { title: "Peti Kuningan", body: "Sore itu Laras menemukan peti kuningan di gudang arsip pelabuhan. Di dalamnya ada setumpuk surat yang tak pernah sampai, dan satu nama yang ia kenal baik: ayahnya sendiri." },
    { title: "Kapal yang Hilang", body: "Catatan pelabuhan tahun 1954 menyebut kapal dagang itu berangkat, tapi tak pernah tercatat tiba. Laras mulai mencocokkan tanggal surat dengan daftar muatan yang hilang." },
    { title: "Juru Arsip", body: "Kakeknya dulu juru arsip di pelabuhan yang sama. \"Ada surat yang memang sengaja tidak dikirim,\" katanya pelan, \"karena isinya bisa mengubah nasib satu keluarga.\"" },
  ],
  "surat-untuk-nirmala": [
    { title: "Amplop Tanpa Perangko", body: "Nirmala menemukan amplop tanpa perangko di laci meja ibunya. Tulisan tangannya sendiri, sepuluh tahun lalu, ditujukan pada seseorang yang namanya sudah ia lupakan." },
    { title: "Janji di Stasiun", body: "Dulu mereka berjanji bertemu di stasiun yang sama setiap tahun. Tahun ini Nirmala datang sendiri, membawa surat itu, dan keberanian yang baru ia temukan." },
    { title: "Yang Tak Pernah Terkirim", body: "Isi surat itu akhirnya ia baca sampai habis. Ternyata yang ia takutkan selama ini bukanlah jawaban, melainkan kenyataan bahwa jawabannya sudah berubah." },
  ],
  "arsitek-hujan": [
    { title: "Rumah Tanpa Penghuni", body: "Bimo menerima pesanan aneh: merancang rumah untuk klien yang tak pernah mau ditemui. Denahnya datang lewat surat, lengkap dengan catatan: \"Jendelanya harus menghadap hujan.\"" },
    { title: "Kota yang Selalu Basah", body: "Setiap sore kota itu diguyur hujan, dan setiap hujan membawa satu detail baru tentang siapa kliennya. Bimo mulai menggambar bukan dari denah, tapi dari tebakan." },
    { title: "Fondasi", body: "\"Rumah yang baik,\" tulis klien itu, \"bukan yang menahan hujan, tapi yang tahu kapan harus membiarkannya masuk.\" Bimo menatap gambarnya sendiri dan tersenyum." },
  ],
  "menara-kertas": [
    { title: "Penjaga yang Hilang", body: "Menara kertas itu punya dua puluh satu lantai, dan setiap lantainya menyimpan satu kebohongan. Pagi ini penjaga arsipnya menghilang, meninggalkan kunci di atas meja." },
    { title: "Lantai Pertama", body: "Di lantai pertama, Hendra menemukan arsip yang tanggalnya diubah dengan tinta berbeda. Seseorang sudah lebih dulu membaca berkas ini — dan berusaha menutup jejaknya." },
    { title: "Tangga yang Berputar", body: "Tangga menara itu berputar ke arah yang salah, kata peta lama. Hendra menaikinya pelan-pelan, menghitung lantai, dan sadar jumlahnya tidak pernah sama dua kali." },
  ],
  "gema-lembah-anai": [
    { title: "Dendang yang Terputus", body: "Tariq pulang ke lembah setelah dua belas tahun merantau. Dendang yang dulu dinyanyikan ibunya di beranda masih terdengar — padahal rumah itu sudah kosong sejak lama." },
    { title: "Jalan Pulang", body: "Jalan setapak ke lembah berubah, tapi baunya sama: tanah basah dan asap kayu. Di tikungan ketiga, seseorang memanggil namanya dengan suara yang ia kenal." },
    { title: "Gema", body: "\"Lembah ini tidak pernah lupa,\" kata tetua itu. \"Ia hanya menunggu orang yang mau mendengarkan sampai selesai.\" Tariq duduk, dan untuk pertama kalinya, ia mendengarkan." },
  ],
  "peron-terakhir-pukul-enam": [
    { title: "Stasiun Tua", body: "Raka tiba di stasiun tua Bandung satu jam lebih awal. Di peron yang sama, sepuluh tahun lalu, ia pernah mengucapkan selamat tinggal yang tak pernah ia maksud." },
    { title: "Tiket Keberangkatan", body: "Di tangannya ada dua tiket: satu untuk pergi, satu untuk tinggal. Kereta terakhir berangkat pukul enam, dan jam di dinding stasiun baru saja menunjukkan pukul lima lewat lima puluh." },
    { title: "Pertemuan Tak Terduga", body: "Lalu ia melihatnya — orang yang sama dari sepuluh tahun lalu, berdiri di ujung peron dengan koper yang sama. \"Kamu masih di sini?\" tanya Raka. \"Aku menunggu,\" jawabnya." },
  ],
  "tinta-di-tengah-malam": [
    { title: "Jurnal Kulit Tua", body: "Dimas menemukan jurnal kulit tua di loteng rumah kakeknya. Halaman pertamanya tertulis: \"Jangan menulis setelah tengah malam.\" Ia menulis juga — dan menyesal keesokan paginya." },
    { title: "Kalimat Pertama", body: "Kalimat yang ia tulis semalam — tentang kucing tetangga yang hilang — menjadi kenyataan pagi ini. Dimas menatap jurnal itu lama, lalu menulis kalimat kedua dengan tangan gemetar." },
    { title: "Kota Kecil", body: "Di kota kecil itu, kabar menyebar cepat. Seseorang mulai bertanya siapa yang menulis jurnal itu, dan Dimas sadar: setiap kalimat punya harga, dan harganya naik setiap malam." },
  ],
};

export function mockChapters(slug: string): ChapterSummary[] {
  const novel = mockNovelBySlug(slug);
  const seed = novel ? SEED_CHAPTERS[novel.slug] : undefined;
  if (!novel || !seed) return [];
  return seed.map((ch, i) => {
    const number = i + 1;
    const locked = number >= 3;
    return {
      id: `mock-${slug}-${number}`,
      novelId: novel.id,
      number,
      title: ch.title,
      isLocked: locked,
      unlockCostCoins: locked ? 10 : 0,
      isPublished: true,
      publishedAt: number === 3 ? novel.latestChapterPublishedAt : novel.createdAt,
      wordCount: ch.body.split(/\s+/).length,
    };
  });
}

export function mockChapterBody(slug: string, number: number): string | null {
  return SEED_CHAPTERS[slug]?.[number - 1]?.body ?? null;
}
