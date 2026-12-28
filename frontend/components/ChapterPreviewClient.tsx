"use client";

// Dedicated chapter preview page (Maulana, 2026-12-15): preview is
// its own full page like the reader, not a modal over the editor.
// Floating pill header: Kembali ke Studio + badge status bab
// lapisan AKSPEN (Terbit/Terjadwal/Draf, gratis sesama member).

import { useEffect, useState } from "react";
import Link from "@/components/LocaleLink";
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
import { fetchMyNovels, fetchStudioChapter } from "@/lib/studio";
import {
  akspenChapterStatus,
  fetchAkspenNovelDetail,
  formatAkspenScheduleWib,
} from "@/lib/akspenNovel";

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
    // Status bab dari lapisan AKSPEN (detail penulis), bukan flag
    // warisan chapter.isPublished yang selalu false.
    const resolveStatus = async (
      base: ChapterPreviewPayload,
    ): Promise<ChapterPreviewPayload> => {
      if (!base.isChapter || !Number.isFinite(chapterNumber)) return base;
      try {
        const detail = await fetchAkspenNovelDetail(slug);
        const meta = detail.chapters.find(
          (c) => c.number === chapterNumber,
        );
        return {
          ...base,
          isPublished: meta?.published ?? false,
          scheduledAt: meta?.scheduledAt ?? null,
          statusKnown: true,
        };
      } catch {
        // Status tidak diketahui: badge disembunyikan, jangan
        // klaim draf.
        return { ...base, statusKnown: false };
      }
    };
    try {
      const raw = sessionStorage.getItem(chapterPreviewKey(slug, chapterParam));
      if (raw) {
        const parsed = JSON.parse(raw) as ChapterPreviewPayload;
        setPayload(parsed);
        if (parsed.isChapter && parsed.statusKnown !== true) {
          void resolveStatus(parsed).then((resolved) => {
            if (!cancelled) setPayload(resolved);
          });
        }
        return () => {
          cancelled = true;
        };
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
        const base: ChapterPreviewPayload = {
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
          isPublished: false,
          isLocked: chapter.isLocked,
          scheduledAt: null,
          statusKnown: false,
          hasPendingEdit: chapter.hasPendingEdit,
        };
        setPayload(base);
        const resolved = await resolveStatus(base);
        if (!cancelled) setPayload(resolved);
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
          {!isDocument &&
            payload?.isChapter &&
            payload.statusKnown === true &&
            (() => {
              const status = akspenChapterStatus(
                payload.isPublished,
                payload.scheduledAt,
              );
              return (
                <span
                  className={`aks-badge max-w-[55vw] shrink-0 truncate !rounded-full !px-2.5 !py-1 ${
                    status === "published"
                      ? "bg-success/10 text-success dark:bg-success/15 dark:text-success-bright"
                      : status === "scheduled"
                        ? "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
                        : "bg-ink/[0.05] text-ink/55 dark:bg-white/10 dark:text-white/60"
                  }`}
                  title={
                    status === "scheduled"
                      ? formatAkspenScheduleWib(payload.scheduledAt, lang)
                      : undefined
                  }
                >
                  {status === "published"
                    ? lang === "id"
                      ? "Terbit"
                      : "Published"
                    : status === "scheduled"
                      ? `${lang === "id" ? "Terjadwal" : "Scheduled"} ${formatAkspenScheduleWib(payload.scheduledAt, lang)}`
                      : lang === "id"
                        ? "Draf"
                        : "Draft"}
                </span>
              );
            })()}
        </div>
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

    </div>
  );
}
