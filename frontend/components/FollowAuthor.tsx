"use client";

// Ikuti penulis (Rizieq, 2026-12-29): ikon orang+ kecil di
// samping label nama penulis (detail novel, card novel,
// komentar) buat ikuti/berhenti mengikuti; tombol
// Ikuti/Mengikuti hanya di profil penulis, tidak ada tombol
// follow besar di detail. Klik ikon toggle: orang+ berubah
// jadi orang✓ (mengikuti). Tamu diarahkan login (next =
// halaman sekarang), karya/profil sendiri tidak menampilkan
// ikon/tombol. State antar-instance penulis yang sama di satu
// halaman disinkronkan lewat event; daftar diikuti dimuat
// sekali per sesi buat permukaan yang payload-nya belum
// membawa following_by_me (mis. komentar).

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import {
  fetchMyFollowing,
  setAuthorFollowing,
} from "@/lib/akspenFollow";
import { useAuth } from "@/lib/auth";
import { formatCompactCount } from "@/lib/compactCount";

const FOLLOW_EVENT = "akspen:author-follow";

interface FollowEventDetail {
  authorId: string;
  following: boolean;
  followerCount: number | null;
}

function broadcastFollow(detail: FollowEventDetail) {
  try {
    window.dispatchEvent(
      new CustomEvent<FollowEventDetail>(FOLLOW_EVENT, { detail }),
    );
  } catch {
    // Event gagal: instance ini tetap benar, yang lain segar
    // saat halaman dimuat ulang.
  }
}

/* Cache daftar diikuti per akun: satu fetch /me/following per
   sesi halaman, dipakai semua ikon. Gagal (endpoint belum
   ada / jaringan) = diam, state jatuh ke props payload. */
let followingCache: {
  userId: string;
  ids: Set<string> | null;
  promise: Promise<Set<string> | null> | null;
} | null = null;

function loadFollowingIds(userId: string): Promise<Set<string> | null> {
  if (followingCache?.userId !== userId) {
    followingCache = { userId, ids: null, promise: null };
  }
  const cache = followingCache;
  if (cache.ids) return Promise.resolve(cache.ids);
  if (!cache.promise) {
    cache.promise = fetchMyFollowing()
      .then((authors) => {
        cache.ids = new Set(authors.map((a) => a.id));
        return cache.ids;
      })
      .catch(() => null)
      .finally(() => {
        cache.promise = null;
      });
  }
  return cache.promise;
}

function noteFollowingId(userId: string, authorId: string, following: boolean) {
  if (followingCache?.userId !== userId || !followingCache.ids) return;
  if (following) followingCache.ids.add(authorId);
  else followingCache.ids.delete(authorId);
}

export interface FollowAuthorState {
  following: boolean;
  followerCount: number | null;
  busy: boolean;
  error: string;
  toggle: () => void;
}

/** State ikuti satu penulis: optimistis, rollback saat gagal,
 *  tamu ke login, sinkron antar-instance. */
