"use client";

// Cover sketch stage: illustrator submits a sketch, writer sees
// only the watermarked preview, approves (releases 30% of held
// escrow) or requests a revision. Final delivery stays locked
// server-side until an submitted sketch is approved.

import { useEffect, useRef, useState } from "react";
import { formatCount, useI18n } from "@/lib/i18n";
import { reviewCoverSketch, submitCoverSketch } from "@/lib/roleWorkflows";
import {
  fetchCoverPreviewBlobUrl,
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

export function CoverSketchPanel({
  contract,
  isWriter,
  isIllustrator,
  onChanged,
}: {
  contract: CoverContract;
  isWriter: boolean;
  isIllustrator: boolean;
  onChanged: () => void;
}) {
  const { t, lang } = useI18n();
  const L = (id: string, en: string) => (lang === "id" ? id : en);
  const sketch = contract.sketch;
  const final = contract.status === "completed" || contract.status === "cancelled";
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    if (!sketch?.previewUrl || sketch.coverUrl) {
      setPreview(null);
      return;
    }
    let cancelled = false;
    let objectUrl: string | null = null;
    fetchCoverPreviewBlobUrl(sketch.previewUrl)
      .then((next) => {
        objectUrl = next;
        if (cancelled) URL.revokeObjectURL(next);
        else setPreview(next);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [sketch?.previewUrl, sketch?.coverUrl]);

  if (!sketch && (final || !isIllustrator)) return null;

  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      setNotice(await action());
      onChanged();
    } catch (err) {
      setError(studioErrorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };

  const imageSrc = sketch?.coverUrl ?? preview;
  const status = !sketch
    ? L("Belum dikirim", "Not submitted yet")
    : sketch.status === "approved"
      ? L("Disetujui", "Approved")
      : sketch.status === "revision"
        ? L("Perlu revisi", "Revision requested")
        : L("Menunggu tinjauan penulis", "Awaiting writer review");

  return (
    <div className="mt-4 border-t border-ice-deep/10 pt-4 dark:border-white/10">
      <h4 className="text-sm font-semibold text-navy dark:text-white">
        {L("Tahap sketsa", "Sketch stage")} · {status}
      </h4>
      <p className="mt-1 max-w-xl text-[13px] leading-relaxed text-ink/60 dark:text-white/60">
        {L(
          "Opsional, tapi bila sketsa dikirim, cover final terkunci sampai sketsa disetujui. Persetujuan sketsa mencairkan 30% escrow yang masih ditahan.",
          "Optional, but once a sketch is submitted the final cover stays locked until it is approved. Approving the sketch releases 30% of the escrow still held.",
        )}
      </p>
      {sketch && (
        <div className="mt-3 flex flex-wrap items-start gap-4">
          {imageSrc && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={imageSrc}
              alt={L("Pratinjau sketsa cover", "Cover sketch preview")}
              className="aspect-[2/3] w-24 shrink-0 rounded-lg object-cover ring-1 ring-black/10 dark:ring-white/10"
            />
          )}
          <div className="min-w-0 text-sm leading-relaxed text-ink/75 dark:text-white/75">
            {sketch.revisionCount > 0 && (
              <p>
                {L("Revisi sketsa", "Sketch revisions")}: {sketch.revisionCount}
              </p>
            )}
            {sketch.releasedCoins > 0 && (
              <p className="font-semibold text-ice-deep dark:text-ice-bright">
                {`${L("Escrow sketsa cair", "Sketch escrow released")}: ${formatCount(sketch.releasedCoins, lang)} ${t.coins}`}
              </p>
            )}
            {sketch.status === "revision" && sketch.revisionReason && (
              <p className="mt-1 border-l-[3px] border-ice-calm bg-ice-soft/60 px-3 py-2 dark:border-ice dark:bg-ice/10">
                <span className="font-semibold">{L("Alasan revisi", "Revision reason")}: </span>
                {sketch.revisionReason}
              </p>
            )}
            {isWriter && sketch.previewUrl && !sketch.coverUrl && (
              <p className="aks-meta mt-1">{t.coverPreviewWatermarked}</p>
            )}
          </div>
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm font-semibold text-red-700 dark:text-red-300">{error}</p>}
      {notice && <p role="status" className="mt-3 text-sm font-semibold text-ice-deep dark:text-ice-bright">{notice}</p>}

      {isIllustrator && !final && sketch?.status !== "approved" && (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={fileRef}
              id={`sketch-file-${contract.id}`}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
            <label htmlFor={`sketch-file-${contract.id}`} className={`${secondaryButtonClass} cursor-pointer`}>
              {file ? L("Ganti sketsa", "Replace sketch") : L("Pilih sketsa", "Choose sketch")}
            </label>
            {file && <span className="break-all text-[13px] font-semibold text-ink/60 dark:text-white/60">{file.name}</span>}
          </div>
          <div>
            <label className={labelClass} htmlFor={`sketch-url-${contract.id}`}>
              {L("Atau URL sketsa HTTPS", "Or an HTTPS sketch URL")}
            </label>
            <input
              id={`sketch-url-${contract.id}`}
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className={inputClass}
              placeholder="https://…"
            />
          </div>
          <button
            type="button"
            className={primaryButtonClass}
            disabled={busy || (!file && !/^https:\/\//i.test(url.trim()))}
            onClick={() =>
              void run(async () => {
                const path = file ? await uploadCover(file) : url.trim();
                await submitCoverSketch(contract.id, path);
                setFile(null);
                setUrl("");
                if (fileRef.current) fileRef.current.value = "";
                return L("Sketsa terkirim untuk ditinjau penulis.", "Sketch sent for writer review.");
              })
            }
          >
            {busy ? t.submitting : sketch ? L("Kirim ulang sketsa", "Resubmit sketch") : L("Kirim sketsa", "Submit sketch")}
          </button>
        </div>
      )}

      {isWriter && !final && sketch?.status === "submitted" && (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={primaryButtonClass}
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const released = await reviewCoverSketch(contract.id, "approve");
                  return released > 0
                    ? L(`Sketsa disetujui. ${formatCount(released, lang)} koin escrow dicairkan.`, `Sketch approved. ${formatCount(released, lang)} escrow coins released.`)
                    : L("Sketsa disetujui.", "Sketch approved.");
                })
              }
            >
              {L("Setujui sketsa", "Approve sketch")}
            </button>
          </div>
          <div>
            <label className={labelClass} htmlFor={`sketch-reason-${contract.id}`}>
              {L("Alasan revisi sketsa", "Sketch revision reason")}
            </label>
            <textarea
              id={`sketch-reason-${contract.id}`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              className={inputClass}
            />
          </div>
          <button
            type="button"
            className={secondaryButtonClass}
            disabled={busy || reason.trim().length < 3}
            onClick={() =>
              void run(async () => {
                await reviewCoverSketch(contract.id, "revision", reason);
                setReason("");
                return L("Revisi sketsa diminta.", "Sketch revision requested.");
              })
            }
          >
            {L("Minta revisi sketsa", "Request sketch revision")}
          </button>
        </div>
      )}
    </div>
  );
}
