"use client";

// Pintu Kirim Analisis Admin dari Studio Sastra: salinan bab
// utuh / teks terpilih + konteks karya dikirim ke antrean
// admin (atau AI + admin). Teks di modal adalah salinan yang
// bisa diedit; naskah di editor tidak pernah diubah.

import Link from "@/components/LocaleLink";
import { useMemo, useState } from "react";
import {
  AnalysisModePicker,
  RIWAYAT_ANALISIS_HREF,
  defaultAnalysisTitle,
  submitAnalysis,
} from "@/components/AnalysisAdminUi";
import { AiAnalysisCard } from "@/components/AiResultCard";
import { ModalShell } from "@/components/ModalShell";
import {
  ANALYSIS_KIND_LABEL,
  analysisErrorMessage,
  createAnalysisRequest,
  type AnalysisKind,
  type AnalysisMode,
  type AnalysisRequestItem,
  type CreateAnalysisPayload,
} from "@/lib/akspenAnalysis";

const MAX_TEXT = 30000;
const KINDS: AnalysisKind[] = ["bab", "dialog", "narasi"];

export function StudioAnalysisModal({
  wholeText,
  selectedText,
  workTitle: initialWorkTitle,
  chapterTitle: initialChapterTitle,
  defaultKind,
  onClose,
}: {
  wholeText: string;
  selectedText: string;
  workTitle: string;
  chapterTitle: string;
  defaultKind: AnalysisKind;
  onClose: () => void;
}) {
  const hasSelection = selectedText.trim().split(/\s+/).filter(Boolean).length >= 10;
  const [source, setSource] = useState<"selection" | "whole">(
    hasSelection ? "selection" : "whole",
  );
  const [text, setText] = useState(() =>
    (hasSelection ? selectedText : wholeText).slice(0, MAX_TEXT),
  );
  const [kind, setKind] = useState<AnalysisKind>(defaultKind);
  const [mode, setMode] = useState<AnalysisMode>("admin");
  const [reqTitle, setReqTitle] = useState(initialChapterTitle);
  const [workTitle, setWorkTitle] = useState(initialWorkTitle);
  const [chapterTitle, setChapterTitle] = useState(initialChapterTitle);
  const [memberNote, setMemberNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<"ai" | "queue" | null>(null);
  const [error, setError] = useState("");
  const [sentItem, setSentItem] = useState<AnalysisRequestItem | null>(null);
  const [sent, setSent] = useState(false);
  const [aiReply, setAiReply] = useState("");
  const [aiFailed, setAiFailed] = useState(false);
  const [pendingPayload, setPendingPayload] =
    useState<CreateAnalysisPayload | null>(null);

  const words = useMemo(
    () => text.trim().split(/\s+/).filter(Boolean).length,
    [text],
  );
  const truncated =
    (source === "selection" ? selectedText : wholeText).length > MAX_TEXT;
  const riwayatHref = sentItem
    ? `${RIWAYAT_ANALISIS_HREF}?id=${encodeURIComponent(sentItem.id)}`
    : RIWAYAT_ANALISIS_HREF;

  function pickSource(next: "selection" | "whole") {
    setSource(next);
    setText((next === "selection" ? selectedText : wholeText).slice(0, MAX_TEXT));
  }

  async function submit() {
    if (busy || words < 10) return;
    setBusy(true);
    setError("");
    setPendingPayload(null);
    try {
      const result = await submitAnalysis(
        {
          kind,
          mode,
          title: defaultAnalysisTitle({
            kind, title: reqTitle, workTitle, chapterTitle,
          }),
          workTitle: workTitle.trim(),
          chapterTitle: chapterTitle.trim(),
          text,
          note: memberNote.trim(),
        },
        setStage,
      );
      setAiReply(result.aiReply);
      setAiFailed(result.aiFailed);
      setSentItem(result.item);
      setSent(true);
    } catch (err) {
      const attached = (err as { analysisPayload?: CreateAnalysisPayload })
        .analysisPayload;
      if (attached) {
        setPendingPayload(attached);
        if (attached.aiResult) setAiReply(attached.aiResult);
      }
      setError(
        `${analysisErrorMessage(err)} Naskahmu di editor tetap aman, tidak berubah.`,
      );
    } finally {
      setBusy(false);
      setStage(null);
    }
  }

  async function retrySave() {
    if (busy || !pendingPayload) return;
    setBusy(true);
    setError("");
    setStage("queue");
    try {
      const item = await createAnalysisRequest(pendingPayload);
      setPendingPayload(null);
      setSentItem(item);
      setSent(true);
    } catch (err) {
      setError(analysisErrorMessage(err));
    } finally {
      setBusy(false);
      setStage(null);
    }
  }

  return (
    <ModalShell
      label="Kirim analisis admin"
      onClose={onClose}
      closeOnBack
      frosted
      closeDisabled={busy}
      panelClassName="max-w-2xl"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ice-deep dark:text-ice-bright">
            Studio Sastra
          </p>
          <h3 className="mt-1 font-reader text-[26px] font-bold leading-tight text-ink dark:text-white">
            Kirim Analisis Admin
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          aria-label="Tutup"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink/[0.06] text-lg font-bold text-ink/70 transition hover:bg-ink/[0.1] disabled:opacity-50 dark:bg-white/[0.08] dark:text-white/70 dark:hover:bg-white/[0.14]"
        >
          ×
        </button>
      </div>

      {sent ? (
        <div className="mt-3">
          <p role="status" className="rounded-[16px] bg-emerald-500/12 px-4 py-3 text-sm font-semibold leading-6 text-emerald-800 dark:text-emerald-200">
            Terkirim. Status di antrean admin: Menunggu. Pantau hasil
            penilaiannya di Riwayat Analisis.
            {aiFailed
              ? " AI belum bisa dipakai, jadi hasil AI kosong; penilaian admin tetap jalan."
              : ""}
          </p>
          {aiReply ? (
            <div className="mt-3">
              <AiAnalysisCard reply={aiReply} />
            </div>
          ) : null}
          <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
            <button type="button" onClick={onClose} className="aks-btn-ghost">
              Kembali Menulis
            </button>
            <Link href={riwayatHref} className="aks-btn-primary">
              Lihat Riwayat Analisis
            </Link>
          </div>
        </div>
      ) : (
        <div className="mt-3">
          <p className="text-sm leading-6 text-ink/65 dark:text-white/65">
            Salinan teks di bawah yang dikirim. Naskah di editor tidak
            diubah, dan hasil penilaian tampil di Riwayat Analisis.
          </p>

          {hasSelection ? (
            <div
              className="mt-4 flex flex-wrap gap-2"
              role="group"
              aria-label="Sumber teks yang dikirim"
            >
              <button
                type="button"
                aria-pressed={source === "selection"}
                onClick={() => pickSource("selection")}
                className={`aks-pill ${source === "selection" ? "aks-pill-active" : ""}`}
              >
                Teks Terpilih
              </button>
              <button
                type="button"
                aria-pressed={source === "whole"}
                onClick={() => pickSource("whole")}
                className={`aks-pill ${source === "whole" ? "aks-pill-active" : ""}`}
              >
                Seluruh Bab
              </button>
            </div>
          ) : null}

          <label className="aks-label mt-4" htmlFor="studio-analysis-text">
            {`Teks yang dinilai · ${words} kata`}
          </label>
          <textarea
            id="studio-analysis-text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={7}
            maxLength={MAX_TEXT}
            className="aks-input resize-y leading-7"
            placeholder="Teks babmu…"
          />
          {truncated ? (
            <p className="mt-1.5 text-[13px] font-semibold text-ink/55 dark:text-white/55">
              Teks panjang: yang dimuat 30.000 karakter pertama. Kamu bisa
              mengedit salinan ini sebelum kirim.
            </p>
          ) : null}
          {words > 0 && words < 10 ? (
            <p className="mt-1.5 text-[13px] font-semibold text-ink/55 dark:text-white/55">
              Penilaian butuh minimal 10 kata.
            </p>
          ) : null}

          <fieldset className="mt-4" disabled={busy}>
            <legend className="aks-label">Jenis analisis</legend>
            <div className="mt-1.5 flex flex-wrap gap-2" role="radiogroup" aria-label="Jenis analisis">
              {KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={kind === k}
                  onClick={() => setKind(k)}
                  className={`aks-pill ${kind === k ? "aks-pill-active" : ""}`}
                >
                  {ANALYSIS_KIND_LABEL[k]}
                </button>
              ))}
            </div>
          </fieldset>

          <div className="mt-4">
            <AnalysisModePicker
              name="studio-analysis-mode"
              value={mode}
              onChange={setMode}
              modes={["admin", "both"]}
              disabled={busy}
            />
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div>
              <label className="aks-label" htmlFor="studio-analysis-title">
                Judul analisis
              </label>
              <input
                id="studio-analysis-title"
                value={reqTitle}
                onChange={(e) => setReqTitle(e.target.value)}
                maxLength={200}
                className="aks-input"
              />
            </div>
            <div>
              <label className="aks-label" htmlFor="studio-analysis-work">
                Judul karya
              </label>
              <input
                id="studio-analysis-work"
                value={workTitle}
                onChange={(e) => setWorkTitle(e.target.value)}
                maxLength={200}
                className="aks-input"
              />
            </div>
            <div>
              <label className="aks-label" htmlFor="studio-analysis-chapter">
                Judul bab
              </label>
              <input
                id="studio-analysis-chapter"
                value={chapterTitle}
                onChange={(e) => setChapterTitle(e.target.value)}
                maxLength={200}
                className="aks-input"
              />
            </div>
          </div>
          <div className="mt-3">
            <label className="aks-label" htmlFor="studio-analysis-note">
              Catatan buat penilai (opsional)
            </label>
            <textarea
              id="studio-analysis-note"
              value={memberNote}
              onChange={(e) => setMemberNote(e.target.value)}
              rows={2}
              maxLength={1000}
              className="aks-input resize-y"
              placeholder="Fokus penilaian, konteks adegan, atau pertanyaanmu…"
            />
          </div>

          {error ? (
            <p role="alert" className="mt-3 rounded-[16px] bg-red-500/10 px-4 py-3 text-sm font-semibold leading-6 text-red-800 dark:text-red-200">
              {error}
            </p>
          ) : null}
          {aiReply && pendingPayload ? (
            <div className="mt-3">
              <AiAnalysisCard reply={aiReply} />
            </div>
          ) : null}

          <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
            <Link href={RIWAYAT_ANALISIS_HREF} className="aks-btn-ghost mr-auto">
              Riwayat Analisis
            </Link>
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="aks-btn-ghost disabled:opacity-50"
            >
              Batal
            </button>
            {pendingPayload ? (
              <button
                type="button"
                onClick={() => void retrySave()}
                disabled={busy}
                className="aks-btn-primary disabled:opacity-50"
              >
                {busy ? "Mengirim…" : "Kirim Ulang"}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void submit()}
                disabled={busy || words < 10}
                className="aks-btn-primary disabled:opacity-50"
              >
                {busy
                  ? stage === "ai"
                    ? "Menilai dengan AI…"
                    : "Mengirim…"
                  : mode === "both"
                    ? "Nilai AI + Kirim ke Admin"
                    : "Kirim ke Admin"}
              </button>
            )}
          </div>
        </div>
      )}
    </ModalShell>
  );
}
