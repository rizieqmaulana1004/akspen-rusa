"use client";

// Illustrator cover delivery: pick an image, preview it locally,
// upload it (existing /author/cover-upload path), then deliver.
// The writer only ever sees the watermarked preview until they
// accept — the final URL is redacted server-side, and this
// component never shows it to anyone but the illustrator.
// An https URL fallback stays for illustrators who host elsewhere,
// with an honest warning that it cannot be watermarked.

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import {
  coverUploadProblem,
  istudioText,
  type IstudioKey,
} from "@/lib/illustratorStudio";
import {
  deliverCover,
  uploadCover,
  type CoverContract,
} from "@/lib/studio";
import {
  inputClass,
  labelClass,
  primaryButtonClass,
  secondaryButtonClass,
  studioErrorMessage,
} from "./StudioUi";

export function IllustratorUpload({
  contractId,
  hasDelivery,
  onDelivered,
}: {
  contractId: string;
  hasDelivery: boolean;
  onDelivered: (updated: CoverContract) => void;
}) {
  const { t, lang } = useI18n();
  const tx = (key: IstudioKey, vars?: Record<string, string | number>) =>
    istudioText(t as unknown as Record<string, unknown>, lang, key, vars);
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [urlMode, setUrlMode] = useState(false);
  const [coverUrl, setCoverUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function onPick(picked: File | null) {
    setError(null);
    if (!picked) {
      setFile(null);
      return;
    }
    const problem = coverUploadProblem(picked);
    if (problem === "too_large") {
      setError(tx("istudio.uploadTooLarge"));
      setFile(null);
      return;
    }
    if (problem === "bad_type") {
      setError(tx("istudio.uploadBadType"));
      setFile(null);
      return;
    }
    setFile(picked);
  }

  async function onSend() {
    setError(null);
    setBusy(true);
    try {
      const path = urlMode
        ? coverUrl.trim()
        : await uploadCover(file as File);
      const updated = await deliverCover(contractId, path);
      setFile(null);
      setCoverUrl("");
      if (fileRef.current) fileRef.current.value = "";
      onDelivered(updated);
    } catch (err) {
      setError(studioErrorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  const canSend = urlMode
    ? /^https:\/\//i.test(coverUrl.trim())
    : file !== null;

  return (
    <div className="mt-4 border-t border-ice-deep/10 pt-4 dark:border-white/10">
      <h4 className="text-sm font-semibold text-navy dark:text-white">
        {hasDelivery ? t.illDeliverRevision : tx("istudio.uploadTitle")}
      </h4>
      <p className="mt-1 max-w-xl text-[13px] leading-relaxed text-ink/60 dark:text-white/60">
        {tx("istudio.uploadHint")}
      </p>
      {error && (
        <p
          role="alert"
          className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-800 dark:border-red-400/30 dark:bg-red-500/10 dark:text-red-200"
        >
          {error}
        </p>
      )}
      {!urlMode ? (
        <div className="mt-3 flex flex-wrap items-start gap-4">
          {previewUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={previewUrl}
              alt=""
              className="aspect-[2/3] w-24 shrink-0 rounded-lg object-cover ring-1 ring-black/10 dark:ring-white/10"
            />
          )}
          <div className="min-w-0">
            <input
              ref={fileRef}
              id={`ill-upload-${contractId}`}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              onChange={(e) => onPick(e.target.files?.[0] ?? null)}
            />
            <label
              htmlFor={`ill-upload-${contractId}`}
              className={`${secondaryButtonClass} cursor-pointer`}
            >
              {file ? tx("istudio.uploadReplace") : tx("istudio.uploadChoose")}
            </label>
            {file && (
              <p className="mt-2 break-all text-[13px] font-semibold text-ink/60 dark:text-white/60">
                {file.name}
              </p>
            )}
            <button
              type="button"
              onClick={() => setUrlMode(true)}
              className="mt-2 flex min-h-[44px] items-center text-sm font-semibold text-ice-deep underline-offset-4 hover:underline dark:text-ice-bright"
            >
              {tx("istudio.uploadOrUrl")}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-3">
          <label className={labelClass} htmlFor={`ill-url-deliver-${contractId}`}>
            {t.illCoverUrl}
          </label>
          <input
            id={`ill-url-deliver-${contractId}`}
            type="url"
            value={coverUrl}
            onChange={(e) => setCoverUrl(e.target.value)}
            className={inputClass}
            placeholder="https://…"
          />
          <p className="mt-1.5 text-[13px] font-semibold text-ink/60 dark:text-white/60">
            {tx("istudio.uploadUrlWarning")}
          </p>
          <button
            type="button"
            onClick={() => setUrlMode(false)}
            className="mt-1 flex min-h-[44px] items-center text-sm font-semibold text-ice-deep underline-offset-4 hover:underline dark:text-ice-bright"
          >
            {tx("istudio.uploadChoose")}
          </button>
        </div>
      )}
      <div className="mt-3">
        <button
          type="button"
          disabled={!canSend || busy}
          onClick={() => void onSend()}
          className={primaryButtonClass}
        >
          {busy ? tx("istudio.uploadSending") : tx("istudio.uploadSend")}
        </button>
      </div>
    </div>
  );
}
