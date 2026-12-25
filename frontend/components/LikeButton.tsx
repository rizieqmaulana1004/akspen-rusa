"use client";

// Novel like button (Maulana, 2026-12-13): heart + count, optimistic
// toggle with rollback on error, pop animation on like. Logged-out
// clicks go to login (returning to the current page). A session-level
// cache keeps the count/liked state consistent when the same novel is
// shown again (e.g. hero slide after liking on the detail page)
// even though the underlying list data is stale.
//
// Rating display is like-based: (likes/readers)*5 on a 5-point scale
// (92% -> 4.6), supplied as like_rating / rating_percent on novels.

import { usePathname, useRouter } from "next/navigation";
import { useStudioHost } from "@/components/useStudioHost";
import { useEffect, useState } from "react";
import { setNovelLike } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatCount, formatDecimal, useI18n, type UiLanguage } from "@/lib/i18n";
import { likeRatingOf } from "@/lib/mock";

export { likeRatingOf };

export function HeartIcon({
  filled = false,
  className = "h-5 w-5",
}: {
  filled?: boolean;
  className?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3.4 1-4.5 2.5C10.9 4 9.3 3 7.5 3A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z" />
    </svg>
  );
}

// Callers that have `lang` should pass it; the document-lang fallback
// (kept in sync by I18nProvider) keeps older call sites locale-correct:
// ID shows a decimal comma ("4,6"), EN a decimal point ("4.6").
function resolveLang(lang?: UiLanguage): UiLanguage {
  if (lang) return lang;
  if (typeof document !== "undefined" && document.documentElement.lang === "en") {
    return "en";
  }
  return "id";
}

/** "4,6" (id) / "4.6" (en) like rating, or null when it should be hidden. */
export function formatLikeRating(
  novel: {
    likeRating: number | null;
    ratingPercent: number | null;
  },
  lang?: UiLanguage,
): string | null {
  const rating = likeRatingOf(novel);
  return rating === null ? null : formatDecimal(rating, resolveLang(lang));
}

/** "92" / "91,7" (id) / "91.7" (en) — percent, at most one decimal. */
export function formatRatingPercent(percent: number, lang?: UiLanguage): string {
  const trimmed = Number.parseFloat(percent.toFixed(1));
  return Number.isInteger(trimmed)
    ? String(trimmed)
    : formatDecimal(trimmed, resolveLang(lang));
}

const likeCache = new Map<string, { likesCount: number; likedByMe: boolean }>();
// Semua tombol suka novel yang sama (tiap bab di reader, pill bawah,
// detail) sinkron seketika, bukan cuma yang diklik.
const likeListeners = new Map<string, Set<(v: { likesCount: number; likedByMe: boolean }) => void>>();
function publishLike(key: string, value: { likesCount: number; likedByMe: boolean }) {
  likeCache.set(key, value);
  likeListeners.get(key)?.forEach((fn) => fn(value));
}

export function LikeButton({
  slug,
  initialLikes,
  initialLiked,
  className = "",
  compact = false,
  iconOnly = false,
}: {
  slug: string;
  initialLikes: number;
  initialLiked: boolean;
  className?: string;
  /** Social row: heart + count, no pill chrome. */
  iconOnly?: boolean;
  /** Heart + count only, sized to sit in an action row (quick-view
      modal) instead of a wide labelled pill. */
  compact?: boolean;
}) {
  const { t, lang } = useI18n();
  const { user, loading } = useAuth();
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();
  const pathname = usePathname();
  // Cache is per-user: likedByMe must never leak across accounts
  // sharing one browser session.
  const cacheKey = `${user?.id ?? "anon"}:${slug}`;
  const cached = likeCache.get(cacheKey);
  const [likes, setLikes] = useState(cached?.likesCount ?? initialLikes);
  const [liked, setLiked] = useState(cached?.likedByMe ?? initialLiked);
  useEffect(() => {
    const entry = likeCache.get(cacheKey);
    setLikes(entry?.likesCount ?? initialLikes);
    setLiked(entry?.likedByMe ?? initialLiked);
    const fn = (v: { likesCount: number; likedByMe: boolean }) => {
      setLikes(v.likesCount);
      setLiked(v.likedByMe);
    };
    if (!likeListeners.has(cacheKey)) likeListeners.set(cacheKey, new Set());
    likeListeners.get(cacheKey)!.add(fn);
    return () => {
      likeListeners.get(cacheKey)?.delete(fn);
    };
    // Only re-sync when the account (or novel) changes, not on every
    // stale list-data re-render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [popKey, setPopKey] = useState(0);

  async function onToggle() {
    if (busy) return;
    if (!loading && !user) {
      router.push(localizedHref(`/login?next=${encodeURIComponent(pathname ?? "/")}`));
      return;
    }
    const nextLiked = !liked;
    const prevLikes = likes;
    const prevLiked = liked;
    // Optimistic update; rolled back if the API call fails.
    publishLike(cacheKey, {
      likesCount: Math.max(0, prevLikes + (nextLiked ? 1 : -1)),
      likedByMe: nextLiked,
    });
    if (nextLiked) setPopKey((k) => k + 1);
    setError(false);
    setBusy(true);
    try {
      const result = await setNovelLike(slug, nextLiked);
      publishLike(cacheKey, result);
    } catch {
      publishLike(cacheKey, { likesCount: prevLikes, likedByMe: prevLiked });
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className={`inline-flex flex-col items-start gap-1 ${className}`}>
      <button
        type="button"
        onClick={() => void onToggle()}
        disabled={busy}
        aria-pressed={liked}
        aria-label={`${liked ? t.likedNovel : t.likeNovel} — ${t.likesCount.replace("{count}", String(likes))}`}
        title={!user && !loading ? t.likeLoginPrompt : liked ? t.likedNovel : t.likeNovel}
        className={
          iconOnly
            ? `inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-full px-2 text-sm font-semibold tabular-nums transition duration-200 active:scale-[0.97] disabled:opacity-60 ${
                liked
                  ? "text-danger dark:text-danger-bright"
                  : "text-ink/70 hover:text-danger dark:text-danger-bright dark:text-white/70 dark:hover:text-danger-bright"
              }`
            : `inline-flex min-h-[44px] items-center gap-1.5 rounded-lg text-sm font-semibold ring-1 transition duration-200 active:scale-[0.97] disabled:opacity-60 ${
                compact ? "px-3" : "gap-2 px-4"
              } ${
                liked
                  ? "bg-ice-soft text-ice-deep ring-ice-deep/40 dark:bg-ice/15 dark:text-ice-bright dark:ring-ice-bright/40"
                  : "bg-white text-ink/75 ring-ice-deep/25 hover:text-ice-deep hover:ring-ice-deep/50 dark:bg-graphite-surface dark:text-white/75 dark:ring-white/20 dark:hover:text-ice-bright dark:hover:ring-ice-bright/50"
              }`
        }
      >
        <span key={popKey} className={popKey > 0 && liked ? "aks-coin-pop inline-flex" : "inline-flex"}>
          <HeartIcon filled={liked} className={compact ? "h-[18px] w-[18px]" : "h-5 w-5"} />
        </span>
        {compact || iconOnly
          ? formatCount(likes, lang)
          : `${formatCount(likes, lang)} ${liked ? t.likedNovel : t.likesLabel}`}
      </button>
      {error && (
        <span role="alert" className="text-xs font-semibold text-danger dark:text-danger-bright">
          {t.likeError}
        </span>
      )}
    </span>
  );
}
