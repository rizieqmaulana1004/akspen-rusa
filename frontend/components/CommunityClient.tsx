"use client";

// Komunitas (/komunitas): public community feed — composer on top
// (text, image with preview, attach a novel via catalogue search),
// post cards, load-more pagination, ?post=<id> deep
// link that opens and highlights that post. Guests read everything;
// posting asks them to log in. Flat ice blue, no gradients.

import Link from "@/components/LocaleLink";
import { useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { PostAvatar, PostCard } from "@/components/PostCard";
import { NovelCover } from "@/components/NovelCover";
import { ApiError, fetchNovels, isAdminRole, searchNovels } from "@/lib/api";
import { fetchCoinEvents, type CoinEvent } from "@/lib/coinsApi";
import { useAuth } from "@/lib/auth";
import { formatCount, formatDecimal, genreLabel, useI18n } from "@/lib/i18n";
import { withLocale } from "@/lib/locale";
import { likeRatingOf, type Novel } from "@/lib/mock";
import {
  isPostRateLimited,
  mergePostPage,
  postImageProblem,
  type CommunityPost,
  type PostKind,
} from "@/lib/posts";
import { createPost, fetchPost, fetchPosts, uploadPostImage } from "@/lib/postsApi";
import { newFeedSeed } from "@/lib/feedRank";

const PAGE_SIZE = 20;

function ComposerIcon({ d }: { d: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-5 w-5 shrink-0"
    >
      <path d={d} />
    </svg>
  );
}

function FeedSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} aria-busy="true" className="space-y-4">
      <span className="sr-only">{label}</span>
      {[0, 1, 2].map((i) => (
        <div key={i} aria-hidden="true" className="aks-card aks-card-pad">
          <div className="flex items-center gap-3">
            <div className="aks-skeleton h-10 w-10 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1">
              <div className="aks-skeleton h-4 w-36 max-w-full" />
              <div className="aks-skeleton mt-1.5 h-3.5 w-24 max-w-full" />
            </div>
          </div>
          <div className="aks-skeleton mt-4 h-4 w-full" />
          <div className="aks-skeleton mt-2 h-4 w-5/6" />
          <div className="aks-skeleton mt-2 h-4 w-2/3" />
        </div>
      ))}
    </div>
  );
}

