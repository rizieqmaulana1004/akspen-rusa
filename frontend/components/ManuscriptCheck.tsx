"use client";

// Server-side manuscript checker. Without props it offers the
// author's own novels (Studio hub). With `novelSlug` it is locked
// to that novel — used by the editor/translator studio for a
// contracted book (the backend allows the author and workers with
// an active contract on the novel).

import Link from "@/components/LocaleLink";
import { useCallback, useEffect, useState } from "react";
import { formatCount, useI18n } from "@/lib/i18n";
import {
  fetchManuscriptCheck,
  type ManuscriptFinding,
} from "@/lib/marketplace";
import { fetchMyNovels, type StudioNovel } from "@/lib/studio";
import { ErrorBox } from "./MarketplaceUi";
import { StudioSection } from "./StudioUi";

const MAX_SHOWN = 100;

export function ManuscriptCheck({
  novelSlug,
  novelId,
  novelTitle,
  sectionClassName,
  hideTitleOnMobile,
}: {
  novelSlug?: string;
  /** Public URL key for the read-chapter link (/novel/<id>/...). */
  novelId?: string;
  novelTitle?: string;
  sectionClassName?: string;
  hideTitleOnMobile?: boolean;
} = {}) {
  const { t, lang } = useI18n();
  const L = (id: string, en: string) => (lang === "id" ? id : en);
  const locked = Boolean(novelSlug);
  const [novels, setNovels] = useState<StudioNovel[] | null>(
    locked ? [] : null,
  );
  const [novelsError, setNovelsError] = useState(false);
  const [slug, setSlug] = useState(novelSlug ?? "");
  const [result, setResult] = useState<{
    chaptersChecked: number;
    findings: ManuscriptFinding[];
  } | null>(null);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState(false);

  const loadNovels = useCallback(async () => {
    if (locked) return;
    setNovelsError(false);
    try {
      const list = await fetchMyNovels();
      setNovels(list);
      if (list.length > 0) setSlug((prev) => prev || list[0].slug);
    } catch {
      setNovelsError(true);
    }
  }, [locked]);

  useEffect(() => {
    void loadNovels();
  }, [loadNovels]);

  // Keep the locked slug in sync when the editor switches books.
  useEffect(() => {
    if (novelSlug) {
      setSlug(novelSlug);
      setResult(null);
      setRunError(false);
    }
  }, [novelSlug]);

  const run = useCallback(async () => {
    if (!slug) return;
    setRunning(true);
    setRunError(false);
    try {
      setResult(await fetchManuscriptCheck(slug));
    } catch {
      setRunError(true);
    } finally {
      setRunning(false);
    }
  }, [slug]);

  const kindLabel = (kind: string) =>
    ({
      repeated_word: t.checkRepeatedWord,
      double_space: t.checkDoubleSpace,
      missing_space_after_punctuation: t.checkMissingSpace,
      unbalanced_quotes: t.checkUnbalancedQuotes,
      very_long_paragraph: t.checkLongParagraph,
      lowercase_sentence_start: t.checkLowercaseStart,
    })[kind] ?? kind;

  const shown = result ? Math.min(MAX_SHOWN, result.findings.length) : 0;
  const publicNovelId =
    novelId ?? novels?.find((novel) => novel.slug === slug)?.id ?? slug;

  return (
    <StudioSection
      className={sectionClassName}
      hideTitleOnMobile={hideTitleOnMobile}
      title={t.checkTitle}
      subtitle={
        locked && novelTitle
          ? L(
              `Memeriksa semua bab ${novelTitle}: kata berulang, spasi, tanda baca, dan paragraf terlalu panjang.`,
              `Checks every chapter of ${novelTitle}: repeated words, spacing, punctuation, and overlong paragraphs.`,
            )
          : undefined
      }
    >
      {!locked && novelsError ? (
        <ErrorBox message={t.mpLoadError} onRetry={() => void loadNovels()} />
      ) : !locked && novels === null ? (
        <p role="status" className="text-sm font-semibold text-ink/60 dark:text-white/60">
          {t.mpLoading}
        </p>
      ) : !locked && novels !== null && novels.length === 0 ? (
        <div className="aks-empty"><p className="aks-empty-sub !mt-0">
          {L(
            "Belum ada novel untuk diperiksa. Buat novel pertamamu, lalu pemeriksa ini membaca semua babnya.",
            "No novel to check yet. Create your first novel and this checker will read every chapter.",
          )}
        </p></div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            {!locked && novels && (
              <select
                value={slug}
                onChange={(e) => {
                  setSlug(e.target.value);
                  setResult(null);
                  setRunError(false);
                }}
                aria-label={t.checkTitle}
                className="min-h-[44px] max-w-full rounded-lg border border-ink/15 bg-white px-3 font-semibold text-ink dark:border-white/20 dark:bg-graphite dark:text-white"
              >
                {novels.map((novel) => (
                  <option key={novel.slug} value={novel.slug}>
                    {novel.title}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              disabled={running || !slug}
              onClick={() => void run()}
              className="aks-btn-primary"
            >
              {running ? t.mpLoading : t.checkRun}
            </button>
            {result && (
              <p className="aks-meta font-semibold tabular-nums" role="status">
                {`${formatCount(result.chaptersChecked, lang)} ${t.checkChapters} · ${formatCount(result.findings.length, lang)} ${t.checkFindings}`}
              </p>
            )}
          </div>

          {runError && (
            <ErrorBox message={t.mpLoadError} onRetry={() => void run()} />
          )}

          {result && result.findings.length === 0 && (
            <div className="aks-empty mt-4"><p className="aks-empty-sub !mt-0">
              {t.checkClean}
            </p></div>
          )}
          {result && result.findings.length > 0 && (
            <>
              <p className="aks-meta mt-4 font-semibold">
                {L(
                  `Menampilkan ${formatCount(shown, lang)} dari ${formatCount(result.findings.length, lang)} temuan. Perbaiki yang teratas dulu, lalu periksa lagi.`,
                  `Showing ${formatCount(shown, lang)} of ${formatCount(result.findings.length, lang)} findings. Fix the top ones first, then check again.`,
                )}
              </p>
              <ul className="mt-2 divide-y divide-ink/10 border-y aks-divider dark:divide-white/[0.07]">
                {result.findings.slice(0, MAX_SHOWN).map((finding, index) => (
                  <li
                    key={`${finding.chapterNumber}-${finding.kind}-${index}`}
                    className="py-3 text-sm"
                  >
                    <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <span className="aks-badge bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
                        {`${t.chapter} ${finding.chapterNumber} · ${kindLabel(finding.kind)}`}
                      </span>
                      <Link
                        href={`/novel/${encodeURIComponent(publicNovelId)}/chapter/${finding.chapterNumber}`}
                        className="aks-link"
                      >
                        {L("Baca babnya", "Read the chapter")}
                      </Link>
                      {!locked && (
                        <Link
                          href={`/studio/write/${encodeURIComponent(slug)}/${finding.chapterNumber}`}
                          className="aks-link"
                        >
                          {L("Buka di editor", "Open in editor")}
                        </Link>
                      )}
                    </p>
                    <p className="mt-1.5 break-words border-l-2 border-ink/15 pl-3 font-reader text-[16px] italic leading-relaxed text-ink/75 dark:border-white/15 dark:text-white/75">
                      {finding.excerpt}
                    </p>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </StudioSection>
  );
}
