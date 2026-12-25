"use client";

// Studio novels: my-novels list/table and the create-novel form.
// Writing a first book makes you a writer automatically.

import { useRouter } from "next/navigation";
import { useStudioHost } from "@/components/useStudioHost";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { HeartIcon, formatLikeRating } from "@/components/LikeButton";
import { ApiError, fetchTags } from "@/lib/api";
import { formatChapterTitle } from "@/lib/formatChapter";
import { useAuth } from "@/lib/auth";
import { formatCount, useI18n } from "@/lib/i18n";
import {
  createNovel,
  fetchMyNovels,
  type StudioNovel,
} from "@/lib/studio";
import type { TagFacet } from "@/lib/tags";
import { ErrorBox, LoginPrompt, SuccessBox, languageName } from "./MarketplaceUi";
import { NovelCover } from "./NovelCover";
import { StudioEmptyState } from "./StudioEmptyState";
import {
  LoadingCards,
  NovelFormFields,
  NovelStatusBadge,
  StudioHeader,
  formatDate,
  primaryButtonClass,
  secondaryButtonClass,
  studioErrorMessage,
  studioGenreLabel,
  validateNovelForm,
  type NovelFormValue,
} from "./StudioUi";
import { PendingLink } from "./PendingLink";

const COVER_TONE = "bg-[#1D6FA5]";

