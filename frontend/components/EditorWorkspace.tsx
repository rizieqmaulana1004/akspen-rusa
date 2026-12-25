"use client";

// Ruang sunting editor untuk satu bab terkontrak. Teks penulis tidak
// pernah ditimpa dari sini: editor bekerja di salinan kerja, lalu
// paragraf yang berubah dikirim sebagai SARAN (sistem suggestion yang
// sama) untuk diterima/ditolak penulis. Komentar per paragraf memakai
// suggestion kind='comment' yang terjangkar paragraf — party-only di
// server (penulis atau editor/translator aktif), bukan komentar
// pembaca publik. Kirim milestone = saran terkirim + pesan kontrak
// ringkasan ke penulis; escrow/uang tidak disentuh dari sini.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createSuggestion,
  fetchSuggestions,
  replyToSuggestion,
  type ChapterSuggestion,
} from "@/lib/api";
import { humanizeKey } from "@/lib/apiShape";
import { formatCount, useI18n } from "@/lib/i18n";
import {
  changedParagraphs,
  countWords,
  fetchChapterVersionBody,
  fetchChapterVersions,
  findReplaceLiteral,
  parseWorkingCopy,
  serializeWorkingCopy,
  unsentChangedParagraphs,
  workingCopyKey,
  splitParagraphs,
  termConsistency,
  type ChapterVersionMeta,
  type QueueBook,
  type QueueChapter,
} from "@/lib/editorQueue";
import { sendContractMessage, type TermbaseEntry } from "@/lib/marketplace";
import { suggestionParagraphs } from "./SuggestionModePanel";
import {
  formatDate,
  inputClass,
  labelClass,
  primaryButtonClass,
  secondaryButtonClass,
} from "./StudioUi";

const MAX_SUGGESTIONS_PER_SUBMIT = 50;
const MAX_ANCHOR_RUNES = 10000;

