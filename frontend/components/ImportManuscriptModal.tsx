"use client";

// Import-manuscript modal: pick / drop a .txt or .md file, preview the
// chapters detected by lib/manuscriptImport, tweak titles, choose which
// chapters to bring in, then hand the selection to the parent callback.
// No API calls here — the parent creates chapters after confirm.

import { useEffect, useMemo, useRef, useState } from "react";
import { formatCount, useI18n } from "@/lib/i18n";
import {
  isSupportedManuscriptFile,
  MANUSCRIPT_ACCEPT,
  parseManuscript,
  type ImportedChapter,
} from "@/lib/manuscriptImport";
import { LogoMark } from "./Logo";
import { ModalShell } from "./ModalShell";
import { useStudio2Text } from "./StudioEmptyState";

export type { ImportedChapter };

export interface ImportManuscriptModalProps {
  open: boolean;
  onClose: () => void;
  /** Selected chapters (titles as edited in the preview) + source file. */
  onConfirmImport: (
    chapters: ImportedChapter[],
    fileName: string,
  ) => void | Promise<void>;
  /** Shown in the subtitle, e.g. the novel chapters will be added to. */
  novelTitle?: string;
  /** Label for unnumbered chapters, forwarded to parseManuscript. */
  defaultLabel?: string;
  busy?: boolean;
}

const MAX_FILE_BYTES = 10 * 1024 * 1024;

interface PreviewRow {
  chapter: ImportedChapter;
  included: boolean;
  title: string;
}