export function useFollowAuthor({
  authorId,
  authorName,
  initialFollowing,
  initialFollowerCount,
  onChange,
}: {
  authorId: string;
  authorName: string;
  initialFollowing?: boolean;
  initialFollowerCount?: number | null;
  onChange?: (following: boolean, followerCount: number | null) => void;
}): FollowAuthorState {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [following, setFollowing] = useState(Boolean(initialFollowing));
  const [followerCount, setFollowerCount] = useState<number | null>(
    initialFollowerCount ?? null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Props payload bisa tiba belakangan (detail/profil dimuat
  // async); ikuti props selama pengguna belum toggle sendiri.
  const touchedRef = useRef(false);
  const followingRef = useRef(following);
  followingRef.current = following;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (touchedRef.current) return;
    setFollowing(Boolean(initialFollowing));
  }, [initialFollowing, authorId]);
  useEffect(() => {
    if (touchedRef.current) return;
    setFollowerCount(initialFollowerCount ?? null);
  }, [initialFollowerCount, authorId]);

  // Payload permukaan ini belum tentu membawa following_by_me
  // (komentar tidak, kartu bisa saja tidak): cocokkan dengan
  // daftar diikuti saya (sekali per sesi, gagal = props saja).
  useEffect(() => {
    if (!user || !authorId) return;
    let cancelled = false;
    void loadFollowingIds(user.id).then((ids) => {
      if (cancelled || !ids || touchedRef.current) return;
      setFollowing(ids.has(authorId));
    });
    return () => {
      cancelled = true;
    };
  }, [user, authorId]);

  // Instance lain penulis yang sama toggle: ikut berubah.
  useEffect(() => {
    const onEvent = (event: Event) => {
      const detail = (event as CustomEvent<FollowEventDetail>).detail;
      if (!detail || detail.authorId !== authorId) return;
      if (detail.following === followingRef.current) {
        if (detail.followerCount !== null) {
          setFollowerCount(detail.followerCount);
        }
        return;
      }
      touchedRef.current = true;
      setFollowing(detail.following);
      if (detail.followerCount !== null) {
        setFollowerCount(detail.followerCount);
      }
    };
    window.addEventListener(FOLLOW_EVENT, onEvent);
    return () => window.removeEventListener(FOLLOW_EVENT, onEvent);
  }, [authorId]);

  const toggle = useCallback(() => {
    if (busy || !authorId) return;
    if (!user) {
      if (authLoading) return;
      const next =
        typeof window !== "undefined"
          ? `${window.location.pathname}${window.location.search}`
          : "/";
      router.push(`/login?next=${encodeURIComponent(next)}`);
      return;
    }
    if (user.id === authorId) return;
    const nextFollowing = !followingRef.current;
    const previousCount = followerCount;
    touchedRef.current = true;
    setError("");
    setFollowing(nextFollowing);
    setFollowerCount((count) =>
      count === null ? count : Math.max(0, count + (nextFollowing ? 1 : -1)),
    );
    setBusy(true);
    void setAuthorFollowing(authorId, nextFollowing)
      .then((result) => {
        setFollowing(result.following);
        if (result.followerCount !== null) {
          setFollowerCount(result.followerCount);
        }
        noteFollowingId(user.id, authorId, result.following);
        broadcastFollow({
          authorId,
          following: result.following,
          followerCount: result.followerCount,
        });
        onChangeRef.current?.(result.following, result.followerCount);
      })
      .catch((err: unknown) => {
        // Rollback halus: state balik, pesan lembut di samping
        // ikon/tombol, tanpa error merah besar.
        setFollowing(!nextFollowing);
        setFollowerCount(previousCount);
        if (err instanceof ApiError && err.status === 401) {
          const next =
            typeof window !== "undefined"
              ? `${window.location.pathname}${window.location.search}`
              : "/";
          router.push(`/login?next=${encodeURIComponent(next)}`);
          return;
        }
        setError(
          nextFollowing
            ? `Belum bisa mengikuti ${authorName}. Coba lagi sebentar.`
            : `Belum bisa berhenti mengikuti ${authorName}. Coba lagi sebentar.`,
        );
      })
      .finally(() => setBusy(false));
  }, [authorId, authorName, authLoading, busy, followerCount, router, user]);

  return { following, followerCount, busy, error, toggle };
}

/** Ikon orang+ / orang✓. Garis flat bahasa AppShell. */
export function FollowAuthorIconGlyph({
  following,
  className = "h-[18px] w-[18px]",
}: {
  following: boolean;
  className?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`${className} shrink-0`}
    >
      <circle cx="10" cy="8" r="3.6" />
      <path d="M3.5 20c.6-3.4 3.2-5.2 6.5-5.2 1.5 0 2.9.4 4 1.1" />
      {following ? (
        <path d="m15.5 18.5 2 2 3.5-4" />
      ) : (
        <path d="M18.5 14.5v6M15.5 17.5h6" />
      )}
    </svg>
  );
}

