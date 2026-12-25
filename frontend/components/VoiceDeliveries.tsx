"use client";

// Per-chapter audio deliveries for one audiobook project: voice
// actor uploads, writer listens (party-only blob playback) and
// accepts (escrow release) or requests revision with a reason.

import { useCallback, useEffect, useState } from "react";
import { API_URL, fetchSessionResponse } from "@/lib/api";
import { formatCount, useI18n } from "@/lib/i18n";
import { vt } from "@/lib/voiceText";
import {
  fetchAudioDeliveries,
  fetchAudiobookManuscript,
  savePronunciationNotes,
  reviewAudioDelivery,
  type AudioDelivery,
  type AudiobookProject,
} from "@/lib/studio";
import {
  inputClass,
  labelClass,
  marketplaceErrorMessage,
  primaryButtonClass,
} from "./MarketplaceUi";
import { useConfirm } from "./ConfirmDialog";
import { VoiceAudioPlayer } from "./VoiceAudioPlayer";

export function VoiceDeliveries({
  project,
  isWriter,
  onChanged,
}: {
  project: AudiobookProject;
  isVoiceActor: boolean;
  isWriter: boolean;
  onChanged: () => void;
}) {
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [deliveries, setDeliveries] = useState<AudioDelivery[]>([]);
  const [chapterNumber, setChapterNumber] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [audioUrls, setAudioUrls] = useState<Record<string, string>>({});
  const [revisionFor, setRevisionFor] = useState<string | null>(null);
  const [revisionReason, setRevisionReason] = useState("");
  const [manuscript, setManuscript] = useState<{
    title: string;
    body: string;
    pronunciationNotes: string;
  } | null>(null);
  const [pronunciation, setPronunciation] = useState("");

  const load = useCallback(async () => {
    try {
      setDeliveries(await fetchAudioDeliveries(project.id));
    } catch {
      // Deliveries panel stays empty on transient failure.
    }
  }, [project.id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(
    () => () => {
      for (const url of Object.values(audioUrls)) URL.revokeObjectURL(url);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  async function play(delivery: AudioDelivery) {
    if (audioUrls[delivery.id] || playingId === delivery.id) return;
    setError(null);
    setPlayingId(delivery.id);
    try {
      const res = await fetchSessionResponse(
        `${API_URL}/api/v1/audiobook/projects/${project.id}/deliveries/${delivery.id}/audio`,
      );
      if (!res.ok) {
        setError(vt(t, "vstudio.playError"));
        return;
      }
      const blob = await res.blob();
      if (blob.size === 0) {
        setError(vt(t, "vstudio.playError"));
        return;
      }
      setAudioUrls((prev) => ({
        ...prev,
        [delivery.id]: URL.createObjectURL(blob),
      }));
    } catch {
      // Network failure on the phone: say so instead of a dead button.
      setError(vt(t, "vstudio.playError"));
    } finally {
      setPlayingId(null);
    }
  }

  async function onReview(
    delivery: AudioDelivery,
    decision: "accept" | "revision",
  ) {
    // Accepting releases escrow — never on a single stray tap.
    if (decision === "accept") {
      const ok = await confirm(
        lang === "id"
          ? `Terima audio Bab ${delivery.chapterNumber} dan cairkan escrow untuk bab ini ke pengisi suara?`
          : `Accept the Chapter ${delivery.chapterNumber} audio and release this chapter's escrow to the voice actor?`,
        { confirmLabel: t.voiceAcceptDelivery },
      );
      if (!ok) return;
    }
    setBusy(delivery.id);
    setError(null);
    try {
      await reviewAudioDelivery(
        project.id,
        delivery.id,
        decision,
        decision === "revision" ? revisionReason.trim() : "",
      );
      setRevisionFor(null);
      setRevisionReason("");
      await load();
      onChanged();
    } catch (err) {
      setError(marketplaceErrorMessage(t, err));
    } finally {
      setBusy(null);
    }
  }

  const statusLabel = (delivery: AudioDelivery) =>
    delivery.status === "accepted"
      ? t.voiceDeliveryAccepted
      : delivery.status === "revision"
        ? t.voiceDeliveryRevision
        : t.voiceDeliverySubmitted;

  return (
    <div className="mt-4 border-t border-ice-deep/10 pt-4 dark:border-white/10">
      <h4 className="text-sm font-semibold text-navy dark:text-white">
        {t.voiceDeliveriesTitle}
      </h4>
      {project.escrowTotal > 0 && (
        <p className="mt-1 text-sm font-semibold text-ice-deep dark:text-ice-bright">
          {`${t.voiceEscrowHeld}: ${formatCount(project.escrowTotal - project.escrowReleased - project.escrowRefunded, lang)} ${t.coins} · ${t.voiceEscrowReleased}: ${formatCount(project.escrowReleased, lang)} ${t.coins}`}
        </p>
      )}
      {error && (
        <p className="mt-2 text-sm font-semibold text-red-700 dark:text-red-300" role="alert">
          {error}
        </p>
      )}
      {deliveries.length > 0 && (
        <ul className="mt-3 space-y-3">
          {deliveries.map((delivery) => (
            <li
              key={delivery.id}
              className="rounded-lg bg-ice-soft/60 p-3 dark:bg-white/5"
            >
              <p className="text-sm font-semibold text-navy dark:text-white">
                {`${t.chapter} ${delivery.chapterNumber} · ${statusLabel(delivery)}`}
                {delivery.releasedCoins > 0
                  ? ` · ${formatCount(delivery.releasedCoins, lang)} ${t.coins}`
                  : ""}
                {project.revisionsIncluded > 0
                  ? ` · ${lang === "id" ? "revisi" : "revisions"} ${delivery.revisionCount}/${project.revisionsIncluded}`
                  : ""}
              </p>
              {delivery.status === "revision" && delivery.revisionReason && (
                <p className="mt-1 text-sm font-semibold text-ice-deep dark:text-ice-bright">
                  {`${t.ctRejectReasonShown}: ${delivery.revisionReason}`}
                </p>
              )}
              {audioUrls[delivery.id] ? (
                <VoiceAudioPlayer
                  src={audioUrls[delivery.id]}
                  className="mt-2 min-h-[44px] w-full"
                  ariaLabel={
                    lang === "id"
                      ? `Audio Bab ${delivery.chapterNumber}`
                      : `Chapter ${delivery.chapterNumber} audio`
                  }
                />
              ) : (
                <button
                  type="button"
                  disabled={playingId === delivery.id}
                  onClick={() => void play(delivery)}
                  className="mt-2 inline-flex min-h-[44px] items-center rounded-full bg-white px-4 text-sm font-semibold text-ice-deep ring-1 ring-ice-deep/20 transition hover:bg-ice-soft disabled:opacity-60 dark:bg-graphite-surface dark:text-ice-bright dark:ring-white/15"
                >
                  {playingId === delivery.id
                    ? lang === "id"
                      ? "Memuat audio…"
                      : "Loading audio…"
                    : lang === "id"
                      ? "▶ Putar Audio"
                      : "▶ Play Audio"}
                </button>
              )}
              {isWriter && delivery.status === "submitted" && (
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void onReview(delivery, "accept")}
                    className={primaryButtonClass}
                  >
                    {t.voiceAcceptDelivery}
                  </button>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() =>
                      setRevisionFor(
                        revisionFor === delivery.id ? null : delivery.id,
                      )
                    }
                    className="inline-flex min-h-[48px] items-center rounded-full bg-white px-5 font-semibold text-ice-deep ring-1 ring-ice-deep/20 transition hover:bg-ice-soft dark:bg-graphite-surface dark:text-ice-bright dark:ring-white/15"
                  >
                    {t.voiceRequestRevision}
                  </button>
                </div>
              )}
              {revisionFor === delivery.id && (
                <div className="mt-3 space-y-2">
                  <label
                    htmlFor={`revision-${delivery.id}`}
                    className={labelClass}
                  >
                    {t.voiceRevisionReason}
                  </label>
                  <textarea
                    id={`revision-${delivery.id}`}
                    value={revisionReason}
                    onChange={(e) => setRevisionReason(e.target.value)}
                    rows={2}
                    className={inputClass}
                  />
                  <button
                    type="button"
                    disabled={busy !== null || revisionReason.trim().length < 3}
                    onClick={() => void onReview(delivery, "revision")}
                    className={primaryButtonClass}
                  >
                    {t.ctRejectConfirm}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {isWriter && (
      <div className="mt-4 border-t border-ice-deep/10 pt-4 dark:border-white/10">
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor={`ms-ch-${project.id}`} className={labelClass}>
              {t.ctChapterNumber}
            </label>
            <input
              id={`ms-ch-${project.id}`}
              type="number"
              min={1}
              max={project.chaptersCount}
              value={chapterNumber}
              onChange={(e) => setChapterNumber(e.target.value)}
              className={`${inputClass} w-28`}
            />
          </div>
        </div>
        <button
          type="button"
          disabled={!chapterNumber}
          onClick={async () => {
            const result = await fetchAudiobookManuscript(
              project.id,
              Number(chapterNumber),
            );
            setManuscript(result);
            setPronunciation(result.pronunciationNotes);
          }}
          className="inline-flex min-h-[44px] items-center rounded-full bg-ice-soft px-4 text-sm font-semibold text-ice-deep transition hover:bg-ice-soft/70 disabled:opacity-60 dark:bg-white/10 dark:text-ice-bright"
        >
          {t.voiceManuscript}
        </button>
        {manuscript && (
          <div className="mt-3">
            <p className="font-display text-lg font-semibold text-navy dark:text-white">
              {manuscript.title}
            </p>
            {manuscript.pronunciationNotes && (
              <p className="mt-1 rounded-xl bg-ice-soft px-3 py-2 text-sm font-semibold text-ice-deep dark:bg-white/5 dark:text-ice-bright">
                {`${t.voicePronunciation}: ${manuscript.pronunciationNotes}`}
              </p>
            )}
            <div className="mt-2 max-h-[420px] overflow-y-auto whitespace-pre-wrap rounded-lg bg-ice-soft/60 p-4 font-serif text-[15px] leading-relaxed text-ink/85 dark:bg-white/5 dark:text-white/85">
              {manuscript.body}
            </div>
          </div>
        )}
        {isWriter && (
          <div className="mt-3 space-y-2">
            <label htmlFor={`pron-${project.id}`} className={labelClass}>
              {t.voicePronunciation}
            </label>
            <textarea
              id={`pron-${project.id}`}
              value={pronunciation}
              onChange={(e) => setPronunciation(e.target.value)}
              rows={2}
              className={inputClass}
            />
            <button
              type="button"
              onClick={() =>
                void savePronunciationNotes(project.id, pronunciation)
              }
              className={primaryButtonClass}
            >
              {t.studioSaveChanges}
            </button>
          </div>
        )}
      </div>

      )}
    </div>
  );
}