export function ImportManuscriptModal({
  open,
  onClose,
  onConfirmImport,
  novelTitle,
  defaultLabel,
  busy = false,
}: ImportManuscriptModalProps) {
  const { t, lang } = useI18n();
  const s2 = useStudio2Text();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [rows, setRows] = useState<PreviewRow[]>([]);
  const [dragging, setDragging] = useState(false);
  const [reading, setReading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A confirm attempt failed mid-import: chapters are created one
  // by one by the parent, so some may already exist. Re-confirming
  // the same selection would duplicate them, so confirm stays
  // disabled until a different file is chosen (or the modal is
  // reopened after checking the chapter list).
  const [confirmFailed, setConfirmFailed] = useState(false);

  // Fresh state every time the modal is opened.
  useEffect(() => {
    if (!open) return;
    setFileName(null);
    setRows([]);
    setError(null);
    setDragging(false);
    setConfirming(false);
    setConfirmFailed(false);
  }, [open]);

  // Esc/backdrop close: ModalShell (disabled while confirming).

  const selected = useMemo(() => rows.filter((row) => row.included), [rows]);
  const selectedWords = selected.reduce(
    (sum, row) => sum + row.chapter.wordCount,
    0,
  );

  if (!open) return null;

  async function handleFile(file: File) {
    setError(null);
    setConfirmFailed(false);
    if (!isSupportedManuscriptFile(file.name, file.type)) {
      setError(
        s2(
          "importErrType",
          "Format tidak didukung. Pakai file .txt atau .md.",
          "Unsupported format. Use a .txt or .md file.",
        ),
      );
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError(
        s2(
          "importErrSize",
          "File terlalu besar (maksimal 10 MB).",
          "File is too large (10 MB maximum).",
        ),
      );
      return;
    }
    setReading(true);
    try {
      const text = await file.text();
      const chapters = parseManuscript(text, { defaultLabel });
      if (chapters.length === 0) {
        setFileName(null);
        setRows([]);
        setError(
          s2(
            "importErrEmpty",
            "File itu kosong — tidak ada bab yang bisa diimpor.",
            "That file is empty — there are no chapters to import.",
          ),
        );
        return;
      }
      setFileName(file.name);
      setRows(
        chapters.map((chapter) => ({
          chapter,
          // Heading-only chapters start excluded; author can re-include.
          included: chapter.body.trim().length > 0,
          title: chapter.title,
        })),
      );
    } catch {
      setError(
        s2(
          "importErrRead",
          "File tidak bisa dibaca. Coba file lain.",
          "The file could not be read. Try another file.",
        ),
      );
    } finally {
      setReading(false);
    }
  }

  async function handleConfirm() {
    if (!fileName || selected.length === 0 || confirming || confirmFailed) return;
    setConfirming(true);
    setError(null);
    try {
      await onConfirmImport(
        selected.map((row) => ({ ...row.chapter, title: row.title.trim() })),
        fileName,
      );
      onClose();
    } catch (err) {
      // The parent may report how far it got ({createdCount}); when
      // it doesn't, be honest that the count is unknown instead of
      // claiming nothing was created.
      const createdCount =
        err && typeof err === "object" && "createdCount" in err
          ? Number((err as { createdCount?: unknown }).createdCount)
          : NaN;
      setConfirmFailed(true);
      setError(
        Number.isFinite(createdCount)
          ? s2(
              "importErrPartial",
              "Impor berhenti di tengah: {count} bab sudah dibuat sebelum gagal. Tombol impor dinonaktifkan untuk pilihan ini supaya tidak dobel — periksa daftar bab, lalu impor sisanya saja bila perlu.",
              "Import stopped partway: {count} chapter(s) were already created before it failed. Import is disabled for this selection so nothing duplicates — check the chapter list, then import only the remainder if needed.",
              { count: createdCount },
            )
          : s2(
              "importErrConfirm",
              "Impor berhenti di tengah dan sebagian bab mungkin sudah dibuat. Jangan impor ulang file yang sama — tombol impor dinonaktifkan untuk pilihan ini supaya tidak dobel. Periksa daftar bab dulu, lalu impor bab yang belum masuk saja.",
              "Import stopped partway and some chapters may already have been created. Do not re-import the same file — import is disabled for this selection so nothing duplicates. Check the chapter list first, then import only the chapters that are missing.",
            ),
      );
    } finally {
      setConfirming(false);
    }
  }

  function chapterHeading(chapter: ImportedChapter): string {
    return chapter.number > 0
      ? `${chapter.label} ${chapter.number}`
      : chapter.label;
  }

  return (
    <ModalShell
      label={s2("importTitle", "Impor Naskah", "Import Manuscript")}
      onClose={onClose}
      closeDisabled={confirming}
      panelClassName="max-w-2xl !overflow-hidden"
    >
      <div className="flex max-h-[calc(92dvh-3rem)] flex-col">
        <div className="flex items-start gap-4">
          <LogoMark className="hidden h-12 w-12 shrink-0 sm:block" />
          <div className="min-w-0 flex-1">
            <h2 className="font-reader text-[22px] font-bold leading-tight text-ink dark:text-white">
              {s2("importTitle", "Impor Naskah", "Import Manuscript")}
            </h2>
            <p className="mt-1.5 text-sm leading-6 text-ink/65 dark:text-white/65">
              {novelTitle
                ? s2(
                    "importSubtitleNovel",
                    "Bab dari file .txt/.md akan ditambahkan ke “{novel}” sebagai draf. Judul bab seperti “Bab 1: …” atau “# Judul” terdeteksi otomatis.",
                    "Chapters from a .txt/.md file will be added to “{novel}” as drafts. Headings like “Chapter 1: …” or “# Title” are detected automatically.",
                    { novel: novelTitle },
                  )
                : s2(
                    "importSubtitle",
                    "Pilih file .txt atau .md. Judul bab seperti “Bab 1: …” atau “# Judul” terdeteksi otomatis, lalu kamu bisa meninjau sebelum impor.",
                    "Pick a .txt or .md file. Headings like “Chapter 1: …” or “# Title” are detected automatically, and you can review before importing.",
                  )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={confirming}
            aria-label={t.close}
            className="aks-icon-btn shrink-0"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" className="h-5 w-5"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>

        <div className="mt-5 min-h-0 flex-1 overflow-y-auto pr-1">
          <div
            role="button"
            tabIndex={0}
            aria-label={s2(
              "importDropLabel",
              "Pilih file naskah .txt atau .md",
              "Choose a .txt or .md manuscript file",
            )}
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void handleFile(file);
            }}
            className={`cursor-pointer rounded-[24px] border border-dashed transition active:scale-[0.99] px-5 py-7 text-center transition-colors ${
              dragging
                ? "border-ice-deep bg-ice-soft/70 dark:border-ice dark:bg-ice/10"
                : "border-ink/25 hover:border-ice-deep/50 hover:bg-ice-soft/40 dark:border-white/25 dark:hover:border-ice/50 dark:hover:bg-white/[0.04]"
            }`}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="mx-auto h-5 w-5 text-ink/45 dark:text-white/45"><path d="M12 16V4M7 9l5-5 5 5" /><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" /></svg>
            <p className="mt-2.5 break-words text-[15px] font-semibold text-ink dark:text-white">
              {reading
                ? s2("importReading", "Membaca file…", "Reading file…")
                : fileName
                  ? fileName
                  : s2(
                      "importDropTitle",
                      "Seret file ke sini, atau klik untuk memilih",
                      "Drag a file here, or click to choose",
                    )}
            </p>
            <p className="aks-meta mt-1">
              {fileName
                ? s2(
                    "importDropReplace",
                    "Klik untuk mengganti file",
                    "Click to choose a different file",
                  )
                : s2(
                    "importDropHint",
                    "Format .txt atau .md, maksimal 10 MB",
                    ".txt or .md format, 10 MB maximum",
                  )}
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept={MANUSCRIPT_ACCEPT}
              className="sr-only"
              aria-hidden="true"
              tabIndex={-1}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void handleFile(file);
              }}
            />
          </div>

          {error && (
            <p
              role="alert"
              className="aks-fade-in mt-4 rounded-[20px] border border-danger/25 bg-danger-soft px-3.5 py-2.5 text-sm font-medium leading-6 text-danger dark:border-danger-bright/30 dark:bg-danger/10 dark:text-danger-bright"
            >
              {error}
            </p>
          )}

          {rows.length > 0 && (
            <div className="mt-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="aks-h3">
                  {s2(
                    "importPreviewTitle",
                    "Pratinjau Bab ({count})",
                    "Chapter Preview ({count})",
                    { count: rows.length },
                  )}
                </h3>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setRows((prev) =>
                        prev.map((r) => ({
                          ...r,
                          included: r.chapter.body.trim().length > 0,
                        })),
                      )
                    }
                    className="aks-btn-ghost aks-btn-sm"
                  >
                    {s2("importSelectAll", "Pilih Semua", "Select All")}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setRows((prev) => prev.map((r) => ({ ...r, included: false })))
                    }
                    className="aks-btn-ghost aks-btn-sm"
                  >
                    {s2("importSelectNone", "Kosongkan", "Select None")}
                  </button>
                </div>
              </div>
              <ul className="mt-3 divide-y divide-ink/[0.08] border-y border-ink/[0.08] dark:divide-white/10 dark:border-white/10">
                {rows.map((row, index) => (
                  <li
                    key={`${row.chapter.label}-${row.chapter.number}-${index}`}
                    className={`py-3 ${row.included ? "" : "opacity-55"}`}
                  >
                    <div className="flex flex-wrap items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={row.included}
                        disabled={!row.chapter.body.trim()}
                        aria-label={s2(
                          "importIncludeChapter",
                          "Impor {heading}",
                          "Import {heading}",
                          { heading: chapterHeading(row.chapter) },
                        )}
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((r, i) =>
                              i === index ? { ...r, included: e.target.checked } : r,
                            ),
                          )
                        }
                        className="h-[18px] w-[18px] shrink-0 accent-[#0369a1]"
                      />
                      <span className="aks-badge shrink-0 bg-ice-soft px-2 py-1 normal-case tracking-normal text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
                        {chapterHeading(row.chapter)}
                      </span>
                      <input
                        value={row.title}
                        maxLength={200}
                        disabled={!row.included}
                        aria-label={s2(
                          "importChapterTitleLabel",
                          "Judul {heading}",
                          "Title of {heading}",
                          { heading: chapterHeading(row.chapter) },
                        )}
                        placeholder={s2(
                          "importChapterTitlePlaceholder",
                          "Judul bab (opsional)",
                          "Chapter title (optional)",
                        )}
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((r, i) =>
                              i === index ? { ...r, title: e.target.value } : r,
                            ),
                          )
                        }
                        className="aks-input !mt-0 min-w-[140px] flex-1"
                      />
                      <span className="shrink-0 whitespace-nowrap text-[13px] tabular-nums text-ink/55 dark:text-white/55">
                        {`${formatCount(row.chapter.wordCount, lang)} ${t.words}`}
                      </span>
                    </div>
                    {row.chapter.body.trim() ? (
                      <p className="mt-2 line-clamp-2 pl-[30px] font-reader text-[15px] leading-6 text-ink/65 dark:text-white/65">
                        {row.chapter.body.replace(/\s+/g, " ").slice(0, 220)}
                      </p>
                    ) : (
                      <p className="mt-2 pl-[30px] text-sm font-medium text-danger dark:text-danger-bright">
                        {s2(
                          "importChapterEmptyBody",
                          "Bab ini tidak punya isi — tidak dipilih secara bawaan.",
                          "This chapter has no body — excluded by default.",
                        )}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-ink/[0.08] pt-4 dark:border-white/10">
          <p className="aks-meta mr-auto tabular-nums" aria-live="polite">
            {rows.length > 0
              ? s2(
                  "importSelectedSummary",
                  "{count} bab · {words} kata dipilih",
                  "{count} chapters · {words} words selected",
                  {
                    count: selected.length,
                    words: formatCount(selectedWords, lang),
                  },
                )
              : s2(
                  "importNoFileYet",
                  "Belum ada file dipilih.",
                  "No file chosen yet.",
                )}
          </p>
          <button
            type="button"
            onClick={onClose}
            disabled={confirming}
            className="aks-btn-secondary"
          >
            {t.studioCancel}
          </button>
          <button
            type="button"
            disabled={busy || confirming || confirmFailed || reading || selected.length === 0}
            title={
              confirmFailed
                ? s2(
                    "importConfirmDisabledPartial",
                    "Dinonaktifkan setelah impor sebagian — periksa daftar bab dulu supaya tidak dobel",
                    "Disabled after a partial import — check the chapter list first to avoid duplicates",
                  )
                : undefined
            }
            onClick={() => void handleConfirm()}
            className="aks-btn-primary"
          >
            {confirmFailed
              ? s2("importConfirmPartialDone", "Impor Sebagian — Periksa Daftar Bab", "Partially Imported — Check Chapters")
              : confirming
              ? s2("importConfirming", "Mengimpor…", "Importing…")
              : s2(
                  "importConfirm",
                  "Impor {count} Bab",
                  "Import {count} Chapters",
                  { count: selected.length },
                )}
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
