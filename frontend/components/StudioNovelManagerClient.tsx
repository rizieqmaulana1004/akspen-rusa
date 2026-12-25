"use client";

import { useConfirm } from "@/components/ConfirmDialog";

// Novel manager: metadata edit (PATCH, tags replace whole set) and
// chapter management (list incl. drafts, create, edit with body load,
// delete with confirm). Owner-only page; the API enforces ownership.

import Link from "@/components/LocaleLink";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError, fetchTags } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { HeartIcon, formatLikeRating } from "@/components/LikeButton";
import { formatChapterTitle } from "@/lib/formatChapter";
import { formatCount, useI18n } from "@/lib/i18n";
import {
  createChapter,
  deleteChapter,
  fetchMyNovels,
  fetchStudioChapter,
  fetchStudioChapters,
  patchChapter,
  patchNovel,
  removeNovelCover,
  uploadNovelCover,
  type StudioChapterMeta,
  type StudioNovel,
} from "@/lib/studio";
import type { TagFacet } from "@/lib/tags";
import { CoverJobForm } from "./CoverJobForm";
import { AdaptationLicenseSettings } from "./AdaptationUi";
import { CoverUpload } from "./CoverUpload";
import { StudioEmptyState } from "./StudioEmptyState";
import { ErrorBox, LoginPrompt, SuccessBox } from "./MarketplaceUi";
import {
  ChapterEditorForm,
  LoadingCards,
  NovelFormFields,
  novelStatusLabel,
  StudioSection,
  primaryButtonClass,
  studioGenreLabel,
  studioErrorMessage,
  validateNovelForm,
  type ChapterFormValue,
  type NovelFormValue,
} from "./StudioUi";
import { PendingLink } from "./PendingLink";
import { NovelTargetComments } from "./NovelTargetComments";
import {
  ShareCardEditor,
  shareLayoutLabel,
  shareThemeLabel,
} from "./ShareNovel";

