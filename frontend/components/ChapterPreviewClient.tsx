"use client";

// Dedicated chapter preview page (Maulana, 2026-12-15): preview is
// its own full page like the reader, not a modal over the editor.
// Floating pill header carries Kembali ke Studio + Terbitkan (the existing
// publish flow: free/locked dialog, 700-word minimum enforced by
// PublishDialog and again server-side).

import { useCallback, useEffect, useState } from "react";
import Link from "@/components/LocaleLink";
import { PublishDialog } from "@/components/PublishDialog";
import {
  FormattedBlock,
  countWords,
  formatChapterTitle,
  shouldIndentParagraph,
  stripChapterTitlePrefix,
} from "@/lib/formatChapter";
import { useI18n } from "@/lib/i18n";
import {
  chapterPreviewKey,
  type ChapterPreviewPayload,
} from "@/lib/chapterPreview";
import {
  fetchMyNovels,
  fetchStudioChapter,
  patchChapter,
  publishPendingEdit,
} from "@/lib/studio";

export function ChapterPreviewClient({
  slug,
  chapterParam,
}: {
  slug: string;
  chapterParam: string;
}) {
  const { t, lang } = useI18n();
  const [payload, setPayload] = useState<ChapterPreviewPayload | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [showPublish, setShowPublish] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  // Rizieq 2026-12-20: satu pintu keluar saja di atas, labelnya
  // Kembali ke Studio (ke pengelola novel), tombol dobel di bawah
  // dihapus.
  const studioHref = `/studio/novels/${slug}`;
  const chapterNumber = Number.parseInt(chapterParam, 10);
  // Private documents (doc-<uuid>: Struktur Konflik/Outline/Catatan/
  // Tokoh) are not chapters — never preview or publish them, even
  // via a direct URL or a stale sessionStorage payload.
  const isDocument = chapterParam.startsWith("doc-");

  useEffect(() => {
    if (isDocument) return;
    let cancelled = false;
    try {
      const raw = sessionStorage.getItem(chapterPreviewKey(slug, chapterParam));
      if (raw) {
        setPayload(JSON.parse(raw) as ChapterPreviewPayload);
        return;
      }
    } catch {
      // Fall through to the API fetch below.
    }
    if (!Number.isFinite(chapterNumber)) {
      setLoadError(true);
      return;
    }
    void (async () => {
      try {
        const [chapter, novels] = await Promise.all([
          fetchStudioChapter(slug, chapterNumber),
          fetchMyNovels().catch(() => []),
        ]);
        if (cancelled) return;
        const clean = stripChapterTitlePrefix(chapter.title);
        setPayload({
          novelTitle: novels.find((n) => n.slug === slug)?.title ?? "",
          heading: formatChapterTitle(
            chapter.chapterLabel || "Bab",
            chapter.number,
            clean || t.wrUntitled,
          ),
          body: chapter.body,
          authorNote: chapter.authorNote,
          wordCount: chapter.wordCount || countWords(chapter.body),
          isChapter: true,
          isPublished: chapter.isPublished,
          isLocked: chapter.isLocked,
          unlockCostCoins: chapter.unlockCostCoins,
          scheduledAt: chapter.scheduledAt,
          hasPendingEdit: chapter.hasPendingEdit,
        });
      } catch {
        if (!cancelled) setLoadError(true);
      }
    })();
    return () => {
      cancelled = true;
    };
    // t only supplies the untitled fallback label.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, chapterParam, chapterNumber, isDocument]);

  const confirmPublish = useCallback(
    async (locked: boolean, price: number, scheduledAt: string | null) => {
      if (!Number.isFinite(chapterNumber)) return;
      setShowPublish(false);
      setPublishing(true);
      setPublishError(null);
      try {
        await patchChapter(slug, chapterNumber, {
          isPublished: true,
          isLocked: locked,
          unlockCostCoins: price,
          scheduledAt,
        });
        setPayload((prev) =>
          prev
            ? {
                ...prev,
                isPublished: true,
                isLocked: locked,
                unlockCostCoins: price,
                scheduledAt,
              }
            : prev,
        );
      } catch {
        setPublishError(t.wrSaveError);
      } finally {
        setPublishing(false);
      }
    },
    [chapterNumber, slug, t],
  );

  // Terbitkan Perubahan (000082): preview shows the pending draft;
  // publishing swaps it over the live version readers see.
  const publishChanges = useCallback(async () => {
    if (!Number.isFinite(chapterNumber)) return;
    setPublishing(true);
    setPublishError(null);
    try {
      await publishPendingEdit(slug, chapterNumber);
      setPayload((prev) => (prev ? { ...prev, hasPendingEdit: false } : prev));
    } catch {
      setPublishError(t.wrSaveError);
    } finally {
      setPublishing(false);
    }
  }, [chapterNumber, slug, t]);

  const lines = (payload?.body ?? "")
    .split("\n")
    .filter((line) => line.trim().length > 0);

  return (
    <div className="min-h-dvh bg-white text-ink dark:bg-graphite dark:text-white">
      <header className="aks-page-in sticky top-0 z-20 px-3 pt-[calc(0.5rem+env(safe-area-inset-top))] sm:px-6">
        <div className="mx-auto flex min-h-[48px] w-full max-w-[820px] items-center gap-1 rounded-full border border-ink/10 bg-white/80 px-2 py-1 shadow-[0_12px_32px_rgba(15,44,66,0.12)] backdrop-blur-xl dark:border-white/10 dark:bg-graphite/80">
          <Link
            href={studioHref}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-ink/80 transition hover:bg-ink/[0.05] hover:text-ink active:scale-[0.98] dark:text-white/85 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px] shrink-0"><path d="M19 12H5M11 6l-6 6 6 6" /></svg>
            {t.wrBackToStudio}
          </Link>
          <span className="aks-kicker hidden min-w-0 flex-1 truncate text-center sm:block">
            {t.wrPreview}
          </span>
          <span className="flex-1 sm:hidden" />
          {!isDocument && payload?.isChapter &&
            (payload.isPublished && payload.hasPendingEdit ? (
              <span className="flex shrink-0 items-center gap-2">
                <span className="aks-badge !rounded-full !px-2.5 !py-1 bg-warning/15 text-warning dark:bg-warning/15 dark:text-warning-bright max-sm:hidden">
                  {lang === "id"
                    ? "Perubahan belum diterbitkan"
                    : "Unpublished changes"}
                </span>
                <button
                  type="button"
                  disabled={publishing || !Number.isFinite(chapterNumber)}
                  onClick={() => void publishChanges()}
                  className="inline-flex min-h-[44px] shrink-0 items-center whitespace-nowrap px-2 text-sm font-bold text-ice-deep transition hover:text-ice-calm active:scale-[0.98] disabled:opacity-50 dark:text-ice-bright"
                >
                  {publishing
                    ? t.wrSaving
                    : lang === "id"
                      ? "Terbitkan Perubahan"
                      : "Publish Changes"}
                </button>
              </span>
            ) : payload.isPublished &&
            !(
              payload.scheduledAt &&
              new Date(payload.scheduledAt).getTime() > Date.now()
            ) ? (
              <span className="aks-badge aks-badge-success !rounded-full !px-2.5 !py-1">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5"><path d="m5 13 4 4L19 7" /></svg>
                {t.wrPublishedBtn}
              </span>
            ) : (
              <button
                type="button"
                disabled={publishing || !Number.isFinite(chapterNumber)}
                onClick={() => setShowPublish(true)}
                className="inline-flex min-h-[44px] shrink-0 items-center whitespace-nowrap px-2 text-sm font-bold text-ice-deep transition hover:text-ice-calm active:scale-[0.98] disabled:opacity-50 dark:text-ice-bright"
              >
                {publishing ? t.wrSaving : t.wrPublish}
              </button>
            ))}
        </div>
        {publishError && (
          <p
            role="alert"
            className="mx-auto mt-2 w-full max-w-[820px] rounded-full bg-danger-soft px-4 py-2 text-center text-sm font-medium text-danger dark:bg-danger/10 dark:text-danger-bright"
          >
            {publishError}
          </p>
        )}
      </header>

      <main className="aks-page-in mx-auto w-full max-w-[760px] px-5 pb-[calc(4rem+env(safe-area-inset-bottom))] pt-10 sm:px-8">
        {isDocument ? (
          <div className="aks-empty">
            <p className="aks-empty-title">{t.wrPreviewDocumentOnly}</p>
          </div>
        ) : loadError ? (
          <div className="aks-empty">
            <p className="aks-empty-title">
              {t.wrPreviewLoadError}
            </p>
          </div>
        ) : !payload ? (
          <p className="py-16 text-center text-sm text-ink/50 dark:text-white/50">
            {t.wrPreview}…
          </p>
        ) : (
          <>
            {payload.novelTitle && (
              <p className="aks-kicker block w-full min-w-0 break-words text-center">
                {payload.novelTitle}
              </p>
            )}
            <h1 className="mt-3 block w-full min-w-0 break-words px-1 text-center font-reader text-[clamp(1.5rem,6.5vw,2rem)] font-bold leading-[1.2] tracking-[-0.01em] text-ink text-balance dark:text-white">
              {payload.heading}
            </h1>
            <div
              className="mt-8 space-y-5 break-words font-reader text-pretty text-ink/92 dark:text-white/92 sm:mt-10 sm:space-y-6"
              style={{
                fontSize: "clamp(1.05rem, 4.7vw, 1.22rem)",
                fontWeight: 450,
                lineHeight: 1.8,
              }}
            >
              {lines.map((line, i) => (
                <FormattedBlock
                  key={i}
                  line={line}
                  lang={lang}
                  indent={shouldIndentParagraph(i === 0 ? null : lines[i - 1])}
                />
              ))}
            </div>
            {payload.authorNote.trim() && (
              <aside className="mt-12 rounded-[20px] border border-ink/10 bg-ink/[0.03] p-5 dark:border-white/10 dark:bg-white/[0.04]">
                <p className="aks-kicker">{t.wrAuthorNote}</p>
                <p className="mt-2 whitespace-pre-wrap font-reader text-[17px] italic leading-[1.7] text-ink/80 dark:text-white/80">
                  {payload.authorNote}
                </p>
              </aside>
            )}
          </>
        )}
      </main>

      {!isDocument && showPublish && payload && (
        <PublishDialog
          initialLocked={payload.isLocked}
          initialPrice={payload.unlockCostCoins}
          initialScheduledAt={payload.scheduledAt}
          wordCount={payload.wordCount}
          onCancel={() => setShowPublish(false)}
          onConfirm={(locked, price, scheduledAt) =>
            void confirmPublish(locked, price, scheduledAt)
          }
        />
      )}
    </div>
  );
}
