"use client";

// Novel member AKSPEN RUSA: katalog /novel, detail, baca bab,
// komentar, suka, bookmark, rating, dan tombol publish dari
// Studio Sastra. Gratis sesama member, tanpa koin. Tema navy/
// putih pill blur ala iPhone, pola katalog sama dengan
// Jelajahi Novel Novelovia (judul dinamis + bar Filter datar
// + panel filter akordeon + grid cover 2:3).
// Anti-copas halaman baca: AntiCopas global (semua rute kecuali
// admin/studio) + select-none + paragraf obfuscate, sama reader
// materi.

import Link from "@/components/LocaleLink";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useConfirm } from "@/components/ConfirmDialog";
import { ModalShell } from "@/components/ModalShell";
import { NovelCover } from "@/components/NovelCover";
import { ThemeToggle } from "@/components/ThemeToggle";
import { createPortal } from "react-dom";
import { ApiError } from "@/lib/api";
import {
  hasAnyAdminPermission,
  resolveAdminPermissions,
} from "@/lib/akspenAdminPermissions";
import { useAuth } from "@/lib/auth";
import { formatCompactCount } from "@/lib/compactCount";
import { FormattedParagraph, formatChapterTitle } from "@/lib/formatChapter";
import { profileHref } from "@/lib/profileHref";
import {
  deleteAkspenNovelComment,
  deleteAkspenNovelRating,
  fetchAkspenAuthorProfile,
  fetchAkspenNovelChapter,
  fetchAkspenNovelComments,
  fetchAkspenNovelDetail,
  fetchAkspenNovelsPage,
  fetchMyAkspenNovels,
  novelGenreLabel,
  novelLanguageLabel,
  novelStatusText,
  postAkspenNovelComment,
  rateAkspenNovel,
  setAkspenNovelBookmark,
  setAkspenNovelLike,
  setAkspenNovelPublished,
  type AkspenNovel,
  type AkspenNovelAdminReview,
  type AkspenNovelChapter,
  type AkspenNovelChapterMeta,
  type AkspenNovelComment,
  type AkspenNovelServerSort,
  type AkspenPublicationStatus,
} from "@/lib/akspenNovel";

/* ---------- ikon garis flat, bahasa yang sama AppShell ---------- */

function Icon({
  d,
  className = "h-5 w-5",
  filled = false,
}: {
  d: string;
  className?: string;
  filled?: boolean;
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`${className} shrink-0`}
    >
      <path d={d} />
    </svg>
  );
}

const ICON = {
  book: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20V4a1 1 0 0 0-1-1H6.5A2.5 2.5 0 0 0 4 5.5v14ZM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5",
  heart:
    "M12 20.7C6.4 17 3 13.6 3 9.9 3 7.2 5 5 7.6 5c1.7 0 3.4.9 4.4 2.4C13 5.9 14.7 5 16.4 5 19 5 21 7.2 21 9.9c0 3.7-3.4 7.1-9 10.8Z",
  bookmark: "M6 3h12v18l-6-4.5L6 21z",
  star: "m12 3 2.7 5.6 6.1.8-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.2 9.4l6.1-.8z",
  eye: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Zm9.5 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  comment: "M21 12a8 8 0 0 1-8 8H4l2.3-2.9A8 8 0 1 1 21 12Z",
  filter: "M4 5h16l-6.2 7.2V19l-3.6-2v-4.8L4 5Z",
  share: "M12 15V4m0 0L8.5 7.5M12 4l3.5 3.5M5 13v7h14v-7",
  globe: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-9-9h18M12 3c2.5 2.6 3.8 5.7 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.7-3.8-9S9.5 5.6 12 3Z",
  lock: "M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5zM12 15.5v2",
  chevronLeft: "m14.5 5.5-6.5 6.5 6.5 6.5",
  chevronRight: "m9.5 5.5 6.5 6.5-6.5 6.5",
  x: "M6 6l12 12M18 6L6 18",
  list: "M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01",
  reply: "M9 14 4 9l5-5M4 9h10a6 6 0 0 1 6 6v5",
};

function ratingText(novel: AkspenNovel): string {
  if (novel.ratingCount <= 0 || novel.ratingAvg <= 0) return "Belum dinilai";
  const avg = novel.ratingAvg.toLocaleString("id-ID", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  return `${avg} (${formatCompactCount(novel.ratingCount)})`;
}

function dateText(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return "";
  const mins = Math.max(0, Math.floor((Date.now() - then) / 60000));
  if (mins < 1) return "baru saja";
  if (mins < 60) return `${mins} menit lalu`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} jam lalu`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} hari lalu`;
  return dateText(iso);
}

function isLoginError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 401;
}

/** Backend menolak like/rating karya sendiri: 403 own_novel.
 *  UI mencegahnya duluan (tombol mati buat penulisnya); kalau
 *  tetap kejadian (data basi), ditangani halus — teks lembut,
 *  tanpa error merah dan tanpa throw ke console. */
function isOwnNovelError(err: unknown): boolean {
  return (
    err instanceof ApiError && err.status === 403 && err.code === "own_novel"
  );
}

const OWN_NOVEL_NOTICE =
  "Ini karyamu sendiri, jadi tidak perlu disukai atau dirating sendiri.";

/** Pesan error backend siap tampil (kontrak: message Indonesia). */
function errorText(err: unknown, fallback: string): string {
  return err instanceof ApiError && err.message && err.message !== err.code
    ? err.message
    : fallback;
}

/** Staff content_moderation (hapus komentar orang lain):
 *  Super User/Admin Utama semua boleh, Admin biasa hanya izin
 *  eksplisitnya; data izin belum terbaca = tampilkan, backend
 *  penjaga asli (403). */
function canModerateNovelContent(
  user: ReturnType<typeof useAuth>["user"],
): boolean {
  if (!user) return false;
  if (user.role === "super_admin") return true;
  if (user.role !== "admin") return false;
  return hasAnyAdminPermission(
    resolveAdminPermissions({
      role: user.role,
      permissions: user.permissions,
      permissionsCustom: user.permissionsCustom,
    }),
    ["content_moderation"],
  );
}

function LoginGate({ next, text }: { next: string; text: string }) {
  return (
    <div className="aks-empty mx-auto my-10 max-w-lg">
      <p className="aks-empty-title">Masuk dulu ya</p>
      <p className="aks-empty-sub">{text}</p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <Link href={`/login?next=${encodeURIComponent(next)}`} className="aks-btn-primary">
          Masuk
        </Link>
        <Link href={`/register?next=${encodeURIComponent(next)}`} className="aks-btn-secondary">
          Daftar
        </Link>
      </div>
    </div>
  );
}

function LoadError({ onRetry, text }: { onRetry: () => void; text: string }) {
  return (
    <div className="aks-empty mx-auto my-10 max-w-lg">
      <p role="alert" className="aks-empty-title">{text}</p>
      <button type="button" onClick={onRetry} className="aks-btn-secondary mt-4">
        Coba Lagi
      </button>
    </div>
  );
}

/* ---------- kartu novel (katalog, profil penulis) ---------- */

/** Warna pill peringkat: emas / perak / perunggu, lalu gelap. */
function rankBadgeClass(rank: number): string {
  if (rank === 1) return "bg-[#f5b301] text-[#3a2a00]";
  if (rank === 2) return "bg-[#d7dde3] text-[#2b343b]";
  if (rank === 3) return "bg-[#c47b4a] text-white";
  return "bg-black/60 text-white backdrop-blur-sm";
}

export function AkspenNovelCard({
  novel,
  rank,
}: {
  novel: AkspenNovel;
  /** Pill peringkat kiri bawah, hanya katalog Terpopuler/Rating. */
  rank?: number;
}) {
  // Card persis Novelovia: framed card, cover 2:3 (18+ kiri atas,
  // rating pill kanan atas selalu tampil, peringkat kiri bawah
  // bila ada, status pill kanan bawah), judul maks 2 baris zona
  // tetap, penulis · genre, suka kiri / dibaca kanan. Jumlah
  // bab tidak ditampilkan di card.
  const rating =
    novel.ratingCount > 0 && novel.ratingAvg > 0
      ? novel.ratingAvg.toLocaleString("id-ID", {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        })
      : "0,0";
  const statusLabel = novelStatusText(novel.status);
  return (
    <article className="aks-novel-card group flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border border-ink/10 bg-white shadow-card dark:border-white/10 dark:bg-graphite-surface">
      <Link
        href={`/novel/${encodeURIComponent(novel.slug)}`}
        aria-label={`${novel.title}${novel.isAdult ? " (18+)" : ""}${rank !== undefined ? `, #${rank}` : ""}, ${statusLabel}, rating ${rating}, ${formatCompactCount(novel.readsCount)} dibaca, ${formatCompactCount(novel.likesCount)} suka — lihat detail`}
        className="flex w-full flex-1 flex-col text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ice"
      >
        <span className="relative block overflow-hidden">
          <NovelCover
            title={novel.title}
            author={novel.author.displayName}
            genre={novelGenreLabel(novel.genre)}
            coverUrl={novel.coverUrl}
            coverTone=""
            bare
            card
            reserveTopLeft={novel.isAdult}
            reserveTopRight
            className="aks-novel-cover aspect-[2/3] w-full"
          />
          <span aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
            {novel.isAdult && (
              <span className="absolute left-2 top-2 rounded-full bg-danger px-2 py-1 text-[11px] font-bold leading-none text-white">
                18+
              </span>
            )}
            <span className="absolute right-2 top-2 flex items-center gap-1 rounded-full bg-ice-calm px-2 py-1 text-[11px] font-bold leading-none tabular-nums text-white">
              <Icon d={ICON.star} className="h-3 w-3 shrink-0 text-warning-bright" filled />
              {rating}
            </span>
          </span>
          {rank !== undefined && (
            <span
              aria-hidden="true"
              className={`absolute bottom-2 left-2 rounded-full px-2 py-1 text-[11px] font-extrabold leading-none tabular-nums ${rankBadgeClass(rank)}`}
            >
              {`#${rank}`}
            </span>
          )}
          <span
            aria-hidden="true"
            className={`absolute bottom-2 right-2 rounded-full px-2 py-1 text-[11px] font-bold leading-none text-white ${
              novel.status === "ongoing"
                ? "bg-ice-calm"
                : "bg-black/60 backdrop-blur-sm"
            }`}
          >
            {statusLabel}
          </span>
        </span>
        <span className="flex flex-1 flex-col px-3 pb-3 pt-2.5">
          <span className="line-clamp-2 min-h-[2.625rem] break-words text-[15px] font-semibold leading-snug text-ink dark:text-white">
            {novel.title}
          </span>
          <span className="mt-0.5 block truncate text-[12px] leading-snug text-ink/55 dark:text-white/55">
            {novel.author.displayName}
            {novel.genre ? ` · ${novelGenreLabel(novel.genre)}` : ""}
          </span>
          <span className="mt-auto flex items-center justify-between gap-2 pt-1.5 text-[13px] tabular-nums text-ink/60 dark:text-white/60">
            <span className="flex items-center gap-1.5">
              <Icon d={ICON.heart} className="h-4 w-4 shrink-0 text-danger" filled />
              {formatCompactCount(novel.likesCount)}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="text-ice-deep dark:text-ice">
                <Icon d={ICON.eye} className="h-4 w-4 shrink-0" />
              </span>
              {formatCompactCount(novel.readsCount)}
            </span>
          </span>
        </span>
      </Link>
    </article>
  );
}

/* ---------- katalog /novel ---------- */

// Katalog disamakan dengan Jelajahi Novel Novelovia
// (BrowseClient + FilterBar): judul dinamis + ikon kompas,
// tanpa subtitle/tab, satu bar Filter datar (tombol Filter +
// jumlah + Urutkan), pill filter aktif, panel filter akordeon
// radio dengan ringkasan draft, grid 2/3/4/5 kolom, pill
// peringkat saat Terpopuler/Rating. Yang tetap khas AKSPEN
// karena API/aturan member: gerbang login, tombol muat lagi
// (total katalog bisa >60), kolom cari di panel (pencarian
// global AKSPEN hanya Materi), dan sort kelima Paling Disukai
// (backend AKSPEN tidak punya sort Bab Terbanyak). Tab
// Bookmark dihapus dari katalog; tombol Bookmark di detail
// tetap. Klasifikasi kind Novelovia (Komik/Audiobook/Fanfic)
// tidak ikut karena AKSPEN tidak punya katalog itu.

interface CatalogFilters {
  q: string;
  genre: string;
  status: string;
  /** Kode bahasa novel (id/en/…); backend katalog belum
   *  mendukung param language, jadi difilter di klien. */
  language: string;
  /** Slug tag dari tautan tag di detail (?tag=). */
  tag: string;
}

const EMPTY_FILTERS: CatalogFilters = {
  q: "",
  genre: "",
  status: "",
  language: "",
  tag: "",
};

/** Urutan sort sama Jelajahi Novel Novelovia. */
type CatalogSort = "populer" | "diperbarui" | "terbaru" | "rating" | "suka";

const SORT_OPTIONS: { value: CatalogSort; label: string }[] = [
  { value: "populer", label: "Terpopuler" },
  { value: "diperbarui", label: "Terbaru Diperbarui" },
  { value: "terbaru", label: "Terbaru" },
  { value: "rating", label: "Rating Tertinggi" },
  { value: "suka", label: "Paling Disukai" },
];

/** Sort UI -> nilai sort katalog kontrak backend. */
const SERVER_SORT: Record<CatalogSort, AkspenNovelServerSort> = {
  populer: "popular",
  diperbarui: "latest",
  terbaru: "newest",
  rating: "rating",
  suka: "likes",
};

interface CatalogFilterOption {
  key: string;
  label: string;
  checked: boolean;
  onChange: () => void;
}

/** Satu facet sebagai daftar radio yang bisa dilipat (akordeon,
 *  satu terbuka sekali waktu), sama FilterBar Novelovia. */
function CatalogFilterSection({
  title,
  name,
  options,
  open,
  onToggle,
}: {
  title: string;
  name: string;
  options: CatalogFilterOption[];
  open: boolean;
  onToggle: () => void;
}) {
  const [query, setQuery] = useState("");
  const selected = options.filter((o) => o.checked && o.key !== "__all").length;
  const searchable = options.length > 8;
  const visible = query.trim()
    ? options.filter((o) =>
        o.label.toLowerCase().includes(query.trim().toLowerCase()),
      )
    : options;
  return (
    <fieldset className="mb-1 min-w-0 break-inside-avoid border-b border-ink/10 pb-1 dark:border-white/10 sm:mb-6 sm:border-b-0 sm:pb-0">
      <legend className="float-left w-full">
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className="flex min-h-[44px] w-full items-center gap-2 rounded-md px-1 text-left text-sm font-semibold text-ink transition-colors hover:text-ice-deep dark:text-white dark:hover:text-ice-bright"
        >
          <span className="min-w-0 flex-1 truncate">{title}</span>
          {selected > 0 && (
            <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded bg-ice-calm px-1 text-[11px] font-semibold tabular-nums text-white">
              {selected}
            </span>
          )}
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`h-[18px] w-[18px] shrink-0 text-ink/45 transition-transform dark:text-white/45 ${open ? "rotate-180" : ""}`}
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
      </legend>
      {open && (
        <div className="clear-both">
          {searchable && (
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari pilihan…"
              aria-label={`Cari pilihan…: ${title}`}
              className="aks-input mb-1.5 mt-0 text-sm"
            />
          )}
          <div className="flex flex-col">
            {visible.map((option) => (
              <label
                key={option.key}
                className={`flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-md px-2 text-sm transition-colors hover:bg-ink/[0.03] dark:hover:bg-white/[0.04] ${
                  option.checked
                    ? "font-semibold text-ice-deep dark:text-ice-bright"
                    : "font-medium text-ink/80 dark:text-white/80"
                }`}
              >
                <input
                  type="radio"
                  name={name}
                  checked={option.checked}
                  onChange={option.onChange}
                  className="h-[18px] w-[18px] shrink-0 cursor-pointer accent-ice-deep"
                />
                <span className="min-w-0">{option.label}</span>
              </label>
            ))}
            {visible.length === 0 && (
              <p className="aks-meta px-2 py-2">Tidak ada pilihan yang cocok</p>
            )}
          </div>
        </div>
      )}
    </fieldset>
  );
}

