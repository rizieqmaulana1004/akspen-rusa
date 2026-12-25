"use client";

// Studio translator: editor draf target sekelas studio penulis
// (autosave server + backup lokal, versi draf, cari/ganti, checker
// QA, termbase, generator nama, Tokoh & Kata + dokumen baca-saja,
// hitung kata/progres) PLUS lapisan terjemahan: sumber vs target
// berdampingan (mobile bertumpuk), antrean bab + deadline, alasan
// revisi terstruktur, kirim milestone. Draf tidak pernah bisa
// diterbitkan translator — hanya deliver -> accept penulis yang
// menjadikannya bab (karantina/escrow tetap di server). Sumber hanya
// untuk party kontrak aktif (ditegakkan server).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { humanizeKey } from "@/lib/apiShape";
import { formatCount, useI18n } from "@/lib/i18n";
import { findReplaceLiteral, type QueueMilestone } from "@/lib/editorQueue";
import {
  countWords,
  decideTranslatorBackup,
  fetchDraftVersionBody,
  fetchDraftVersions,
  qaIssueCount,
  qaTranslation,
  summarizeQaList,
  translatorChapterQueue,
  translatorProgress,
  type DraftVersionMeta,
} from "@/lib/translatorWork";
import { MIN_CHAPTER_WORDS, missingChapterWords } from "@/lib/chapterPublish";
import { useConfirm } from "./ConfirmDialog";
import {
  deleteTermbaseEntry,
  deliverChapter,
  fetchContract,
  fetchTermbase,
  fetchTranslationDraft,
  fetchTranslationSource,
  saveTermbaseEntry,
  saveTranslationDraft,
  type TermbaseEntry,
  type TranslationSource,
} from "@/lib/marketplace";
import {
  fetchBible,
  fetchDocument,
  fetchDocuments,
  type BibleEntry,
  type NovelDocument,
} from "@/lib/studio";
import { generateNames, type GeneratedName } from "@/lib/nameGenerator";
import {
  ghostButtonClass,
  rejectCategoryLabel,
  inputClass,
  labelClass,
  primaryButtonClass,
  secondaryButtonClass,
} from "./MarketplaceUi";
import { formatDate } from "./StudioUi";

export interface TranslatorWorkbenchProps {
  contractId: string;
  /** Source novel slug (termbase / bible / documents live there). */
  novelSlug: string;
  onDelivered: () => void;
  chaptersCount?: number;
  milestones?: QueueMilestone[];
  deadlineAt?: string | null;
  revisionsIncluded?: number;
  revisionsUsed?: number;
  /** Chapter to open immediately (queue/workspace deep link). */
  initialChapter?: number;
  /** Contracted chapter numbers from the studio dashboard
   * (contract_chapters). When present the queue uses exactly
   * these — no fetch, no 1..chaptersCount ghost chips. */
  chapterNumbers?: number[];
}