export function StudioNovelManagerClient({ slug }: { slug: string }) {
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  const { user, loading: authLoading } = useAuth();
  const [novel, setNovel] = useState<StudioNovel | null>(null);
  const [form, setForm] = useState<NovelFormValue | null>(null);
  const [facets, setFacets] = useState<TagFacet[]>([]);
  const [chapters, setChapters] = useState<StudioChapterMeta[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [savingMeta, setSavingMeta] = useState(false);
  const [editing, setEditing] = useState<ChapterFormValue | null>(null);
  const [editingNumber, setEditingNumber] = useState<number | null>(null);
  const [showNewChapter, setShowNewChapter] = useState(false);
  const [showCoverJob, setShowCoverJob] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  // Settings below the chapters start folded; one open at a time.
  const [openSection, setOpenSection] = useState<string | null>(null);
  const [editingDetail, setEditingDetail] = useState(false);

  const loadSeqRef = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    const current = () => loadSeqRef.current === seq;
    setError(null);
    setNotFound(false);
    setNeedsLogin(false);
    // Parallel AND per-panel: each result renders as soon as ITS
    // fetch lands. The old Promise.allSettled await made the
    // slowest call (tags/chapters) hold the whole manager behind
    // the skeleton even when the novel itself had already loaded.
    void fetchTags()
      .then((tags) => {
        if (current()) setFacets(tags);
      })
      .catch(() => undefined);
    void fetchStudioChapters(slug)
      .then((rows) => {
        if (current()) setChapters(rows);
      })
      .catch((err: unknown) => {
        if (!current()) return;
        if (err instanceof ApiError && err.status === 404) {
          setNotFound(true);
          setChapters([]);
        } else {
          setChapters([]);
          if (err instanceof ApiError && err.status === 401) {
            setNeedsLogin(true);
          } else {
            setError((prev) => prev ?? studioErrorMessage(t, err));
          }
        }
      });
    try {
      const novels = await fetchMyNovels();
      if (!current()) return;
      const found = novels.find((n) => n.slug === slug) ?? null;
      setNovel(found);
      if (!found) setNotFound(true);
      else {
        setForm({
          title: found.title,
          synopsis: found.synopsis,
          genre: found.genre,
          language: found.language,
          country: found.country,
          status: found.status,
          coverUrl: found.coverUrl ?? "",
          tags: found.tags.map((tag) => tag.slug),
        });
      }
    } catch (err) {
      if (!current()) return;
      if (err instanceof ApiError && err.status === 401) {
        setNeedsLogin(true);
      } else {
        setError(studioErrorMessage(t, err));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, reloadKey]);

  useEffect(() => {
    if (user) void load();
  }, [user, load]);

  // Browser tab follows the UI language (static metadata is ID-only).
  useEffect(() => {
    document.title = novel
      ? `${novel.title} — ${t.tabManageNovel} — Novelovia`
      : `${t.tabManageNovel} — Novelovia`;
  }, [t, novel]);

  // Langsung ke isi: judul novel saja, tanpa label halaman dan
  // tombol Kembali ke Studio / Novel Saya (Rizieq).
  const header = (
    <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1 pt-6 sm:pt-8">
      {novel && (
        <h1 className="aks-page-title min-w-0 flex-1 basis-64 break-words">
          {novel.title}
        </h1>
      )}
      {novel && novel.isPublic && (
        <PendingLink
          href={`/novel/${encodeURIComponent(novel.id)}`}
          className="inline-flex min-h-[44px] shrink-0 items-center px-1 text-[13px] font-semibold text-ink/60 transition hover:text-ice-deep dark:text-white/60 dark:hover:text-ice-bright"
        >
          {t.studioViewPublic}
        </PendingLink>
      )}
    </div>
  );

  if (authLoading || (user && novel === null && !error && !notFound && !needsLogin)) {
    return (
      <div className="pb-4">
        {header}
        <LoadingCards count={2} />
      </div>
    );
  }
  if (!user || needsLogin) {
    return (
      <div className="pb-4">
        {header}
        <LoginPrompt next={`/studio/novels/${slug}`} />
      </div>
    );
  }
  if (notFound && !novel) {
    return (
      <div className="pb-4">
        {header}
        <div className="mt-6">
          <StudioEmptyState
            title={t.notFoundTitle}
            hint={t.errNovelNotFound}
          >
            <div className="mt-5">
              <Link href="/studio/novels" className={primaryButtonClass}>
                {t.studioOpenWriter}
              </Link>
            </div>
          </StudioEmptyState>
        </div>
      </div>
    );
  }

  const nextNumber =
    chapters && chapters.length > 0
      ? Math.max(...chapters.map((c) => c.number)) + 1
      : 1;

  async function onSaveMeta(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    const validation = validateNovelForm(t, { ...form, coverUrl: "" });
    if (validation) {
      setError(validation);
      return;
    }
    setSavingMeta(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await patchNovel(slug, {
        title: form.title,
        genre: form.genre,
        language: form.language,
        country: form.country,
        synopsis: form.synopsis,
        status: form.status,
        tags: form.tags,
      });
      setNovel((prev) => (prev ? { ...prev, ...updated } : updated));
      setNotice(t.studioSaved);
    } catch (err) {
      setError(studioErrorMessage(t, err));
    } finally {
      setSavingMeta(false);
    }
  }

  async function onEditChapter(chapter: StudioChapterMeta) {
    setError(null);
    setNotice(null);
    try {
      const full = await fetchStudioChapter(slug, chapter.number);
      setEditing({
        number: full.number,
        title: full.title,
        body: full.body,
        isLocked: full.isLocked,
        isPublished: full.isPublished,
        unlockCostCoins: full.unlockCostCoins,
        scheduledAt: full.scheduledAt,
      });
      setEditingNumber(full.number);
      setShowNewChapter(false);
    } catch (err) {
      setError(studioErrorMessage(t, err));
    }
  }

  async function onDeleteChapter(chapter: StudioChapterMeta) {
    const message = t.studioConfirmDeleteChapter
      .replace("{number}", String(chapter.number))
      .replace("{title}", chapter.title);
    if (!(await confirm(message, { destructive: true }))) return;
    setError(null);
    setNotice(null);
    try {
      await deleteChapter(slug, chapter.number);
      setChapters((prev) => (prev ?? []).filter((c) => c.number !== chapter.number));
      if (editingNumber === chapter.number) {
        setEditing(null);
        setEditingNumber(null);
      }
      setNotice(t.studioChapterDeleted);
    } catch (err) {
      setError(studioErrorMessage(t, err));
    }
  }

  return (
    <div className="pb-4">
      {header}
      {novel && (
        <p className="mt-2 aks-meta font-semibold">
          {novelStatusLabel(t, novel.status)}
          {novel.readsCount > 0 &&
            ` · ${formatCount(novel.readsCount, lang)} ${t.readersLabel}`}
          {formatLikeRating(novel) && (
            <>
              {" · "}
              <HeartIcon filled className="inline h-[18px] w-[18px] align-[-3px] text-ice-deep dark:text-ice-bright" />
              {` ${formatLikeRating(novel)}`}
            </>
          )}
          {novel.earningsCoins > 0 &&
            ` · ${formatCount(novel.earningsCoins, lang)} ${t.coins} ${t.studioEarnings.toLowerCase()}`}
          {novel.readsCount === 0 &&
            novel.earningsCoins === 0 &&
            !formatLikeRating(novel) &&
            ` · ${lang === "id" ? "belum ada pembaca" : "no readers yet"}`}
        </p>
      )}
      {notice && <SuccessBox message={notice} />}
      {error && <ErrorBox message={error} onRetry={() => setReloadKey((k) => k + 1)} />}

      <StudioSection
        title={t.studioChaptersTitle}
        className="mt-6"
        actions={
          <span className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <Link
              href={`/studio/write/${encodeURIComponent(slug)}/new`}
              className={`${primaryButtonClass} flex-1 justify-center sm:flex-none`}
            >
              {t.wrOpenEditor} — {t.wrAddChapter}
            </Link>
            {!showNewChapter && editing === null && (
              <button
                type="button"
                onClick={() => setShowNewChapter(true)}
                className="aks-btn-secondary shrink-0"
              >
                {t.studioNewChapter}
              </button>
            )}
          </span>
        }
      >
        {chapters === null ? (
          <LoadingCards count={2} />
        ) : chapters.length === 0 ? (
          <StudioEmptyState
            compact
            title={t.studioNoChapters}
          />
        ) : (
          <ul className="divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
            {chapters.map((chapter) => (
              <li
                key={chapter.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-3"
              >
                <span className="w-10 shrink-0 text-[15px] font-semibold tabular-nums text-ink/50 dark:text-white/50">
                  {`${chapter.number} `}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block break-words font-reader text-[16px] font-semibold leading-snug text-ink dark:text-white">
                    {`${formatChapterTitle(chapter.chapterLabel, chapter.number, chapter.title)} `}
                  </span>
                  <span className="block aks-meta">
                    {`${formatCount(chapter.wordCount, lang)} ${t.words}`}
                    {" · "}
                    {chapter.isPublished &&
                    chapter.scheduledAt &&
                    new Date(chapter.scheduledAt).getTime() > Date.now()
                      ? t.wrScheduledAt.replace(
                          "{date}",
                          new Date(chapter.scheduledAt).toLocaleString(
                            lang === "id" ? "id-ID" : "en-US",
                            { timeZone: "Asia/Jakarta" },
                          ),
                        )
                      : chapter.isPublished
                        ? t.studioPublished
                        : t.studioDraft}
                    {chapter.isLocked
                      ? ` · ${t.unlockFor} ${chapter.unlockCostCoins} ${t.coins}`
                      : ` · ${t.free}`}
                    {chapter.hasPendingEdit &&
                      ` · ${lang === "id" ? "ada perubahan belum diterbitkan" : "unpublished changes"}`}
                  </span>
                </span>
                <span className="flex w-full items-center gap-1 sm:w-auto">
                  <Link
                    href={`/studio/write/${encodeURIComponent(slug)}/${chapter.number}`}
                    className={`${primaryButtonClass} aks-btn-sm`}
                  >
                    {t.wrOpenEditor}
                  </Link>
                  <button
                    type="button"
                    onClick={() => void onEditChapter(chapter)}
                    className="inline-flex min-h-[44px] items-center px-2 text-sm font-semibold text-ink/60 transition hover:text-ice-deep dark:text-white/60 dark:hover:text-ice-bright"
                  >
                    {t.studioEdit}
                  </button>
                  <button
                    type="button"
                    aria-label={`${t.studioDeleteChapter}: ${chapter.number}`}
                    onClick={() => void onDeleteChapter(chapter)}
                    className="inline-flex min-h-[44px] items-center px-2 text-sm font-semibold text-danger/80 transition hover:text-danger dark:text-danger-bright/80 dark:hover:text-danger-bright"
                  >
                    {t.studioDelete}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}

        {editing && editingNumber !== null && (
          <div className="mt-4 border-t aks-divider pt-4">
            <h3 className="mb-3 aks-h3">
              {`${t.studioEditChapter} — ${t.chapter} ${editingNumber}`}
            </h3>
            <ChapterEditorForm
              key={editingNumber}
              initial={editing}
              mode="edit"
              submitLabel={t.studioSaveChapter}
              idPrefix="edit-chapter"
              onCancel={() => {
                setEditing(null);
                setEditingNumber(null);
              }}
              onSubmit={async (value) => {
                const updated = await patchChapter(slug, editingNumber, {
                  title: value.title,
                  body: value.body,
                  isLocked: value.isLocked,
                  isPublished: value.isPublished,
                  unlockCostCoins: value.unlockCostCoins,
                  ...(value.scheduledAt !== undefined
                    ? { scheduledAt: value.scheduledAt }
                    : {}),
                });
                setChapters((prev) =>
                  (prev ?? []).map((c) => (c.number === updated.number ? updated : c)),
                );
                setEditing(null);
                setEditingNumber(null);
                setNotice(
                  updated.hasPendingEdit
                    ? lang === "id"
                      ? "Tersimpan sebagai draf perubahan — pembaca masih membaca versi terbit. Terbitkan perubahan dari editor."
                      : "Saved as a pending draft — readers still see the published version. Publish the changes from the editor."
                    : t.studioChapterSaved,
                );
              }}
            />
          </div>
        )}

        {showNewChapter && (
          <div className="mt-4 border-t aks-divider pt-4">
            <h3 className="mb-3 aks-h3">
              {t.studioNewChapter}
            </h3>
            <ChapterEditorForm
              key={nextNumber}
              initial={{
                number: nextNumber,
                title: "",
                body: "",
                isLocked: false,
                isPublished: false,
                unlockCostCoins: 10,
              }}
              mode="create"
              submitLabel={t.studioCreateChapter}
              idPrefix="new-chapter"
              onCancel={() => setShowNewChapter(false)}
              onSubmit={async (value) => {
                const created = await createChapter(slug, {
                  number: value.number,
                  title: value.title,
                  body: value.body,
                  isLocked: value.isLocked,
                  isPublished: value.isPublished,
                  unlockCostCoins: value.unlockCostCoins,
                  scheduledAt: value.scheduledAt,
                });
                setChapters((prev) =>
                  [...(prev ?? []), created].sort((a, b) => a.number - b.number),
                );
                setShowNewChapter(false);
                setNotice(t.studioChapterCreated);
              }}
            />
          </div>
        )}
      </StudioSection>

      {/* Pengaturan: satu grup accordion rata selebar halaman. */}
      <div className="mt-8 border-b aks-divider">
      {novel && (
        <AccordionSection
          title={t.visibilityLabel}
          summary={novel.isPublic ? (lang === "id" ? "Publik" : "Public") : lang === "id" ? "Privat" : "Private"}
          open={openSection === "visibility"}
          onToggle={() => setOpenSection(openSection === "visibility" ? null : "visibility")}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-xl text-sm font-semibold text-ink/70 dark:text-white/70">
              {novel.isPublic
                ? lang === "id"
                  ? "Tampil di katalog dan pencarian."
                  : "Shown in the catalog and search."
                : lang === "id"
                  ? "Hanya kamu yang bisa melihatnya. Publik otomatis saat bab pertama terbit."
                  : "Only you can see it. Goes public automatically when the first chapter is published."}
            </p>
            <button
              type="button"
              disabled={savingMeta}
              onClick={async () => {
                setSavingMeta(true);
                setError(null);
                try {
                  const updated = await patchNovel(slug, { isPublic: !novel.isPublic });
                  setNovel((prev) => (prev ? { ...prev, ...updated } : updated));
                  setNotice(t.studioSaved);
                } catch (err) {
                  setError(studioErrorMessage(t, err));
                } finally {
                  setSavingMeta(false);
                }
              }}
              className="aks-btn-secondary"
            >
              {novel.isPublic
                ? lang === "id" ? "Jadikan Privat" : "Make Private"
                : lang === "id" ? "Tampilkan Publik" : "Make Public"}
            </button>
          </div>
        </AccordionSection>
      )}

      {form && (
        <AccordionSection
          title={t.studioMetadataTitle}
          open={openSection === "details"}
          onToggle={() => setOpenSection(openSection === "details" ? null : "details")}
        >
          {novel && !editingDetail ? (
            <div>
              <p className="text-sm font-semibold text-ink/70 dark:text-white/70">
                {`${studioGenreLabel(t, novel.genre)} · ${novel.language.toUpperCase()} · `}
                {novelStatusLabel(t, novel.status)}
                {novel.tags.length > 0 &&
                  ` · ${novel.tags.map((tag) => (lang === "id" ? tag.labelId : tag.labelEn)).join(", ")}`}
              </p>
              {novel.synopsis && (
                <p className="mt-2 line-clamp-3 max-w-2xl font-reader text-[16px] leading-relaxed text-ink/70 dark:text-white/70">
                  {novel.synopsis}
                </p>
              )}
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-sm font-semibold text-ink/70 dark:text-white/70">
                  {t.statusLabel}
                  <select
                    value={novel.status}
                    disabled={savingMeta}
                    onChange={async (e) => {
                      setSavingMeta(true);
                      setError(null);
                      try {
                        const updated = await patchNovel(slug, {
                          status: e.target.value as StudioNovel["status"],
                        });
                        setNovel((prev) => (prev ? { ...prev, ...updated } : updated));
                        setForm((v) =>
                          v ? { ...v, status: updated.status } : v,
                        );
                        setNotice(t.studioSaved);
                      } catch (err) {
                        setError(studioErrorMessage(t, err));
                      } finally {
                        setSavingMeta(false);
                      }
                    }}
                    className="min-h-[44px] rounded-full border border-ink/15 bg-transparent px-3 text-sm font-semibold text-ink dark:border-white/20 dark:bg-graphite dark:text-white"
                  >
                    <option value="ongoing">{t.ongoing}</option>
                    <option value="completed">{t.completed}</option>
                    <option value="hiatus">{t.statusHiatus}</option>
                  </select>
                </label>
                <button
                  type="button"
                  onClick={() => setEditingDetail(true)}
                  className="inline-flex min-h-[44px] items-center px-1 text-sm font-semibold text-ice-deep transition hover:underline dark:text-ice-bright"
                >
                  {t.studioEditDetail}
                </button>
              </div>
            </div>
          ) : (
          <form onSubmit={onSaveMeta} noValidate>
            <NovelFormFields
              value={form}
              onChange={(patch) => setForm((v) => (v ? { ...v, ...patch } : v))}
              facets={facets}
              showCover={false}
              idPrefix="edit-novel"
            />
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button type="submit" disabled={savingMeta} aria-busy={savingMeta} className={primaryButtonClass}>
                {savingMeta && (
                  <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                )}
                {savingMeta ? t.studioSaving : t.studioSaveChanges}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (novel) {
                    setForm({
                      title: novel.title,
                      synopsis: novel.synopsis,
                      genre: novel.genre,
                      language: novel.language,
                      country: novel.country,
                      status: novel.status,
                      coverUrl: novel.coverUrl ?? "",
                      tags: novel.tags.map((tag) => tag.slug),
                    });
                  }
                  setEditingDetail(false);
                }}
                className="inline-flex min-h-[44px] items-center px-1 text-sm font-semibold text-ink/60 transition hover:text-ice-deep dark:text-white/60 dark:hover:text-ice-bright"
              >
                {t.studioCancel}
              </button>
            </div>
          </form>
          )}
        </AccordionSection>
      )}

      {novel && (
        <AccordionSection
          title={t.studioCoverUpload}
          open={openSection === "cover"}
          onToggle={() => setOpenSection(openSection === "cover" ? null : "cover")}
        >
          <CoverUpload
            currentUrl={novel.coverUrl}
            title={novel.title}
            author={user?.displayName}
            genre={studioGenreLabel(t, novel.genre)}
            onUpload={async (file) => {
              const url = await uploadNovelCover(novel.slug, file);
              setNovel((prev) => (prev ? { ...prev, coverUrl: url } : prev));
              setNotice(t.studioSaved);
              return url;
            }}
            onRemove={
              novel.coverUrl
                ? async () => {
                    await removeNovelCover(novel.slug);
                    setNovel((prev) =>
                      prev ? { ...prev, coverUrl: null } : prev,
                    );
                  }
                : undefined
            }
            onNoCover={() => setShowCoverJob((v) => !v)}
          />
          {showCoverJob && (
            <div className="mt-4 border-t aks-divider pt-4">
              <h3 className="mb-1 aks-h3">
                {t.illPostJob}
              </h3>
              <p className="aks-meta mb-3">
                {t.illPostJobHint}
              </p>
              <CoverJobForm novelSlug={novel.slug} />
            </div>
          )}
        </AccordionSection>
      )}

      {novel && user && (
        <div id="komentar-editor">
          <AccordionSection
            title={lang === "id" ? "Komentar Editor" : "Editor Comments"}
            open={openSection === "editor-comments"}
            onToggle={() =>
              setOpenSection(
                openSection === "editor-comments" ? null : "editor-comments",
              )
            }
          >
            <NovelTargetComments
              slug={novel.slug}
              targets={[
                "title",
                "cover",
                "synopsis",
                "tag",
                "detail",
                "outline",
                "structure",
                "notes",
                "character",
              ]}
              currentUserId={user.id}
            />
          </AccordionSection>
        </div>
      )}

      {novel && (
        <AccordionSection
          title={t["share.cardTitle"]}
          summary={`${shareThemeLabel(t, novel.shareCard.theme)} · ${shareLayoutLabel(t, novel.shareCard.layout)}`}
          open={openSection === "share-card"}
          onToggle={() => setOpenSection(openSection === "share-card" ? null : "share-card")}
        >
          <ShareCardEditor
            slug={novel.slug}
            novel={{
              title: novel.title,
              authorName: user?.penName?.trim() || user?.displayName || "Novelovia",
              genreLabel: studioGenreLabel(t, novel.genre),
              synopsis: novel.synopsis,
              coverUrl: novel.coverUrl,
            }}
            initial={novel.shareCard}
            onSaved={(card) =>
              setNovel((prev) => (prev ? { ...prev, shareCard: card } : prev))
            }
          />
        </AccordionSection>
      )}

      {/* Lisensi fanfic lama dicabut dari sini: Izin Adaptasi di
          bawah mencakup kind fanfic (sinkron server-side ke
          fanfic_licenses); tawaran fanfic diputuskan di tab
          Penawaran Studio Penulis, bukan dobel di pengelola novel. */}

      {novel && (
        <AccordionSection
          title={lang === "id" ? "Izin Adaptasi" : "Adaptation Licenses"}
          summary={
            lang === "id"
              ? "Audiobook · Komik · Fanfic · Terjemahan"
              : "Audiobook · Comic · Fanfic · Translation"
          }
          open={openSection === "adaptation"}
          onToggle={() =>
            setOpenSection(openSection === "adaptation" ? null : "adaptation")
          }
        >
          <AdaptationLicenseSettings slug={novel.slug} />
        </AccordionSection>
      )}
      </div>
    </div>
  );
}

/** Folded settings section: one tap target, summary visible while closed. */
function AccordionSection({
  title,
  summary,
  open,
  onToggle,
  children,
}: {
  title: string;
  summary?: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <section className="border-t aks-divider">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex min-h-[56px] w-full items-center justify-between gap-3 py-2 text-left"
      >
        <span className="aks-h2 min-w-0">{title}</span>
        <span className="flex shrink-0 items-center gap-3">
          {summary && !open && (
            <span className="aks-meta font-semibold">
              {summary}
            </span>
          )}
          <span
            aria-hidden="true"
            className={`text-ice-deep transition-transform duration-300 ease-out dark:text-ice-bright ${open ? "rotate-180" : ""}`}
          >
            ▾
          </span>
        </span>
      </button>
      {open && <div className="aks-fade-in min-w-0 pb-5">{children}</div>}
    </section>
  );
}