export function AkspenNovelCatalog() {
  const { user } = useAuth();
  const [novels, setNovels] = useState<AkspenNovel[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<"login" | "gagal" | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [filters, setFilters] = useState<CatalogFilters>(EMPTY_FILTERS);
  const [draft, setDraft] = useState<CatalogFilters>(EMPTY_FILTERS);
  const [panelOpen, setPanelOpen] = useState(false);
  const [openSection, setOpenSection] = useState<string | null>(null);
  const [sort, setSort] = useState<CatalogSort>("populer");
  // Genre/bahasa yang pernah terlihat: opsi filter tidak
  // menyusut saat katalog sedang terfilter itu sendiri.
  const [knownGenres, setKnownGenres] = useState<Map<string, string>>(
    new Map(),
  );
  const [knownLanguages, setKnownLanguages] = useState<
    Map<string, string>
  >(
    () =>
      new Map([
        ["id", novelLanguageLabel("id")],
        ["en", novelLanguageLabel("en")],
      ]),
  );

  // Param tautan luar dibaca sekali di awal: chip klasifikasi
  // detail (?genre=/?status=/?language=/?tag=) + ?q= pencarian.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const q = params.get("q")?.trim() ?? "";
    const genre = params.get("genre")?.trim() ?? "";
    const statusRaw = params.get("status")?.trim() ?? "";
    const status = ["ongoing", "completed", "hiatus"].includes(statusRaw)
      ? statusRaw
      : "";
    const language = params.get("language")?.trim().toLowerCase() ?? "";
    const tag = params.get("tag")?.trim() ?? "";
    if (genre) {
      setKnownGenres((known) =>
        known.has(genre)
          ? known
          : new Map(known).set(genre, novelGenreLabel(genre)),
      );
    }
    if (language) {
      setKnownLanguages((known) =>
        known.has(language)
          ? known
          : new Map(known).set(language, novelLanguageLabel(language)),
      );
    }
    if (q || genre || status || language || tag) {
      setFilters({ q, genre, status, language, tag });
    }
  }, []);

  // Katalog: q/genre/status/tag/sort dikirim ke server
  // (kontrak), halaman 60. Bahasa belum didukung backend,
  // jadi saat filter bahasa aktif semua halaman (cap 10×60)
  // diambil lalu difilter di klien; total = hasil saringan,
  // tombol muat lagi mati karena semua sudah tampil.
  useEffect(() => {
    let cancelled = false;
    setNovels(null);
    setError(null);
    const params = {
      q: filters.q,
      genre: filters.genre,
      status: filters.status as AkspenNovel["status"] | "",
      tag: filters.tag,
      sort: SERVER_SORT[sort],
    };
    const remember = (rows: AkspenNovel[]) => {
      setKnownGenres((known) => {
        const next = new Map(known);
        for (const novel of rows) {
          if (novel.genre) {
            next.set(novel.genre, novelGenreLabel(novel.genre));
          }
        }
        return next;
      });
      setKnownLanguages((known) => {
        const next = new Map(known);
        for (const novel of rows) {
          const code = novel.language.trim().toLowerCase();
          if (code) next.set(code, novelLanguageLabel(code));
        }
        return next;
      });
    };
    const load = async () => {
      if (!filters.language) {
        const page = await fetchAkspenNovelsPage({ ...params, offset: 0 });
        if (cancelled) return;
        remember(page.novels);
        setNovels(page.novels);
        setTotal(page.total);
        return;
      }
      const rows: AkspenNovel[] = [];
      const seen = new Set<string>();
      let offset = 0;
      for (let i = 0; i < 10; i += 1) {
        const page = await fetchAkspenNovelsPage({ ...params, offset });
        if (cancelled) return;
        remember(page.novels);
        for (const novel of page.novels) {
          if (!seen.has(novel.id)) {
            seen.add(novel.id);
            rows.push(novel);
          }
        }
        offset += page.novels.length;
        if (page.novels.length === 0 || offset >= page.total) break;
      }
      const matched = rows.filter(
        (novel) =>
          novel.language.trim().toLowerCase() === filters.language,
      );
      setNovels(matched);
      setTotal(matched.length);
    };
    load().catch((err) => {
      if (cancelled) return;
      setNovels([]);
      setTotal(0);
      setError(isLoginError(err) ? "login" : "gagal");
    });
    return () => {
      cancelled = true;
    };
  }, [filters, sort, reloadKey, user?.id]);

  const loadMore = async () => {
    // Filter bahasa: semua halaman sudah diambil + disaring.
    if (!novels || loadingMore || novels.length >= total || filters.language)
      return;
    setLoadingMore(true);
    try {
      const page = await fetchAkspenNovelsPage({
        q: filters.q,
        genre: filters.genre,
        status: filters.status as AkspenNovel["status"] | "",
        tag: filters.tag,
        sort: SERVER_SORT[sort],
        offset: novels.length,
      });
      setNovels((rows) => {
        const seen = new Set((rows ?? []).map((n) => n.id));
        return [
          ...(rows ?? []),
          ...page.novels.filter((n) => !seen.has(n.id)),
        ];
      });
      setTotal(page.total);
    } catch {
      setError("gagal");
    } finally {
      setLoadingMore(false);
    }
  };

  const genres = useMemo(
    () =>
      [...knownGenres.entries()].sort((a, b) =>
        a[1].localeCompare(b[1], "id"),
      ),
    [knownGenres],
  );

  const languages = useMemo(
    () =>
      [...knownLanguages.entries()].sort((a, b) =>
        a[1].localeCompare(b[1], "id"),
      ),
    [knownLanguages],
  );

  const tagLabel = filters.tag
    ? ((novels ?? [])
        .flatMap((novel) => novel.tagItems)
        .find((tag) => tag.slug === filters.tag)?.label ?? filters.tag)
    : "";

  const activePills: { key: keyof CatalogFilters; label: string }[] = [
    ...(filters.q ? [{ key: "q" as const, label: `“${filters.q}”` }] : []),
    ...(filters.genre
      ? [{ key: "genre" as const, label: novelGenreLabel(filters.genre) }]
      : []),
    ...(filters.status
      ? [
          {
            key: "status" as const,
            label: novelStatusText(
              filters.status as AkspenNovel["status"],
            ),
          },
        ]
      : []),
    ...(filters.language
      ? [
          {
            key: "language" as const,
            label: novelLanguageLabel(filters.language),
          },
        ]
      : []),
    ...(filters.tag ? [{ key: "tag" as const, label: tagLabel }] : []),
  ];

  // Judul menyebut tampilan sebenarnya, sama Jelajahi Novel:
  // pencarian kata kunci bukan "hasil filter".
  const filtering = activePills.length > 0 || sort !== "populer";
  const pageTitle = filters.q
    ? "Hasil Pencarian"
    : filtering
      ? "Hasil Filter"
      : "Jelajahi Novel";

  // Ringkasan pilihan draft di atas footer Terapkan/Reset.
  const draftSummary: string[] = [];
  if (draft.q.trim()) draftSummary.push(`“${draft.q.trim()}”`);
  if (draft.genre) draftSummary.push(novelGenreLabel(draft.genre));
  if (draft.status) {
    draftSummary.push(
      novelStatusText(draft.status as AkspenNovel["status"]),
    );
  }
  if (draft.language) {
    draftSummary.push(novelLanguageLabel(draft.language));
  }
  if (draft.tag) draftSummary.push(tagLabel || draft.tag);

  const sectionProps = (name: string) => ({
    open: openSection === name,
    onToggle: () => setOpenSection((cur) => (cur === name ? null : name)),
  });

  const filterPanel = (
    <div>
      <div className="sticky -top-5 z-10 -mx-5 -mt-5 flex items-center justify-between gap-3 bg-white/70 px-5 pb-3 pt-5 backdrop-blur-xl dark:bg-graphite-surface/70 sm:-top-6 sm:-mx-6 sm:-mt-6 sm:px-6 sm:pt-6 [@media(max-height:600px)]:-top-4 [@media(max-height:600px)]:-mx-4 [@media(max-height:600px)]:-mt-4 [@media(max-height:600px)]:px-4 [@media(max-height:600px)]:pt-4">
        <h2 className="aks-h2">Filter Novel</h2>
        <button
          type="button"
          onClick={() => setPanelOpen(false)}
          aria-label="Tutup filter"
          className="aks-icon-btn"
        >
          <Icon d={ICON.x} />
        </button>
      </div>
      <label htmlFor="cari-novel" className="aks-label mt-4">
        Cari judul, penulis, atau tag
      </label>
      <input
        id="cari-novel"
        type="search"
        value={draft.q}
        onChange={(e) => setDraft((d) => ({ ...d, q: e.target.value }))}
        placeholder="Ketik kata kunci…"
        className="aks-input max-w-xl"
      />
      <div className="mt-3 gap-x-8 sm:mt-5 sm:columns-2 lg:columns-3">
        {genres.length > 0 && (
          <CatalogFilterSection
            title="Genre"
            name="filter-genre"
            {...sectionProps("filter-genre")}
            options={[
              {
                key: "__all",
                label: "Semua Genre",
                checked: !draft.genre,
                onChange: () => setDraft((d) => ({ ...d, genre: "" })),
              },
              ...genres.map(([value, label]) => ({
                key: value,
                label,
                checked: draft.genre === value,
                onChange: () => setDraft((d) => ({ ...d, genre: value })),
              })),
            ]}
          />
        )}
        <CatalogFilterSection
          title="Status"
          name="filter-status"
          {...sectionProps("filter-status")}
          options={[
            {
              key: "__all",
              label: "Semua Status",
              checked: !draft.status,
              onChange: () => setDraft((d) => ({ ...d, status: "" })),
            },
            ...(
              [
                ["ongoing", "Berlanjut"],
                ["completed", "Tamat"],
                ["hiatus", "Hiatus"],
              ] as const
            ).map(([value, label]) => ({
              key: value,
              label,
              checked: draft.status === value,
              onChange: () => setDraft((d) => ({ ...d, status: value })),
            })),
          ]}
        />
        <CatalogFilterSection
          title="Bahasa"
          name="filter-language"
          {...sectionProps("filter-language")}
          options={[
            {
              key: "__all",
              label: "Semua Bahasa",
              checked: !draft.language,
              onChange: () => setDraft((d) => ({ ...d, language: "" })),
            },
            ...languages.map(([value, label]) => ({
              key: value,
              label,
              checked: draft.language === value,
              onChange: () => setDraft((d) => ({ ...d, language: value })),
            })),
          ]}
        />
      </div>
      <div className="sticky -bottom-5 -mx-5 mt-2 border-t border-ink/10 bg-white/70 px-5 pb-5 pt-4 backdrop-blur-xl dark:border-white/10 dark:bg-graphite-surface/70 sm:-bottom-6 sm:-mx-6 sm:px-6 sm:pb-6 [@media(max-height:600px)]:-bottom-4 [@media(max-height:600px)]:-mx-4 [@media(max-height:600px)]:px-4 [@media(max-height:600px)]:pb-4">
        <p className="aks-meta" aria-live="polite">
          {draftSummary.length > 0
            ? `${draftSummary.length} filter aktif: ${draftSummary.join(", ")}`
            : "Belum ada filter aktif"}
        </p>
        <div className="mt-3 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() =>
              setDraft({ ...EMPTY_FILTERS, tag: draft.tag })
            }
            className="aks-btn-secondary"
          >
            Reset
          </button>
          <button
            type="button"
            onClick={() => {
              setFilters({ ...draft, q: draft.q.trim() });
              setPanelOpen(false);
            }}
            className="aks-btn-primary"
          >
            Terapkan
          </button>
        </div>
      </div>
    </div>
  );

  const gridClassName =
    "aks-stagger mt-6 grid grid-cols-2 gap-x-4 gap-y-6 min-[480px]:grid-cols-3 sm:grid-cols-4 sm:gap-x-6 lg:grid-cols-5";

  return (
    <div className="pb-4">
      <div className="mt-10">
        <h1 className="aks-page-title flex items-center gap-2.5">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-7 w-7 shrink-0 text-ice-calm dark:text-ice sm:h-8 sm:w-8"
          >
            <circle cx="12" cy="12" r="9" />
            <path d="m15.5 8.5-2 5-5 2 2-5z" />
          </svg>
          {pageTitle}
        </h1>
      </div>

      <div className="mt-6">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setDraft(filters);
              setOpenSection(null);
              setPanelOpen(true);
            }}
            aria-expanded={panelOpen}
            aria-haspopup="dialog"
            className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-lg px-4 text-sm font-semibold transition active:scale-[0.98] ${
              activePills.length > 0
                ? "bg-ice-calm text-white hover:bg-ice-calmHover dark:bg-ice-calmDark"
                : "border border-ink/15 bg-white text-ink hover:border-ink/35 dark:border-white/20 dark:bg-graphite-surface dark:text-white dark:hover:border-ice/60 dark:hover:text-ice-bright"
            }`}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-[18px] w-[18px]"
            >
              <path d="M4 6h16M7 12h10M10 18h4" />
            </svg>
            Filter
            {activePills.length > 0 && (
              <span className="flex h-5 min-w-5 items-center justify-center rounded bg-white/20 px-1 text-[11px] font-semibold tabular-nums text-white">
                {activePills.length}
              </span>
            )}
          </button>
          <p
            aria-live="polite"
            className="aks-meta hidden shrink-0 whitespace-nowrap tabular-nums min-[400px]:block"
          >
            {novels === null
              ? "Memuat…"
              : `${formatCompactCount(total)} novel`}
          </p>
          <label className="ml-auto flex min-w-0 items-center justify-end gap-2 text-sm font-medium text-ink/60 dark:text-white/60">
            <span className="hidden sm:inline">Urutkan</span>
            <span className="relative inline-flex min-w-0">
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as CatalogSort)}
                aria-label="Urutkan"
                className="min-h-[44px] w-full min-w-0 cursor-pointer appearance-none truncate rounded-lg border border-ink/15 bg-white py-2 pl-3.5 pr-9 text-sm font-semibold text-ink outline-none transition hover:border-ink/35 focus:border-ice-deep focus:ring-2 focus:ring-ice/25 dark:border-white/20 dark:bg-graphite-surface dark:text-white dark:hover:border-ice/60 [&>option]:bg-white [&>option]:text-ink dark:[&>option]:bg-graphite-surface dark:[&>option]:text-white"
              >
                {SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="pointer-events-none absolute right-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-ink/45 dark:text-white/45"
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </span>
          </label>
        </div>

        {activePills.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {activePills.map((pill) => (
              <button
                key={pill.key}
                type="button"
                onClick={() =>
                  setFilters((f) => ({ ...f, [pill.key]: "" }))
                }
                aria-label={`Bersihkan: ${pill.label}`}
                className="aks-fade-in aks-pill max-w-full !bg-ice-soft text-ice-deep hover:!bg-ice/25 dark:!bg-ice/15 dark:text-ice-bright dark:hover:!bg-ice/25"
              >
                <span className="min-w-0 truncate">{pill.label}</span>
                <span aria-hidden="true" className="shrink-0 text-base leading-none">
                  ×
                </span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => setFilters(EMPTY_FILTERS)}
              className="inline-flex min-h-[44px] items-center rounded-md px-2.5 text-[13px] font-semibold text-ink/60 underline-offset-4 transition hover:text-ice-deep hover:underline dark:text-white/60 dark:hover:text-ice-bright"
            >
              Bersihkan
            </button>
          </div>
        )}
      </div>

      {error === "login" ? (
        <LoginGate
          next="/novel"
          text="Novel member dibaca sesama member. Masuk dulu buat mulai membaca."
        />
      ) : error === "gagal" ? (
        <LoadError
          text="Katalog novel belum bisa dimuat."
          onRetry={() => setReloadKey((k) => k + 1)}
        />
      ) : novels === null ? (
        <div aria-busy="true" className={gridClassName}>
          <span className="sr-only" role="status">
            Memuat novel…
          </span>
          {Array.from({ length: 10 }, (_, i) => (
            <div
              key={i}
              aria-hidden="true"
              className="overflow-hidden rounded-2xl border border-ink/10 bg-white shadow-card dark:border-white/10 dark:bg-graphite-surface"
            >
              <div className="aspect-[2/3] w-full animate-pulse bg-ink/[0.06] dark:bg-white/[0.06]" />
              <div className="space-y-2 px-3 pb-3 pt-2.5">
                <div className="h-4 animate-pulse rounded bg-ink/[0.06] dark:bg-white/[0.06]" />
                <div className="h-3 w-2/3 animate-pulse rounded bg-ink/[0.06] dark:bg-white/[0.06]" />
              </div>
            </div>
          ))}
        </div>
      ) : novels.length === 0 ? (
        <div className="aks-empty mt-6">
          <p className="aks-empty-title">
            {filtering
              ? "Belum ada novel yang cocok dengan filter ini."
              : "Belum ada novel."}
          </p>
          {filtering ? (
            <>
              <p className="aks-empty-sub">
                Coba longgarkan filter atau ganti kata kuncinya.
              </p>
              <button
                type="button"
                onClick={() => {
                  setFilters(EMPTY_FILTERS);
                  setSort("populer");
                }}
                className="aks-btn-secondary mt-4"
              >
                Bersihkan filter
              </button>
            </>
          ) : (
            <>
              <p className="aks-empty-sub">
                Jadi yang pertama: tulis di Studio Sastra, lalu terbitkan
                buat sesama member.
              </p>
              <Link href="/studio/writer" className="aks-btn-primary mt-4">
                Buka Studio Sastra
              </Link>
            </>
          )}
        </div>
      ) : (
        <div
          key={`${JSON.stringify(filters)}|${sort}`}
          className={gridClassName}
        >
          {novels.map((novel, i) => (
            <AkspenNovelCard
              key={novel.id}
              novel={novel}
              rank={
                !filters.q && (sort === "populer" || sort === "rating")
                  ? i + 1
                  : undefined
              }
            />
          ))}
        </div>
      )}

      {novels !== null && novels.length < total && error === null && (
        <div className="mt-8 flex justify-center">
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => void loadMore()}
            className="aks-btn-secondary min-h-[48px] rounded-full px-6"
          >
            {loadingMore ? "Memuat…" : "Muat Novel Lainnya"}
          </button>
        </div>
      )}

      {panelOpen && (
        <ModalShell
          label="Filter Novel"
          onClose={() => setPanelOpen(false)}
          closeOnBack
          frosted
          panelClassName="max-w-4xl"
        >
          {filterPanel}
        </ModalShell>
      )}
    </div>
  );
}

/* ---------- aksi pembaca: suka, bookmark, rating ---------- */

function useNovelActions(
  novel: AkspenNovel,
  onChange: (patch: Partial<AkspenNovel>) => void,
) {
  const router = useRouter();
  const { user } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  // Notice lembut (karya sendiri): bukan error, tampil redup.
  const [noticeSoft, setNoticeSoft] = useState(false);
  const isMine =
    novel.mine || (user !== null && user.id === novel.author.id);

  const needLogin = () => {
    router.push(
      `/login?next=${encodeURIComponent(`/novel/${novel.slug}`)}`,
    );
  };

  const toggleLike = async () => {
    if (!user) return needLogin();
    if (busy) return;
    // Karya sendiri: cegah di UI, jangan sampai API menolak 403.
    if (isMine) {
      setNotice(OWN_NOVEL_NOTICE);
      setNoticeSoft(true);
      return;
    }
    const next = !novel.liked;
    setBusy("like");
    setNotice("");
    setNoticeSoft(false);
    onChange({
      liked: next,
      likesCount: Math.max(0, novel.likesCount + (next ? 1 : -1)),
    });
    try {
      const result = await setAkspenNovelLike(novel.slug, next);
      onChange({
        liked: result.active,
        ...(result.count !== null ? { likesCount: result.count } : {}),
      });
    } catch (err) {
      onChange({ liked: novel.liked, likesCount: novel.likesCount });
      if (isOwnNovelError(err)) {
        setNotice(OWN_NOVEL_NOTICE);
        setNoticeSoft(true);
      } else {
        setNotice(errorText(err, "Suka gagal disimpan. Coba lagi ya."));
      }
    } finally {
      setBusy(null);
    }
  };

  const toggleBookmark = async () => {
    if (!user) return needLogin();
    if (busy) return;
    const next = !novel.bookmarked;
    setBusy("bookmark");
    setNotice("");
    setNoticeSoft(false);
    onChange({
      bookmarked: next,
      bookmarksCount: Math.max(0, novel.bookmarksCount + (next ? 1 : -1)),
    });
    try {
      const result = await setAkspenNovelBookmark(novel.slug, next);
      onChange({
        bookmarked: result.active,
        ...(result.count !== null
          ? { bookmarksCount: result.count }
          : {}),
      });
    } catch (err) {
      onChange({
        bookmarked: novel.bookmarked,
        bookmarksCount: novel.bookmarksCount,
      });
      if (isOwnNovelError(err)) {
        setNotice(OWN_NOVEL_NOTICE);
        setNoticeSoft(true);
      } else {
        setNotice(
          errorText(err, "Bookmark gagal disimpan. Coba lagi ya."),
        );
      }
    } finally {
      setBusy(null);
    }
  };

  const rate = async (rating: number) => {
    if (!user) return needLogin();
    if (busy) return;
    if (isMine) {
      setNotice(OWN_NOVEL_NOTICE);
      setNoticeSoft(true);
      return;
    }
    setBusy("rating");
    setNotice("");
    setNoticeSoft(false);
    // Klik bintang yang sama lagi = hapus rating (DELETE).
    const removing = novel.myRating === rating;
    try {
      const result = removing
        ? await deleteAkspenNovelRating(novel.slug)
        : await rateAkspenNovel(novel.slug, rating);
      onChange({
        myRating: result.myRating,
        ratingAvg: result.ratingAvg ?? 0,
        ...(result.ratingCount !== null
          ? { ratingCount: result.ratingCount }
          : {}),
      });
    } catch (err) {
      if (isOwnNovelError(err)) {
        setNotice(OWN_NOVEL_NOTICE);
        setNoticeSoft(true);
      } else {
        setNotice(errorText(err, "Rating gagal disimpan. Coba lagi ya."));
      }
    } finally {
      setBusy(null);
    }
  };

  return { busy, notice, noticeSoft, isMine, toggleLike, toggleBookmark, rate };
}

/** Bar aksi akhir bab: Suka + Bookmark + Bagikan + rating.
 *  Detail novel tidak memakai bar ini (statistik header sudah
 *  memuat Suka; Baca/Bookmark/Bagikan di baris tombolnya). */
function NovelActionBar({
  novel,
  onChange,
  onDark = false,
}: {
  novel: AkspenNovel;
  onChange: (patch: Partial<AkspenNovel>) => void;
  onDark?: boolean;
}) {
  const { busy, notice, noticeSoft, isMine, toggleLike, toggleBookmark, rate } =
    useNovelActions(novel, onChange);
  const [hoverStar, setHoverStar] = useState(0);
  const [copied, setCopied] = useState(false);

  const share = async () => {
    const url = `${window.location.origin}/novel/${encodeURIComponent(novel.slug)}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: novel.title, url });
        return;
      }
      throw new Error("no-share");
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      try {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      } catch {
        /* clipboard ditolak browser: diam saja */
      }
    }
  };

  const pill =
    "inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold tabular-nums transition active:scale-[0.97] disabled:opacity-60";
  const pillOff = onDark
    ? "border-white/25 bg-white/10 text-white/85 backdrop-blur hover:border-ice hover:text-ice-bright"
    : "border-ink/12 bg-white/70 text-ink/75 backdrop-blur hover:border-ice-calm/50 hover:text-ice-deep dark:border-white/15 dark:bg-graphite/70 dark:text-white/75 dark:hover:text-ice-bright";
  const pillOn = onDark
    ? "border-ice bg-ice/25 text-ice-bright"
    : "border-ice-calm bg-ice-soft text-ice-deep dark:border-ice/60 dark:bg-ice/15 dark:text-ice-bright";

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-pressed={novel.liked}
          disabled={busy !== null || isMine}
          title={isMine ? "Karyamu sendiri" : undefined}
          onClick={() => void toggleLike()}
          className={`${pill} ${novel.liked ? pillOn : pillOff}`}
        >
          <Icon d={ICON.heart} className="h-[18px] w-[18px]" filled={novel.liked} />
          {`Suka · ${formatCompactCount(novel.likesCount)}`}
        </button>
        <button
          type="button"
          aria-pressed={novel.bookmarked}
          disabled={busy !== null}
          onClick={() => void toggleBookmark()}
          className={`${pill} ${novel.bookmarked ? pillOn : pillOff}`}
        >
          <Icon d={ICON.bookmark} className="h-[18px] w-[18px]" filled={novel.bookmarked} />
          {novel.bookmarked ? "Tersimpan" : "Bookmark"}
        </button>
        <button
          type="button"
          onClick={() => void share()}
          className={`${pill} ${pillOff}`}
        >
          <Icon d={ICON.share} className="h-[18px] w-[18px]" />
          {copied ? "Tautan Tersalin" : "Bagikan"}
        </button>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className={`text-sm font-semibold ${onDark ? "text-white/75" : "text-ink/70 dark:text-white/70"}`}>
          {isMine ? "Rating pembaca" : "Beri rating"}
        </span>
        <span
          role="radiogroup"
          aria-label="Rating novel"
          className="inline-flex items-center"
          onMouseLeave={() => setHoverStar(0)}
        >
          {[1, 2, 3, 4, 5].map((star) => {
            const active = (hoverStar || novel.myRating || 0) >= star;
            return (
              <button
                key={star}
                type="button"
                role="radio"
                aria-checked={novel.myRating === star}
                aria-label={`${star} bintang`}
                title={isMine ? "Karyamu sendiri" : undefined}
                disabled={busy !== null || isMine}
                onMouseEnter={() => setHoverStar(star)}
                onFocus={() => setHoverStar(star)}
                onBlur={() => setHoverStar(0)}
                onClick={() => void rate(star)}
                className={`flex h-11 w-9 items-center justify-center transition active:scale-95 disabled:opacity-60 ${
                  active
                    ? "text-ice-deep dark:text-ice-bright"
                    : onDark
                      ? "text-white/40 hover:text-ice-bright"
                      : "text-ink/30 hover:text-ice-deep dark:text-white/30 dark:hover:text-ice-bright"
                }`}
              >
                <Icon d={ICON.star} className="h-6 w-6" filled={active} />
              </button>
            );
          })}
        </span>
        <span className={`tabular-nums ${onDark ? "text-[13px] text-white/65" : "aks-meta"}`}>
          {ratingText(novel)}
          {novel.myRating
            ? ` · ratingmu ${novel.myRating} (klik lagi buat menghapus)`
            : ""}
        </span>
      </div>
      {notice &&
        (noticeSoft ? (
          <p role="status" className={`mt-2 text-sm font-medium ${onDark ? "text-white/65" : "text-ink/60 dark:text-white/60"}`}>
            {notice}
          </p>
        ) : (
          <p role="alert" className="mt-2 text-sm font-semibold text-danger dark:text-danger-bright">
            {notice}
          </p>
        ))}
    </div>
  );
}