export function TranslatorWorkbench({
  contractId,
  novelSlug,
  onDelivered,
  chaptersCount: chaptersCountProp,
  milestones: milestonesProp,
  deadlineAt: deadlineProp,
  revisionsIncluded: revisionsIncludedProp,
  revisionsUsed: revisionsUsedProp,
  initialChapter,
  chapterNumbers: chapterNumbersProp,
}: TranslatorWorkbenchProps) {
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  const L = (id: string, en: string) => (lang === "id" ? id : en);
  // Phone: source and target are one pane at a time (stacked they
  // made a ~4,500px page); desktop keeps them side by side.
  const [pane, setPane] = useState<"source" | "target">("target");
  // Section bertumpuk: Tulis, Catatan & Versi, Termbase, Alat
  // (sub-tab dibuang 2026-12-24).
  const [chaptersCount, setChaptersCount] = useState(chaptersCountProp ?? 0);
  const [chapterNumbers, setChapterNumbers] = useState<number[]>(
    chapterNumbersProp ?? [],
  );
  const [milestones, setMilestones] = useState<QueueMilestone[]>(milestonesProp ?? []);
  const [deadlineAt, setDeadlineAt] = useState<string | null>(deadlineProp ?? null);
  const [revisionsIncluded, setRevisionsIncluded] = useState(revisionsIncludedProp ?? 2);
  const [revisionsUsed, setRevisionsUsed] = useState(revisionsUsedProp ?? 0);
  const [loadedNumber, setLoadedNumber] = useState<number | null>(null);
  const [source, setSource] = useState<TranslationSource | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [delivering, setDelivering] = useState(false);
  // Konfirmasi (deliver di bawah batas / restore versi) mengunci
  // editor: edit selama dialog terbuka tidak boleh ikut terkirim
  // atau tertimpa restore.
  const [confirming, setConfirming] = useState(false);
  const [terms, setTerms] = useState<TermbaseEntry[]>([]);
  const [newSource, setNewSource] = useState("");
  const [newTarget, setNewTarget] = useState("");
  const [find, setFind] = useState("");
  const [replace, setReplace] = useState("");
  const [notes, setNotes] = useState("");
  const [names, setNames] = useState<GeneratedName[]>([]);
  const [bible, setBible] = useState<BibleEntry[]>([]);
  const [documents, setDocuments] = useState<NovelDocument[]>([]);
  const [openDocument, setOpenDocument] = useState<NovelDocument | null>(null);
  const [versions, setVersions] = useState<DraftVersionMeta[]>([]);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [termBusy, setTermBusy] = useState<string | null>(null);
  const [termError, setTermError] = useState<string | null>(null);
  const [nameNotice, setNameNotice] = useState<string | null>(null);
  // Chapters delivered from this screen stay locked even before the
  // parent reloads milestones.
  const [deliveredLocally, setDeliveredLocally] = useState<ReadonlySet<number>>(new Set());
  const saveTimer = useRef<number | null>(null);
  const dirtyRef = useRef(false);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  // Race guards: only the newest chapter load / autosave may touch
  // state, and saves run serialized so an older request can never
  // land on the server after a newer one.
  const loadSeqRef = useRef(0);
  const saveSeqRef = useRef(0);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const loadedNumberRef = useRef<number | null>(null);
  // Kontrak pemilik draf yang sedang dimuat. Ganti buku/kontrak
  // tanpa remount tidak boleh meng-autosave/deliver draf kontrak
  // lama ke kontrak baru (audit Area B).
  const loadedContractRef = useRef<string | null>(null);
  const contractRef = useRef(contractId);
  contractRef.current = contractId;
  const novelSlugRef = useRef(novelSlug);
  novelSlugRef.current = novelSlug;
  // Server body this chapter's local edits diverged from (backup anchor).
  const serverBaseRef = useRef<{ chapter: number; body: string } | null>(null);
  const initialLoadedRef = useRef<number | null>(null);

  // Contract queue terms: props from the studio dashboard when
  // embedded there, else fetched (contract detail page).
  useEffect(() => {
    if (milestonesProp !== undefined && chaptersCountProp !== undefined) {
      setMilestones(milestonesProp);
      setChaptersCount(chaptersCountProp);
      setDeadlineAt(deadlineProp ?? null);
      setRevisionsIncluded(revisionsIncludedProp ?? 2);
      setRevisionsUsed(revisionsUsedProp ?? 0);
      if (chapterNumbersProp !== undefined) {
        // Dashboard sudah membawa nomor bab kontrak persis
        // (contract_chapters): pakai itu, jangan fetch dan jangan
        // mengarang chip 1..chaptersCount (chip hantu 20 vs
        // kontrak 12, dan fetch gagal meninggalkan chip palsu).
        setChapterNumbers(chapterNumbersProp);
        return;
      }
      let cancelled = false;
      fetchContract(contractId)
        .then((contract) => {
          if (!cancelled) setChapterNumbers(contract.chapterNumbers);
        })
        .catch(() => undefined);
      return () => {
        cancelled = true;
      };
    }
    let cancelled = false;
    fetchContract(contractId)
      .then((contract) => {
        if (cancelled) return;
        const extra = contract as typeof contract & {
          deadlineAt?: string | null;
          revisionsIncluded?: number;
          revisionsUsed?: number;
        };
        setChaptersCount(contract.chaptersCount);
        setChapterNumbers(contract.chapterNumbers);
        setMilestones(
          contract.milestones.map((m) => ({
            ...m,
            deliveredAt: m.deliveredAt,
            acceptedAt: m.acceptedAt,
            rejectedAt: null,
          })),
        );
        setDeadlineAt(extra.deadlineAt ?? null);
        setRevisionsIncluded(extra.revisionsIncluded ?? 2);
        setRevisionsUsed(
          extra.revisionsUsed ??
            contract.milestones.filter((m) => m.status === "rejected").length,
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [contractId, milestonesProp, chaptersCountProp, deadlineProp, revisionsIncludedProp, revisionsUsedProp, chapterNumbersProp]);

  // Ganti kontrak = reset total state draf. Parent juga memberi
  // key per kontrak, tapi guard ini membuat komponen aman walau
  // dipakai ulang tanpa remount: autosave/deliver kontrak lama
  // tidak pernah mendarat di kontrak baru.
  const prevContractRef = useRef(contractId);
  useEffect(() => {
    if (prevContractRef.current === contractId) return;
    prevContractRef.current = contractId;
    loadSeqRef.current += 1;
    saveSeqRef.current += 1;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    dirtyRef.current = false;
    loadedNumberRef.current = null;
    loadedContractRef.current = null;
    serverBaseRef.current = null;
    initialLoadedRef.current = null;
    setLoadedNumber(null);
    setSource(null);
    setTitle("");
    setBody("");
    setNotes("");
    setVersions([]);
    setDeliveredLocally(new Set());
    setSaveState("idle");
    setError(null);
    setBackupNotice(null);
    setOpenDocument(null);
    setDocuments([]);
    setBible([]);
    setTerms([]);
  }, [contractId]);

  const loadTerms = useCallback(async () => {
    const slug = novelSlug;
    try {
      const rows = await fetchTermbase(slug);
      if (novelSlugRef.current !== slug) return;
      setTerms(rows);
      setTermError(null);
    } catch {
      if (novelSlugRef.current !== slug) return;
      // Workbench still works, but say so instead of showing an
      // empty termbase as if no terms exist.
      setTermError(
        lang === "id"
          ? "Daftar istilah gagal dimuat. Draf tetap bisa dikerjakan."
          : "The termbase failed to load. You can still work on the draft.",
      );
    }
  }, [novelSlug, lang]);

  useEffect(() => {
    void loadTerms();
    let cancelled = false;
    fetchBible(novelSlug)
      .then((rows) => {
        if (!cancelled) setBible(rows);
      })
      .catch(() => {
        if (!cancelled) setBible([]);
      });
    fetchDocuments(novelSlug)
      .then((rows) => {
        if (!cancelled) setDocuments(rows);
      })
      .catch(() => {
        if (!cancelled) setDocuments([]);
      });
    return () => {
      cancelled = true;
    };
  }, [loadTerms, novelSlug]);

  // The one chapter picker is the queue chips; contracted numbers
  // come from the server (chapterNumbers), falling back to
  // 1..chaptersCount plus any milestone chapter. Anything outside
  // that set is refused here too, not just hidden in the UI.
  const contractedNumbers = useMemo(() => {
    const rows = translatorChapterQueue(chaptersCount, milestones, chapterNumbers);
    return new Set(rows.map((row) => row.number));
  }, [chaptersCount, milestones, chapterNumbers]);
  const contractedRef = useRef(contractedNumbers);
  contractedRef.current = contractedNumbers;
  const milestonesRef = useRef(milestones);
  milestonesRef.current = milestones;

  const loadChapter = useCallback(
    async (number: number) => {
      if (!Number.isInteger(number) || number < 1) return;
      if (contractedRef.current.size > 0 && !contractedRef.current.has(number)) {
        setError(
          lang === "id"
            ? `Bab ${number} di luar kontrak ini. Pilih bab dari antrean.`
            : `Chapter ${number} is outside this contract. Pick a chapter from the queue.`,
        );
        return;
      }
      const forContract = contractId;
      const seq = ++loadSeqRef.current;
      // A pending autosave belongs to the previous chapter; its
      // backup already holds the text, and its late response must
      // not claim the new chapter is saved.
      saveSeqRef.current += 1;
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
      setError(null);
      setBackupNotice(null);
      try {
        const [src, draft] = await Promise.all([
          fetchTranslationSource(contractId, number),
          fetchTranslationDraft(contractId, number),
        ]);
        if (seq !== loadSeqRef.current || contractRef.current !== forContract) return; // newer chapter/contract won
        // Local backup wins only as unsaved work on top of the exact
        // server body it diverged from; a server draft that moved on
        // (or a legacy backup with no timestamp) is never overwritten.
        let nextTitle = draft.title;
        let nextBody = draft.body;
        let restored = false;
        try {
          const key = `novelovia:translatorDraft:${contractId}:${number}`;
          const raw = localStorage.getItem(key);
          if (raw) {
            const backup = JSON.parse(raw) as {
              title?: string;
              body?: string;
              savedAt?: number;
              baseBody?: string;
            };
            const milestone = milestonesRef.current.find(
              (m) => m.chapterNumber === number,
            );
            const lockedChapter =
              milestone?.status === "delivered" ||
              milestone?.status === "accepted";
            const decision = lockedChapter
              ? "stale-server-newer"
              : decideTranslatorBackup(backup, draft.body, draft.title);
            if (decision === "use") {
              nextTitle = backup.title ?? draft.title;
              nextBody = backup.body ?? draft.body;
              restored = true;
            } else if (decision === "stale-server-newer") {
              localStorage.removeItem(key);
              setBackupNotice(
                lang === "id"
                  ? "Backup lokal lama diabaikan karena draf di server lebih baru."
                  : "An old local backup was ignored because the server draft is newer.",
              );
            } else if (decision === "same-as-server") {
              localStorage.removeItem(key);
            }
          }
          setNotes(
            localStorage.getItem(`novelovia:translatorNotes:${contractId}:${number}`) ?? "",
          );
        } catch {
          // Storage unavailable — server draft is the truth.
        }
        if (restored) {
          setBackupNotice(
            lang === "id"
              ? "Backup lokal yang belum tersimpan ke server dipulihkan."
              : "Restored a local backup that had not reached the server yet.",
          );
        }
        serverBaseRef.current = { chapter: number, body: draft.body };
        loadedContractRef.current = forContract;
        setSource(src);
        setTitle(nextTitle);
        setBody(nextBody);
        setLoadedNumber(number);
        loadedNumberRef.current = number;
        setSaveState("idle");
        dirtyRef.current = nextBody !== draft.body || nextTitle !== draft.title;
        fetchDraftVersions(contractId, number)
          .then((rows) => {
            if (seq === loadSeqRef.current) setVersions(rows);
          })
          .catch(() => {
            if (seq === loadSeqRef.current) setVersions([]);
          });
      } catch {
        if (seq !== loadSeqRef.current || contractRef.current !== forContract) return;
        setSource(null);
        setLoadedNumber(null);
        loadedNumberRef.current = null;
        loadedContractRef.current = null;
        setError(t["tstudio.sourceMissing"]);
      }
    },
    [contractId, t, lang],
  );

  // Debounced server autosave + timestamped local backup once a
  // chapter is loaded. Saves are serialized through a chain and
  // sequence-guarded: a slow older save can neither overwrite a
  // newer draft on the server nor flip the UI back to "tersimpan"
  // for text that is no longer current.
  useEffect(() => {
    if (loadedNumber === null || !dirtyRef.current) return;
    // Draf ini milik kontrak lain (baru ganti buku): jangan
    // autosave ke kontrak yang sedang tampil.
    if (loadedContractRef.current !== contractId) return;
    // Never autosave into a delivered/accepted chapter.
    const milestone = milestones.find((m) => m.chapterNumber === loadedNumber);
    if (
      milestone?.status === "delivered" ||
      milestone?.status === "accepted" ||
      deliveredLocally.has(loadedNumber)
    ) {
      return;
    }
    const chapter = loadedNumber;
    const forContract = contractId;
    const snapshotTitle = title;
    const snapshotBody = body;
    try {
      localStorage.setItem(
        `novelovia:translatorDraft:${contractId}:${chapter}`,
        JSON.stringify({
          title: snapshotTitle,
          body: snapshotBody,
          savedAt: Date.now(),
          baseBody:
            serverBaseRef.current?.chapter === chapter
              ? serverBaseRef.current.body
              : "",
        }),
      );
    } catch {
      // ignore
    }
    const seq = ++saveSeqRef.current;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    setSaveState("saving");
    saveTimer.current = window.setTimeout(() => {
      saveChainRef.current = saveChainRef.current.then(async () => {
        if (seq !== saveSeqRef.current) return; // superseded edit
        try {
          await saveTranslationDraft(forContract, chapter, snapshotTitle, snapshotBody);
        } catch {
          if (seq === saveSeqRef.current && loadedNumberRef.current === chapter) {
            setSaveState("error");
          }
          return;
        }
        serverBaseRef.current = { chapter, body: snapshotBody };
        try {
          // Only drop the backup when it holds exactly what just
          // saved; a newer unsaved edit stays, re-anchored to the
          // body the server now holds so it is not judged stale.
          const key = `novelovia:translatorDraft:${forContract}:${chapter}`;
          const raw = localStorage.getItem(key);
          const backup = raw
            ? (JSON.parse(raw) as { body?: string; title?: string })
            : null;
          if (
            !backup ||
            (backup.body === snapshotBody && backup.title === snapshotTitle)
          ) {
            localStorage.removeItem(key);
          } else {
            localStorage.setItem(
              key,
              JSON.stringify({ ...backup, baseBody: snapshotBody }),
            );
          }
        } catch {
          // ignore
        }
        if (seq !== saveSeqRef.current || loadedNumberRef.current !== chapter) return;
        setSaveState("saved");
        dirtyRef.current = false;
        fetchDraftVersions(forContract, chapter)
          .then((rows) => {
            if (loadedNumberRef.current === chapter) setVersions(rows);
          })
          .catch(() => undefined);
      });
    }, 1200);
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    };
  }, [title, body, loadedNumber, contractId, milestones, deliveredLocally]);

  // Deep-linked chapter from the queue/workspace opens itself.
  useEffect(() => {
    if (
      initialChapter &&
      initialChapter >= 1 &&
      initialLoadedRef.current !== initialChapter
    ) {
      initialLoadedRef.current = initialChapter;
      void loadChapter(initialChapter);
    }
  }, [initialChapter, loadChapter]);

  const queue = useMemo(
    () => translatorChapterQueue(chaptersCount, milestones, chapterNumbers),
    [chaptersCount, milestones, chapterNumbers],
  );
  const progress = useMemo(
    () => translatorProgress(chaptersCount, milestones, chapterNumbers),
    [chaptersCount, milestones, chapterNumbers],
  );
  const currentMilestone =
    loadedNumber !== null
      ? (milestones.find((m) => m.chapterNumber === loadedNumber) ?? null)
      : null;
  // Delivered/accepted chapters are with the writer: read-only here
  // until a rejection reopens them. Editing or re-delivering from
  // this screen would fight the milestone state on the server.
  const chapterLocked =
    currentMilestone?.status === "delivered" ||
    currentMilestone?.status === "accepted" ||
    (loadedNumber !== null && deliveredLocally.has(loadedNumber));
  const editorLocked = chapterLocked || delivering || confirming;
  const qa = useMemo(
    () => (source ? qaTranslation(source.body, body, terms) : null),
    [source, body, terms],
  );
  const replacePreview = useMemo(
    () => findReplaceLiteral(body, find, replace),
    [body, find, replace],
  );

  const targetWords = countWords(body);
  const belowFloor = targetWords > 0 && targetWords < MIN_CHAPTER_WORDS;

  async function onDeliver() {
    if (loadedNumber === null || !title.trim() || !body.trim() || editorLocked) return;
    if (loadedContractRef.current !== contractId) return;
    const chapter = loadedNumber;
    const forContract = contractId;
    const snapshotTitle = title;
    const snapshotBody = body;
    // Delivering under the 700-word floor is allowed (201), but the
    // writer cannot accept/publish it — say so before sending
    // instead of letting acceptance fail later. The accept gate
    // itself stays server-side, unchanged.
    if (belowFloor) {
      setConfirming(true);
      const ok = await confirm(
        L(
          `Terjemahan ini baru ${formatCount(targetWords, lang)} kata, di bawah batas terbit ${MIN_CHAPTER_WORDS} kata (kurang ${formatCount(missingChapterWords(targetWords), lang)} kata). Tetap boleh dikirim, tapi penulis belum bisa menerimanya sampai dilengkapi. Kirim sekarang?`,
          `This translation is only ${formatCount(targetWords, lang)} words, under the ${MIN_CHAPTER_WORDS}-word publish floor (${formatCount(missingChapterWords(targetWords), lang)} short). You may still deliver it, but the writer cannot accept it until it is completed. Deliver now?`,
        ),
        { confirmLabel: L("Tetap Kirim", "Deliver Anyway") },
      );
      setConfirming(false);
      if (!ok) return;
      // Selama dialog terbuka editor terkunci; tetap verifikasi
      // kontrak/bab tidak bergeser sebelum mengirim snapshot.
      if (
        contractRef.current !== forContract ||
        loadedNumberRef.current !== chapter ||
        loadedContractRef.current !== forContract
      ) {
        return;
      }
    }
    // Lock the editor and cancel any pending autosave first: a
    // debounced save firing mid-deliver (or typing during the
    // request) must not change what is being sent.
    setDelivering(true);
    setError(null);
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveSeqRef.current += 1;
    try {
      // Let an in-flight autosave land before the final save so
      // requests stay ordered on the server.
      await saveChainRef.current;
      await saveTranslationDraft(forContract, chapter, snapshotTitle, snapshotBody);
      await deliverChapter(forContract, {
        chapterNumber: chapter,
        title: snapshotTitle,
        body: snapshotBody,
      });
      dirtyRef.current = false;
      setDeliveredLocally((prev) => new Set(prev).add(chapter));
      try {
        localStorage.removeItem(
          `novelovia:translatorDraft:${forContract}:${chapter}`,
        );
      } catch {
        // ignore
      }
      onDelivered();
    } catch {
      setError(t["tstudio.deliverError"]);
    } finally {
      setDelivering(false);
    }
  }

  function insertAtCursor(text: string) {
    if (loadedNumber === null) {
      setNameNotice(
        L(
          "Pilih bab dari antrean dulu, baru nama bisa disisipkan ke drafnya.",
          "Pick a chapter from the queue first, then names can be inserted into its draft.",
        ),
      );
      return;
    }
    if (editorLocked) {
      setNameNotice(
        L(
          "Bab ini terkunci, nama tidak disisipkan.",
          "This chapter is locked, the name was not inserted.",
        ),
      );
      return;
    }
    const el = bodyRef.current;
    // On phones the target pane may be hidden behind the source
    // pane; switch to it so the insert is actually seen.
    setPane("target");
    dirtyRef.current = true;
    const start = el?.selectionStart ?? body.length;
    const end = el?.selectionEnd ?? body.length;
    setBody(body.slice(0, start) + text + body.slice(end));
    setNameNotice(
      L(`"${text}" disisipkan ke draf bab ${loadedNumber}.`, `"${text}" inserted into the chapter ${loadedNumber} draft.`),
    );
    window.setTimeout(() => {
      const node = bodyRef.current;
      if (!node) return;
      node.focus();
      const caret = start + text.length;
      try {
        node.setSelectionRange(caret, caret);
      } catch {
        // selection unsupported; focus alone still shows the insert
      }
    }, 50);
  }

  async function onAddTerm() {
    if (!newSource.trim() || !newTarget.trim() || termBusy !== null) return;
    const slug = novelSlug;
    setTermBusy("add");
    setTermError(null);
    try {
      await saveTermbaseEntry(slug, newSource.trim(), newTarget.trim());
      if (novelSlugRef.current !== slug) return;
      setNewSource("");
      setNewTarget("");
      await loadTerms();
    } catch {
      setTermError(
        L(
          "Istilah gagal disimpan. Coba lagi.",
          "The term could not be saved. Try again.",
        ),
      );
    } finally {
      setTermBusy(null);
    }
  }

  async function onDeleteTerm(term: TermbaseEntry) {
    if (termBusy !== null) return;
    const slug = novelSlug;
    setTermBusy(term.id);
    setTermError(null);
    try {
      await deleteTermbaseEntry(slug, term.id);
      if (novelSlugRef.current !== slug) return;
      setTerms((prev) => prev.filter((row) => row.id !== term.id));
    } catch {
      setTermError(
        L(
          "Istilah gagal dihapus. Coba lagi.",
          "The term could not be deleted. Try again.",
        ),
      );
    } finally {
      setTermBusy(null);
    }
  }

  const stateLabel = (state: string): string =>
    state === "revision"
      ? t["tstudio.stateRevision"]
      : state === "delivered"
        ? t["tstudio.stateDelivered"]
        : state === "accepted"
          ? t["tstudio.stateAccepted"]
          : t["tstudio.stateNotStarted"];

  return (
    <section className="mt-6 border-t aks-divider pt-6">
      <h2 className="aks-section-title">
        {t["tstudio.title"]}
      </h2>
      <p className="aks-meta mt-1 max-w-2xl">{t["tstudio.hint"]}</p>

      {/* Queue + progress + deadline */}
      <div className="aks-meta mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 font-semibold tabular-nums">
        <span>
          {`${t["tstudio.progress"]} ${progress.accepted}/${progress.total} · ${progress.percent}%`}
        </span>
        {progress.revision > 0 && (
          <span className="font-semibold text-red-700 dark:text-red-300">
            {`${progress.revision} ${t["tstudio.stateRevision"]}`}
          </span>
        )}
        <span>
          {`${t["tstudio.revisions"]} ${revisionsUsed}/${revisionsIncluded}`}
        </span>
        {deadlineAt && (
          <span>
            {`${t["tstudio.deadline"]} ${formatDate(deadlineAt, lang)}`}
          </span>
        )}
      </div>
      <div
        className="mt-2 h-1 overflow-hidden rounded-full bg-ink/10 dark:bg-white/10"
        role="progressbar"
        aria-valuenow={progress.percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={t["tstudio.progress"]}
      >
        <div className="h-full rounded-full bg-ice-calm transition-all dark:bg-ice" style={{ width: `${progress.percent}%` }} />
      </div>
      {queue.length === 0 ? (
        <div className="aks-empty mt-4"><p className="aks-empty-sub !mt-0">{t["tstudio.queueEmpty"]}</p></div>
      ) : (
        <ul className="mt-3 flex flex-wrap gap-2" aria-label={t["tstudio.queue"]}>
          {queue.map((row) => (
            <li key={row.number}>
              <button
                type="button"
                disabled={delivering || confirming}
                onClick={() => { void loadChapter(row.number); }}
                aria-pressed={loadedNumber === row.number}
                className={`min-h-[44px] rounded-md border px-3.5 text-sm font-semibold transition ${
                  loadedNumber === row.number
                    ? "border-ice-calm bg-ice-soft text-ice-deep dark:border-ice dark:bg-ice/15 dark:text-ice-bright"
                    : "border-ink/15 text-ink/75 hover:border-ink/35 hover:text-ink dark:border-white/15 dark:text-white/75 dark:hover:text-white"
                }`}
              >
                {row.number} · {stateLabel(row.state)}
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* One picker only: the queue chips above (contracted chapters
          only). The old manual number input accepted chapters
          outside the contract. */}
      {loadedNumber !== null && saveState !== "idle" && (
        <p className="aks-meta mt-3 font-semibold" role="status">
          {saveState === "saving"
            ? t["tstudio.autosaving"]
            : saveState === "saved"
              ? t["tstudio.autosaved"]
              : t["tstudio.autosaveError"]}
        </p>
      )}
      {backupNotice && (
        <p className="mt-3 border-l-[3px] border-ice-calm bg-ice-soft/60 px-4 py-3 text-sm font-semibold text-ink dark:border-ice dark:bg-ice/10 dark:text-white" role="status">
          {backupNotice}
        </p>
      )}
      {error && (
        <p className="mt-3 text-sm font-semibold text-red-700 dark:text-red-300" role="alert">
          {error}
        </p>
      )}
      {currentMilestone?.status === "rejected" && (
        <p role="note" className="mt-3 border-l-[3px] border-danger bg-danger-soft px-4 py-3 text-sm leading-relaxed text-danger dark:border-danger-bright dark:bg-danger/10 dark:text-danger-bright">
          <strong>{`${t["tstudio.rejectReason"]}: `}</strong>
          {currentMilestone.rejectCategory ? `[${rejectCategoryLabel(t, currentMilestone.rejectCategory)}] ` : ""}
          {currentMilestone.rejectReason || t["tstudio.rejectNoReason"]}
        </p>
      )}


      {chapterLocked && loadedNumber !== null && (
        <p role="note" className="mt-4 border-l-[3px] border-ice-calm bg-ice-soft/60 px-4 py-3 text-sm font-semibold leading-relaxed text-ink dark:border-ice dark:bg-ice/10 dark:text-white">
          {currentMilestone?.status === "accepted"
            ? L(
                `Bab ${loadedNumber} sudah diterima penulis dan terkunci di sini.`,
                `Chapter ${loadedNumber} was accepted by the writer and is locked here.`,
              )
            : L(
                `Bab ${loadedNumber} sudah terkirim dan menunggu penulis. Terkunci sampai penulis meminta revisi.`,
                `Chapter ${loadedNumber} was delivered and is with the writer. Locked until the writer asks for a revision.`,
              )}
        </p>
      )}

      <div className="mt-6 border-t aks-divider pt-5 first:mt-0 first:border-t-0 first:pt-0">
      {source && loadedNumber !== null && qa && (
        <>
          <div
            className="mt-1 grid grid-cols-2 gap-1 rounded-lg bg-ink/[0.04] p-1 dark:bg-white/[0.06] lg:hidden"
            role="tablist"
            aria-label={L("Sumber atau terjemahan", "Source or translation")}
          >
            {(
              [
                ["source", `${t["tstudio.sourceTitle"]} · ${formatCount(source.wordCount, lang)}`],
                ["target", `${t["tstudio.targetTitle"]} · ${formatCount(targetWords, lang)}`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={pane === key}
                onClick={() => setPane(key)}
                className={`min-h-[44px] rounded-md px-2 text-sm font-semibold transition ${
                  pane === key
                    ? "bg-white text-ice-deep shadow-card dark:bg-graphite-surface dark:text-ice-bright"
                    : "text-ink/65 dark:text-white/65"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="mt-3 grid gap-5 lg:mt-1 lg:grid-cols-2">
            <div className={pane === "source" ? "" : "hidden lg:block"}>
              <h3 className="aks-stat-label">
                {`${t["tstudio.sourceTitle"]} · ${formatCount(source.wordCount, lang)} ${t["tstudio.words"]}`}
              </h3>
              <p className="mt-2 font-reader text-[20px] font-bold leading-snug text-ink dark:text-white">{source.title}</p>
              <div className="mt-2 max-h-[52dvh] overflow-y-auto whitespace-pre-wrap border-l-[3px] border-ink/15 bg-ink/[0.02] px-4 py-3 font-reader text-[16px] leading-relaxed text-ink/85 dark:border-white/15 dark:bg-white/[0.03] dark:text-white/85 lg:max-h-[560px]">
                {source.body}
              </div>
            </div>
            <div className={pane === "target" ? "" : "hidden lg:block"}>
              <h3 className="aks-stat-label">
                {`${t["tstudio.targetTitle"]} · ${formatCount(countWords(body), lang)} ${t["tstudio.words"]}`}
                {qa.ratio !== null ? ` · ${Math.round(qa.ratio * 100)}%` : ""}
              </h3>
              <label htmlFor="wb-title" className={`${labelClass} mt-2`}>
                {t["tstudio.chapterTitle"]}
              </label>
              <input
                id="wb-title"
                disabled={editorLocked}
                value={title}
                onChange={(e) => {
                  dirtyRef.current = true;
                  setTitle(e.target.value);
                }}
                className={inputClass}
              />
              <label htmlFor="wb-body" className={`${labelClass} mt-3`}>
                {t["tstudio.chapterBody"]}
              </label>
              <textarea
                id="wb-body"
                ref={bodyRef}
                disabled={editorLocked}
                value={body}
                onChange={(e) => {
                  dirtyRef.current = true;
                  setBody(e.target.value);
                }}
                rows={18}
                className={`${inputClass} h-[46dvh] font-reader leading-relaxed lg:h-auto`}
              />
              {/* Find/replace on the target draft */}
              <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                <input value={find} disabled={editorLocked} onChange={(e) => setFind(e.target.value)} placeholder={t["tstudio.find"]} aria-label={t["tstudio.find"]} className={inputClass} />
                <input value={replace} disabled={editorLocked} onChange={(e) => setReplace(e.target.value)} placeholder={t["tstudio.replace"]} aria-label={t["tstudio.replace"]} className={inputClass} />
                <button
                  type="button"
                  className={secondaryButtonClass}
                  disabled={editorLocked || !find || replacePreview.count === 0}
                  onClick={() => {
                    dirtyRef.current = true;
                    setBody(replacePreview.result);
                  }}
                >
                  {t["tstudio.replaceAll"]} ({replacePreview.count})
                </button>
              </div>
            </div>
          </div>

          {/* QA */}
          <div className="mt-5 border-y aks-divider py-4" role="status">
            <h3 className="aks-h3">{t["tstudio.qaTitle"]}</h3>
            {qa.missingTerms.length === 0 &&
            qa.missingNumbers.length === 0 &&
            qa.extraNumbers.length === 0 &&
            qa.untranslatedParagraphs.length === 0 &&
            !qa.ratioWarning ? (
              <p className="aks-meta mt-1 font-semibold">{t["tstudio.qaClean"]}</p>
            ) : (
              <>
              {/* Summary first, capped details below: a chapter can
                  miss hundreds of numbers and must not flood a phone. */}
              <p className="aks-meta mt-1 font-semibold">
                {[
                  qa.missingTerms.length > 0 &&
                    L(`${qa.missingTerms.length} istilah`, `${qa.missingTerms.length} terms`),
                  qa.missingNumbers.length > 0 &&
                    L(`${qa.missingNumbers.length} angka hilang`, `${qa.missingNumbers.length} missing numbers`),
                  qa.extraNumbers.length > 0 &&
                    L(`${qa.extraNumbers.length} angka tambahan`, `${qa.extraNumbers.length} extra numbers`),
                  qa.untranslatedParagraphs.length > 0 &&
                    L(`${qa.untranslatedParagraphs.length} paragraf belum diterjemahkan`, `${qa.untranslatedParagraphs.length} untranslated paragraphs`),
                ]
                  .filter(Boolean)
                  .join(" · ") ||
                  L(`${qaIssueCount(qa)} temuan`, `${qaIssueCount(qa)} findings`)}
              </p>
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm font-medium text-ink/80 dark:text-white/80">
                {summarizeQaList(qa.missingTerms, 5).shown.map((term) => (
                  <li key={`${term.sourceTerm}-${term.targetTerm}`}>
                    {t["tstudio.qaMissingTerm"]}: {term.sourceTerm} → {term.targetTerm}
                  </li>
                ))}
                {summarizeQaList(qa.missingTerms, 5).hidden > 0 && (
                  <li>{L(`…dan ${summarizeQaList(qa.missingTerms, 5).hidden} istilah lainnya`, `…and ${summarizeQaList(qa.missingTerms, 5).hidden} more terms`)}</li>
                )}
                {qa.missingNumbers.length > 0 && (
                  <li>
                    {t["tstudio.qaMissingNumbers"]}: {summarizeQaList(qa.missingNumbers).shown.join(", ")}
                    {summarizeQaList(qa.missingNumbers).hidden > 0 &&
                      L(` …dan ${summarizeQaList(qa.missingNumbers).hidden} lainnya`, ` …and ${summarizeQaList(qa.missingNumbers).hidden} more`)}
                  </li>
                )}
                {qa.extraNumbers.length > 0 && (
                  <li>
                    {t["tstudio.qaExtraNumbers"]}: {summarizeQaList(qa.extraNumbers).shown.join(", ")}
                    {summarizeQaList(qa.extraNumbers).hidden > 0 &&
                      L(` …dan ${summarizeQaList(qa.extraNumbers).hidden} lainnya`, ` …and ${summarizeQaList(qa.extraNumbers).hidden} more`)}
                  </li>
                )}
                {qa.untranslatedParagraphs.length > 0 && (
                  <li>
                    {t["tstudio.qaUntranslated"]}: ¶{summarizeQaList(qa.untranslatedParagraphs).shown.map((i) => i + 1).join(", ¶")}
                    {summarizeQaList(qa.untranslatedParagraphs).hidden > 0 &&
                      L(` …dan ${summarizeQaList(qa.untranslatedParagraphs).hidden} paragraf lainnya`, ` …and ${summarizeQaList(qa.untranslatedParagraphs).hidden} more paragraphs`)}
                  </li>
                )}
                {qa.ratioWarning && <li>{t["tstudio.qaRatio"]}</li>}
              </ul>
              </>
            )}
          </div>

          {belowFloor && (
            <p role="note" className="mt-5 border-l-[3px] border-coin bg-coin-soft/60 px-4 py-3 text-sm font-semibold text-ink dark:border-coin-bright dark:bg-coin/10 dark:text-coin-bright">
              {L(
                `Baru ${formatCount(targetWords, lang)}/${MIN_CHAPTER_WORDS} kata — kurang ${formatCount(missingChapterWords(targetWords), lang)} kata dari batas terbit. Boleh dikirim, tapi penulis belum bisa menerimanya sampai dilengkapi.`,
                `Only ${formatCount(targetWords, lang)}/${MIN_CHAPTER_WORDS} words — ${formatCount(missingChapterWords(targetWords), lang)} short of the publish floor. You may deliver it, but the writer cannot accept it until it is completed.`,
              )}
            </p>
          )}
          {/* Deliver is the one primary action of the write tab. */}
          <button
            type="button"
            disabled={editorLocked || !title.trim() || !body.trim()}
            onClick={() => void onDeliver()}
            className={`${primaryButtonClass} mt-5`}
          >
            {delivering ? t["tstudio.delivering"] : t["tstudio.deliver"]}
          </button>
          <p className="aks-meta mt-2">{t["tstudio.deliverHint"]}</p>
        </>
      )}
      </div>

      <div className="mt-6 border-t aks-divider pt-5 first:mt-0 first:border-t-0 first:pt-0">
      {source && loadedNumber !== null && qa ? (
          <div className="grid gap-5 lg:grid-cols-2">
            {/* Work notes (local, labelled) */}
            <div>
              <label htmlFor="wb-notes" className={labelClass}>
                {t["tstudio.notes"]}
              </label>
              <textarea
                id="wb-notes"
                value={notes}
                onChange={(e) => {
                  setNotes(e.target.value);
                  try {
                    localStorage.setItem(
                      `novelovia:translatorNotes:${contractId}:${loadedNumber}`,
                      e.target.value,
                    );
                  } catch {
                    // ignore
                  }
                }}
                rows={4}
                className={inputClass}
              />
              <p className="aks-meta mt-1">{t["tstudio.notesLocal"]}</p>
            </div>
            {/* Draft versions */}
            <div>
              <h3 className="aks-h3">{t["tstudio.versions"]}</h3>
              {versions.length === 0 ? (
                <p className="aks-meta mt-1">{t["tstudio.versionsEmpty"]}</p>
              ) : (
                <ul className="mt-1 divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
                  {versions.slice(0, 10).map((version) => (
                    <li key={version.id} className="flex flex-wrap items-center gap-2 py-1.5 text-sm">
                      <span className="min-w-0 flex-1 font-medium text-ink/80 dark:text-white/80">
                        {`${formatDate(version.createdAt, lang)} · ${formatCount(version.wordCount, lang)} ${t["tstudio.words"]}`}
                      </span>
                      <button
                        type="button"
                        disabled={editorLocked}
                        className={`${ghostButtonClass} aks-btn-sm`}
                        onClick={async () => {
                          const chapter = loadedNumber;
                          const forContract = contractId;
                          setConfirming(true);
                          const ok = await confirm(
                            L(
                              `Pulihkan versi ${formatDate(version.createdAt, lang)} (${formatCount(version.wordCount, lang)} kata)? Isi draf bab ${chapter} saat ini akan diganti dan tersimpan otomatis.`,
                              `Restore the ${formatDate(version.createdAt, lang)} version (${formatCount(version.wordCount, lang)} words)? The current chapter ${chapter} draft will be replaced and autosaved.`,
                            ),
                            { confirmLabel: t["tstudio.versionRestore"] },
                          );
                          if (!ok) {
                            setConfirming(false);
                            return;
                          }
                          try {
                            const full = await fetchDraftVersionBody(forContract, chapter, version.id);
                            if (
                              loadedNumberRef.current !== chapter ||
                              loadedContractRef.current !== forContract ||
                              contractRef.current !== forContract
                            ) {
                              return;
                            }
                            dirtyRef.current = true;
                            setTitle(full.title);
                            setBody(full.body);
                          } catch {
                            setError(t["tstudio.versionError"]);
                          } finally {
                            setConfirming(false);
                          }
                        }}
                      >
                        {t["tstudio.versionRestore"]}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
      ) : (
        <p className="aks-meta font-semibold">
          {lang === "id"
            ? "Pilih bab dari antrean di atas — catatan dan versi drafnya muncul di sini."
            : "Pick a chapter from the queue above — its notes and draft versions appear here."}
        </p>
      )}
      </div>

      {/* Termbase */}
      <div className="mt-6 border-t aks-divider pt-5 first:mt-0 first:border-t-0 first:pt-0">
      <div>
        <h3 className="aks-h2">{t["tstudio.termbaseTitle"]}</h3>
        {termError && (
          <p className="mt-2 text-sm font-semibold text-red-700 dark:text-red-300" role="alert">
            {termError}
          </p>
        )}
        {terms.length === 0 ? (
          <p className="aks-meta mt-2">{t["tstudio.termbaseEmpty"]}</p>
        ) : (
          <ul className="mt-3 flex flex-wrap gap-2">
            {terms.map((term) => (
              <li key={term.id} className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-ice-soft px-3 py-1.5 text-sm font-semibold text-ice-deep dark:bg-ice/10 dark:text-ice-bright">
                {`${term.sourceTerm} → ${term.targetTerm}`}
                <button
                  type="button"
                  disabled={termBusy !== null}
                  aria-label={`${t["tstudio.termbaseDelete"]}: ${term.sourceTerm}`}
                  onClick={() => void onDeleteTerm(term)}
                  className="min-h-[44px] px-1 font-semibold disabled:opacity-50"
                >
                  {termBusy === term.id ? "…" : "×"}
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
          <input value={newSource} disabled={termBusy !== null} onChange={(e) => setNewSource(e.target.value)} placeholder={t["tstudio.termbaseSource"]} aria-label={t["tstudio.termbaseSource"]} className={inputClass} />
          <input value={newTarget} disabled={termBusy !== null} onChange={(e) => setNewTarget(e.target.value)} placeholder={t["tstudio.termbaseTarget"]} aria-label={t["tstudio.termbaseTarget"]} className={inputClass} />
          <button
            type="button"
            disabled={termBusy !== null || !newSource.trim() || !newTarget.trim()}
            onClick={() => void onAddTerm()}
            className={primaryButtonClass}
          >
            {termBusy === "add" ? t.submitting : t["tstudio.termbaseAdd"]}
          </button>
        </div>
      </div>
      </div>

      {/* Writer tools: name generator + bible/documents (read-only) */}
      <div className="mt-6 border-t aks-divider pt-5 first:mt-0 first:border-t-0 first:pt-0">
      <div className="grid gap-5 lg:grid-cols-2">
        <div>
          <h3 className="aks-h2">{t["tstudio.nameGenerator"]}</h3>
          <button
            type="button"
            className={`${secondaryButtonClass} mt-2`}
            onClick={() =>
              setNames(
                generateNames({
                  count: 8,
                  exclude: bible.map((entry) => entry.name),
                }),
              )
            }
          >
            {t["tstudio.nameGenerate"]}
          </button>
          {nameNotice && (
            <p className="aks-meta mt-2 font-semibold" role="status">
              {nameNotice}
            </p>
          )}
          {names.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-2">
              {names.map((name) => (
                <li key={name.full}>
                  <button
                    type="button"
                    className="min-h-[44px] rounded-md bg-ice-soft px-3 text-sm font-semibold text-ice-deep transition hover:bg-ice/25 dark:bg-ice/10 dark:text-ice-bright"
                    onClick={() => insertAtCursor(name.full)}
                    title={t["tstudio.nameInsert"]}
                  >
                    {name.full}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h3 className="aks-h2">{t["tstudio.bibleDocs"]}</h3>
          <p className="aks-meta mt-1">{t["tstudio.bibleDocsReadOnly"]}</p>
          {bible.length === 0 && documents.length === 0 ? (
            <p className="aks-meta mt-2">{t["tstudio.bibleDocsEmpty"]}</p>
          ) : (
            <>
              <ul className="mt-2 max-h-48 divide-y divide-ink/10 overflow-y-auto border-y aks-divider text-sm dark:divide-white/10">
                {bible.map((entry) => (
                  <li key={entry.id} className="px-1 py-2.5">
                    <strong className="font-reader text-[16px] font-semibold text-ink dark:text-white">{entry.name}</strong>
                    {entry.summary ? <span className="text-ink/75 dark:text-white/75"> — {entry.summary}</span> : null}
                  </li>
                ))}
              </ul>
              <ul className="mt-2 divide-y divide-ink/10 border-y aks-divider text-sm dark:divide-white/10">
                {documents.map((doc) => (
                  <li key={doc.id}>
                    <button
                      type="button"
                      className="aks-link inline-flex min-h-[44px] items-center"
                      onClick={async () => {
                        const slug = novelSlug;
                        try {
                          const full = await fetchDocument(slug, doc.id);
                          if (novelSlugRef.current === slug) {
                            setOpenDocument(full);
                          }
                        } catch {
                          if (novelSlugRef.current === slug) {
                            setError(t["tstudio.docError"]);
                          }
                        }
                      }}
                    >
                      {`${doc.title} (${humanizeKey(doc.kind, lang)})`}
                    </button>
                  </li>
                ))}
              </ul>
              {openDocument && (
                <pre className="mt-2 max-h-64 overflow-y-auto whitespace-pre-wrap border-l-[3px] border-ink/15 bg-ink/[0.02] px-4 py-3 font-reader text-[16px] leading-relaxed text-ink/85 dark:border-white/15 dark:bg-white/[0.03] dark:text-white/85">
                  {openDocument.body}
                </pre>
              )}
            </>
          )}
        </div>
      </div>
      </div>
    </section>
  );
}