/**
 * Ikon ikuti di samping nama penulis. Tidak tampil untuk
 * karya/profil sendiri atau authorId kosong. onDark untuk
 * header detail (teks putih di atas backdrop cover).
 */
export function FollowAuthorIcon({
  authorId,
  authorName,
  initialFollowing,
  initialFollowerCount,
  onDark = false,
  className = "",
}: {
  authorId: string;
  authorName: string;
  initialFollowing?: boolean;
  initialFollowerCount?: number | null;
  onDark?: boolean;
  className?: string;
}) {
  const { user } = useAuth();
  const { following, busy, error, toggle } = useFollowAuthor({
    authorId,
    authorName,
    initialFollowing,
    initialFollowerCount,
  });
  if (!authorId || (user && user.id === authorId)) return null;
  const label = following
    ? `Berhenti mengikuti ${authorName}`
    : `Ikuti ${authorName}`;
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 ${className}`}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={following}
        title={following ? `Mengikuti ${authorName}` : label}
        disabled={busy}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          toggle();
        }}
        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition active:scale-95 disabled:opacity-60 ${
          following
            ? onDark
              ? "bg-ice-calm text-white hover:bg-ice-deep"
              : "bg-ice-soft text-ice-deep hover:bg-ice/25 dark:bg-ice/15 dark:text-ice-bright dark:hover:bg-ice/25"
            : onDark
              ? "text-white/85 ring-1 ring-inset ring-white/40 hover:text-ice-bright hover:ring-ice-bright"
              : "text-ink/55 ring-1 ring-inset ring-ink/15 hover:text-ice-deep hover:ring-ice-calm/50 dark:text-white/55 dark:ring-white/20 dark:hover:text-ice-bright dark:hover:ring-ice/50"
        }`}
      >
        <FollowAuthorIconGlyph following={following} />
      </button>
      {error && (
        <span role="alert" className="max-w-[180px] text-[11px] font-semibold leading-tight text-red-600 dark:text-red-400">
          {error}
        </span>
      )}
    </span>
  );
}

/**
 * Tombol Ikuti/Mengikuti HANYA di profil penulis, plus jumlah
 * pengikut bila backend mengirimnya. Profil sendiri: tidak
 * tampil (pemanggil juga menjaga, ini lapis kedua).
 */
export function FollowAuthorButton({
  authorId,
  authorName,
  initialFollowing,
  initialFollowerCount,
  className = "",
}: {
  authorId: string;
  authorName: string;
  initialFollowing?: boolean;
  initialFollowerCount?: number | null;
  className?: string;
}) {
  const { user } = useAuth();
  const { following, followerCount, busy, error, toggle } = useFollowAuthor({
    authorId,
    authorName,
    initialFollowing,
    initialFollowerCount,
  });
  if (!authorId || (user && user.id === authorId)) return null;
  return (
    <span className={`inline-flex flex-wrap items-center gap-x-3 gap-y-1.5 ${className}`}>
      <button
        type="button"
        aria-pressed={following}
        disabled={busy}
        onClick={toggle}
        className={
          following
            ? "aks-btn-secondary inline-flex items-center gap-2 !rounded-full"
            : "aks-btn-primary inline-flex items-center gap-2 !rounded-full"
        }
      >
        <FollowAuthorIconGlyph following={following} className="h-5 w-5" />
        {following ? "Mengikuti" : "Ikuti"}
      </button>
      {followerCount !== null && (
        <span className="text-sm font-semibold tabular-nums text-ink/65 dark:text-white/65">
          {`${formatCompactCount(followerCount)} pengikut`}
        </span>
      )}
      {error && (
        <span role="alert" className="text-[13px] font-semibold text-red-600 dark:text-red-400">
          {error}
        </span>
      )}
    </span>
  );
}