/* ---------- komentar per bab (akhir halaman baca) ---------- */

// Kontrak backend: komentar hanya per bab
// (/chapters/{number}/comments), wajib login member buat
// membaca maupun menulis. Halaman detail tidak punya komentar.
export function AkspenNovelComments({
  slug,
  chapterNumber,
}: {
  slug: string;
  chapterNumber: number;
}) {
  const confirm = useConfirm();
  const { user, loading: authLoading } = useAuth();
  const [comments, setComments] = useState<AkspenNovelComment[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState("");
  const [busy, setBusy] = useState(false);
  // Menu titik tiga per komentar (isi: Hapus). Satu terbuka
  // sekali waktu; klik di luar menu / Escape menutupnya.
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  useEffect(() => {
    if (!openMenuId) return;
    function onPointerDown(e: PointerEvent) {
      const target = e.target as HTMLElement | null;
      if (!target?.closest("[data-comment-menu-root]")) {
        setOpenMenuId(null);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && e.isTrusted) setOpenMenuId(null);
    }
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenuId]);

  const load = useCallback(async () => {
    if (!user) {
      setComments([]);
      setTotal(0);
      setLoading(false);
      return;
    }
    try {
      const data = await fetchAkspenNovelComments(slug, chapterNumber);
      setComments(data.comments);
      setTotal(data.total);
      setError("");
    } catch (err) {
      setError(
        isLoginError(err)
          ? "Masuk dulu buat membaca komentar member."
          : errorText(err, "Komentar belum bisa dimuat. Coba lagi sebentar."),
      );
    } finally {
      setLoading(false);
    }
  }, [slug, chapterNumber, user]);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async (body: string, parentId: string | null) => {
    const text = body.trim();
    if (!text || busy) return;
    setBusy(true);
    setError("");
    try {
      await postAkspenNovelComment(slug, chapterNumber, text, parentId);
      if (parentId) {
        setReplyDraft("");
        setReplyTo(null);
      } else {
        setDraft("");
      }
      await load();
    } catch (err) {
      setError(errorText(err, "Komentar gagal dikirim. Coba lagi ya."));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    if (busy || !(await confirm("Hapus komentar ini?"))) return;
    setBusy(true);
    setError("");
    try {
      await deleteAkspenNovelComment(slug, chapterNumber, id);
      await load();
    } catch (err) {
      setError(errorText(err, "Komentar gagal dihapus. Coba lagi ya."));
    } finally {
      setBusy(false);
    }
  };

  const canModerate = canModerateNovelContent(user);

  const renderComment = (
    comment: AkspenNovelComment,
    isReply: boolean,
  ): ReactNode => (
    <article key={comment.id} className={isReply ? "ml-6 mt-4 sm:ml-12" : "mt-6"}>
      <div className="flex items-start gap-3">
        {comment.author.avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={comment.author.avatarUrl}
            alt=""
            draggable={false}
            loading="lazy"
            decoding="async"
            className="h-9 w-9 shrink-0 rounded-full object-cover"
          />
        ) : (
          <span
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-navy text-sm font-bold text-white"
          >
            {(comment.author.displayName || "?").slice(0, 1).toUpperCase()}
          </span>
        )}
        <div className="min-w-0 flex-1 rounded-2xl rounded-tl-md bg-ink/[0.05] px-4 py-3 dark:bg-white/[0.07]">
          <div className="flex items-start gap-2">
            <p className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 text-sm">
              <Link
                href={profileHref(comment.author.username, comment.author.id)}
                className="min-w-0 break-words font-bold text-ink hover:text-ice-deep dark:text-white dark:hover:text-ice-bright"
              >
                {comment.author.displayName}
              </Link>
              {(comment.author.role === "admin" ||
                comment.author.role === "super_admin") && (
                <span className="rounded-full bg-ice-calm px-2 py-0.5 text-[11px] font-bold text-white">
                  Admin
                </span>
              )}
              <span className="text-xs text-ink/50 dark:text-white/50">
                {timeAgo(comment.createdAt)}
              </span>
            </p>
            {(comment.mine || canModerate) && (
              <div data-comment-menu-root className="relative -mr-2 -mt-1 shrink-0">
                <button
                  type="button"
                  aria-label="Aksi komentar"
                  aria-haspopup="menu"
                  aria-expanded={openMenuId === comment.id}
                  onClick={() =>
                    setOpenMenuId(openMenuId === comment.id ? null : comment.id)
                  }
                  className="flex h-11 w-11 items-center justify-center rounded-full text-ink/55 transition hover:bg-ink/[0.05] hover:text-ink dark:text-white/55 dark:hover:bg-white/[0.07] dark:hover:text-white"
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className="h-5 w-5">
                    <circle cx="12" cy="5" r="1.8" />
                    <circle cx="12" cy="12" r="1.8" />
                    <circle cx="12" cy="19" r="1.8" />
                  </svg>
                </button>
                {openMenuId === comment.id && (
                  <div
                    role="menu"
                    aria-label="Aksi komentar"
                    className="aks-dropdown aks-menu-panel absolute right-0 top-[calc(100%+4px)] z-30 w-44 max-w-[calc(100vw-32px)] rounded-2xl border border-ink/10 bg-white/70 p-1.5 shadow-lift backdrop-blur-2xl dark:border-white/10 dark:bg-graphite-surface/70"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      disabled={busy}
                      className="flex min-h-[44px] w-full items-center rounded-xl px-3 text-left text-sm font-semibold text-red-600 transition hover:bg-red-500/[0.08] disabled:opacity-50 dark:text-red-400"
                      onClick={() => {
                        setOpenMenuId(null);
                        void remove(comment.id);
                      }}
                    >
                      Hapus
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
          <p className="mt-1 whitespace-pre-wrap break-words text-[15px] leading-relaxed">
            {comment.body}
          </p>
          {user && !isReply && (
            <div className="mt-1 flex">
              <button
                type="button"
                aria-label="Balas"
                title="Balas"
                aria-expanded={replyTo === comment.id}
                className="-ml-2 flex h-11 w-11 items-center justify-center rounded-full text-ice-deep transition hover:bg-ice-calm/[0.08] dark:text-ice-bright dark:hover:bg-ice/[0.12]"
                onClick={() => {
                  setReplyTo(replyTo === comment.id ? null : comment.id);
                  setReplyDraft("");
                }}
              >
                <Icon d={ICON.reply} className="h-5 w-5" />
              </button>
            </div>
          )}
        </div>
      </div>
      {replyTo === comment.id && user && (
        <div className="ml-0 mt-3 sm:ml-12">
          <textarea
            value={replyDraft}
            rows={2}
            maxLength={1000}
            autoFocus
            onChange={(e) => setReplyDraft(e.target.value)}
            placeholder={`Balas ${comment.author.displayName}…`}
            aria-label={`Balas ${comment.author.displayName}`}
            className="aks-input w-full resize-y"
          />
          <div className="mt-2 flex justify-end gap-2">
            <button
              type="button"
              className="aks-btn-ghost aks-btn-sm"
              onClick={() => setReplyTo(null)}
            >
              Batal
            </button>
            <button
              type="button"
              disabled={busy || !replyDraft.trim()}
              className="aks-btn-primary aks-btn-sm"
              onClick={() => void submit(replyDraft, comment.id)}
            >
              Kirim Balasan
            </button>
          </div>
        </div>
      )}
      {comment.replies.map((reply) => renderComment(reply, true))}
    </article>
  );

  return (
    <section
      aria-label="Komentar"
      className="mt-12 border-t border-ink/10 pt-8 dark:border-white/10"
    >
      <h2 className="aks-section-title">
        {`Komentar Bab ${chapterNumber}${total > 0 ? ` (${formatCompactCount(total)})` : ""}`}
      </h2>

      {authLoading ? null : user ? (
        <div className="mt-5">
          <label htmlFor={`komentar-novel-${slug}`} className="sr-only">
            Tulis komentar
          </label>
          <textarea
            id={`komentar-novel-${slug}`}
            value={draft}
            rows={3}
            maxLength={1000}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={`Tulis komentar soal Bab ${chapterNumber}…`}
            className="aks-input w-full resize-y"
          />
          <div className="mt-2 flex items-center justify-between gap-3">
            <span className="text-xs tabular-nums text-ink/50 dark:text-white/50">
              {draft.length}/1000
            </span>
            <button
              type="button"
              disabled={busy || !draft.trim()}
              className="aks-btn-primary aks-btn-sm"
              onClick={() => void submit(draft, null)}
            >
              Kirim Komentar
            </button>
          </div>
        </div>
      ) : (
        <p className="mt-4 text-sm text-ink/70 dark:text-white/70">
          <Link
            href={`/login?next=${encodeURIComponent(`/novel/${slug}`)}`}
            className="inline-flex min-h-[44px] items-center font-bold text-ice-deep dark:text-ice-bright"
          >
            Masuk
          </Link>
          {" atau "}
          <Link
            href={`/register?next=${encodeURIComponent(`/novel/${slug}`)}`}
            className="inline-flex min-h-[44px] items-center font-bold text-ice-deep dark:text-ice-bright"
          >
            Daftar
          </Link>
          {" dulu buat membaca dan ikut komentar."}
        </p>
      )}

      {error && (
        <div role="alert" className="mt-4 flex flex-wrap items-center gap-3">
          <p className="text-sm font-semibold text-red-600 dark:text-red-400">
            {error}
          </p>
          <button
            type="button"
            className="aks-btn-secondary aks-btn-sm"
            onClick={() => {
              setLoading(true);
              void load();
            }}
          >
            Coba Lagi
          </button>
        </div>
      )}

      {loading ? (
        <p role="status" className="mt-6 text-sm text-ink/60 dark:text-white/60">
          Memuat komentar…
        </p>
      ) : !user || (error && comments.length === 0) ? null : comments.length === 0 ? (
        <p className="mt-6 text-sm text-ink/60 dark:text-white/60">
          Belum ada komentar di bab ini. Jadi yang pertama
          menyemangati penulisnya.
        </p>
      ) : (
        comments.map((comment) => renderComment(comment, false))
      )}
    </section>
  );
}

/* ---------- detail /novel/[slug] ---------- */

function DetailSkeleton() {
  return (
    <div role="status" aria-label="Memuat novel" aria-busy="true" className="pb-4 pt-6">
      <span className="sr-only">Memuat novel…</span>
      <div aria-hidden="true" className="rounded-2xl bg-graphite px-4 py-5 sm:px-6 sm:py-6 lg:px-8 lg:py-9">
        <div className="flex items-end gap-4 sm:gap-6 lg:items-start lg:gap-10">
          <div className="aks-skeleton aspect-[3/4] w-[118px] shrink-0 min-[360px]:w-[126px] min-[400px]:w-[132px] sm:w-[160px] lg:w-[240px]" />
          <div className="min-w-0 flex-1">
            <div className="aks-skeleton h-4 w-32" />
            <div className="aks-skeleton mt-3 h-9 w-4/5" />
            <div className="aks-skeleton mt-3 h-4 w-48" />
            <div className="aks-skeleton mt-4 h-7 w-24 rounded-full" />
          </div>
        </div>
        <div className="mt-4 border-t border-white/15 pt-4">
          <div className="aks-skeleton h-12 w-full" />
        </div>
      </div>
    </div>
  );
}

// Chip klasifikasi rata halaman (layout Novelovia): flex-auto
// biar tiap baris penuh sampai tepi kanan, teks tengah wrap.
const CLASSIFICATION_CHIP =
  "inline-flex min-h-[44px] max-w-full flex-auto items-center justify-center break-words rounded-full px-4 py-2 text-center text-sm font-semibold leading-snug transition";

/** Skor rubrik tampil ringkas: 82, 17,5 (koma Indonesia). */
function reviewScoreText(value: number): string {
  return value.toLocaleString("id-ID", { maximumFractionDigits: 1 });
}

/** Penilaian Admin terbit di detail: skor total, rubrik per
 *  aspek, kekuatan/masalah/saran, nama penilai. Draf tidak
 *  pernah sampai sini (penjaga di pemanggil + backend). */
function AdminReviewSection({
  review,
}: {
  review: AkspenNovelAdminReview;
}) {
  const notes = [
    { label: "Kekuatan", text: review.strengths },
    { label: "Masalah", text: review.problems },
    { label: "Saran", text: review.suggestions },
  ].filter((note) => note.text.trim() !== "");
  return (
    <section aria-label="Penilaian Admin" className="mt-12 min-w-0 lg:mt-10">
      <h2 className="aks-section-title">Penilaian Admin</h2>
      <div className="mt-4 rounded-2xl border border-ink/10 bg-white/70 p-5 backdrop-blur dark:border-white/10 dark:bg-graphite/70">
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
          <p className="tabular-nums">
            <span className="text-[34px] font-extrabold leading-none text-ice-deep dark:text-ice-bright">
              {reviewScoreText(review.total)}
            </span>
            <span className="text-[15px] font-semibold text-ink/55 dark:text-white/55">
              {`/${reviewScoreText(review.maxTotal)}`}
            </span>
          </p>
          {(review.reviewerName || review.updatedAt) && (
            <p className="aks-meta pb-0.5">
              {[
                review.reviewerName
                  ? `Dinilai ${review.reviewerName}`
                  : "",
                dateText(review.updatedAt),
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
        </div>
        {review.rubric.length > 0 && (
          <ul className="mt-5 space-y-3.5">
            {review.rubric.map((item) => (
              <li key={item.aspect}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="min-w-0 break-words font-semibold text-ink dark:text-white">
                    {item.aspect}
                  </span>
                  <span className="shrink-0 font-bold tabular-nums text-ink/70 dark:text-white/70">
                    {`${reviewScoreText(item.score)}/${reviewScoreText(item.max)}`}
                  </span>
                </div>
                <div
                  aria-hidden="true"
                  className="mt-1.5 h-2 overflow-hidden rounded-full bg-ink/[0.08] dark:bg-white/[0.1]"
                >
                  <div
                    className="h-full rounded-full bg-ice-calm dark:bg-ice"
                    style={{
                      width: `${item.max > 0 ? Math.min(100, Math.max(0, (item.score / item.max) * 100)) : 0}%`,
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
        {notes.map((note) => (
          <div key={note.label} className="mt-5">
            <h3 className="text-sm font-bold text-ink dark:text-white">
              {note.label}
            </h3>
            <p className="mt-1 whitespace-pre-wrap break-words text-[15px] leading-relaxed text-ink/85 dark:text-white/85">
              {note.text}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}

export function AkspenNovelDetailClient({ slug }: { slug: string }) {
  const router = useRouter();
  const { user } = useAuth();
  const [novel, setNovel] = useState<AkspenNovel | null>(null);
  const [chapters, setChapters] = useState<AkspenNovelChapterMeta[]>([]);
  const [state, setState] = useState<
    "loading" | "ready" | "login" | "notfound" | "error"
  >("loading");
  const [reloadKey, setReloadKey] = useState(0);
  const [chapterQuery, setChapterQuery] = useState("");
  const [descOpen, setDescOpen] = useState(false);
  // Daftar bab ala Novelovia: 10/halaman HP, 20 desktop,
  // pagination tengah di bawah.
  const [chapterPage, setChapterPage] = useState(1);
  const [isDesktop, setIsDesktop] = useState(false);
  const [backdropFailed, setBackdropFailed] = useState<string | null>(null);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const apply = () => setIsDesktop(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);
  useEffect(() => {
    setChapterPage(1);
  }, [slug, chapterQuery]);

  useEffect(() => {
    let cancelled = false;
    setState("loading");
    fetchAkspenNovelDetail(slug)
      .then((detail) => {
        if (cancelled) return;
        setNovel(detail.novel);
        setChapters(detail.chapters);
        setState("ready");
        document.title = `${detail.novel.title} — AKSPEN RUSA`;
      })
      .catch((err) => {
        if (cancelled) return;
        if (isLoginError(err)) setState("login");
        else if (err instanceof ApiError && err.status === 404) {
          setState("notfound");
        } else setState("error");
      });
    return () => {
      cancelled = true;
    };
    // user?.id: state penonton (suka/bookmark/rating) segar
    // setelah login tanpa memuat ulang tiap refresh /me.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, user?.id, reloadKey]);

  if (state === "loading") return <DetailSkeleton />;
  if (state === "login") {
    return (
      <LoginGate
        next={`/novel/${slug}`}
        text="Novel member dibaca sesama member. Masuk dulu buat membaca dan berkomentar."
      />
    );
  }
  if (state === "notfound") {
    return (
      <div className="aks-empty mx-auto my-10 max-w-lg">
        <p className="aks-empty-title">Novel tidak ditemukan.</p>
        <p className="aks-empty-sub">
          Mungkin novelnya sudah ditarik penulisnya dari katalog.
        </p>
        <Link href="/novel" className="aks-btn-primary mt-4">
          Lihat Katalog Novel
        </Link>
      </div>
    );
  }
  if (state === "error" || !novel) {
    return (
      <LoadError
        text="Novel belum bisa dimuat."
        onRetry={() => setReloadKey((k) => k + 1)}
      />
    );
  }

  const patchNovel = (patch: Partial<AkspenNovel>) =>
    setNovel((current) => (current ? { ...current, ...patch } : current));
  const firstChapter =
    chapters.find((chapter) => chapter.published) ?? null;
  const previewStatus =
    novel.publicationStatus && novel.publicationStatus !== "published"
      ? novel.publicationStatus
      : null;
  const filteredChapters = chapters.filter((chapter) =>
    formatChapterTitle(chapter.label, chapter.number, chapter.title)
      .toLowerCase()
      .includes(chapterQuery.trim().toLowerCase()),
  );
  const chapterPageSize = isDesktop ? 20 : 10;
  const chapterPages = Math.max(
    1,
    Math.ceil(filteredChapters.length / chapterPageSize),
  );
  const currentChapterPage = Math.min(chapterPage, chapterPages);
  const visibleChapters = filteredChapters.slice(
    (currentChapterPage - 1) * chapterPageSize,
    currentChapterPage * chapterPageSize,
  );
  // Backdrop header = cover novel itu sendiri diblur +
  // digelapkan (layout Novelovia); cover kosong/rusak jatuh ke
  // latar solid aman, teks header putih selalu kebaca.
  const backdropUrl =
    novel.coverUrl && novel.coverUrl !== backdropFailed
      ? novel.coverUrl
      : null;
  const ratingBadge =
    novel.ratingCount > 0 && novel.ratingAvg > 0
      ? novel.ratingAvg.toLocaleString("id-ID", {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        })
      : "0,0";

  // Statistik + tombol baca, satu sumber dirender dua tempat:
  // desktop di dalam header kanan cover (putih di atas
  // backdrop), HP di bawah header rata halaman. Salinan
  // tersembunyi display:none, cuma satu yang kelihatan.
  const renderStats = () => (
    <dl className="grid w-full grid-cols-4 gap-2 sm:gap-3">
      <div className="min-w-0 text-center">
        <dt className="text-[11px] font-bold uppercase tracking-[0.06em] text-white/60">Suka</dt>
        <dd className="mt-0.5 flex h-[26px] items-center justify-center gap-1.5 text-[17px] font-bold tabular-nums">
          <Icon d={ICON.heart} filled className="h-5 w-5 text-danger-bright" />
          {formatCompactCount(novel.likesCount)}
        </dd>
      </div>
      <div className="min-w-0 text-center">
        <dt className="text-[11px] font-bold uppercase tracking-[0.06em] text-white/60">Dibaca</dt>
        <dd className="mt-0.5 flex h-[26px] items-center justify-center gap-1.5 text-[17px] font-bold tabular-nums">
          <Icon d={ICON.eye} className="h-5 w-5 text-ice" />
          {formatCompactCount(novel.readsCount)}
        </dd>
      </div>
      <div className="min-w-0 text-center">
        <dt className="text-[11px] font-bold uppercase tracking-[0.06em] text-white/60">Bab</dt>
        <dd className="mt-0.5 flex h-[26px] items-center justify-center gap-1.5 text-[17px] font-bold tabular-nums">
          <Icon d={ICON.book} className="h-5 w-5 text-ice-bright" />
          {formatCompactCount(novel.chapterCount)}
        </dd>
      </div>
      <div className="min-w-0 text-center">
        <dt className="text-[11px] font-bold uppercase tracking-[0.06em] text-white/60">Status</dt>
        <dd className="mt-0.5 flex h-[26px] items-center justify-center break-words text-[14px] font-bold leading-none min-[400px]:text-[15px] sm:text-[17px]">
          {novelStatusText(novel.status)}
        </dd>
      </div>
    </dl>
  );

  const renderActions = (onDark: boolean) => (
    <div className="min-w-0">
      {previewStatus && (
        <p
          role="status"
          className={`mt-4 inline-flex rounded-md px-3 py-1.5 text-[13px] font-medium leading-5 ${onDark ? "bg-white/10 text-ice-bright" : "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"}`}
        >
          {previewStatus === "taken_down"
            ? `Novel ini diturunkan admin dari katalog${novel.takedownReason ? `: ${novel.takedownReason}` : "."} Penulis tetap bisa mengedit di Studio Sastra, tapi tidak bisa menerbitkan lagi sampai admin memulihkannya.`
            : "Pratinjau: novel ini belum terbit ke katalog member. Terbitkan dari Studio Sastra buat membagikannya ke sesama member."}
        </p>
      )}
      {!firstChapter || previewStatus ? (
        <p className={`mt-6 border-t pt-5 font-reader text-[17px] italic ${onDark ? "border-white/15 text-white/75" : "border-ink/10 text-ink/65 dark:border-white/10 dark:text-white/65"}`}>
          {previewStatus
            ? "Bab terbaca member setelah novel terbit."
            : "Penulis belum menerbitkan bab untuk novel ini."}
        </p>
      ) : (
        <>
          {/* Baca mengisi baris, Bookmark di sampingnya,
              Bagikan ikon di tepi kanan (layout Novelovia). */}
          <div className="mt-5 flex w-full items-stretch gap-2 sm:mt-6 sm:gap-2.5">
            <Link
              href={`/novel/${encodeURIComponent(slug)}/chapter/${firstChapter.number}`}
              className="aks-btn-primary flex h-[52px] min-w-0 flex-[1.15] items-center justify-center whitespace-nowrap px-1.5 text-[12.5px] min-[360px]:px-2 min-[360px]:text-sm min-[480px]:flex-[2] min-[480px]:px-3 min-[480px]:text-[15px] sm:px-6 sm:text-[16px]"
            >
              {`Baca ${formatChapterTitle(firstChapter.label, firstChapter.number, "")}`}
              <span aria-hidden="true" className="hidden min-[400px]:inline">{" →"}</span>
            </Link>
            <div className="min-w-0 flex-1 [&>div]:flex [&>div]:h-full [&_button]:h-[52px] [&_button]:w-full [&_button]:justify-center [&_button]:rounded-lg">
              <DetailBookmarkShare novel={novel} onChange={patchNovel} onDark={onDark} part="bookmark" />
            </div>
            <DetailBookmarkShare novel={novel} onChange={patchNovel} onDark={onDark} part="share" />
          </div>
        </>
      )}
    </div>
  );

  return (
    <div className="pb-4 pt-6">
      {/* Header ala Novelovia: latar cover diblur + digelapkan,
          cover asli UTUH portrait di kiri, genre/judul/penulis/
          rating di sampingnya, statistik bar bawah panel. */}
      <section className="relative text-white">
        <div
          aria-hidden="true"
          className={`absolute inset-0 overflow-hidden rounded-2xl ${
            backdropUrl ? "bg-graphite" : "bg-ice-calmHover"
          }`}
        >
          {backdropUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={backdropUrl}
              alt=""
              className="absolute inset-0 h-full w-full scale-125 object-cover blur-2xl"
              onError={() => setBackdropFailed(backdropUrl)}
            />
          )}
          <div className="absolute inset-0 bg-graphite/65" />
        </div>
        <div className="relative px-4 py-5 sm:px-6 sm:py-6 lg:px-8 lg:py-9">
          <div className="flex items-end gap-4 sm:gap-6 lg:items-start lg:gap-10">
            <div className="relative w-[118px] shrink-0 min-[360px]:w-[126px] min-[400px]:w-[132px] sm:w-[160px] lg:w-[240px]">
              <NovelCover
                title={novel.title}
                author={novel.author.displayName}
                genre={novelGenreLabel(novel.genre)}
                coverUrl={novel.coverUrl}
                coverTone=""
                bare={Boolean(novel.coverUrl)}
                fit="contain"
                className="aspect-[3/4] w-full"
              />
              {novel.isAdult && (
                <span className="absolute left-2 top-2 rounded-full bg-danger px-2 py-0.5 text-[11px] font-bold text-white">
                  18+
                </span>
              )}
            </div>
            <div className="min-w-0 flex-1 pb-0.5">
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ice-bright sm:text-xs">
                {novelGenreLabel(novel.genre) || "Novel Member"}
              </p>
              <h1 className="mt-1.5 break-words font-reader text-[24px] font-bold leading-[1.15] tracking-[-0.01em] text-balance min-[400px]:text-[28px] sm:text-[40px] lg:text-[48px]">
                {novel.title}
              </h1>
              <p className="mt-2 min-w-0 break-words text-[14px] text-white/80 sm:text-[15px]">
                {"oleh "}
                <Link
                  href={profileHref(novel.author.username, novel.author.id)}
                  className="font-semibold text-white underline-offset-4 hover:text-ice-bright hover:underline"
                >
                  {novel.author.displayName}
                </Link>
                {novel.updatedAt
                  ? ` · diperbarui ${dateText(novel.updatedAt)}`
                  : ""}
              </p>
              <span
                className="mt-3 inline-flex items-center gap-1 rounded-full bg-ice-calm px-2.5 py-1 text-[13px] font-bold leading-none tabular-nums text-white"
                title="Rating pembaca"
                aria-label={`Rating pembaca ${ratingBadge}`}
              >
                <Icon d={ICON.star} filled className="h-3.5 w-3.5 text-warning-bright" />
                {ratingBadge}
              </span>
              <div className="mt-8 hidden lg:block">{renderActions(true)}</div>
            </div>
          </div>
          <div className="mt-4 border-t border-white/15 pt-4">
            {renderStats()}
          </div>
        </div>
      </section>

      {/* HP: tombol di bawah header rata halaman. */}
      <section className="border-b border-ink/15 pb-8 text-ink dark:border-white/15 dark:text-white lg:hidden">
        {renderActions(false)}
      </section>

      {/* Body dua kolom desktop: sinopsis + klasifikasi kiri,
          daftar bab kanan. HP satu kolom urutan sama. */}
      <div className="lg:grid lg:grid-cols-2 lg:gap-x-14">
        <div className="min-w-0">
          {novel.synopsis.trim() !== "" && (
            <section aria-label="Sinopsis" className="mt-10 max-w-3xl">
              <h2 className="aks-section-title">Sinopsis</h2>
              <div className="mt-3">
                <p
                  className={`whitespace-pre-line break-words font-reader text-[18px] leading-[1.8] text-ink/90 dark:text-white/90 ${
                    descOpen ? "" : "line-clamp-5"
                  }`}
                >
                  {novel.synopsis}
                </p>
                {novel.synopsis.length > 420 && (
                  <button
                    type="button"
                    onClick={() => setDescOpen((v) => !v)}
                    aria-expanded={descOpen}
                    className="inline-flex min-h-[44px] items-center text-sm font-bold text-ice-deep dark:text-ice-bright"
                  >
                    {descOpen ? "Tutup Sinopsis" : "Baca Sinopsis Lengkap"}
                  </button>
                )}
              </div>
            </section>
          )}

          <section aria-label="Klasifikasi" className="mt-12 min-w-0 lg:mt-10">
            <h2 className="aks-section-title">Klasifikasi</h2>
            <div className="mt-4 flex w-full flex-wrap gap-2">
              {novel.genre && (
                <Link
                  href={`/novel?genre=${encodeURIComponent(novel.genre)}`}
                  className={`${CLASSIFICATION_CHIP} bg-ice text-white hover:bg-ice-deep`}
                >
                  {novelGenreLabel(novel.genre)}
                </Link>
              )}
              <Link
                href={`/novel?status=${encodeURIComponent(novel.status)}`}
                className={`${CLASSIFICATION_CHIP} bg-ice-soft text-ice-deep hover:bg-ice/25 dark:bg-ice/15 dark:text-ice-bright dark:hover:bg-ice/25`}
              >
                {novelStatusText(novel.status)}
              </Link>
              <Link
                href={`/novel?language=${encodeURIComponent(novel.language.trim().toLowerCase() || "id")}`}
                className={`${CLASSIFICATION_CHIP} bg-ink/[0.06] text-ink/80 hover:bg-ink/10 dark:bg-white/[0.08] dark:text-white/80 dark:hover:bg-white/[0.14]`}
              >
                {novelLanguageLabel(novel.language)}
              </Link>
              <span className={`${CLASSIFICATION_CHIP} bg-ink/[0.06] text-ink/80 dark:bg-white/[0.08] dark:text-white/80`}>
                Gratis
              </span>
              {novel.isAdult && (
                <span className={`${CLASSIFICATION_CHIP} bg-danger font-bold text-white`}>
                  18+
                </span>
              )}
              {novel.tagItems.map((tag) => (
                <Link
                  key={tag.slug}
                  href={`/novel?tag=${encodeURIComponent(tag.slug)}`}
                  className={`${CLASSIFICATION_CHIP} bg-ink/[0.06] text-ink/80 hover:bg-ice-soft hover:text-ice-deep dark:bg-white/[0.08] dark:text-white/80 dark:hover:bg-ice/15 dark:hover:text-ice-bright`}
                >
                  {tag.label}
                </Link>
              ))}
            </div>
          </section>

          {novel.adminReview?.published && (
            <AdminReviewSection review={novel.adminReview} />
          )}
        </div>

        <section aria-label="Daftar bab" className="mt-12 min-w-0 lg:mt-10">
          <div className="flex items-end gap-4">
            <h2 className="aks-section-title">Daftar Bab</h2>
            <span
              aria-hidden="true"
              className="mb-2 hidden h-px flex-1 bg-ink/10 dark:bg-white/10 sm:block"
            />
            <span className="aks-meta mb-1 tabular-nums">
              {`${formatCompactCount(chapters.length)} bab`}
              {novel.commentsCount > 0
                ? ` · ${formatCompactCount(novel.commentsCount)} komentar`
                : ""}
            </span>
          </div>
          {chapters.length > 8 && (
            <input
              type="search"
              value={chapterQuery}
              onChange={(e) => setChapterQuery(e.target.value)}
              placeholder="Cari bab…"
              aria-label="Cari bab"
              className="aks-input mt-4 max-w-sm rounded-full"
            />
          )}
          {chapters.length === 0 ? (
            <div className="aks-empty mt-6">
              <p className="aks-empty-title">
                Penulisnya belum menerbitkan bab.
              </p>
            </div>
          ) : filteredChapters.length === 0 ? (
            <p className="aks-meta mt-4">Tidak ada bab yang cocok.</p>
          ) : (
            <>
              <div className="mt-4">
                {[
                  visibleChapters.slice(0, 10),
                  visibleChapters.slice(10, 20),
                ].map((half, halfIndex) =>
                  half.length === 0 ? null : (
                    <table
                      key={halfIndex}
                      className={`w-full table-fixed border-t border-ink/10 dark:border-white/10 ${halfIndex === 1 ? "hidden lg:table" : ""}`}
                    >
                      <colgroup>
                        <col />
                        <col className="w-[84px] min-[480px]:w-[132px]" />
                        <col className="w-7" />
                      </colgroup>
                      <tbody>
                        {half.map((chapter) => (
                          <tr
                            key={chapter.id}
                            onClick={(e) => {
                              if (
                                !chapter.published ||
                                previewStatus ||
                                (e.target as HTMLElement).closest("a")
                              ) {
                                return;
                              }
                              router.push(
                                `/novel/${encodeURIComponent(slug)}/chapter/${chapter.number}`,
                              );
                            }}
                            className={`group border-b border-ink/[0.07] transition-colors dark:border-white/[0.07] ${
                              chapter.published && !previewStatus
                                ? "cursor-pointer hover:bg-ink/[0.03] dark:hover:bg-white/[0.04]"
                                : ""
                            }`}
                          >
                            <td className="px-2 py-3">
                              {chapter.published && !previewStatus ? (
                                <Link
                                  href={`/novel/${encodeURIComponent(slug)}/chapter/${chapter.number}`}
                                  className="block truncate text-[15px] font-semibold leading-snug text-ink transition group-hover:text-ice-deep dark:text-white dark:group-hover:text-ice-bright"
                                >
                                  {formatChapterTitle(
                                    chapter.label,
                                    chapter.number,
                                    chapter.title,
                                  )}
                                </Link>
                              ) : (
                                <span className="block truncate text-[15px] font-semibold leading-snug text-ink dark:text-white">
                                  {formatChapterTitle(
                                    chapter.label,
                                    chapter.number,
                                    chapter.title,
                                  )}
                                </span>
                              )}
                              <span className="aks-meta mt-0.5 block truncate tabular-nums">
                                {[
                                  chapter.wordCount
                                    ? `${formatCompactCount(chapter.wordCount)} kata`
                                    : "",
                                  chapter.commentsCount
                                    ? `${formatCompactCount(chapter.commentsCount)} komentar`
                                    : "",
                                  dateText(
                                    chapter.publishedAt ?? chapter.updatedAt,
                                  ),
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </span>
                            </td>
                            <td className="px-1 py-3 text-right">
                              {chapter.published ? (
                                <span className="aks-badge bg-ink/[0.05] text-ink/55 dark:bg-white/[0.07] dark:text-white/55">
                                  Gratis
                                </span>
                              ) : (
                                <span className="aks-badge bg-ink/[0.05] text-ink/55 dark:bg-white/[0.07] dark:text-white/55">
                                  Belum Terbit
                                </span>
                              )}
                            </td>
                            <td className="py-3 pr-2 text-right">
                              <span
                                aria-hidden="true"
                                className="inline-block font-semibold text-ink/30 transition group-hover:translate-x-0.5 group-hover:text-ice-deep dark:text-white/30 dark:group-hover:text-ice-bright"
                              >
                                {"→"}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ),
                )}
              </div>
              {chapterPages > 1 && (
                <nav
                  aria-label="Daftar bab"
                  className="mt-4 flex flex-wrap items-center justify-center gap-1"
                >
                  {(
                    [
                      { label: "«", aria: "Halaman pertama", page: 1, disabled: currentChapterPage <= 1, edge: true },
                      { label: "‹", aria: "Halaman sebelumnya", page: currentChapterPage - 1, disabled: currentChapterPage <= 1, edge: false },
                    ] as const
                  ).map((btn) => (
                    <button
                      key={btn.label}
                      type="button"
                      aria-label={btn.aria}
                      disabled={btn.disabled}
                      onClick={() => setChapterPage(btn.page)}
                      className={`${btn.edge ? "hidden min-[480px]:flex" : "flex"} min-h-[44px] min-w-[44px] items-center justify-center rounded-lg px-2 text-sm font-semibold tabular-nums text-ink/70 transition hover:bg-ink/[0.04] disabled:opacity-35 dark:text-white/70 dark:hover:bg-white/[0.06]`}
                    >
                      {btn.label}
                    </button>
                  ))}
                  {paginationWindow(currentChapterPage, chapterPages).map(
                    (n) => (
                      <button
                        key={n}
                        type="button"
                        aria-current={
                          n === currentChapterPage ? "page" : undefined
                        }
                        onClick={() => setChapterPage(n)}
                        className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg px-2 text-sm font-semibold tabular-nums transition ${
                          n === currentChapterPage
                            ? "bg-ice-calm text-white"
                            : "text-ink/70 hover:bg-ink/[0.04] dark:text-white/70 dark:hover:bg-white/[0.06]"
                        }`}
                      >
                        {n}
                      </button>
                    ),
                  )}
                  {(
                    [
                      { label: "›", aria: "Halaman berikutnya", page: currentChapterPage + 1, disabled: currentChapterPage >= chapterPages, edge: false },
                      { label: "»", aria: "Halaman terakhir", page: chapterPages, disabled: currentChapterPage >= chapterPages, edge: true },
                    ] as const
                  ).map((btn) => (
                    <button
                      key={btn.label}
                      type="button"
                      aria-label={btn.aria}
                      disabled={btn.disabled}
                      onClick={() => setChapterPage(btn.page)}
                      className={`${btn.edge ? "hidden min-[480px]:flex" : "flex"} min-h-[44px] min-w-[44px] items-center justify-center rounded-lg px-2 text-sm font-semibold tabular-nums text-ink/70 transition hover:bg-ink/[0.04] disabled:opacity-35 dark:text-white/70 dark:hover:bg-white/[0.06]`}
                    >
                      {btn.label}
                    </button>
                  ))}
                </nav>
              )}
            </>
          )}
        </section>
      </div>

      <p className="aks-meta mt-10">
        Komentar ada di akhir tiap bab. Buka babnya, baca, lalu
        semangati penulisnya di sana.
      </p>
    </div>
  );
}

/** Jendela nomor halaman pagination (maks 7, elipsis tidak
 *  dipakai: geser jendela mengikuti halaman aktif). */
function paginationWindow(current: number, pages: number): number[] {
  const size = Math.min(7, pages);
  let start = Math.max(1, current - 3);
  start = Math.min(start, pages - size + 1);
  return Array.from({ length: size }, (_, i) => start + i);
}

/** Bookmark (tombol lebar samping Baca) + Bagikan (ikon tepi
 *  kanan) baris tombol detail, layout Novelovia. */
function DetailBookmarkShare({
  novel,
  onChange,
  onDark,
  part,
}: {
  novel: AkspenNovel;
  onChange: (patch: Partial<AkspenNovel>) => void;
  onDark: boolean;
  part: "bookmark" | "share";
}) {
  const { busy, toggleBookmark } = useNovelActions(novel, onChange);
  const [copied, setCopied] = useState(false);
  if (part === "bookmark") {
    return (
      <div>
        <button
          type="button"
          aria-pressed={novel.bookmarked}
          disabled={busy !== null}
          onClick={() => void toggleBookmark()}
          className={`inline-flex items-center gap-1.5 whitespace-nowrap border px-1.5 text-[12.5px] font-semibold transition min-[360px]:px-2 min-[360px]:text-sm min-[480px]:text-[15px] sm:px-6 ${
            novel.bookmarked
              ? "border-ice-calm bg-ice-soft text-ice-deep dark:border-ice/60 dark:bg-ice/15 dark:text-ice-bright"
              : onDark
                ? "border-white/25 text-white/85 hover:border-ice hover:text-ice-bright"
                : "border-ink/15 text-ink/75 hover:border-ice-calm/50 hover:text-ice-deep dark:border-white/20 dark:text-white/75 dark:hover:text-ice-bright"
          }`}
        >
          <Icon d={ICON.bookmark} filled={novel.bookmarked} className="h-[18px] w-[18px] min-[400px]:h-5 min-[400px]:w-5" />
          {novel.bookmarked ? "Tersimpan" : "Bookmark"}
        </button>
      </div>
    );
  }
  const share = async () => {
    const url = `${window.location.origin}/novel/${encodeURIComponent(novel.slug)}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: novel.title, url });
        return;
      }
      throw new Error("no-share");
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      try {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      } catch {
        /* clipboard ditolak browser: diam saja */
      }
    }
  };
  return (
    <button
      type="button"
      onClick={() => void share()}
      aria-label={copied ? "Tautan tersalin" : "Bagikan"}
      title={copied ? "Tautan Tersalin" : "Bagikan"}
      className={`inline-flex h-[52px] w-12 shrink-0 items-center justify-center rounded-lg border transition min-[360px]:w-[52px] ${
        onDark
          ? "border-white/25 text-white/80 hover:border-ice hover:text-ice-bright"
          : "border-ink/15 text-ink/70 hover:border-ice hover:text-ice-deep dark:border-white/15 dark:text-white/70 dark:hover:text-ice-bright"
      }`}
    >
      <Icon d={copied ? ICON.bookmark : ICON.share} className="h-5 w-5" />
    </button>
  );
}

/* ---------- baca bab /novel/[slug]/chapter/[number] ---------- */

const FONT_SCALES = [0.92, 1, 1.12, 1.26];

export function AkspenNovelReaderClient({
  slug,
  number,
}: {
  slug: string;
  number: number;
}) {
  const { user } = useAuth();
  const [novel, setNovel] = useState<AkspenNovel | null>(null);
  const [chapter, setChapter] = useState<AkspenNovelChapter | null>(null);
  const [prevNumber, setPrevNumber] = useState<number | null>(null);
  const [nextNumber, setNextNumber] = useState<number | null>(null);
  const [state, setState] = useState<
    "loading" | "ready" | "login" | "notfound" | "error"
  >("loading");
  const [reloadKey, setReloadKey] = useState(0);
  const [fontStep, setFontStep] = useState(1);
  const [lineHeight, setLineHeight] = useState(1.8);
  const [textWidth, setTextWidth] = useState<"sempit" | "sedang" | "lebar">("sedang");
  const [comfortOpen, setComfortOpen] = useState(false);
  const [chapterSheetOpen, setChapterSheetOpen] = useState(false);
  const [chapterQuery, setChapterQuery] = useState("");
  const [chapterList, setChapterList] = useState<AkspenNovelChapterMeta[]>([]);
  const [scrollPercent, setScrollPercent] = useState(0);
  const [barVisible, setBarVisible] = useState(true);

  // Kenyamanan membaca persis Novelovia, tersimpan di perangkat.
  useEffect(() => {
    const savedFont = Number(localStorage.getItem("akspen-reader-font"));
    const idx = FONT_SCALES.indexOf(savedFont as (typeof FONT_SCALES)[number]);
    if (idx >= 0) setFontStep(idx);
    const savedLine = Number(localStorage.getItem("akspen-reader-line"));
    if ([1.65, 1.8, 2].includes(savedLine)) setLineHeight(savedLine);
    const savedWidth = localStorage.getItem("akspen-reader-width");
    if (savedWidth === "sempit" || savedWidth === "sedang" || savedWidth === "lebar")
      setTextWidth(savedWidth);
  }, []);
  const changeFont = (dir: number) =>
    setFontStep((step) => {
      const next = Math.min(FONT_SCALES.length - 1, Math.max(0, step + dir));
      localStorage.setItem("akspen-reader-font", String(FONT_SCALES[next]));
      return next;
    });
  const changeLineHeight = (value: number) => {
    setLineHeight(value);
    localStorage.setItem("akspen-reader-line", String(value));
  };
  const changeTextWidth = (value: "sempit" | "sedang" | "lebar") => {
    setTextWidth(value);
    localStorage.setItem("akspen-reader-width", value);
  };
  // Daftar bab buat sheet Daftar Bab (meta saja, gratis semua).
  useEffect(() => {
    let cancelled = false;
    fetchAkspenNovelDetail(slug)
      .then((detail) => { if (!cancelled) setChapterList(detail.chapters); })
      .catch(() => { if (!cancelled) setChapterList([]); });
    return () => { cancelled = true; };
  }, [slug]);

  useEffect(() => {
    let cancelled = false;
    setState("loading");
    // Satu respons kontrak: novel + bab + prev/next_number
    // (hanya bab terbaca), tanpa fetch detail terpisah.
    fetchAkspenNovelChapter(slug, number)
      .then((read) => {
        if (cancelled) return;
        setChapter(read.chapter);
        setNovel(read.novel);
        setPrevNumber(read.prevNumber);
        setNextNumber(read.nextNumber);
        if (read.novel) {
          document.title = `${formatChapterTitle(read.chapter.label, read.chapter.number, read.chapter.title)} · ${read.novel.title} — AKSPEN RUSA`;
        }
        setState("ready");
        window.scrollTo({ top: 0 });
      })
      .catch((err) => {
        if (cancelled) return;
        if (isLoginError(err)) setState("login");
        else if (err instanceof ApiError && err.status === 404) {
          setState("notfound");
        } else setState("error");
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, number, user?.id, reloadKey]);

  // Progres baca + bar bawah menyusut saat scroll turun,
  // muncul lagi saat scroll naik (pola reader materi).
  useEffect(() => {
    let lastY = window.scrollY;
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        const y = window.scrollY;
        const max = document.documentElement.scrollHeight - window.innerHeight;
        setScrollPercent(max > 0 ? Math.min(100, Math.max(0, (y / max) * 100)) : 0);
        if (y < 80) setBarVisible(true);
        else if (y - lastY > 8) setBarVisible(false);
        else if (lastY - y > 8) setBarVisible(true);
        if (Math.abs(y - lastY) > 8) lastY = y;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, [state]);

  if (state === "loading") {
    return (
      <div role="status" aria-label="Memuat bab" aria-busy="true" className="mx-auto w-full max-w-2xl pb-24 pt-10">
        <span className="sr-only">Memuat bab…</span>
        <div aria-hidden="true">
          <div className="aks-skeleton mx-auto h-4 w-40" />
          <div className="aks-skeleton mx-auto mt-4 h-9 w-3/4" />
          <div className="mt-10 space-y-3">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className={`aks-skeleton h-4 ${i % 3 === 2 ? "w-2/3" : "w-full"}`} />
            ))}
          </div>
        </div>
      </div>
    );
  }
  if (state === "login") {
    return (
      <LoginGate
        next={`/novel/${slug}/chapter/${number}`}
        text="Novel member dibaca sesama member. Masuk dulu buat melanjutkan membaca."
      />
    );
  }
  if (state === "notfound" || !chapter) {
    return (
      <div className="aks-empty mx-auto my-10 max-w-lg">
        <p className="aks-empty-title">Bab tidak ditemukan.</p>
        <p className="aks-empty-sub">
          Mungkin babnya belum terbit atau novelnya sudah ditarik.
        </p>
        <Link href={`/novel/${encodeURIComponent(slug)}`} className="aks-btn-primary mt-4">
          Ke Halaman Novel
        </Link>
      </div>
    );
  }
  if (state === "error") {
    return (
      <LoadError
        text="Bab belum bisa dimuat."
        onRetry={() => setReloadKey((k) => k + 1)}
      />
    );
  }

  const prev = prevNumber;
  const next = nextNumber;
  const paragraphs = chapter.body
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  const fontScale = FONT_SCALES[fontStep];
  const chapterTitle = formatChapterTitle(
    chapter.label,
    chapter.number,
    chapter.title,
  );
  const barBtn =
    "flex h-12 min-w-[44px] items-center justify-center rounded-full px-2 text-ink/70 transition hover:text-ice-deep disabled:opacity-35 dark:text-white/70 dark:hover:text-ice-bright";

  return (
    <div className={`mx-auto w-full min-w-0 px-1 pb-[calc(9rem+env(safe-area-inset-bottom))] pt-6 min-[375px]:px-2 sm:pt-12 ${textWidth === "sempit" ? "max-w-[38rem]" : textWidth === "lebar" ? "max-w-[48rem]" : "max-w-[42rem] lg:max-w-[44rem]"}`}>
      <article aria-label={chapterTitle}>
        <div className="mt-8">
          <h1 className="block w-full min-w-0 select-none break-words px-1 text-center font-reader text-[clamp(1.5rem,6.5vw,2rem)] font-bold leading-[1.2] tracking-[-0.01em] text-ink text-balance [-webkit-touch-callout:none] dark:text-white">
            {chapterTitle}
          </h1>
        </div>

        {/* Anti-copas: select-none + obfuscate di sini, blokir
            salin/klik kanan dari AntiCopas global. */}
        <div
          className="mt-8 select-none space-y-5 break-words font-reader text-pretty sm:space-y-6 text-ink/92 [-webkit-touch-callout:none] dark:text-white/92 sm:mt-10"
          style={{
            fontSize: `calc(clamp(1.05rem, 4.7vw, 1.22rem) * ${fontScale})`,
            fontWeight: 450,
            lineHeight,
          }}
        >
          {paragraphs.length === 0 ? (
            <p className="text-center text-ink/60 dark:text-white/60">
              Isi bab ini masih kosong.
            </p>
          ) : (
            paragraphs.map((line, i) => (
              <div key={i}>
                <FormattedParagraph
                  text={line}
                  lang="id"
                  obfuscate
                  indent={i > 0}
                />
              </div>
            ))
          )}
        </div>

        {chapter.authorNote && (
          <aside className="mt-12 select-none border-t border-ink/10 pt-6 [-webkit-touch-callout:none] dark:border-white/10">
            <p className="aks-stat-label">Catatan Penulis</p>
            <p className="mt-2 whitespace-pre-wrap font-reader italic leading-[1.7] text-ink/85 dark:text-white/85" style={{ fontSize: `calc(clamp(1.05rem, 4.7vw, 1.22rem) * ${fontScale} * 0.95)` }}>
              {chapter.authorNote}
            </p>
          </aside>
        )}

        <div aria-hidden="true" className="mt-14 flex flex-col items-center">
          <span className="h-8 w-px bg-ink/15 dark:bg-white/20" />
          <span className="mt-2 font-reader text-lg text-ink/35 dark:text-white/35">
            ❦
          </span>
        </div>
        <p className="mt-3 text-center text-[13px] font-semibold uppercase tracking-[0.18em] text-ink/40 dark:text-white/40">
          {next ? "Selesai bab ini" : "Selesai membaca"}
        </p>

        {novel && (
          <div className="mt-8 rounded-2xl border border-ink/10 bg-white/70 p-5 backdrop-blur dark:border-white/10 dark:bg-graphite/70">
            <p className="aks-h3">
              {next
                ? "Suka bab ini? Semangati penulisnya."
                : "Sudah sampai bab terakhir. Semangati penulisnya."}
            </p>
            <div className="mt-3">
              <NovelActionBar
                novel={novel}
                onChange={(patch) =>
                  setNovel((current) =>
                    current ? { ...current, ...patch } : current,
                  )
                }
              />
            </div>
          </div>
        )}
      </article>

      <div id="komentar-bab" className="scroll-mt-24"><AkspenNovelComments slug={slug} chapterNumber={number} /></div>

      <div
        className="fixed inset-x-0 bottom-0 z-40 h-[3px] bg-ink/[0.08] dark:bg-white/10"
        role="progressbar"
        aria-valuenow={Math.round(scrollPercent)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Progres membaca"
      >
        <div
          className="h-full bg-ice-calm transition-all dark:bg-ice"
          style={{ width: `${scrollPercent}%` }}
        />
      </div>

      <nav
        aria-label="Kontrol membaca"
        inert={!barVisible}
        style={{
          transform: barVisible
            ? "translateY(0)"
            : "translateY(calc(100% + 1rem))",
        }}
        className={`fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 mx-auto flex w-auto max-w-xl items-stretch gap-2.5 will-change-transform motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-out ${
          barVisible ? "" : "pointer-events-none"
        }`}
      >
        <div className="flex shrink-0 items-center gap-1 rounded-full border border-ink/10 bg-white/70 px-2 shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite/70 sm:gap-2 sm:px-3">
          <button type="button" aria-label="Daftar Bab" title="Daftar Bab" aria-haspopup="dialog" aria-expanded={chapterSheetOpen}
            onClick={() => { setChapterQuery(""); setChapterSheetOpen(true); }}
            className="flex h-12 w-10 items-center justify-center rounded-full text-ink/70 transition hover:text-ice-deep dark:text-white/70 dark:hover:text-ice-bright">
            <Icon d={ICON.list} className="h-[22px] w-[22px]" />
          </button>
          <button type="button" aria-label="Pengaturan Baca" title="Pengaturan Baca" aria-haspopup="dialog" aria-expanded={comfortOpen}
            onClick={() => setComfortOpen(true)}
            className="flex h-12 w-10 items-center justify-center rounded-full text-ink/70 transition hover:text-ice-deep dark:text-white/70 dark:hover:text-ice-bright">
            <span aria-hidden="true" className="font-reader text-[17px] font-bold leading-none">Aa</span>
          </button>
          <button type="button" aria-label="Suka" title={novel && (novel.mine || (user !== null && user.id === novel.author.id)) ? "Karyamu sendiri" : "Suka"} aria-pressed={novel?.liked ?? false} disabled={!novel || novel.mine || (user !== null && user.id === novel.author.id)}
            onClick={() => { if (!novel || novel.mine || (user !== null && user.id === novel.author.id)) return; const nextLiked = !novel.liked;
              setNovel({ ...novel, liked: nextLiked, likesCount: Math.max(0, novel.likesCount + (nextLiked ? 1 : -1)) });
              setAkspenNovelLike(novel.slug, nextLiked).then((r) => setNovel((c) => c ? { ...c, liked: r.active, ...(r.count !== null ? { likesCount: r.count } : {}) } : c)).catch(() => setNovel(novel)); }}
            className={`flex h-12 w-10 items-center justify-center rounded-full transition disabled:cursor-not-allowed disabled:opacity-45 ${novel?.liked ? "text-danger" : "text-ink/70 hover:text-ice-deep dark:text-white/70 dark:hover:text-ice-bright"}`}>
            <Icon d={ICON.heart} className="h-[22px] w-[22px]" filled={novel?.liked} />
          </button>
          <button type="button" aria-label="Komen" title="Komen"
            onClick={() => document.getElementById("komentar-bab")?.scrollIntoView({ block: "start", behavior: "smooth" })}
            className="flex h-12 w-10 items-center justify-center rounded-full text-ink/70 transition hover:text-ice-deep dark:text-white/70 dark:hover:text-ice-bright">
            <Icon d={ICON.comment} className="h-[22px] w-[22px]" />
          </button>
        </div>
        {next ? (
          <Link
            href={`/novel/${encodeURIComponent(slug)}/chapter/${next}`}
            className="flex min-h-[48px] flex-1 items-center justify-center gap-1.5 rounded-full bg-ice-calm px-4 text-[15px] font-bold text-white shadow-lift transition hover:bg-ice-calmHover active:scale-[0.98] dark:bg-ice-calmDark dark:hover:bg-ice-calm"
          >
            Bab Berikutnya ›
          </Link>
        ) : (
          <Link
            href={`/novel/${encodeURIComponent(slug)}`}
            className="flex min-h-[48px] flex-1 items-center justify-center rounded-full bg-ice-calm px-4 text-[15px] font-bold text-white shadow-lift transition hover:bg-ice-calmHover active:scale-[0.98] dark:bg-ice-calmDark dark:hover:bg-ice-calm"
          >
            Selesai
          </Link>
        )}
      </nav>

      {chapterSheetOpen && createPortal(
        <>
          <div aria-hidden="true" className="aks-fade-in fixed inset-0 z-[70] bg-ink/45 dark:bg-black/65" onClick={() => setChapterSheetOpen(false)} />
          <div role="dialog" aria-modal="true" aria-label="Daftar Bab" className="aks-modal-panel fixed inset-x-0 bottom-0 z-[71] max-h-[85dvh] overflow-y-auto overscroll-contain rounded-t-lg border-t border-ink/10 bg-white/70 p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] backdrop-blur-2xl dark:border-white/10 dark:bg-graphite-surface/70 sm:mx-auto sm:w-full sm:max-w-md sm:rounded-lg sm:border">
            <div className="flex items-start justify-between gap-3">
              <h2 className="aks-h2">Daftar Bab</h2>
              <button type="button" aria-label="Tutup daftar bab" autoFocus onClick={() => setChapterSheetOpen(false)} className="aks-icon-btn shrink-0 text-lg">×</button>
            </div>
            {chapterList.length === 0 && <p className="aks-empty-sub py-3">Belum ada bab terbit.</p>}
            {chapterList.length > 20 && (
              <input value={chapterQuery} onChange={(e) => setChapterQuery(e.target.value)} placeholder="Cari nomor atau judul bab…" aria-label="Cari nomor atau judul bab" className="aks-input mt-3" />
            )}
            <nav aria-label="Daftar Bab" className="mt-2">
              {chapterList.filter((c) => { const q = chapterQuery.trim().toLowerCase(); return !q || String(c.number).includes(q) || formatChapterTitle(c.label, c.number, c.title).toLowerCase().includes(q); }).map((c) => (
                <Link key={c.number} href={`/novel/${encodeURIComponent(slug)}/chapter/${c.number}`} aria-current={c.number === number ? "page" : undefined} onClick={() => setChapterSheetOpen(false)}
                  className={`flex min-h-[44px] items-center justify-between gap-3 rounded-md px-3 py-2 text-sm transition-colors hover:bg-ink/[0.03] dark:hover:bg-white/[0.04] ${c.number === number ? "font-semibold text-ice-deep dark:text-ice-bright" : "font-medium text-ink/80 dark:text-white/80"}`}>
                  <span className="min-w-0 truncate">{formatChapterTitle(c.label, c.number, c.title)}</span>
                  <span className="aks-badge shrink-0 bg-ink/[0.05] text-ink/55 dark:bg-white/[0.07] dark:text-white/55">Gratis</span>
                </Link>
              ))}
            </nav>
          </div>
        </>, document.body)}

      {comfortOpen && createPortal(
        <>
          <div aria-hidden="true" className="aks-fade-in fixed inset-0 z-[70] bg-ink/45 dark:bg-black/65" onClick={() => setComfortOpen(false)} />
          <div role="dialog" aria-modal="true" aria-label="Kenyamanan membaca" className="aks-modal-panel fixed inset-x-0 bottom-0 z-[71] max-h-[85dvh] overflow-y-auto overscroll-contain rounded-t-lg border-t border-ink/10 bg-white/70 p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] backdrop-blur-2xl dark:border-white/10 dark:bg-graphite-surface/70 sm:mx-auto sm:w-full sm:max-w-md sm:rounded-lg sm:border">
            <div className="flex items-start justify-between gap-3">
              <h2 className="aks-h2">Kenyamanan membaca</h2>
              <button type="button" aria-label="Tutup kenyamanan membaca" autoFocus onClick={() => setComfortOpen(false)} className="aks-icon-btn shrink-0 text-lg">×</button>
            </div>
            <div className="mt-5 space-y-5">
              <div className="flex items-center justify-between gap-4">
                <p className="text-sm font-semibold text-ink dark:text-white">Ukuran huruf</p>
                <span className="inline-flex shrink-0 items-center overflow-hidden rounded-md bg-ink/[0.05] dark:bg-white/[0.07]" role="group" aria-label="Ukuran huruf">
                  <button type="button" aria-label="Perkecil huruf" onClick={() => changeFont(-1)} className="flex min-h-[44px] min-w-[44px] items-center justify-center text-sm font-semibold text-ink/70 transition hover:text-ice-deep dark:text-white/70 dark:hover:text-ice-bright">A−</button>
                  <span className="min-w-[3rem] text-center text-sm font-semibold tabular-nums text-ink/70 dark:text-white/70">{`${Math.round(fontScale * 100)}%`}</span>
                  <button type="button" aria-label="Perbesar huruf" onClick={() => changeFont(1)} className="flex min-h-[44px] min-w-[44px] items-center justify-center text-base font-semibold text-ink/70 transition hover:text-ice-deep dark:text-white/70 dark:hover:text-ice-bright">A+</button>
                </span>
              </div>
              <div>
                <p className="text-sm font-semibold text-ink dark:text-white">Jarak baris</p>
                <div className="mt-2 flex gap-2" role="group" aria-label="Jarak baris">
                  {[{ value: 1.65, label: "Rapat" }, { value: 1.8, label: "Normal" }, { value: 2, label: "Longgar" }].map((option) => (
                    <button key={option.value} type="button" aria-pressed={lineHeight === option.value} onClick={() => changeLineHeight(option.value)} className={`aks-pill flex-1 ${lineHeight === option.value ? "aks-pill-active" : ""}`}>{option.label}</button>
                  ))}
                </div>
              </div>
              <div>
                <p className="text-sm font-semibold text-ink dark:text-white">Lebar teks</p>
                <div className="mt-2 flex gap-2" role="group" aria-label="Lebar teks">
                  {([{ value: "sempit", label: "Sempit" }, { value: "sedang", label: "Sedang" }, { value: "lebar", label: "Lebar" }] as const).map((option) => (
                    <button key={option.value} type="button" aria-pressed={textWidth === option.value} onClick={() => changeTextWidth(option.value)} className={`aks-pill flex-1 ${textWidth === option.value ? "aks-pill-active" : ""}`}>{option.label}</button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-4">
                <p className="text-sm font-semibold text-ink dark:text-white">Tema</p>
                <ThemeToggle />
              </div>
            </div>
          </div>
        </>, document.body)}
    </div>
  );
}

/* ---------- publish/unpublish dari Studio Sastra ---------- */

// Status publikasi dibaca dari GET /akspen-novels/mine (satu
// fetch dibagi semua tombol di halaman Studio): kartu +
// publication_status persis kontrak, termasuk taken_down yang
// lengket (penulis tidak bisa publish sampai admin restore).
interface MyNovelStatus {
  status: AkspenPublicationStatus;
  takedownReason: string | null;
}

let myNovelsCache: {
  userId: string;
  promise: Promise<Map<string, MyNovelStatus> | null>;
} | null = null;

function loadMyNovelStatuses(
  userId: string,
): Promise<Map<string, MyNovelStatus> | null> {
  if (!myNovelsCache || myNovelsCache.userId !== userId) {
    const promise = fetchMyAkspenNovels()
      .then(
        (rows) =>
          new Map(
            rows.map((novel) => [
              novel.slug,
              {
                status: novel.publicationStatus ?? "unpublished",
                takedownReason: novel.takedownReason,
              },
            ]),
          ),
      )
      .catch(() => null);
    myNovelsCache = { userId, promise };
  }
  return myNovelsCache.promise;
}

export function PublishNovelButton({
  slug,
  title,
  chapterCount = 0,
  showStatus = true,
  onChanged,
}: {
  slug: string;
  title: string;
  /** Bab siap terbit; 0 = tombol publish nonaktif dengan alasan. */
  chapterCount?: number;
  showStatus?: boolean;
  onChanged?: (published: boolean) => void;
}) {
  const confirm = useConfirm();
  const { user } = useAuth();
  const [status, setStatus] = useState<MyNovelStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void loadMyNovelStatuses(user?.id ?? "").then((statuses) => {
      if (!cancelled) {
        setStatus(
          statuses?.get(slug) ?? {
            status: "unpublished",
            takedownReason: null,
          },
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [slug, user?.id]);

  const published = status?.status === "published";
  const takenDown = status?.status === "taken_down";

  const toggle = async () => {
    if (busy || status === null || takenDown) return;
    const next = !published;
    const ok = await confirm(
      next
        ? `“${title}” akan terbit gratis di katalog Novel Member. Semua member bisa membaca bab yang layak, memberi rating, dan berkomentar per bab. Kamu bisa menariknya lagi kapan saja.`
        : `“${title}” akan ditarik dari katalog Novel Member. Member lain tidak bisa lagi membacanya; karya, bab, dan pilihan bab terbitmu tetap aman di Studio Sastra.`,
      {
        title: next ? "Terbitkan novel?" : "Tarik dari katalog?",
        confirmLabel: next ? "Terbitkan" : "Tarik Novel",
        destructive: !next,
      },
    );
    if (!ok) return;
    setBusy(true);
    setError("");
    try {
      const result = await setAkspenNovelPublished(slug, next);
      const nextStatus: MyNovelStatus = {
        status:
          result.publicationStatus ??
          (next ? "published" : "unpublished"),
        takedownReason: result.novel?.takedownReason ?? null,
      };
      setStatus(nextStatus);
      const statuses = await loadMyNovelStatuses(user?.id ?? "");
      statuses?.set(slug, nextStatus);
      onChanged?.(nextStatus.status === "published");
    } catch (err) {
      setError(
        errorText(
          err,
          next
            ? "Gagal menerbitkan. Coba lagi ya."
            : "Gagal menarik novel. Coba lagi ya.",
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  const noChapters = status?.status === "unpublished" && chapterCount <= 0;

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <span className="inline-flex flex-wrap items-center gap-2">
        {showStatus && status !== null && (
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${
              published
                ? "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
                : takenDown
                  ? "bg-danger-soft text-danger dark:bg-danger/15 dark:text-danger-bright"
                  : "bg-ink/[0.06] text-ink/60 dark:bg-white/10 dark:text-white/60"
            }`}
          >
            <Icon
              d={published ? ICON.globe : ICON.lock}
              className="h-3.5 w-3.5"
            />
            {published
              ? "Terbit"
              : takenDown
                ? "Diturunkan Admin"
                : "Pribadi"}
          </span>
        )}
        <button
          type="button"
          disabled={busy || status === null || noChapters || takenDown}
          title={
            takenDown
              ? "Novel diturunkan admin; hubungi admin buat pemulihan"
              : noChapters
                ? "Tulis dan selesaikan minimal satu bab dulu"
                : undefined
          }
          onClick={() => void toggle()}
          className={
            published
              ? "aks-btn-secondary aks-btn-sm"
              : "aks-btn-primary aks-btn-sm"
          }
        >
          {busy
            ? "Memproses…"
            : status === null
              ? "Memuat status…"
              : takenDown
                ? "Diturunkan Admin"
                : published
                  ? "Tarik dari Katalog"
                  : "Terbitkan ke Member"}
        </button>
        {published && (
          <Link
            href={`/novel/${encodeURIComponent(slug)}`}
            className="inline-flex min-h-[44px] items-center text-sm font-bold text-ice-deep hover:underline dark:text-ice-bright"
          >
            Lihat di Katalog
          </Link>
        )}
      </span>
      {takenDown && (
        <span className="aks-meta max-w-md">
          {status?.takedownReason
            ? `Alasan admin: ${status.takedownReason}. `
            : ""}
          Kamu tetap bisa mengedit di Studio Sastra, tapi belum bisa
          menerbitkan lagi sampai admin memulihkannya.
        </span>
      )}
      {noChapters && (
        <span className="aks-meta">
          Selesaikan minimal satu bab (judul + isi) buat menerbitkan.
        </span>
      )}
      {error && (
        <span role="alert" className="text-[13px] font-semibold text-danger dark:text-danger-bright">
          {error}
        </span>
      )}
    </span>
  );
}

/* ---------- novel terbit di profil penulis ---------- */

// GET /akspen-novels/authors/{id|username}: profil penulis +
// statistik + novel terbitnya (maks 60), tanpa data pribadi.
export function AuthorNovelsSection({
  authorKey,
  isSelf,
}: {
  /** Username atau UUID penulis, sesuai endpoint authors. */
  authorKey: string;
  isSelf: boolean;
}) {
  const [profile, setProfile] = useState<Awaited<
    ReturnType<typeof fetchAkspenAuthorProfile>
  > | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchAkspenAuthorProfile(authorKey)
      .then((loaded) => {
        if (!cancelled) setProfile(loaded);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [authorKey]);

  const novels = profile?.novels ?? null;
  // Profil jangan rusak gara-gara katalog: gagal/kosong (bukan
  // diri sendiri) = section tidak tampil.
  if (failed) return null;
  if (novels !== null && novels.length === 0 && !isSelf) return null;

  const stats = profile?.stats;
  const rating =
    stats && stats.ratingAvg !== null && stats.ratingCount > 0
      ? `${stats.ratingAvg.toLocaleString("id-ID", {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        })} (${formatCompactCount(stats.ratingCount)})`
      : "Belum dinilai";

  return (
    <section aria-label="Novel terbit" className="mt-10">
      <h2 className="aks-section-title">Novel Terbit</h2>
      <span aria-hidden="true" className="mt-2 block h-[2px] w-14 rounded-full bg-ice" />
      <p className="mt-2.5 max-w-2xl text-sm leading-6 text-ink/65 dark:text-white/65">
        Novel gratis yang diterbitkan buat sesama member AKSPEN RUSA.
      </p>
      {stats && novels !== null && novels.length > 0 && (
        <dl className="mt-4 grid max-w-lg grid-cols-4 gap-2 border-y border-ink/10 py-3.5 text-center dark:border-white/10">
          {[
            { label: "Novel", value: formatCompactCount(stats.novelsCount) },
            { label: "Dibaca", value: formatCompactCount(stats.readsCount) },
            { label: "Suka", value: formatCompactCount(stats.likesCount) },
            { label: "Rating", value: rating },
          ].map((stat) => (
            <div key={stat.label} className="min-w-0">
              <dd className="truncate text-[17px] font-extrabold tabular-nums text-ink dark:text-white">
                {stat.value}
              </dd>
              <dt className="mt-0.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-ink/55 dark:text-white/55">
                {stat.label}
              </dt>
            </div>
          ))}
        </dl>
      )}
      {novels === null ? (
        <div aria-busy="true" className="mt-5 grid grid-cols-2 gap-x-3.5 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">
          <span className="sr-only" role="status">
            Memuat novel…
          </span>
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} aria-hidden="true">
              <div className="aks-skeleton aspect-[2/3] w-full rounded-2xl" />
              <div className="aks-skeleton mt-2.5 h-4 w-4/5" />
            </div>
          ))}
        </div>
      ) : novels.length === 0 ? (
        <div className="aks-empty mt-5">
          <p className="aks-empty-title">Belum ada novel yang terbit.</p>
          <p className="aks-empty-sub">
            Terbitkan karya dari Studio Sastra biar member lain bisa
            membacanya gratis.
          </p>
          <Link href="/studio/writer" className="aks-btn-primary mt-4">
            Buka Studio Sastra
          </Link>
        </div>
      ) : (
        <div className="aks-stagger mt-5 grid grid-cols-2 gap-x-3.5 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">
          {novels.map((novel) => (
            <AkspenNovelCard key={novel.id} novel={novel} />
          ))}
        </div>
      )}
    </section>
  );
}
