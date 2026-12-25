"use client";

// "Postingan" section on the public profile: this author's
// community posts (GET /posts?author_id=), same PostCard as the
// Komunitas feed, load-more pagination, honest empty/error states.

import { useCallback, useEffect, useState } from "react";
import { PostCard } from "@/components/PostCard";
import { useI18n } from "@/lib/i18n";
import { mergePostPage, type CommunityPost } from "@/lib/posts";
import { fetchPosts } from "@/lib/postsApi";

const PAGE_SIZE = 10;

export function ProfilePosts({ authorId }: { authorId: string }) {
  const { t } = useI18n();
  const [posts, setPosts] = useState<CommunityPost[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState(false);

  const loadFirst = useCallback(async () => {
    setPosts(null);
    setError(false);
    try {
      const page = await fetchPosts({
        authorId,
        limit: PAGE_SIZE,
        offset: 0,
      });
      setPosts(page.items);
      setOffset(page.items.length);
      setHasMore(page.hasMore);
    } catch {
      setError(true);
      setPosts([]);
    }
  }, [authorId]);

  useEffect(() => {
    void loadFirst();
  }, [loadFirst]);

  async function loadMore() {
    if (loadingMore) return;
    setLoadingMore(true);
    setMoreError(false);
    try {
      const page = await fetchPosts({ authorId, limit: PAGE_SIZE, offset });
      setOffset((prev) => prev + page.items.length);
      setPosts((prev) => mergePostPage(prev ?? [], page.items));
      setHasMore(page.hasMore);
    } catch {
      setMoreError(true);
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <section aria-label={t["post.profilePosts"]} className="mt-12">
      <h2 className="aks-section-title">{t["post.profilePosts"]}</h2>
      {posts === null ? (
        <div
          role="status"
          aria-label={t["post.loading"]}
          aria-busy="true"
          className="mt-4 space-y-4"
        >
          <span className="sr-only">{t["post.loading"]}</span>
          {[0, 1].map((i) => (
            <div key={i} aria-hidden="true" className="aks-card aks-card-pad">
              <div className="flex items-center gap-3">
                <div className="aks-skeleton h-10 w-10 shrink-0 rounded-full" />
                <div className="aks-skeleton h-4 w-36 max-w-full" />
              </div>
              <div className="aks-skeleton mt-4 h-4 w-full" />
              <div className="aks-skeleton mt-2 h-4 w-2/3" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-ink/70 dark:text-white/70">
            {t["post.profileLoadError"]}
          </p>
          <button
            type="button"
            onClick={() => void loadFirst()}
            className="aks-btn-secondary aks-btn-sm"
          >
            {t.retry}
          </button>
        </div>
      ) : posts.length === 0 ? (
        <p className="mt-4 text-sm leading-6 text-ink/55 dark:text-white/55">
          {t["post.profileEmpty"]}
        </p>
      ) : (
        <>
          <div className="mt-4 space-y-4">
            {posts.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                onDeleted={(id) =>
                  setPosts((prev) => (prev ?? []).filter((p) => p.id !== id))
                }
              />
            ))}
          </div>
          {moreError && (
            <p role="alert" className="mt-4 text-sm font-medium text-danger dark:text-danger-bright">
              {t["post.profileLoadError"]}
            </p>
          )}
          {hasMore && (
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => void loadMore()}
              className="aks-btn-secondary mt-5"
            >
              {loadingMore ? t["post.loadingMore"] : t["post.loadMore"]}
            </button>
          )}
        </>
      )}
    </section>
  );
}
