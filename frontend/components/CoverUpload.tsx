"use client";

// Manual cover upload widget (Maulana, 2026-12-13): authors who
// already have a cover upload it themselves — click or drag-drop,
// preview, replace/remove. Below it, the "Belum punya cover?" link
// leads to the illustrator marketplace (order a cover instead).

import Link from "@/components/LocaleLink";
import { useRef, useState, type DragEvent } from "react";
import { resolveCoverUrl } from "@/lib/api";
import { usableCoverUrl } from "@/lib/coverArt";
import { imageStorageErrorMessage } from "@/lib/chapterImage";
import { useI18n } from "@/lib/i18n";
import { NovelCover } from "./NovelCover";

const MAX_BYTES = 5 << 20;
const ACCEPTED = ["image/jpeg", "image/png", "image/webp"];

export function CoverUpload({
  currentUrl,
  title,
  author,
  genre,
  onUpload,
  onRemove,
  noCoverHref,
  onNoCover,
}: {
  /** Current cover (display URL or /uploads path), if any. */
  currentUrl?: string | null;
  /** For the typographic placeholder shown until real art exists. */
  title?: string;
  author?: string;
  genre?: string;
  /** Uploads the file; resolves with the new cover value to store. */
  onUpload: (file: File) => Promise<string>;
  onRemove?: () => Promise<void>;
  /** Illustrator marketplace link (create flow). */
  noCoverHref?: string;
  /** Or a callback (manager: reveal the Pesan Cover form). */
  onNoCover?: () => void;
}) {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A legacy gradient placeholder in the DB is not real cover art:
// show the upload prompt instead of the old giant-letter tile.
  const shown = preview ?? usableCoverUrl(resolveCoverUrl(currentUrl));

  async function handleFile(file: File | undefined) {
    if (!file || busy) return;
    setError(null);
    if (!ACCEPTED.includes(file.type)) {
      setError(t.studioCoverErrType);
      return;
    }
    if (file.size > MAX_BYTES) {
      setError(t.studioCoverErrSize);
      return;
    }
    const localPreview = URL.createObjectURL(file);
    setPreview(localPreview);
    setBusy(true);
    try {
      await onUpload(file);
      setPreview(null); // parent now holds the stored cover
    } catch (err) {
      setPreview(null);
      // 502 penyimpanan gambar: pesan jelas, bukan URL mentah.
      setError(imageStorageErrorMessage(err) ?? t.studioCoverErrUpload);
    } finally {
      setBusy(false);
      URL.revokeObjectURL(localPreview);
    }
  }

  async function handleRemove() {
    if (!onRemove || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onRemove();
      setPreview(null);
    } catch {
      setError(t.studioCoverErrUpload);
    } finally {
      setBusy(false);
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    void handleFile(e.dataTransfer.files?.[0]);
  }

  return (
    <div>
      <div className="flex flex-wrap items-start gap-4">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          aria-label={shown ? t.studioCoverReplace : t.studioCoverUpload}
          className={`relative aspect-[3/4] w-32 shrink-0 overflow-hidden rounded-lg border-2 border-dashed transition sm:w-36 ${
            dragging
              ? "border-ice bg-ice-soft dark:bg-ice/15"
              : "border-ice-deep/25 hover:border-ice dark:border-white/25"
          }`}
        >
          {shown ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={shown}
              alt=""
              className="absolute inset-0 h-full w-full object-cover"
            />
          ) : title?.trim() ? (
            // No art yet: the same flat typographic placeholder the
            // catalog shows (title + author), with the upload action
            // as a flat chip — never a bubble/initial tile.
            <>
              <NovelCover
                title={title}
                author={author}
                genre={genre}
                coverUrl={null}
                coverTone=""
                bare
                alt=""
                className="absolute inset-0 h-full w-full"
              />
              <span className="absolute inset-x-2 bottom-2 rounded-md bg-graphite/75 px-2 py-1.5 text-center text-xs font-semibold text-white">
                {busy ? t.studioCoverUploading : t.studioCoverUpload}
              </span>
            </>
          ) : (
            <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 px-3 text-center text-sm font-semibold text-ice-deep dark:text-ice-bright">
              <span aria-hidden="true" className="text-2xl">⬆</span>
              {busy ? t.studioCoverUploading : t.studioCoverUpload}
            </span>
          )}
          {busy && shown && (
            <span className="absolute inset-0 flex items-center justify-center bg-navy-deeper/50 text-sm font-semibold text-white">
              {t.studioCoverUploading}
            </span>
          )}
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-sm leading-relaxed text-ink/65 dark:text-white/65">
            {t.studioCoverUploadHint}
          </p>
          {shown && (
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => inputRef.current?.click()}
                className="inline-flex min-h-[44px] items-center rounded-full border border-ice-deep/25 px-4 text-sm font-semibold text-navy transition hover:border-ice hover:text-ice-deep disabled:opacity-50 dark:border-white/20 dark:text-white dark:hover:text-ice-bright"
              >
                {t.studioCoverReplace}
              </button>
              {onRemove && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRemove()}
                  className="inline-flex min-h-[44px] items-center rounded-full border border-danger/40 px-4 text-sm font-semibold text-danger transition hover:bg-danger-soft disabled:opacity-50 dark:border-danger-bright/40 dark:text-danger-bright dark:hover:bg-danger/10"
                >
                  {t.studioCoverRemove}
                </button>
              )}
            </div>
          )}
          {error && (
            <p role="alert" className="mt-3 text-sm font-semibold text-danger dark:text-danger-bright">
              {error}
            </p>
          )}
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          void handleFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {(noCoverHref || onNoCover) && (
        <p className="mt-4 text-sm text-ink/65 dark:text-white/65">
          {noCoverHref ? (
            <Link
              href={noCoverHref}
              className="font-semibold text-ice-deep hover:underline dark:text-ice-bright"
            >
              {t.studioNoCoverYet}
            </Link>
          ) : (
            <button
              type="button"
              onClick={onNoCover}
              className="font-semibold text-ice-deep hover:underline dark:text-ice-bright"
            >
              {t.studioNoCoverYet}
            </button>
          )}
          {` ${t.studioNoCoverYetHint}`}
        </p>
      )}
    </div>
  );
}
