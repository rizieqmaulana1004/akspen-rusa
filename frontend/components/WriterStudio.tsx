"use client";

// Studio Sastra pribadi: Beranda + Karya. Pill HP lengkap
// Beranda · Karya · + (langsung form Novel Baru) ·
// Praktik · Tools (Rizieq, 2026-12-26: fill tetap, tapi item jangan
// cuma Beranda + + kosong); desktop sidebar yang sama.
// Karya pribadi tanpa metrik publik: bab, kata, dan terakhir
// diubah saja.

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { formatChapterTitle } from "@/lib/formatChapter";
import { formatCount, useI18n } from "@/lib/i18n";
import {
  deleteChapter,
  fetchStudioChapters,
  patchNovel,
  removeNovelCover,
  uploadNovelCover,
  type StudioChapterMeta,
  type StudioNovel,
} from "@/lib/studio";
import {
  clampPage,
  countWords,
  pageCount,
  pageSlice,
  paginationWindow,
  SYNOPSIS_MAX_WORDS,
  TITLE_MAX_WORDS,
  type WriterLocation,
  type WriterPart,
  type WriterTab,
} from "@/lib/writerStudio";
import {
  downloadNovelExport,
  type NovelExportFormat,
} from "@/lib/api";
import { useRouter } from "next/navigation";
import { ModalShell } from "./ModalShell";
import { useConfirm } from "./ConfirmDialog";
import { STUDIO_NAV_ICONS, StudioFloatingNav } from "./StudioFloatingNav";
import { formatDate, studioGenreLabel } from "./StudioUi";
import { NovelCover } from "./NovelCover";
import { StudioContinueCard } from "./StudioContinueCard";
import { PendingLink } from "./PendingLink";

const ICONS = {
  pen: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z",
  chevronRight: "m9 6 6 6-6 6",
  upload: "M12 16V4m0 0 4 4m-4-4L8 8M4 20h16",
  trash: "M3 6h18M8 6V4h8v2m1 0-1 14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L6 6",
  pencil: "M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z",
  x: "M18 6 6 18M6 6l12 12",
  plus: "M12 5v14M5 12h14",
  download: "M12 4v12m0 0 4-4m-4 4-4-4M4 20h16",
};

/** Total bab karya pribadi — satu format buat semua sel hitungan. */
function chapterCountLabel(
  novel: Pick<StudioNovel, "publishedChapters" | "draftChapters">,
  lang: Parameters<typeof formatCount>[1],
): string {
  return formatCount(novel.publishedChapters + novel.draftChapters, lang);
}

function Icon({ d, className = "h-5 w-5" }: { d: string; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`${className} shrink-0`}
    >
      <path d={d} />
    </svg>
  );
}

function SectionHead({
  title,
  onMore,
  moreLabel,
  trailing,
}: {
  title: string;
  onMore?: () => void;
  moreLabel: string;
  trailing?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-2">
      <h2 className="aks-h2 min-w-0 grow truncate">{title}</h2>
      {trailing}
      {onMore && (
        <button
          type="button"
          onClick={onMore}
          aria-label={`${moreLabel}: ${title}`}
          title={moreLabel}
          className="aks-icon-btn -mr-2 shrink-0 text-ice-deep dark:text-ice-bright"
        >
          <Icon d={ICONS.chevronRight} className="h-6 w-6" />
        </button>
      )}
    </div>
  );
}

