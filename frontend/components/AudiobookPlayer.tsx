"use client";

// Reader audiobook section for the novel detail page. Lists audio
// chapters from GET /novels/{slug}/audiobook; a chapter the reader
// is entitled to (free or unlocked) gets a play button that fetches
// the stream as a blob with the session attached (the endpoint
// requires Authorization — same pattern as the cover preview).
// Locked chapters render locked, with NO player and NO audio URL:
// entitlement is decided by the server, and locked audio bytes must
// never reach the client. When the novel has no audiobook the whole
// section hides instead of showing an empty shell.

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import {
  fetchAudiobookAudioUrl,
  fetchAudiobookChapters,
  type AudiobookChapter,
} from "@/lib/platformApi";

function formatDuration(totalSeconds: number | null): string {
  if (!totalSeconds || totalSeconds <= 0) return "";
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = Math.round(totalSeconds % 60);
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function LockIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-4 w-4 shrink-0"
    >
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

export function AudiobookPlayer({ slug }: { slug: string }) {
  const { t } = useI18n();
  const [chapters, setChapters] = useState<AudiobookChapter[] | null>(null);
  const [activeNumber, setActiveNumber] = useState<number | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [loadingNumber, setLoadingNumber] = useState<number | null>(null);
  const [errorNumber, setErrorNumber] = useState<number | null>(null);
  const urlRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchAudiobookChapters(slug)
      .then((rows) => {
        if (!cancelled) setChapters(rows);
      })
      .catch(() => {
        // Audiobook is an enhancement on this page; a failing list
        // hides the section rather than breaking the detail page.
        if (!cancelled) setChapters([]);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  useEffect(
    () => () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    },
    [],
  );

  if (!chapters || chapters.length === 0) return null;

  async function play(chapterNumber: number) {
    setErrorNumber(null);
    setLoadingNumber(chapterNumber);
    try {
      const url = await fetchAudiobookAudioUrl(slug, chapterNumber);
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = url;
      setAudioUrl(url);
      setActiveNumber(chapterNumber);
    } catch {
      setErrorNumber(chapterNumber);
    } finally {
      setLoadingNumber(null);
    }
  }

  return (
    <section aria-label={t.audiobookTitle} className="mt-12">
      <div className="flex items-end gap-4">
        <h2 className="aks-section-title">{t.audiobookTitle}</h2>
        <span
          aria-hidden="true"
          className="mb-2 hidden h-px flex-1 bg-ice-soft dark:bg-white/15 sm:block"
        />
        <span className="mb-1 text-sm font-semibold text-ink/50 dark:text-white/50">
          {`${chapters.length} ${t.chapters}`}
        </span>
      </div>
      <ul className="mt-4 border-t border-ice-deep/15 dark:border-white/10">
        {chapters.map((chapter) => {
          const playable = chapter.entitled || !chapter.locked;
          const duration = formatDuration(chapter.durationSeconds);
          return (
            <li
              key={chapter.chapterNumber}
              className="border-b border-ice-deep/10 py-3.5 dark:border-white/[0.07]"
            >
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-2 sm:px-3">
                <span className="w-10 shrink-0 text-center font-reader text-[17px] font-semibold tabular-nums text-ink/40 dark:text-white/40">
                  {chapter.chapterNumber}
                </span>
                <span className="min-w-0 flex-1 font-display text-[17px] font-semibold text-navy dark:text-white">
                  {chapter.title
                    ? `${t.chapter} ${chapter.chapterNumber} — ${chapter.title}`
                    : `${t.chapter} ${chapter.chapterNumber}`}
                  {duration && (
                    <span className="ml-2.5 text-sm font-semibold tabular-nums text-ink/50 dark:text-white/50">
                      {duration}
                    </span>
                  )}
                </span>
                {playable ? (
                  activeNumber !== chapter.chapterNumber && (
                    <button
                      type="button"
                      onClick={() => void play(chapter.chapterNumber)}
                      disabled={loadingNumber === chapter.chapterNumber}
                      aria-busy={loadingNumber === chapter.chapterNumber}
                      className="aks-btn-secondary aks-btn-sm shrink-0"
                    >
                      {loadingNumber === chapter.chapterNumber && (
                        <span aria-hidden="true" className="aks-spinner" />
                      )}
                      {loadingNumber === chapter.chapterNumber
                        ? t.audiobookLoading
                        : `${t.audiobookPlay} ▶`}
                    </button>
                  )
                ) : (
                  <span className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-ink/55 dark:text-white/55">
                    <LockIcon />
                    {chapter.unlockCostCoins > 0
                      ? `${t.locked} · ${chapter.unlockCostCoins} ${t.coins}`
                      : t.audiobookLocked}
                  </span>
                )}
              </div>
              {activeNumber === chapter.chapterNumber && audioUrl && (
                <div className="px-2 pt-3 sm:px-3 sm:pl-16">
                  {/* Blob URL fetched with Authorization; native
                      controls keep playback accessible for free and
                      are themed globally (audio[controls] in
                      globals.css) instead of browser-grey. */}
                  <audio
                    key={audioUrl}
                    src={audioUrl}
                    controls
                    autoPlay
                    className="w-full"
                    aria-label={`${t.audiobookTitle} — ${t.chapter} ${chapter.chapterNumber}`}
                  />
                </div>
              )}
              {errorNumber === chapter.chapterNumber && (
                <p
                  role="alert"
                  className="px-2 pt-2 text-sm font-semibold text-danger dark:text-danger-bright sm:px-3 sm:pl-16"
                >
                  {t.audiobookError}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