export function StudioNovelsClient() {
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();
  const { t, lang } = useI18n();
  const { user, loading: authLoading } = useAuth();
  const [novels, setNovels] = useState<StudioNovel[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [sort, setSort] = useState<string>("updated");

  const load = useCallback(async () => {
    setError(null);
    setNeedsLogin(false);
    try {
      setNovels(await fetchMyNovels());
    } catch (err) {
      setNovels([]);
      if (err instanceof ApiError && err.status === 401) setNeedsLogin(true);
      else setError(studioErrorMessage(t, err));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  useEffect(() => {
    if (user) void load();
  }, [user, load]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = (novels ?? []).filter((n) => {
      if (q && !n.title.toLowerCase().includes(q)) return false;
      if (statusFilter === "draft") return !n.isPublic;
      if (statusFilter !== "all") return n.status === statusFilter;
      return true;
    });
    return [...rows].sort((a, b) =>
      sort === "readers"
        ? b.readsCount - a.readsCount
        : sort === "title"
          ? a.title.localeCompare(b.title)
          : +new Date(b.updatedAt) - +new Date(a.updatedAt),
    );
  }, [novels, query, statusFilter, sort]);

  const header = (
    <StudioHeader
      title={t.studioManageNovelsTitle}
      subtitle={t.studioManageNovelsSubtitle}
      actions={
        <>
          <PendingLink href="/studio/writer" className={secondaryButtonClass}>
            {t.studioBackToStudio}
          </PendingLink>
          {user && (
            <PendingLink href="/studio/novels/new" className={primaryButtonClass}>
              {t.studioNewNovel}
            </PendingLink>
          )}
        </>
      }
    />
  );

  if (authLoading) {
    return (
      <div className="pb-4">
        {header}
        <LoadingCards />
      </div>
    );
  }
  if (!user || needsLogin) {
    return (
      <div className="pb-4">
        {header}
        <LoginPrompt next="/studio/novels" />
      </div>
    );
  }

  return (
    <div className="pb-4">
      {header}
      {error && <ErrorBox message={error} onRetry={() => setReloadKey((k) => k + 1)} />}
      {novels === null ? (
        <LoadingCards />
      ) : novels.length === 0 && !error ? (
        <div className="mt-6">
          <StudioEmptyState
           
            title={t.studioNovelsEmpty}
            hint={t.studioNovelsEmptyHint}
            ctaLabel={t.studioWriteNew}
            onCta={() => router.push(localizedHref("/studio/novels/new"))}
          />
        </div>
      ) : (
        <>
          <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.studioSearchMyNovels}
              aria-label={t.studioSearchMyNovels}
              className="min-h-[44px] w-full rounded-full border border-ink/15 bg-transparent px-3 text-sm font-semibold text-ink outline-none transition focus:border-ice-deep focus:ring-2 focus:ring-ice/25 dark:border-white/20 dark:text-white sm:max-w-xs"
            />
            <div className="flex gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label={t.statusLabel}
                className="min-h-[44px] flex-1 rounded-full border border-ink/15 bg-transparent px-3 text-sm font-semibold text-ink dark:border-white/20 dark:bg-graphite dark:text-white sm:flex-none"
              >
                <option value="all">{t.studioFilterAll}</option>
                <option value="ongoing">{t.ongoing}</option>
                <option value="completed">{t.completed}</option>
                <option value="hiatus">{t.statusHiatus}</option>
                <option value="draft">{t.studioFilterDraft}</option>
              </select>
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value)}
                aria-label={t.studioSortUpdated}
                className="min-h-[44px] flex-1 rounded-full border border-ink/15 bg-transparent px-3 text-sm font-semibold text-ink dark:border-white/20 dark:bg-graphite dark:text-white sm:flex-none"
              >
                <option value="updated">{t.studioSortUpdated}</option>
                <option value="readers">{t.studioSortReaders}</option>
                <option value="title">{t.studioSortTitle}</option>
              </select>
            </div>
            <span className="aks-meta font-semibold sm:ml-auto">
              {visible.length} / {novels.length}
            </span>
          </div>
          {visible.length === 0 ? (
            <div className="aks-empty mt-4"><p className="aks-empty-sub !mt-0">
              {t.studioNoMatchNovels}
            </p></div>
          ) : (
            <ul className="mt-3 divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
              {visible.map((novel) => (
                <li key={novel.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5">
                  <NovelCover
                    title={novel.title}
                    author={user?.displayName}
                    genre={studioGenreLabel(t, novel.genre)}
                    coverUrl={novel.coverUrl}
                    coverTone={COVER_TONE}
                    bare
                    compact
                    className="aspect-[2/3] w-10 shrink-0 sm:w-12"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <h2 className="min-w-0 break-words font-reader text-[17px] font-semibold leading-snug text-ink dark:text-white">
                        {novel.title}
                      </h2>
                      <NovelStatusBadge status={novel.status} />
                      {!novel.isPublic && (
                        <span className="aks-badge bg-ink/[0.06] text-ink/60 dark:bg-white/10 dark:text-white/60">
                          {t.studioFilterDraft}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 aks-meta">
                      {`${novel.publishedChapters} ${t.studioPublishedChapters.toLowerCase()}`}
                      {novel.draftChapters > 0 &&
                        ` · ${novel.draftChapters} ${t.studioDraftChapters.toLowerCase()}`}
                      {` · ${formatCount(novel.readsCount, lang)} ${t.readersLabel}`}
                      {formatLikeRating(novel) && (
                        <>
                          {" · "}
                          <HeartIcon filled className="inline h-[18px] w-[18px] align-[-3px] text-ice-deep dark:text-ice-bright" />
                          {` ${formatLikeRating(novel)}`}
                        </>
                      )}
                      {` · ${t.studioUpdatedAt} ${formatDate(novel.updatedAt, lang)}`}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1 max-sm:ml-14">
                    <PendingLink
                      href={`/studio/write/${encodeURIComponent(novel.slug)}/${novel.latestChapterNumber ?? "new"}`}
                      className={`${primaryButtonClass} aks-btn-sm`}
                    >
                      {t.studioWrite}
                    </PendingLink>
                    <PendingLink
                      href={`/studio/novels/${encodeURIComponent(novel.slug)}`}
                      className="inline-flex min-h-[44px] items-center px-2 text-sm font-semibold text-ink/60 transition hover:text-ice-deep dark:text-white/60 dark:hover:text-ice-bright"
                    >
                      {t.studioManage}
                    </PendingLink>
                    <PendingLink
                      href={`/novel/${encodeURIComponent(novel.id)}`}
                      aria-label={t.studioViewPublic}
                      title={t.studioViewPublic}
                      className="hidden min-h-[44px] items-center px-2 text-sm font-semibold text-ink/60 transition hover:text-ice-deep dark:text-white/60 dark:hover:text-ice-bright sm:inline-flex"
                    >
                      {t.studioViewPublic}
                    </PendingLink>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

const EMPTY_FORM: NovelFormValue = {
  title: "",
  synopsis: "",
  genre: "romance",
  language: "id",
  country: "ID",
  status: "ongoing",
  coverUrl: "",
  tags: [],
};

export function StudioNewNovelClient() {
  const { t } = useI18n();
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();
  const [value, setValue] = useState<NovelFormValue>(EMPTY_FORM);
  const [facets, setFacets] = useState<TagFacet[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState(false);

  useEffect(() => {
    // fetchTags falls back to the built-in catalog when the API is down,
    // so the picker still renders; submit surfaces any real API error.
    void fetchTags().then(setFacets);
  }, []);

  if (authLoading) {
    return (
      <div className="pb-4 pt-6 sm:pt-8">
        <LoadingCards count={2} />
      </div>
    );
  }
  if (!user) {
    return (
      <div className="pb-4 pt-6 sm:pt-8">
        <LoginPrompt next="/studio/novels/new" />
      </div>
    );
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const validation = validateNovelForm(t, value);
    if (validation) {
      setError(validation);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const novel = await createNovel({
        title: value.title,
        genre: value.genre,
        language: value.language,
        country: value.country,
        synopsis: value.synopsis,
        coverUrl: value.coverUrl || undefined,
        status: value.status,
        tags: value.tags,
      });
      setCreated(true);
      router.push(localizedHref(`/studio/novels/${encodeURIComponent(novel.slug)}`));
    } catch (err) {
      setError(studioErrorMessage(t, err));
      setBusy(false);
    }
  }

  return (
    <div className="pb-4 pt-6 sm:pt-8">
      {created && <SuccessBox message={t.studioSaved} />}
      <form onSubmit={onSubmit} noValidate className="max-w-4xl">
        <NovelFormFields
          value={value}
          onChange={(patch) => setValue((v) => ({ ...v, ...patch }))}
          facets={facets}
          idPrefix="new-novel"
        />
        {error && <ErrorBox message={error} />}
        <div className="mt-6 flex flex-wrap gap-2">
          <button type="submit" disabled={busy} className={primaryButtonClass}>
            {busy ? t.studioCreating : t.studioCreateNovel}
          </button>
          <PendingLink href="/studio/novels" className={secondaryButtonClass}>
            {t.studioCancel}
          </PendingLink>
        </div>
      </form>
    </div>
  );
}