export function CommunityClient() {
  const { t, lang } = useI18n();
  const { user, loading: authLoading } = useAuth();
  const searchParams = useSearchParams();
  const deepPostId = searchParams.get("post");

  const [posts, setPosts] = useState<CommunityPost[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState(false);
  const [deepMissing, setDeepMissing] = useState(false);
  // Desktop sidebar (lg+ only): trending novels + active events,
  // real data, best-effort — failures just hide the block.
  const [sidebarNovels, setSidebarNovels] = useState<Novel[]>([]);
  const [sidebarEvents, setSidebarEvents] = useState<CoinEvent[]>([]);
  // Feed rows fetched so far (excludes a pinned deep-link post and
  // freshly composed posts) — the pagination offset.
  const [feedOffset, setFeedOffset] = useState(0);

  // Composer state
  const [body, setBody] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [uploadedImageUrl, setUploadedImageUrl] = useState<string | null>(null);
  const [attachedNovel, setAttachedNovel] = useState<Novel | null>(null);
  const [novelPanelOpen, setNovelPanelOpen] = useState(false);
  const [novelQuery, setNovelQuery] = useState("");
  const [novelResults, setNovelResults] = useState<Novel[] | null>(null);
  const [novelSearching, setNovelSearching] = useState(false);
  const [novelSearchError, setNovelSearchError] = useState(false);
  const [posting, setPosting] = useState(false);
  const [postKind, setPostKind] = useState<PostKind>("post");
  const [isAdult, setIsAdult] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerError, setComposerError] = useState("");
  const [composerNotice, setComposerNotice] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const feedRequestRef = useRef(0);
  // Seed variasi feed: baru tiap refresh/muat ulang, sama selama
  // pagination satu sesi supaya tidak duplikat/lompat.
  const feedSeedRef = useRef("");
  const novelSearchRef = useRef(0);

  const loadFirst = useCallback(
    async (deepId: string | null) => {
      const request = ++feedRequestRef.current;
      feedSeedRef.current = newFeedSeed();
      setPosts(null);
      setLoadError(false);
      setMoreError(false);
      setDeepMissing(false);
      try {
        const [page, deepPost] = await Promise.all([
          fetchPosts({
            limit: PAGE_SIZE,
            offset: 0,
            seed: feedSeedRef.current,
          }),
          deepId
            ? fetchPost(deepId).catch((err: unknown) => {
                if (err instanceof ApiError && err.status === 404) return null;
                throw err;
              })
            : Promise.resolve(null),
        ]);
        if (feedRequestRef.current !== request) return;
        let items = page.items;
        if (deepId) {
          if (deepPost) {
            items = mergePostPage([deepPost], items);
          } else {
            setDeepMissing(true);
          }
        }
        setPosts(items);
        setFeedOffset(page.items.length);
        setHasMore(page.hasMore);
      } catch {
        if (feedRequestRef.current !== request) return;
        setLoadError(true);
        setPosts([]);
      }
    },
    [],
  );

  useEffect(() => {
    void loadFirst(deepPostId);
  }, [loadFirst, deepPostId]);

  useEffect(() => {
    let alive = true;
    fetchNovels({ sort: "popular", limit: 5 })
      .then((novels) => {
        if (alive) setSidebarNovels(novels.slice(0, 5));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!user || isAdminRole(user.role)) return;
    let alive = true;
    fetchCoinEvents({
      status: "ongoing",
      audience: "reader",
      sort: "ending",
      limit: 10,
      offset: 0,
    })
      .then((page) => {
        if (alive) setSidebarEvents(page.events);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [user]);

  // Debounced novel search for the attach panel. Sequence-guarded:
  // a slow earlier query must never overwrite a newer one's results
  // (or clear its searching state).
  useEffect(() => {
    if (!novelPanelOpen) return;
    const q = novelQuery.trim();
    if (!q) {
      novelSearchRef.current += 1;
      setNovelResults(null);
      setNovelSearchError(false);
      setNovelSearching(false);
      return;
    }
    setNovelSearching(true);
    const seq = ++novelSearchRef.current;
    const timer = window.setTimeout(() => {
      searchNovels(q)
        .then((result) => {
          if (novelSearchRef.current !== seq) return;
          setNovelResults(result.novels);
          setNovelSearchError(false);
        })
        .catch(() => {
          if (novelSearchRef.current === seq) setNovelSearchError(true);
        })
        .finally(() => {
          if (novelSearchRef.current === seq) setNovelSearching(false);
        });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [novelPanelOpen, novelQuery]);

  useEffect(
    () => () => {
      if (imagePreview) URL.revokeObjectURL(imagePreview);
    },
    [imagePreview],
  );

  async function loadMore() {
    if (!posts || loadingMore) return;
    setLoadingMore(true);
    setMoreError(false);
    try {
      const page = await fetchPosts({
        limit: PAGE_SIZE,
        offset: feedOffset,
        seed: feedSeedRef.current,
      });
      setFeedOffset((prev) => prev + page.items.length);
      setPosts((prev) => mergePostPage(prev ?? [], page.items));
      setHasMore(page.hasMore);
    } catch {
      setMoreError(true);
    } finally {
      setLoadingMore(false);
    }
  }

  function pickImage(file: File | null) {
    setComposerError("");
    if (!file) return;
    const problem = postImageProblem(file);
    if (problem === "type") return setComposerError(t["post.imageTypeError"]);
    if (problem === "size") return setComposerError(t["post.imageTooLarge"]);
    setImageFile(file);
    setUploadedImageUrl(null);
    setImagePreview(URL.createObjectURL(file));
  }

  function removeImage() {
    setImageFile(null);
    setUploadedImageUrl(null);
    setImagePreview(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function submitPost(e: FormEvent) {
    e.preventDefault();
    if (posting) return;
    if (!body.trim() && !imageFile && !attachedNovel) {
      setComposerOpen(true);
      setComposerError(t["post.emptyBody"]);
      return;
    }
    if (postKind !== "post" && !imageFile && !uploadedImageUrl) {
      setComposerOpen(true);
      setComposerError(t["post.fanworkImageRequired"]);
      return;
    }
    if (postKind !== "post" && !attachedNovel) {
      setComposerOpen(true);
      setComposerError(t["post.fanworkNovelRequired"]);
      setNovelPanelOpen(true);
      return;
    }
    setPosting(true);
    setComposerError("");
    setComposerNotice("");
    try {
      let imageUrl = uploadedImageUrl;
      if (imageFile && !imageUrl) {
        try {
          imageUrl = await uploadPostImage(imageFile);
          setUploadedImageUrl(imageUrl);
        } catch (err) {
          setComposerError(
            isPostRateLimited(err)
              ? t["post.rateLimited"]
              : t["post.imageUploadError"],
          );
          return;
        }
      }
      const post = await createPost({
        body: body.trim(),
        imageUrl,
        novelSlug: attachedNovel?.slug ?? null,
        kind: postKind,
        isAdult: isAdult && imageUrl !== null,
      });
      setPosts((prev) => mergePostPage([post], prev ?? []));
      setBody("");
      removeImage();
      setPostKind("post");
      setIsAdult(false);
      setAttachedNovel(null);
      setNovelPanelOpen(false);
      setNovelQuery("");
      setComposerNotice(t["post.posted"]);
      setComposerOpen(false);
    } catch (err) {
      setComposerError(
        isPostRateLimited(err) ? t["post.rateLimited"] : t["post.postError"],
      );
    } finally {
      setPosting(false);
    }
  }

  const isStaff = isAdminRole(user?.role);
  // Composer pill (A): collapsed pill row, expands on focus/attach
  // for long writing + attachments. Content forces it open.
  const composerExpanded =
    composerOpen ||
    postKind !== "post" ||
    isAdult ||
    body.length > 0 ||
    imagePreview !== null ||
    attachedNovel !== null ||
    novelPanelOpen ||
    composerError !== "" ||
    composerNotice !== "";
  const attachButtons = (
    <>
      <button
        type="button"
        onClick={() => {
          setComposerOpen(true);
          fileInputRef.current?.click();
        }}
        aria-label={t["post.addImage"]}
        title={t["post.addImage"]}
        className={`aks-icon-btn shrink-0 h-11 w-11`}
      >
        <ComposerIcon d="M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm4 4a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm-5 10 5-6 3 3.5L15 12l6 7" />
      </button>
      <button
        type="button"
        onClick={() => {
          setComposerOpen(true);
          setNovelPanelOpen((v) => !v);
        }}
        aria-expanded={novelPanelOpen}
        aria-label={t["post.attachNovel"]}
        title={t["post.attachNovel"]}
        className={`aks-icon-btn shrink-0 h-11 w-11 ${novelPanelOpen ? "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright" : ""}`}
      >
        <ComposerIcon d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" />
      </button>
    </>
  );


  const sidebarContest = sidebarEvents.find(
    (event) => event.type === "fansart_contest",
  );
  const sidebarOtherEvents = sidebarEvents
    .filter((event) => event.id !== sidebarContest?.id)
    .slice(0, 3);
  const sidebarDaysLeft = (event: CoinEvent): string => {
    const end = new Date(event.endsAt).getTime();
    if (Number.isNaN(end)) return "";
    const days = Math.ceil((end - Date.now()) / 86_400_000);
    return days > 0
      ? t["ev.daysLeft"].replace("{days}", formatCount(days, lang))
      : "";
  };
  const sidebarEventTitle = (event: CoinEvent): string =>
    (lang === "id" ? event.titleId : event.titleEn) || event.titleId;
  const rankColor = ["text-[#d99a00]", "text-[#8b98a5]", "text-[#b06a35]"];

  const desktopSidebar = (
    <aside className="sticky top-24 hidden min-w-0 space-y-4 lg:block">
      {sidebarContest && (
        <div className="aks-card aks-card-pad">
          <p className="text-[11px] font-extrabold tracking-[0.14em] text-ice-deep dark:text-ice-bright">
            {t["ev.contestFansart"]}
          </p>
          <h2 className="mt-1 break-words font-reader text-[17px] font-bold leading-snug text-ink dark:text-white">
            {sidebarEventTitle(sidebarContest)}
          </h2>
          <p className="aks-meta mt-1">
            {t["cn.eventReward"].replace(
              "{coins}",
              formatCount(sidebarContest.rewardCoins, lang),
            )}
            {sidebarDaysLeft(sidebarContest)
              ? ` · ${sidebarDaysLeft(sidebarContest)}`
              : ""}
          </p>
          <Link
            href={`/acara?event=${encodeURIComponent(sidebarContest.id)}`}
            className="mt-2 inline-flex min-h-[44px] items-center text-sm font-bold text-ice-deep hover:underline dark:text-ice-bright"
          >
            {t["ev.viewRanking"]} ›
          </Link>
        </div>
      )}
      {sidebarNovels.length > 0 && (
        <div className="aks-card aks-card-pad">
          <h2 className="font-reader text-[17px] font-bold leading-snug text-ink dark:text-white">
            {t["post.trendingNovels"]}
          </h2>
          <div aria-hidden="true" className="mt-2 h-[2px] w-14 rounded-full bg-ice" />
          <ol className="mt-3 space-y-1">
            {sidebarNovels.map((novel, index) => (
              <li key={novel.id}>
                <Link
                  href={`/novel/${novel.id}`}
                  className="flex min-h-[52px] min-w-0 items-center gap-3 rounded-xl px-2 py-1.5 transition-colors hover:bg-ink/[0.04] dark:hover:bg-white/[0.06]"
                >
                  <span
                    className={`w-5 shrink-0 text-center text-lg font-extrabold tabular-nums ${rankColor[index] ?? "text-ink/40 dark:text-white/40"}`}
                  >
                    {index + 1}
                  </span>
                  <NovelCover
                    title={novel.title}
                    author={novel.author.displayName}
                    genre={genreLabel(t, novel.genre)}
                    coverUrl={novel.coverUrl}
                    coverTone=""
                    compact
                    className="aspect-[2/3] w-[32px] shrink-0"
                  />
                  <span className="min-w-0 grow basis-0">
                    <span className="block truncate text-sm font-bold text-ink dark:text-white">
                      {novel.title}
                    </span>
                    <span className="aks-meta block truncate">
                      {`${novel.author.displayName} · ${formatCount(novel.readsCount, lang)} ${t.readersLabel.toLowerCase()}`}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </div>
      )}
      {sidebarOtherEvents.length > 0 && (
        <div className="aks-card aks-card-pad">
          <h2 className="font-reader text-[17px] font-bold leading-snug text-ink dark:text-white">
            {t["post.activeEvents"]}
          </h2>
          <div aria-hidden="true" className="mt-2 h-[2px] w-14 rounded-full bg-ice" />
          <ul className="mt-2 divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
            {sidebarOtherEvents.map((event) => (
              <li key={event.id}>
                <Link
                  href={`/acara?event=${encodeURIComponent(event.id)}`}
                  className="flex min-h-[52px] min-w-0 items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-ink/[0.04] dark:hover:bg-white/[0.06]"
                >
                  <span className="min-w-0 grow basis-0">
                    <span className="block truncate text-sm font-bold text-ink dark:text-white">
                      {sidebarEventTitle(event)}
                    </span>
                    <span className="aks-meta block truncate">
                      {t["cn.eventReward"].replace(
                        "{coins}",
                        formatCount(event.rewardCoins, lang),
                      )}
                      {sidebarDaysLeft(event)
                        ? ` · ${sidebarDaysLeft(event)}`
                        : ""}
                    </span>
                  </span>
                  <span aria-hidden="true" className="shrink-0 text-ink/35 dark:text-white/35">
                    ›
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </aside>
  );

  return (
    <div className="mx-auto w-full max-w-[680px] min-w-0 py-6 sm:py-10 lg:max-w-[1120px]">
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-8">
        <div className="min-w-0">
      {/* Composer / guest invitation */}
      {authLoading ? (
        <div
          aria-hidden="true"
          className="flex items-center gap-3 rounded-full border border-ink/10 bg-white p-2 pl-3 shadow-card dark:border-white/10 dark:bg-graphite-surface"
        >
          <div className="aks-skeleton h-9 w-9 shrink-0 rounded-full" />
          <div className="aks-skeleton h-9 min-w-0 flex-1 rounded-full" />
        </div>
      ) : user && !isStaff ? (
        <form
          onSubmit={submitPost}
          onBlur={(e) => {
            // Collapse back to the pill once focus leaves an
            // empty composer (attachments/panel keep it open).
            if (
              !e.currentTarget.contains(e.relatedTarget as Node | null) &&
              !body &&
              !imagePreview &&
              !attachedNovel &&
              !novelPanelOpen
            ) {
              setComposerOpen(false);
              setComposerNotice("");
              setComposerError("");
            }
          }}
          className={
            composerExpanded
              ? "aks-card aks-card-pad rounded-2xl shadow-card"
              : "rounded-full border border-ink/10 bg-white p-2 pl-3 shadow-card dark:border-white/10 dark:bg-graphite-surface sm:pl-4"
          }
        >
          <div
            className={`flex min-w-0 gap-2 sm:gap-3 ${
              composerExpanded ? "items-start" : "items-center"
            }`}
          >
            <PostAvatar
              name={user.displayName}
              avatarUrl={user.avatarUrl ?? null}
              className={composerExpanded ? "h-10 w-10 text-sm" : "h-8 w-8 text-xs sm:h-9 sm:w-9"}
            />
            <label className="min-w-0 flex-1">
              <span className="sr-only">{t["post.composerLabel"]}</span>
              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                onFocus={() => setComposerOpen(true)}
                placeholder={t["post.composerPlaceholder"]}
                rows={composerExpanded ? 3 : 1}
                maxLength={2000}
                className={
                  composerExpanded
                    ? "aks-input mt-0 resize-y"
                    : "block h-11 w-full min-w-0 resize-none overflow-hidden whitespace-nowrap bg-transparent px-1 py-2 text-[15px] leading-7 text-ink outline-none [text-overflow:ellipsis] placeholder:text-ink/40 dark:text-white dark:placeholder:text-white/40"
                }
              />
            </label>
            {!composerExpanded && (
              <>
                {attachButtons}
                <button
                  type="submit"
                  disabled={posting}
                  className="aks-btn-primary shrink-0 rounded-full px-3 sm:px-4"
                >
                  {posting ? t["post.posting"] : t["post.postButton"]}
                </button>
              </>
            )}
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            aria-label={t["post.addImage"]}
            onChange={(e) => pickImage(e.target.files?.[0] ?? null)}
          />

          {composerExpanded && (
            <div className="mt-3">
              <div
                role="group"
                aria-label={t["post.kindLabel"]}
                className="flex flex-wrap gap-2"
              >
                {(
                  [
                    ["post", t["post.kindPost"]],
                    ["fansart", t["post.kindFansart"]],
                    ["cosplay", t["post.kindCosplay"]],
                  ] as [PostKind, string][]
                ).map(([kind, label]) => (
                  <button
                    key={kind}
                    type="button"
                    aria-pressed={postKind === kind}
                    onClick={() => setPostKind(kind)}
                    className={`min-h-[44px] rounded-full px-4 text-sm font-bold transition-colors ${
                      postKind === kind
                        ? "bg-ice-deep text-white dark:bg-ice dark:text-graphite"
                        : "border border-ink/15 text-ink/70 hover:border-ice-deep/50 dark:border-white/15 dark:text-white/70"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {postKind !== "post" && (
                <p className="aks-meta mt-2">{t["post.fanworkHint"]}</p>
              )}
              <label className="mt-3 flex min-h-[44px] cursor-pointer items-start gap-3 rounded-xl border border-ink/10 px-3.5 py-3 dark:border-white/10">
                <input
                  type="checkbox"
                  checked={isAdult}
                  onChange={(e) => setIsAdult(e.target.checked)}
                  className="mt-0.5 h-5 w-5 shrink-0 accent-[#0369a1]"
                />
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-ink dark:text-white">
                    {t["post.adultToggle"]}
                  </span>
                  <span className="aks-meta block">
                    {t["post.adultToggleHint"]}
                  </span>
                </span>
              </label>
            </div>
          )}

          {imagePreview && (
            <div className="relative mt-3 overflow-hidden rounded-lg border border-ink/10 dark:border-white/10">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imagePreview}
                alt={t["post.imageAlt"]}
                className="max-h-[360px] w-full object-cover"
              />
              <button
                type="button"
                onClick={removeImage}
                aria-label={t["post.removeImage"]}
                className="absolute right-2 top-2 flex h-10 w-10 items-center justify-center rounded-full bg-ink/70 text-white transition hover:bg-ink/85"
              >
                <ComposerIcon d="M6 6l12 12M18 6L6 18" />
              </button>
            </div>
          )}

          {attachedNovel && (
            <div className="mt-3 flex min-w-0 items-center gap-3 rounded-2xl border border-ink/10 bg-white p-3 shadow-card dark:border-white/10 dark:bg-graphite">
              <NovelCover
                title={attachedNovel.title}
                author={attachedNovel.author.displayName}
                genre={genreLabel(t, attachedNovel.genre)}
                coverUrl={attachedNovel.coverUrl}
                coverTone=""
                compact
                className="aspect-[2/3] w-[44px] shrink-0"
              />
              <span className="min-w-0 grow basis-0">
                <span className="aks-kicker block uppercase tracking-[0.1em] text-ice-deep dark:text-ice-bright">
                  {t["post.attachedNovel"]}
                </span>
                <span className="mt-0.5 block truncate text-sm font-bold text-ink dark:text-white">
                  {attachedNovel.title}
                </span>
                <span className="aks-meta block truncate">
                  {[
                    attachedNovel.author.displayName,
                    genreLabel(t, attachedNovel.genre),
                    likeRatingOf(attachedNovel) !== null
                      ? `★ ${formatDecimal(likeRatingOf(attachedNovel) as number, lang)}`
                      : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setAttachedNovel(null)}
                aria-label={t["post.removeNovel"]}
                className="aks-icon-btn shrink-0"
              >
                <ComposerIcon d="M6 6l12 12M18 6L6 18" />
              </button>
            </div>
          )}

          {novelPanelOpen && !attachedNovel && (
            <div className="mt-3 rounded-lg border border-ink/10 p-3 dark:border-white/10">
              <input
                type="search"
                value={novelQuery}
                onChange={(e) => setNovelQuery(e.target.value)}
                placeholder={t["post.novelSearchPlaceholder"]}
                aria-label={t["post.novelSearchLabel"]}
                className="aks-input mt-0"
              />
              {novelSearching && (
                <p className="aks-meta mt-2">{t["post.novelSearching"]}</p>
              )}
              {novelSearchError && (
                <p role="alert" className="mt-2 text-sm font-medium text-danger dark:text-danger-bright">
                  {t["post.novelSearchError"]}
                </p>
              )}
              {novelResults !== null && !novelSearching && (
                novelResults.length === 0 ? (
                  <p className="aks-meta mt-2">{t["post.novelSearchEmpty"]}</p>
                ) : (
                  <ul className="mt-2 max-h-[320px] divide-y divide-ink/[0.07] overflow-y-auto dark:divide-white/[0.07]">
                    {novelResults.map((novel) => (
                      <li key={novel.slug}>
                        <button
                          type="button"
                          onClick={() => {
                            setAttachedNovel(novel);
                            setNovelPanelOpen(false);
                          }}
                          className="flex min-h-[52px] w-full min-w-0 items-center gap-3 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-ink/[0.04] dark:hover:bg-white/[0.06]"
                        >
                          <NovelCover
                            title={novel.title}
                            author={novel.author.displayName}
                            genre={genreLabel(t, novel.genre)}
                            coverUrl={novel.coverUrl}
                            coverTone=""
                            compact
                            className="aspect-[2/3] w-[32px] shrink-0"
                          />
                          <span className="min-w-0 grow basis-0">
                            <span className="block truncate text-sm font-bold text-ink dark:text-white">
                              {novel.title}
                            </span>
                            <span className="aks-meta block truncate">
                              {novel.author.displayName}
                            </span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )
              )}
            </div>
          )}

          <div aria-live="polite">
            {composerError && (
              <p role="alert" className="mt-3 text-sm font-medium text-danger dark:text-danger-bright">
                {composerError}
              </p>
            )}
            {composerNotice && (
              <p className="mt-3 text-sm font-medium text-ice-deep dark:text-ice-bright">
                {composerNotice}
              </p>
            )}
          </div>

          {composerExpanded && (
            <div className="mt-3 flex flex-wrap items-center gap-1 border-t border-ink/[0.08] pt-3 dark:border-white/10">
              {attachButtons}
              {body.length > 1600 && (
                <span
                  aria-live="polite"
                  className={`ml-auto shrink-0 text-[12px] tabular-nums ${
                    body.length >= 2000
                      ? "font-bold text-danger dark:text-danger-bright"
                      : "text-ink/45 dark:text-white/45"
                  }`}
                >
                  {body.length}/2000
                </span>
              )}
              <button
                type="submit"
                disabled={posting}
                className={`aks-btn-primary shrink-0 rounded-full px-5 ${body.length > 1600 ? "" : "ml-auto"}`}
              >
                {posting ? t["post.posting"] : t["post.postButton"]}
              </button>
            </div>
          )}
        </form>
      ) : (
        !isStaff && (
          <div className="aks-card aks-card-pad flex flex-wrap items-center gap-3">
            <p className="min-w-0 flex-1 text-[15px] font-medium leading-6 text-ink/80 dark:text-white/80">
              {t["post.loginToPost"]}
            </p>
            <Link
              href={`/login?next=${encodeURIComponent(withLocale("/komunitas", lang))}`}
              className="aks-btn-primary shrink-0"
            >
              {t.login}
            </Link>
          </div>
        )
      )}

      {/* Feed */}
      <div className="mt-4">
        {deepMissing && (
          <p
            role="status"
            className="mb-4 rounded-lg border border-warning/40 bg-warning-soft px-4 py-3 text-sm font-medium leading-6 text-warning dark:border-warning-bright/40 dark:bg-warning/10 dark:text-warning-bright"
          >
            {t["post.notFound"]}
          </p>
        )}
        {posts === null ? (
          <FeedSkeleton label={t["post.loading"]} />
        ) : loadError ? (
          <div className="aks-empty">
            <p className="aks-empty-title">{t["post.loadError"]}</p>
            <button
              type="button"
              onClick={() => void loadFirst(deepPostId)}
              className="aks-btn-secondary mt-4"
            >
              {t.retry}
            </button>
          </div>
        ) : posts.length === 0 ? (
          <div className="aks-empty">
            <p className="aks-empty-title">{t["post.feedEmpty"]}</p>
            <p className="aks-empty-sub">{t["post.feedEmptyHint"]}</p>
          </div>
        ) : (
          <>
            <div className="aks-stagger space-y-4">
              {posts.map((post) => (
                <PostCard
                  key={post.id}
                  post={post}
                  highlighted={post.id === deepPostId}
                  defaultCommentsOpen={post.id === deepPostId}
                  onDeleted={(id) =>
                    setPosts((prev) => (prev ?? []).filter((p) => p.id !== id))
                  }
                />
              ))}
            </div>
            {moreError && (
              <p role="alert" className="mt-4 text-center text-sm font-medium text-danger dark:text-danger-bright">
                {t["post.loadError"]}
              </p>
            )}
            {hasMore && (
              <div className="mt-5 text-center">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => void loadMore()}
                  className="aks-btn-secondary"
                >
                  {loadingMore ? t["post.loadingMore"] : t["post.loadMore"]}
                </button>
              </div>
            )}
          </>
        )}
      </div>
        </div>
        {desktopSidebar}
      </div>
    </div>
  );
}