function Pagination({
  page,
  total,
  onPage,
}: {
  page: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const { lang } = useI18n();
  const pages = pageCount(total);
  if (pages <= 1) return null;
  const btn =
    "flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full px-2 text-sm font-semibold tabular-nums transition disabled:opacity-35";
  return (
    <nav aria-label={lang === "id" ? "Halaman" : "Pagination"} className="mt-3 flex flex-wrap items-center justify-center gap-1">
      <button type="button" disabled={page <= 1} onClick={() => onPage(page - 1)} className={btn} aria-label={lang === "id" ? "Sebelumnya" : "Previous"}>
        ‹
      </button>
      {paginationWindow(page, pages).map((item) => (
        <button
          key={item}
          type="button"
          onClick={() => onPage(item)}
          aria-current={item === page ? "page" : undefined}
          className={`${btn} ${item === page ? "bg-ice-calm text-white" : "text-ink/65 hover:bg-ink/[0.05] dark:text-white/65 dark:hover:bg-white/10"}`}
        >
          {item}
        </button>
      ))}
      <button type="button" disabled={page >= pages} onClick={() => onPage(page + 1)} className={btn} aria-label={lang === "id" ? "Berikutnya" : "Next"}>
        ›
      </button>
    </nav>
  );
}

function WorksTable({
  novels,
  onManage,
  preview = false,
}: {
  novels: StudioNovel[];
  onManage: (novel: StudioNovel) => void;
  preview?: boolean;
}) {
  const { t, lang } = useI18n();
  const [page, setPage] = useState(1);
  const sorted = useMemo(
    () =>
      [...novels].sort((a, b) =>
        (b.updatedAt || "").localeCompare(a.updatedAt || ""),
      ),
    [novels],
  );
  const current = clampPage(page, sorted.length);
  const rows = preview ? sorted.slice(0, 5) : pageSlice(sorted, current);
  // Total kata tidak ada di payload novel: jumlahkan wordCount
  // bab hanya untuk baris yang sedang terlihat (maks 10),
  // cache per slug+updatedAt+jumlah bab selama tabel terpasang.
  // undefined = masih dimuat, null = gagal (tampil —, bukan 0).
  const [wordTotals, setWordTotals] = useState<
    Record<string, number | null>
  >({});
  const wordCacheRef = useRef(new Map<string, number | null>());
  const rowsKey = rows
    .map(
      (novel) =>
        `${novel.slug}@${novel.updatedAt}#${novel.publishedChapters + novel.draftChapters}`,
    )
    .join("|");
  useEffect(() => {
    let cancelled = false;
    const missing = rows.filter(
      (novel) =>
        !wordCacheRef.current.has(
          `${novel.slug}@${novel.updatedAt}#${novel.publishedChapters + novel.draftChapters}`,
        ),
    );
    if (missing.length > 0) {
      void Promise.allSettled(
        missing.map(async (novel) => {
          const chapters = await fetchStudioChapters(novel.slug);
          return {
            key: `${novel.slug}@${novel.updatedAt}#${novel.publishedChapters + novel.draftChapters}`,
            total: chapters.reduce((sum, c) => sum + c.wordCount, 0),
          };
        }),
      ).then((results) => {
        results.forEach((result, i) => {
          const novel = missing[i];
          const key = `${novel.slug}@${novel.updatedAt}#${novel.publishedChapters + novel.draftChapters}`;
          wordCacheRef.current.set(
            key,
            result.status === "fulfilled" ? result.value.total : null,
          );
        });
        if (!cancelled) {
          setWordTotals(Object.fromEntries(wordCacheRef.current));
        }
      });
    } else {
      setWordTotals(Object.fromEntries(wordCacheRef.current));
    }
    return () => {
      cancelled = true;
    };
    // rowsKey captures slug/updatedAt/chapter-count of visible rows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rowsKey]);
  if (sorted.length === 0) {
    return <p className="aks-card aks-meta mt-3 px-4 py-5 text-center">{t.wr2NoWorks}</p>;
  }
  const statusLabel = (novel: StudioNovel) =>
    novel.status === "completed"
        ? t.wr2StatusCompleted
        : novel.status === "hiatus"
          ? t.wr2StatusHiatus
          : t.wr2StatusOngoing;
  return (
    <div className="mt-3 min-w-0">
      <ul className="grid gap-3">
        {rows.map((novel) => (
          <li
            key={novel.id}
            className="flex min-w-0 gap-3 rounded-2xl border border-ink/10 bg-white p-3.5 shadow-card dark:border-white/10 dark:bg-graphite-surface"
          >
            <span className="w-[54px] shrink-0 overflow-hidden rounded-lg">
              <NovelCover
                title={novel.title}
                coverUrl={novel.coverUrl}
                coverTone=""
                bare
                compact
                className="aspect-[2/3] w-full"
              />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex min-w-0 items-start justify-between gap-2">
                <span className="min-w-0 truncate font-bold text-ink dark:text-white">
                  {novel.title}
                </span>
                <button
                  type="button"
                  onClick={() => onManage(novel)}
                  aria-label={`${t.wr2Manage}: ${novel.title}`}
                  title={t.wr2Manage}
                  className="-mr-1.5 -mt-1.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-lg font-bold text-ink/55 transition hover:bg-ink/[0.05] hover:text-ink dark:text-white/55 dark:hover:bg-white/10 dark:hover:text-white"
                >
                  ⋯
                </button>
              </span>
              <span className="aks-meta block truncate">
                {`${studioGenreLabel(t, novel.genre)} · ${statusLabel(novel)}`}
              </span>
              <span className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] tabular-nums text-ink/70 dark:text-white/70">
                <span>
                  {`${chapterCountLabel(novel, lang)} ${t.wr2ColChapters.toLowerCase()}`}
                </span>
                <span>
                  {(() => {
                    const total =
                      wordTotals[
                        `${novel.slug}@${novel.updatedAt}#${novel.publishedChapters + novel.draftChapters}`
                      ];
                    const label = lang === "id" ? "kata" : "words";
                    return total === undefined
                      ? `… ${label}`
                      : total === null
                        ? `— ${label}`
                        : `${formatCount(total, lang)} ${label}`;
                  })()}
                </span>
                <span>
                  {`${t.studioUpdatedAt} ${
                    novel.updatedAt
                      ? formatDate(novel.updatedAt, lang)
                      : "—"
                  }`}
                </span>
              </span>
            </span>
          </li>
        ))}
      </ul>
      {!preview && <Pagination page={current} total={sorted.length} onPage={setPage} />}
    </div>
  );
}

function ManageNovelModal({
  novel,
  onClose,
  onChanged,
}: {
  novel: StudioNovel;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  const [current, setCurrent] = useState(novel);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(novel.title);
  const [editingDesc, setEditingDesc] = useState(false);
  const [descDraft, setDescDraft] = useState(novel.synopsis ?? "");
  const [chapters, setChapters] = useState<StudioChapterMeta[] | null>(null);
  const [chaptersError, setChaptersError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const loadChapters = useCallback(() => {
    setChaptersError(false);
    fetchStudioChapters(novel.slug)
      .then(setChapters)
      .catch(() => {
        setChapters([]);
        setChaptersError(true);
      });
  }, [novel.slug]);
  useEffect(loadChapters, [loadChapters]);

  async function run(
    action: () => Promise<void>,
    noticeText: string = t.wr2Saved,
    errorText: string = t.wr2SaveError,
  ) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
      setNotice(noticeText);
      onChanged();
    } catch {
      setError(errorText);
    } finally {
      setBusy(false);
    }
  }

  async function removeCover() {
    const ok = await confirm(
      lang === "id"
        ? `Cover pribadi “${current.title}” akan dihapus. Karya dan babnya tidak ikut terhapus.`
        : `The private cover of “${current.title}” will be removed. The work and its chapters stay.`,
      {
        title: lang === "id" ? "Hapus cover?" : "Remove cover?",
        destructive: true,
        confirmLabel: lang === "id" ? "Hapus Cover" : "Remove Cover",
      },
    );
    if (!ok) return;
    await run(
      async () => {
        await removeNovelCover(current.slug);
        setCurrent((c) => ({ ...c, coverUrl: null }));
      },
      lang === "id" ? "Cover dihapus" : "Cover removed",
    );
  }

  async function removeChapter(chapter: StudioChapterMeta) {
    const label = formatChapterTitle(
      chapter.chapterLabel,
      chapter.number,
      chapter.title,
    );
    const ok = await confirm(
      lang === "id"
        ? `“${label}” akan dihapus permanen dan tidak bisa dikembalikan.`
        : `“${label}” will be permanently deleted and cannot be restored.`,
      {
        title: t.wr2ConfirmDeleteChapter,
        destructive: true,
        confirmLabel: t.wr2YesDelete,
      },
    );
    if (!ok) return;
    await run(
      async () => {
        await deleteChapter(current.slug, chapter.number);
        loadChapters();
      },
      lang === "id" ? "Bab dihapus" : "Chapter deleted",
    );
  }

  async function exportWork(format: NovelExportFormat) {
    await run(
      async () => {
        const { blob, filename } = await downloadNovelExport(
          current.slug,
          format,
        );
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = filename;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        // Revoke ditunda: revoke langsung bisa membatalkan
        // unduhan di sebagian browser sebelum file tersimpan.
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      },
      lang === "id"
        ? `Export ${format.toUpperCase()} dimulai. Periksa unduhanmu.`
        : `${format.toUpperCase()} export started. Check your downloads.`,
      lang === "id"
        ? "Export gagal. Coba lagi."
        : "Export failed. Try again.",
    );
  }

  const titleWords = countWords(titleDraft);
  const descWords = countWords(descDraft);

  return (
    <ModalShell label={`${t.wr2Manage}: ${current.title}`} onClose={onClose} closeOnBack panelClassName="max-w-lg">
      <div className="flex max-h-[min(80dvh,700px)] flex-col">
      <div className="flex items-start justify-between gap-3">
        <h2 className="aks-h2 min-w-0">{t.wr2ManageWorks}</h2>
        <button type="button" onClick={onClose} aria-label={t.wr2Close} className="aks-icon-btn -mr-2 -mt-1 shrink-0">
          <Icon d={ICONS.x} />
        </button>
      </div>

      <div className="mt-2 min-h-0 grow overflow-y-auto overscroll-contain pr-1">
      <div className="mt-2 min-w-0">
        <div className="min-w-0">
          {editingTitle ? (
            <div>
              <input
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                aria-label={t.wr2ColTitle}
                className="aks-input min-h-[44px] w-full"
                autoFocus
              />
              <p className={`aks-meta mt-1 tabular-nums ${titleWords > TITLE_MAX_WORDS ? "font-semibold text-danger dark:text-danger-bright" : ""}`}>
                {t.wr2Words.replace("{count}", String(titleWords)).replace("{max}", String(TITLE_MAX_WORDS))}
                {titleWords > TITLE_MAX_WORDS ? ` · ${t.wr2TitleTooLong.replace("{max}", String(TITLE_MAX_WORDS))}` : ""}
              </p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  disabled={busy || titleWords === 0 || titleWords > TITLE_MAX_WORDS}
                  onClick={() =>
                    void run(async () => {
                      const updated = await patchNovel(current.slug, { title: titleDraft.trim() });
                      setCurrent(updated);
                      setEditingTitle(false);
                    })
                  }
                  className="aks-btn-primary aks-btn-sm min-h-[44px]"
                >
                  {busy ? t.wr2Saving : t.wr2Save}
                </button>
                <button type="button" onClick={() => { setTitleDraft(current.title); setEditingTitle(false); }} className="aks-btn-ghost aks-btn-sm min-h-[44px]">
                  {t.cancel}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setEditingTitle(true)}
              title={t.wr2EditDescription}
              className="block min-h-[44px] w-full min-w-0 text-left"
            >
              <span className="block break-words font-reader text-xl font-bold leading-snug text-ink dark:text-white">
                {current.title}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Cover + deskripsi pribadi (Rizieq 2026-12-25): karya
          tidak publish, cover/deskripsi cuma buat pemilik. */}
      <div className="mt-5 flex gap-4">
        <span className="w-[84px] shrink-0 overflow-hidden rounded-xl">
          <NovelCover title={current.title} coverUrl={current.coverUrl}
            coverTone="" bare compact className="aspect-[2/3] w-full" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="aks-h3">Cover Pribadi</h3>
          <p className="aks-meta mt-1">Cuma kamu yang lihat. Karya tidak publish.</p>
          <input ref={fileRef} type="file" accept="image/*" className="hidden"
            aria-label="Upload cover pribadi"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              void run(async () => {
                const url = await uploadNovelCover(current.slug, f);
                setCurrent((c) => ({ ...c, coverUrl: url }));
              });
            }} />
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button type="button" disabled={busy}
              onClick={() => fileRef.current?.click()}
              className="aks-btn-secondary aks-btn-sm min-h-[44px]">
              {current.coverUrl ? "Ganti Cover" : "Tambah Cover"}
            </button>
            {current.coverUrl ? (
              <button type="button" disabled={busy}
                onClick={() => void removeCover()}
                className="aks-btn-ghost aks-btn-sm min-h-[44px] text-danger">
                Hapus Cover
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <div className="mt-5">
        <h3 className="aks-h3">Deskripsi</h3>
        {editingDesc ? (
          <div className="mt-2">
            <textarea value={descDraft} onChange={(e) => setDescDraft(e.target.value)}
              rows={4} aria-label="Deskripsi karya" autoFocus
              placeholder="Deskripsi karya pribadimu…"
              className="aks-input w-full resize-y leading-7" />
            <p className={`aks-meta mt-1 tabular-nums ${descWords > SYNOPSIS_MAX_WORDS ? "font-semibold text-danger" : ""}`}>
              {descWords} / {SYNOPSIS_MAX_WORDS} kata
            </p>
            <div className="mt-2 flex gap-2">
              <button type="button" disabled={busy || descWords > SYNOPSIS_MAX_WORDS}
                onClick={() => void run(async () => {
                  const updated = await patchNovel(current.slug, { synopsis: descDraft.trim() });
                  setCurrent(updated);
                  setEditingDesc(false);
                })}
                className="aks-btn-primary aks-btn-sm min-h-[44px]">
                {busy ? t.wr2Saving : t.wr2Save}
              </button>
              <button type="button"
                onClick={() => { setDescDraft(current.synopsis ?? ""); setEditingDesc(false); }}
                className="aks-btn-ghost aks-btn-sm min-h-[44px]">
                {t.cancel}
              </button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setEditingDesc(true)}
            className="mt-1.5 block min-h-[44px] w-full rounded-xl bg-ink/[0.03] px-3.5 py-3 text-left dark:bg-white/[0.05]">
            <span className="line-clamp-3 break-words text-sm leading-6 text-ink/80 dark:text-white/80">
              {current.synopsis?.trim() || "Belum ada deskripsi. Klik buat nambah."}
            </span>
          </button>
        )}
      </div>

      <div className="mt-5">
        <div className="flex items-center gap-2">
          <h3 className="aks-h3 min-w-0 grow">{t.wr2ChapterList}</h3>
          <PendingLink
            href={`/studio/write/${current.slug}/new`}
            className="aks-link inline-flex min-h-[44px] items-center gap-1 text-sm font-semibold"
          >
            <Icon d={ICONS.plus} className="h-4 w-4" />
            {t.wr2AddChapter}
          </PendingLink>
        </div>
        {chapters === null ? (
          <div aria-hidden="true" className="mt-2 h-20 animate-pulse rounded-lg bg-ink/[0.03] dark:bg-white/5" />
        ) : chaptersError ? (
          <p role="alert" className="aks-meta mt-2">
            {`${t.mpLoadError} `}
            <button type="button" onClick={loadChapters} className="aks-link font-semibold">
              {t.wr2Retry}
            </button>
          </p>
        ) : chapters.length === 0 ? (
          <p className="aks-meta mt-2">{t.wr2NoChapters}</p>
        ) : (
          <ul className="mt-1 divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
            {chapters.map((chapter) => (
              <li key={chapter.id} className="flex min-w-0 flex-wrap items-center gap-1 py-1">
                <span className="min-w-0 grow truncate text-sm font-semibold text-ink/85 dark:text-white/85">
                  {formatChapterTitle(chapter.chapterLabel, chapter.number, chapter.title)}
                </span>
                <span className="sr-only">{" · "}</span>
                <span className="aks-badge shrink-0">
                  {chapter.hasPendingEdit
                    ? lang === "id"
                      ? "Perubahan"
                      : "Edited"
                    : "Draf pribadi"}
                </span>
                <PendingLink
                  href={`/studio/write/${current.slug}/${chapter.number}`}
                  aria-label={`${t.wr2EditChapter}: ${formatChapterTitle(chapter.chapterLabel, chapter.number, chapter.title)}`}
                  title={t.wr2EditChapter}
                  className="aks-icon-btn shrink-0"
                >
                  <Icon d={ICONS.pencil} className="h-[18px] w-[18px]" />
                </PendingLink>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void removeChapter(chapter)}
                  aria-label={`${t.wr2DeleteChapter}: ${formatChapterTitle(chapter.chapterLabel, chapter.number, chapter.title)}`}
                  title={t.wr2DeleteChapter}
                  className="aks-icon-btn shrink-0 text-danger dark:text-danger-bright"
                >
                  <Icon d={ICONS.trash} className="h-[18px] w-[18px]" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {notice && !error && (
        <p role="status" className="mt-4 text-sm font-semibold text-ice-deep dark:text-ice-bright">
          ✓ {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-4 text-sm font-semibold text-danger dark:text-danger-bright">
          {error}
        </p>
      )}
      <div className="mt-5 border-t aks-divider pt-4">
        <h3 className="aks-h3">Export</h3>
        <div className="mt-2 flex flex-wrap gap-2">
          {(["pdf", "doc", "txt", "md", "epub"] as NovelExportFormat[]).map((format) => (
            <button key={format} type="button" disabled={busy} onClick={() => void exportWork(format)} className="aks-btn-secondary min-h-[44px] uppercase">{format}</button>
          ))}
        </div>
      </div>
          </div>
      </div>
    </ModalShell>
  );
}

function WorksActions({
  novels,
  onImport,
}: {
  novels: StudioNovel[];
  onImport: () => void;
}) {
  const { t } = useI18n();
  const [exportOpen, setExportOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const btn =
    "flex min-h-[52px] items-center justify-center gap-2 rounded-full px-3 text-center font-semibold";
  return (
    <div>
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => {
            if (novels.length === 0) {
              setNotice(t.wr2ImportNeedNovel);
              return;
            }
            setNotice(null);
            onImport();
          }}
          className={`${btn} aks-btn-secondary`}
        >
          <Icon d={ICONS.upload} className="h-5 w-5" />
          {t.wr2Import}
        </button>
        <button
          type="button"
          onClick={() => {
            if (novels.length === 0) {
              setNotice(t.wr2NoWorks);
              return;
            }
            setNotice(null);
            setExportOpen(true);
          }}
          className={`${btn} aks-btn-secondary`}
        >
          <Icon d={ICONS.download} className="h-5 w-5" />
          {t.wr2Export}
        </button>
      </div>
      {notice && (
        <p role="status" className="aks-meta mt-3 font-semibold">
          {notice}
        </p>
      )}
      {exportOpen && (
        <ExportPickerModal novels={novels} onClose={() => setExportOpen(false)} />
      )}
    </div>
  );
}


/** Pilih karya, export PDF/DOC/TXT/MD/EPUB dari server. */
function ExportPickerModal({
  novels,
  onClose,
}: {
  novels: StudioNovel[];
  onClose: () => void;
}) {
  const { t, lang } = useI18n();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const run = async (novel: StudioNovel, format: NovelExportFormat) => {
    setBusy(`${novel.slug}-${format}`);
    setError(false);
    setNotice(null);
    try {
      const { blob, filename } = await downloadNovelExport(novel.slug, format);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      setNotice(
        lang === "id"
          ? `Export ${format.toUpperCase()} “${novel.title}” dimulai. Periksa unduhanmu.`
          : `${format.toUpperCase()} export of “${novel.title}” started. Check your downloads.`,
      );
    } catch {
      setError(true);
    } finally {
      setBusy(null);
    }
  };
  return (
    <ModalShell label={t.wr2ExportPick} onClose={onClose} closeOnBack panelClassName="max-w-lg">
        <h2 className="aks-section-title">{t.wr2ExportPick}</h2>
        {error && (
          <p role="alert" className="mt-3 text-sm font-semibold text-danger dark:text-danger-bright">
            {lang === "id" ? "Export gagal. Coba lagi." : "Export failed. Try again."}
          </p>
        )}
        {notice && !error && (
          <p role="status" className="mt-3 text-sm font-semibold text-ice-deep dark:text-ice-bright">
            {notice}
          </p>
        )}
        <ul className="mt-3 max-h-[55dvh] divide-y divide-ink/[0.07] overflow-y-auto dark:divide-white/[0.07]">
          {novels.map((novel) => (
            <li key={novel.id} className="py-2.5">
              <div className="min-w-0">
              <span className="block truncate font-semibold text-ink dark:text-white">
                {novel.title}
              </span>
              <span className="mt-2 flex flex-wrap gap-2">
              {(["pdf", "doc", "txt", "md", "epub"] as NovelExportFormat[]).map((format) => (
                <button
                  key={format}
                  type="button"
                  disabled={busy !== null}
                  aria-busy={busy === `${novel.slug}-${format}`}
                  onClick={() => void run(novel, format)}
                  className="aks-btn-secondary aks-btn-sm min-h-[44px] shrink-0 uppercase"
                >
                  {format}
                </button>
              ))}
              </span>
              </div>
            </li>
          ))}
        </ul>
    </ModalShell>
  );
}

export function WriterStudio({
  title,
  novels,
  continueHref,
  location,
  onNavigate,
  initialManageSlug = null,
  onNovelsChanged,
  onImport,
}: {
  title: string;
  novels: StudioNovel[];
  continueHref: string | null;
  location: WriterLocation;
  onNavigate: (loc: WriterLocation) => void;
  /** ?manage=<slug> dari /studio/novels: buka modal Kelola karya itu. */
  initialManageSlug?: string | null;
  onNovelsChanged: () => void;
  onImport: () => void;
}) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const [manageNovel, setManageNovel] = useState<StudioNovel | null>(null);
  const handledManageSlugRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialManageSlug) return;
    if (handledManageSlugRef.current === initialManageSlug) return;
    handledManageSlugRef.current = initialManageSlug;
    const target = novels.find((novel) => novel.slug === initialManageSlug);
    if (target) setManageNovel(target);
  }, [initialManageSlug, novels]);
  const closeManage = useCallback(() => {
    setManageNovel(null);
    // Bersihkan ?manage= supaya refresh/back tidak membuka lagi
    // modal yang baru ditutup; tab tetap di Karya.
    const url = new URL(window.location.href);
    if (url.searchParams.has("manage")) {
      url.searchParams.delete("manage");
      window.history.replaceState(null, "", url.toString());
    }
  }, []);
  const tab = location.tab;

  // Land on the requested part after a tab switch (the > icons).
  // Fanfic/adaptation sections render after their fetch, so
  // retry briefly instead of scrolling once into nothing.
  useEffect(() => {
    if (!location.part) return;
    const id = `writer-part-${location.part}`;
    let tries = 0;
    let timer = 0;
    const attempt = () => {
      const el = document.getElementById(id);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      tries += 1;
      if (tries < 12) timer = window.setTimeout(attempt, 250);
    };
    timer = window.setTimeout(attempt, 60);
    return () => window.clearTimeout(timer);
  }, [location]);

  const go = (nextTab: WriterTab, part: WriterPart | null = null) =>
    onNavigate({ tab: nextTab, part });

  // Padding horizontal dari main AppShell (px-4/sm:px-6/lg:px-8);
  // jangan ditambah lagi di sini (padding dobel di HP).
  // Desktop lg+: lebar mengisi halaman (shell max-w-7xl).
  return (
    <div className="mx-auto w-full max-w-[880px] min-w-0 pb-28 pt-6 sm:pt-8 lg:grid lg:max-w-none lg:grid-cols-[auto_minmax(0,1fr)] lg:items-start lg:gap-8 lg:pb-16 lg:pt-10">
      {/* Pill lengkap: Beranda · Karya · + · Praktik · Tools.
          + langsung ke form Novel Baru (satu-satunya pilihan,
          tanpa modal perantara). Fill hanya item aktif dan +.
          Sidebar desktop urutan yang sama. */}
      <StudioFloatingNav
        label={title}
        centerLabel={lang === "id" ? "Novel Baru" : "New Novel"}
        centerHref="/studio/novels/new"
        left={[
          { key: "home", label: t.wr2TabHome, icon: STUDIO_NAV_ICONS.home, active: tab === "home", onClick: () => go("home") },
          { key: "works", label: t.wr2TabWorks, icon: STUDIO_NAV_ICONS.book, active: tab === "works", onClick: () => go("works") },
        ]}
        right={[
          { key: "praktik", label: lang === "id" ? "Praktik" : "Practice", icon: STUDIO_NAV_ICONS.praktik, active: false, onClick: () => router.push("/praktik") },
          { key: "tools", label: "Tools", icon: STUDIO_NAV_ICONS.tools, active: false, onClick: () => router.push("/tools") },
        ]}
      />

      <div className="min-w-0">
      <h1 className="flex items-center justify-center gap-2.5 text-center font-reader text-[30px] font-bold leading-tight text-ink dark:text-white sm:text-[34px] lg:justify-start lg:text-left">
        <span className="text-ice-calm dark:text-ice">
          <Icon d={ICONS.pen} className="h-8 w-8" />
        </span>
        {title}
      </h1>

      {tab === "home" && (
        <div role="tabpanel" id="writer-panel-home" aria-labelledby="writer-tab-home">
          {(() => {
            // Kartu dan tombol Lanjut satu sumber: novel yang
            // ditunjuk continueHref (terakhir ditulis), bukan
            // novel terakhir diubah yang bisa beda buku.
            const continueSlug = continueHref
              ? decodeURIComponent(
                  continueHref.split("/studio/write/")[1]?.split("/")[0] ?? "",
                )
              : "";
            const latest = novels.find((n) => n.slug === continueSlug);
            return (
              <StudioContinueCard
                label={t.wr2Continue}
                title={latest?.title ?? (lang === "id" ? "Belum ada karya" : "No works yet")}
                meta={
                  latest
                    ? `${chapterCountLabel(latest, lang)} ${t.wr2ColChapters.toLowerCase()}${latest.draftChapters > 0 ? ` · ${formatCount(latest.draftChapters, lang)} ${t.wr2Draft.toLowerCase()}` : ""}`
                    : lang === "id"
                      ? "Mulai karya pertamamu"
                      : "Start your first work"
                }
                coverUrl={latest?.coverUrl}
                actionLabel={latest && continueHref ? (lang === "id" ? "Lanjut" : "Continue") : lang === "id" ? "Buat Karya" : "Create"}
                href={
                  latest && continueHref
                    ? continueHref
                    : "/studio/novels/new"
                }
                stats={[]}
              />
            );
          })()}

          {/* Satu section saja: lebar penuh, bukan grid 2 kolom
              yang separuhnya kosong di desktop. */}
          <section id="writer-part-manage" aria-label={t.wr2ManageWorks} className="mt-8 min-w-0 scroll-mt-24">
            <SectionHead title={t.wr2ManageWorks} moreLabel={t.wr2SeeAll} onMore={() => go("works", "manage")} />
            <WorksTable
              novels={novels}
              preview
              onManage={(novel) => {
                go("works", "manage");
                setManageNovel(novel);
              }}
            />
          </section>
        </div>
      )}

      {tab === "works" && (
        <div role="tabpanel" id="writer-panel-works" aria-labelledby="writer-tab-works">
          <div className="mt-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
            <div className="min-w-0">
              <h2 className="aks-h2">{t.wr2TabWorks}</h2>
              <p className="aks-meta mt-1 font-semibold tabular-nums">
                {`${formatCount(novels.length, lang)} ${lang === "id" ? "karya" : "works"} · ${formatCount(novels.reduce((sum, n) => sum + n.publishedChapters + n.draftChapters, 0), lang)} ${lang === "id" ? "bab draf pribadi" : "private draft chapters"}`}
              </p>
            </div>
          </div>
          <div className="mt-5">
            <WorksActions novels={novels} onImport={onImport} />
          </div>
          <section id="writer-part-manage" aria-label={t.wr2ManageWorks} className="mt-10 scroll-mt-24">
            <SectionHead title={t.wr2ManageWorks} moreLabel={t.wr2SeeAll} />
            <WorksTable novels={novels} onManage={setManageNovel} />
          </section>
        </div>
      )}


      {manageNovel && (
        <ManageNovelModal
          novel={novels.find((n) => n.id === manageNovel.id) ?? manageNovel}
          onClose={closeManage}
          onChanged={onNovelsChanged}
        />
      )}
      </div>
    </div>
  );
}