export function EditorWorkspace({
  book,
  chapter,
  body,
  terms,
  currentUserId = null,
  onSubmitted,
  onOpenSuggestionMode,
}: {
  book: QueueBook;
  chapter: QueueChapter;
  body: string;
  terms: TermbaseEntry[];
  /** Reply rights server-side: novel author, proposer, or an
   *  active editor/translator contracted on the novel — this
   *  workspace only mounts for the contracted editor. */
  currentUserId?: string | null;
  onSubmitted: () => void;
  onOpenSuggestionMode: () => void;
}) {
  const { t, lang } = useI18n();
  const slug = book.novel.slug;
  const [working, setWorking] = useState(body);
  const [find, setFind] = useState("");
  const [replace, setReplace] = useState("");
  const [wholeWord, setWholeWord] = useState(false);
  const [comments, setComments] = useState<ChapterSuggestion[]>([]);
  const [commentDraft, setCommentDraft] = useState<Record<number, string>>({});
  const [replyDraft, setReplyDraft] = useState<Record<string, string>>({});
  const [versions, setVersions] = useState<ChapterVersionMeta[] | null>(null);
  const [versionBody, setVersionBody] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Local working-copy persistence: restored draft awaiting a
  // decision when the author body changed under it, plus the
  // honest "saved on this device" stamp.
  const [staleDraft, setStaleDraft] = useState<string | null>(null);
  const [localSavedAt, setLocalSavedAt] = useState<string | null>(null);
  // Snapshot of what the last submit actually delivered. Without
  // it the status line flipped back to "unsent, don't close" the
  // moment suggestions were sent (working still differs from the
  // author text) and a second submit duplicated every suggestion.
  const [submittedWorking, setSubmittedWorking] = useState<string | null>(null);
  // Reset / replace-all / term-fix are one-click destructive on
  // the working copy: reset asks inline first, the bulk edits
  // keep a one-step undo snapshot.
  const [confirmReset, setConfirmReset] = useState(false);
  const [undoWorking, setUndoWorking] = useState<string | null>(null);
  const restoredForRef = useRef<string | null>(null);
  const storageKey = workingCopyKey(book.contractId, chapter.id);
  const L = (id: string, en: string) => (lang === "id" ? id : en);

  // Restore once per chapter: matching base restores silently,
  // changed base asks first (never silently apply stale edits).
  useEffect(() => {
    if (restoredForRef.current === storageKey) return;
    restoredForRef.current = storageKey;
    setStaleDraft(null);
    setLocalSavedAt(null);
    setSubmittedWorking(null);
    let restored: ReturnType<typeof parseWorkingCopy> = null;
    try {
      restored = parseWorkingCopy(localStorage.getItem(storageKey), body);
    } catch {
      restored = null;
    }
    if (!restored) {
      setWorking(body);
      return;
    }
    if (restored.baseChanged) {
      setWorking(body);
      setStaleDraft(restored.draft.working);
    } else {
      setWorking(restored.draft.working);
      setLocalSavedAt(restored.draft.savedAt || null);
      setNotice(
        L(
          "Salinan kerja dipulihkan dari simpanan lokal perangkat ini.",
          "Working copy restored from this device's local save.",
        ),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  // Mirror every edit locally (debounced); identical-to-author
  // clears the draft so a finished chapter never resurrects.
  useEffect(() => {
    if (restoredForRef.current !== storageKey) return;
    const timer = window.setTimeout(() => {
      try {
        if (working === body) {
          localStorage.removeItem(storageKey);
          setLocalSavedAt(null);
        } else {
          const savedAt = new Date().toISOString();
          localStorage.setItem(
            storageKey,
            serializeWorkingCopy(working, body, savedAt),
          );
          setLocalSavedAt(savedAt);
        }
      } catch {
        // Storage unavailable — the dirty warning below still applies.
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [working, body, storageKey]);

  // Reload/close guard only while edits exist that were not sent
  // yet — a fully submitted working copy is safe to leave.
  useEffect(() => {
    const unsent = unsentChangedParagraphs(body, working, submittedWorking);
    if (working === body || (unsent.aligned && unsent.changed.length === 0)) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [working, body, submittedWorking]);

  const [commentsError, setCommentsError] = useState(false);
  // Race antar bab/buku: hanya fetch terbaru yang boleh menulis
  // state (parent juga memberi key per kontrak+bab).
  const chapterKeyRef = useRef(`${slug}:${chapter.id}`);
  chapterKeyRef.current = `${slug}:${chapter.id}`;
  const loadComments = useCallback(async () => {
    const forKey = `${slug}:${chapter.id}`;
    try {
      const { suggestions } = await fetchSuggestions(slug, chapter.id, {
        kind: "comment",
      });
      if (chapterKeyRef.current !== forKey) return;
      setComments(suggestions);
      setCommentsError(false);
    } catch {
      if (chapterKeyRef.current !== forKey) return;
      // Never render a failed load as "no comments yet".
      setCommentsError(true);
    }
  }, [slug, chapter.id]);

  useEffect(() => {
    void loadComments();
    setVersions(null);
    setVersionBody(null);
    const forKey = `${slug}:${chapter.id}`;
    fetchChapterVersions(slug, chapter.id)
      .then((rows) => {
        if (chapterKeyRef.current === forKey) setVersions(rows);
      })
      .catch(() => {
        if (chapterKeyRef.current === forKey) setVersions([]);
      });
  }, [loadComments, slug, chapter.id]);

  const paragraphs = useMemo(() => splitParagraphs(body), [body]);
  // Display text strips alignment markers / text-box markup (the
  // raw line stays the comment anchor, exactly as the server
  // counts paragraphs).
  const displayParagraphs = useMemo(
    () => suggestionParagraphs(body).map((p) => p.text),
    [body],
  );
  const diff = useMemo(() => changedParagraphs(body, working), [body, working]);
  const unsentDiff = useMemo(
    () => unsentChangedParagraphs(body, working, submittedWorking),
    [body, working, submittedWorking],
  );
  const fullySubmitted =
    submittedWorking !== null &&
    diff.aligned &&
    diff.changed.length > 0 &&
    unsentDiff.changed.length === 0;
  const replacePreview = useMemo(
    () => findReplaceLiteral(working, find, replace, { wholeWord }),
    [working, find, replace, wholeWord],
  );
  const termIssues = useMemo(
    () => termConsistency([{ number: chapter.number, body: working }], terms),
    [working, terms, chapter.number],
  );
  const commentsByParagraph = useMemo(() => {
    const map = new Map<number, ChapterSuggestion[]>();
    for (const comment of comments) {
      const rows = map.get(comment.paragraphIndex) ?? [];
      rows.push(comment);
      map.set(comment.paragraphIndex, rows);
    }
    return map;
  }, [comments]);

  async function postParagraphComment(paragraphIndex: number) {
    const text = (commentDraft[paragraphIndex] ?? "").trim();
    const paragraph = paragraphs[paragraphIndex];
    if (!text || !paragraph) return;
    setBusy(`comment-${paragraphIndex}`);
    setError(null);
    try {
      const quoted = Array.from(paragraph).slice(0, 120).join("");
      await createSuggestion(slug, chapter.id, {
        kind: "comment",
        paragraphIndex,
        startOffset: 0,
        endOffset: Array.from(quoted).length,
        quotedText: quoted,
        comment: text,
      });
      setCommentDraft((prev) => ({ ...prev, [paragraphIndex]: "" }));
      await loadComments();
    } catch {
      setError(t["estudio.wsCommentError"]);
    } finally {
      setBusy(null);
    }
  }

  async function submitReply(comment: ChapterSuggestion) {
    const text = (replyDraft[comment.id] ?? "").trim();
    if (!text || busy !== null) return;
    setBusy(`reply-${comment.id}`);
    try {
      await replyToSuggestion(comment.id, text);
      setReplyDraft((prev) => ({ ...prev, [comment.id]: "" }));
      await loadComments();
    } catch {
      setError(t["estudio.wsCommentError"]);
    } finally {
      setBusy(null);
    }
  }

  async function submitMilestone() {
    // Only paragraphs not already delivered: resubmitting the whole
    // diff would duplicate suggestions the writer already has.
    if (!unsentDiff.aligned || unsentDiff.changed.length === 0) return;
    const batch = unsentDiff.changed.slice(0, MAX_SUGGESTIONS_PER_SUBMIT);
    const tooLong = batch.some(
      (row) =>
        Array.from(row.original).length > MAX_ANCHOR_RUNES ||
        Array.from(row.replacement).length > MAX_ANCHOR_RUNES,
    );
    if (tooLong) {
      setError(t["estudio.wsParagraphTooLong"]);
      return;
    }
    setBusy("submit");
    setError(null);
    let sent = 0;
    // Record exactly which paragraphs landed, even on a partial
    // failure, so status stays honest and retries send only the rest.
    const recordSent = (count: number) => {
      if (count === 0) return;
      const sentRows = new Map(
        batch.slice(0, count).map((row) => [row.paragraphIndex, row.replacement]),
      );
      const prior = submittedWorking
        ? splitParagraphs(submittedWorking)
        : splitParagraphs(body);
      setSubmittedWorking(
        splitParagraphs(body)
          .map((paragraph, index) => sentRows.get(index) ?? prior[index] ?? paragraph)
          .join("\n\n"),
      );
    };
    try {
      for (const row of batch) {
        await createSuggestion(slug, chapter.id, {
          kind: "suggestion",
          paragraphIndex: row.paragraphIndex,
          startOffset: 0,
          endOffset: Array.from(row.original).length,
          quotedText: row.original,
          originalText: row.original,
          replacementText: row.replacement,
          errorType: row.replacement === "" ? "delete" : "inaccurate",
        });
        sent += 1;
      }
      // Milestone summary to the writer in the contract thread
      // (best effort — the suggestions themselves are the delivery).
      await sendContractMessage(
        book.contractId,
        `${t["estudio.wsMilestoneMessage"]} ${chapter.number}. ${chapter.title} — ${sent} ${t["estudio.wsSuggestionsSent"]}`,
      ).catch(() => undefined);
      recordSent(sent);
      if (unsentDiff.changed.length <= sent) {
        try {
          localStorage.removeItem(storageKey);
        } catch {
          // ignore
        }
        setLocalSavedAt(null);
      }
      setNotice(
        `${sent} ${t["estudio.wsSuggestionsSent"]}` +
          (unsentDiff.changed.length > sent
            ? ` (${unsentDiff.changed.length - sent} ${t["estudio.wsSuggestionsLeft"]})`
            : ""),
      );
      onSubmitted();
    } catch {
      recordSent(sent);
      setError(
        sent > 0
          ? `${sent} ${t["estudio.wsSuggestionsSent"]} — ${t["estudio.wsSubmitError"]}`
          : t["estudio.wsSubmitError"],
      );
      if (sent > 0) onSubmitted();
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 text-sm font-medium text-ink/70 dark:text-white/70">
          {`${t["estudio.wsHint"]} `}
          <strong className="text-ink dark:text-white">
            {`${formatCount(countWords(body), lang)} → ${formatCount(countWords(working), lang)} ${t["estudio.words"]}`}
          </strong>
        </p>
        <button type="button" className={secondaryButtonClass} onClick={onOpenSuggestionMode}>
          {t["estudio.wsSuggestionMode"]}
        </button>
      </div>
      {notice && (
        <p role="status" className="aks-popover rounded-[24px] border border-ice-calm/40 bg-ice-soft/70 px-4 py-3 text-sm font-semibold text-ice-deep backdrop-blur dark:border-ice/30 dark:bg-ice/10 dark:text-ice-bright">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="aks-popover rounded-[24px] border border-danger/25 bg-danger-soft/80 px-4 py-3 text-sm font-semibold text-danger backdrop-blur dark:border-danger-bright/30 dark:bg-danger/10 dark:text-danger-bright">
          {error}
        </p>
      )}

      {staleDraft !== null && (
        <div
          role="alert"
          className="aks-popover rounded-[24px] border border-coin/40 bg-coin-soft/70 px-4 py-3 text-sm font-semibold text-ink backdrop-blur dark:border-coin-bright/30 dark:bg-coin/10 dark:text-coin-bright"
        >
          <p>
            {L(
              "Ada salinan kerja tersimpan lokal, tapi teks penulis sudah berubah sejak salinan itu dibuat. Pulihkan untuk meninjau manual, atau buang agar mulai dari teks terbaru.",
              "A locally saved working copy exists, but the author's text changed since it was made. Restore it to review manually, or discard it to start from the latest text.",
            )}
          </p>
          <span className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              className={secondaryButtonClass}
              onClick={() => {
                setWorking(staleDraft);
                setStaleDraft(null);
              }}
            >
              {L("Pulihkan Salinan Lokal", "Restore Local Copy")}
            </button>
            <button
              type="button"
              className={secondaryButtonClass}
              onClick={() => {
                try {
                  localStorage.removeItem(storageKey);
                } catch {
                  // ignore
                }
                setStaleDraft(null);
              }}
            >
              {L("Buang Salinan Lokal", "Discard Local Copy")}
            </button>
          </span>
        </div>
      )}

      {/* Working copy + find/replace */}
      <div>
        <label htmlFor="editor-working" className={labelClass}>
          {t["estudio.wsWorkingCopy"]}
        </label>
        <textarea
          id="editor-working"
          value={working}
          onChange={(e) => setWorking(e.target.value)}
          rows={16}
          className={`${inputClass} font-reader leading-relaxed`}
        />
        <p className="aks-meta mt-1.5" role="status">
          {working === body
            ? L(
                "Salinan kerja sama dengan teks penulis. Edit di sini tersimpan lokal otomatis.",
                "Working copy matches the author's text. Edits here auto-save locally.",
              )
            : fullySubmitted
              ? L(
                  "Sudah terkirim sebagai saran ke penulis — menunggu ia menerima atau menolaknya. Salinan ini sama dengan yang terkirim; edit lagi kalau mau mengirim saran baru.",
                  "Already submitted as suggestions to the writer — awaiting their accept/reject. This copy matches what was sent; edit again to send new suggestions.",
                )
              : submittedWorking !== null && unsentDiff.aligned
                ? L(
                    `Sebagian sudah terkirim. ${unsentDiff.changed.length} paragraf berubah sejak kiriman terakhir dan belum terkirim${localSavedAt ? ` — tersimpan lokal di perangkat ini (${formatDate(localSavedAt, lang)})` : ""}.`,
                    `Partly submitted. ${unsentDiff.changed.length} paragraph(s) changed since the last submit and are not sent yet${localSavedAt ? ` — saved locally on this device (${formatDate(localSavedAt, lang)})` : ""}.`,
                  )
                : localSavedAt
                  ? L(
                      `Perubahan belum terkirim — tersimpan lokal di perangkat ini (${formatDate(localSavedAt, lang)}). Aman dari reload, tapi belum terlihat penulis sampai kamu kirim.`,
                      `Unsent changes — saved locally on this device (${formatDate(localSavedAt, lang)}). Safe from reload, but the writer cannot see them until you submit.`,
                    )
                  : L(
                      "Perubahan belum terkirim dan belum tersimpan lokal — jangan tutup halaman ini.",
                      "Unsent changes are not saved locally yet — do not close this page.",
                    )}
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <div>
            <label htmlFor="editor-find" className={labelClass}>
              {t["estudio.wsFind"]}
            </label>
            <input id="editor-find" value={find} onChange={(e) => setFind(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label htmlFor="editor-replace" className={labelClass}>
              {t["estudio.wsReplace"]}
            </label>
            <input id="editor-replace" value={replace} onChange={(e) => setReplace(e.target.value)} className={inputClass} />
          </div>
          <button
            type="button"
            className={secondaryButtonClass}
            disabled={!find || replacePreview.count === 0}
            onClick={() => {
              setUndoWorking(working);
              setWorking(replacePreview.result);
            }}
          >
            {t["estudio.wsReplaceAll"]} ({replacePreview.count})
          </button>
        </div>
        <label className="mt-2 flex min-h-[44px] cursor-pointer items-center gap-2 text-sm font-semibold text-ink/75 dark:text-white/75">
          <input
            type="checkbox"
            checked={wholeWord}
            onChange={(e) => setWholeWord(e.target.checked)}
            className="h-5 w-5 accent-[#0369a1]"
          />
          {t["estudio.wsWholeWord"]}
        </label>
        {!diff.aligned && working !== body && (
          <p role="note" className="mt-1 text-sm font-semibold text-ink/70 dark:text-white/70">
            {t["estudio.wsNotAligned"]}
          </p>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            className={primaryButtonClass}
            disabled={busy !== null || !unsentDiff.aligned || unsentDiff.changed.length === 0}
            onClick={() => void submitMilestone()}
          >
            {busy === "submit"
              ? t["estudio.wsSubmitting"]
              : fullySubmitted
                ? L("Sudah Terkirim", "Already Submitted")
                : `${t["estudio.wsSubmitMilestone"]} (${unsentDiff.changed.length})`}
          </button>
          {confirmReset ? (
            <>
              <span className="text-sm font-semibold text-ink/70 dark:text-white/70">
                {L(
                  "Buang semua perubahan salinan kerja?",
                  "Discard all working-copy changes?",
                )}
              </span>
              <button
                type="button"
                className={secondaryButtonClass}
                onClick={() => {
                  setUndoWorking(working);
                  setWorking(body);
                  setConfirmReset(false);
                }}
              >
                {L("Ya, Buang", "Yes, Discard")}
              </button>
              <button
                type="button"
                className={secondaryButtonClass}
                onClick={() => setConfirmReset(false)}
              >
                {L("Batal", "Cancel")}
              </button>
            </>
          ) : (
            <button
              type="button"
              className={secondaryButtonClass}
              disabled={working === body}
              onClick={() => setConfirmReset(true)}
            >
              {t["estudio.wsReset"]}
            </button>
          )}
          {undoWorking !== null && undoWorking !== working && (
            <button
              type="button"
              className={secondaryButtonClass}
              onClick={() => {
                setWorking(undoWorking);
                setUndoWorking(null);
                setConfirmReset(false);
              }}
            >
              {L("Urungkan", "Undo")}
            </button>
          )}
        </div>
      </div>

      {/* Termbase consistency on the working copy */}
      <div>
        <h3 className="aks-h3">
          {t["estudio.wsTermConsistency"]} ({termIssues.length})
        </h3>
        {terms.length === 0 ? (
          <p className="aks-meta mt-1">{t["estudio.wsTermEmpty"]}</p>
        ) : termIssues.length === 0 ? (
          <p className="aks-meta mt-1 font-semibold">{t["estudio.wsTermClean"]}</p>
        ) : (
          <ul className="mt-2 divide-y divide-ink/10 border-y aks-divider text-sm dark:divide-white/10">
            {termIssues.map((issue) => (
              <li key={`${issue.found}-${issue.preferred}`} className="px-1 py-2.5 font-medium text-ink/85 dark:text-white/85">
                “{issue.found}” → <strong>{issue.preferred}</strong> · {`${issue.count}×`}
                <button
                  type="button"
                  className="aks-link ml-2 inline-flex min-h-[44px] items-center"
                  onClick={() => {
                    setUndoWorking(working);
                    setWorking(
                      findReplaceLiteral(working, issue.found, issue.preferred, {
                        wholeWord: true,
                        caseSensitive: true,
                      }).result,
                    );
                  }}
                >
                  {t["estudio.wsTermFix"]}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Paragraph comments (party-only) */}
      <div>
        <h3 className="aks-h3">
          {t["estudio.wsParagraphComments"]}
        </h3>
        <p className="aks-meta mt-1">{t["estudio.wsParagraphHint"]}</p>
        {commentsError && (
          <p role="alert" className="aks-popover mt-3 rounded-full border border-danger/25 bg-danger-soft/80 px-4 py-2.5 text-sm font-semibold text-danger backdrop-blur dark:border-danger-bright/30 dark:bg-danger/10 dark:text-danger-bright">
            {L(
              "Komentar paragraf gagal dimuat — ini bukan berarti belum ada komentar.",
              "Paragraph comments failed to load — that does not mean there are none.",
            )}
            <button
              type="button"
              className="aks-link ml-1"
              onClick={() => void loadComments()}
            >
              {L("Coba lagi", "Retry")}
            </button>
          </p>
        )}
        <ol className="mt-2.5 divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
          {paragraphs.map((paragraph, index) => {
            const rows = commentsByParagraph.get(index) ?? [];
            return (
              <li key={index} className="px-1 py-3">
                <p className="whitespace-pre-wrap break-words font-reader text-[16px] leading-[1.65] text-ink/90 dark:text-white/90">
                  <span className="aks-meta mr-2 font-semibold text-ice-deep dark:text-ice-bright">¶{index + 1}</span>
                  {displayParagraphs[index] ?? paragraph}
                </p>
                {rows.map((comment) => (
                  <div key={comment.id} className="mt-1.5 border-l-2 border-ice-calm py-0.5 pl-3 text-sm dark:border-ice">
                    <p className="font-semibold text-ink dark:text-white">
                      {`${comment.authorName} `}
                      <span className="font-semibold text-ink/55 dark:text-white/55">
                        {`· ${humanizeKey(comment.status, lang)} · ${formatDate(comment.createdAt, lang)}`}
                      </span>
                    </p>
                    <p className="mt-0.5 whitespace-pre-wrap leading-[1.55] text-ink/85 dark:text-white/85">{comment.comment}</p>
                    {comment.replies.map((reply) => (
                      <p key={reply.id} className="mt-1 border-l-2 border-ink/20 pl-2 leading-[1.55] text-ink/80 dark:border-white/20 dark:text-white/80">
                        <strong>{`${reply.authorName}: `}</strong>{reply.body}
                      </p>
                    ))}
                    {currentUserId !== null ? (
                    <div className="mt-1.5 flex gap-2">
                      <input
                        value={replyDraft[comment.id] ?? ""}
                        maxLength={2000}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void submitReply(comment);
                          }
                        }}
                        onChange={(e) => setReplyDraft((prev) => ({ ...prev, [comment.id]: e.target.value }))}
                        placeholder={t["estudio.wsReplyPlaceholder"]}
                        aria-label={t["estudio.wsReplyPlaceholder"]}
                        className={`${inputClass} !mt-0 min-w-0 flex-1`}
                      />
                      <button
                        type="button"
                        className={`${secondaryButtonClass} shrink-0`}
                        disabled={!(replyDraft[comment.id] ?? "").trim() || busy !== null}
                        onClick={() => void submitReply(comment)}
                      >
                        {t["estudio.wsReply"]}
                      </button>
                    </div>
                    ) : (
                      <p className="aks-meta mt-1.5">
                        {L(
                          "Masuk untuk membalas utas ini.",
                          "Sign in to reply in this thread.",
                        )}
                      </p>
                    )}
                  </div>
                ))}
                <div className="mt-1.5 flex gap-2">
                  <input
                    value={commentDraft[index] ?? ""}
                    maxLength={2000}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void postParagraphComment(index);
                      }
                    }}
                    onChange={(e) => setCommentDraft((prev) => ({ ...prev, [index]: e.target.value }))}
                    placeholder={t["estudio.wsCommentPlaceholder"]}
                    aria-label={`${t["estudio.wsCommentPlaceholder"]} ¶${index + 1}`}
                    className={`${inputClass} !mt-0 min-w-0 flex-1`}
                  />
                  <button
                    type="button"
                    className={`${secondaryButtonClass} shrink-0`}
                    disabled={!(commentDraft[index] ?? "").trim() || busy !== null}
                    onClick={() => void postParagraphComment(index)}
                  >
                    {t["estudio.wsCommentPost"]}
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Version history (read-only for the contracted editor) */}
      <div>
        <h3 className="aks-h3">
          {t["estudio.wsVersions"]}
        </h3>
        {versions === null ? (
          <p className="aks-meta mt-1">{t["estudio.loading"]}</p>
        ) : versions.length === 0 ? (
          <p className="aks-meta mt-1">{t["estudio.wsVersionsEmpty"]}</p>
        ) : (
          <ul className="mt-2 divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
            {versions.map((version) => (
              <li key={version.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                <span className="min-w-0 flex-1 font-medium text-ink/80 dark:text-white/80">
                  {`${formatDate(version.createdAt, lang)} · ${humanizeKey(version.source, lang)} · ${formatCount(version.wordCount, lang)} ${t["estudio.words"]}${version.title ? ` · ${version.title}` : ""}`}
                </span>
                <button
                  type="button"
                  className={secondaryButtonClass}
                  onClick={async () => {
                    const forKey = `${slug}:${chapter.id}`;
                    try {
                      const full = await fetchChapterVersionBody(slug, chapter.id, version.id);
                      if (chapterKeyRef.current === forKey) {
                        setVersionBody(full.body);
                      }
                    } catch {
                      if (chapterKeyRef.current === forKey) {
                        setError(t["estudio.wsVersionError"]);
                      }
                    }
                  }}
                >
                  {t["estudio.wsVersionView"]}
                </button>
              </li>
            ))}
          </ul>
        )}
        {versionBody !== null && (
          <div className="mt-3">
            <p className="aks-h3">
              {`${t["estudio.wsVersionReadOnly"]} · ${formatCount(countWords(versionBody), lang)} ${t["estudio.words"]}`}
            </p>
            <pre className="mt-2 max-h-96 overflow-y-auto whitespace-pre-wrap break-words rounded-[24px] border border-ink/10 bg-ink/[0.02] px-4 py-3 font-reader text-[16px] leading-relaxed text-ink/85 dark:border-white/10 dark:bg-white/[0.03] dark:text-white/85">
              {suggestionParagraphs(versionBody)
                .map((para) => para.text)
                .join("\n\n")}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
