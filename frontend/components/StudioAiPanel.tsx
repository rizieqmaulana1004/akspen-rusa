"use client";

// Nara Agent: panel agen nulis Studio Sastra ala agent IDE.
// Penulis memberi instruksi chat; agen membaca file karya di
// server (bab, tokoh & istilah, outline/worldbuilding),
// menyusun rencana, lalu membuat/mengedit bab sebagai draf
// tersimpan. Hasil tampil sebagai ringkasan + checklist
// rencana + file yang dibaca + tool events + kartu perubahan
// per bab dengan diff, dan bisa di-undo semua. Tab Aksi Cepat
// mempertahankan mode lama satu hasil (salin manual, kecuali
// Bab Berikutnya yang langsung tersimpan).

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ModalShell } from "@/components/ModalShell";
import {
  STUDIO_AGENT_CHAPTER_OPTIONS,
  STUDIO_AGENT_OPERATIONS,
  STUDIO_AI_ACTIONS,
  STUDIO_AI_WORD_OPTIONS,
  requestStudioAgent,
  requestStudioAgentUndo,
  requestStudioAi,
  studioAiErrorMessage,
  type StudioAgentChange,
  type StudioAgentFileRead,
  type StudioAgentOperation,
  type StudioAgentResult,
  type StudioAiAction,
} from "@/lib/akspenStudioAi";

type ChatMessage =
  | { id: number; role: "user"; text: string }
  | { id: number; role: "agent"; result: StudioAgentResult; undone: boolean }
  | { id: number; role: "note"; text: string; error: boolean };

const EXAMPLES: {
  label: string;
  instruction: string;
  operation: StudioAgentOperation;
  chapters: number;
}[] = [
  {
    label: "Buatin 3 bab berikutnya…",
    instruction: "Buatin 3 bab berikutnya dari cerita ini.",
    operation: "buat-bab",
    chapters: 3,
  },
  {
    label: "Perbaiki dialog bab ini…",
    instruction:
      "Perbaiki dialog di bab ini supaya lebih hidup dan sesuai karakter tokohnya.",
    operation: "edit-bab",
    chapters: 1,
  },
  {
    label: "Lanjutkan bab ini…",
    instruction: "Lanjutkan bab ini sampai adegannya tuntas.",
    operation: "lanjut-bab",
    chapters: 1,
  },
];

function formatElapsed(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m} mnt ${s} dtk` : `${s} detik`;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

function fileKindTag(kind: string): string {
  switch (kind.toLowerCase()) {
    case "chapter":
    case "bab":
      return "BAB";
    case "bible":
    case "tokoh":
    case "character":
      return "TOKOH";
    case "document":
    case "dokumen":
    case "outline":
    case "worldbuilding":
      return "DOK";
    case "selection":
    case "seleksi":
      return "TEKS";
    case "draft":
    case "draf":
      return "DRAF";
    default:
      return kind ? kind.slice(0, 6).toUpperCase() : "FILE";
  }
}

function statusKind(status: string): "done" | "doing" | "error" | "todo" {
  const s = status.toLowerCase();
  if (["done", "selesai", "completed", "success", "ok"].includes(s)) return "done";
  if (["doing", "running", "in_progress", "proses", "berjalan"].includes(s)) return "doing";
  if (["error", "failed", "gagal"].includes(s)) return "error";
  return "todo";
}

function agentSteps(
  operation: StudioAgentOperation,
  chapters: number,
  chapterNumber: number | null,
): string[] {
  const babAktif = chapterNumber ? `Bab ${chapterNumber}` : "bab aktif";
  const write =
    operation === "edit-bab"
      ? `Mengedit ${babAktif}`
      : operation === "lanjut-bab"
        ? `Melanjutkan ${babAktif}`
        : chapters > 1
          ? `Menulis ${chapters} bab baru`
          : operation === "buat-bab"
            ? "Menulis bab baru"
            : "Menulis / mengedit bab";
  return [
    "Membaca file karya",
    "Menyusun rencana",
    write,
    "Menyimpan draf",
    "Selesai",
  ];
}

const chipClass = (selected: boolean) =>
  `min-h-[40px] rounded-full px-3.5 text-sm font-semibold transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 ${
    selected
      ? "bg-ice-deep text-white"
      : "bg-ink/[0.05] text-ink/80 hover:bg-ink/[0.08] dark:bg-white/[0.07] dark:text-white/85 dark:hover:bg-white/10"
  }`;

const smallChipClass = (selected: boolean) =>
  `min-h-[36px] rounded-full px-3 text-[13px] font-semibold transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 ${
    selected
      ? "bg-ice-deep text-white"
      : "bg-ink/[0.05] text-ink/75 hover:bg-ink/[0.08] dark:bg-white/[0.07] dark:text-white/80 dark:hover:bg-white/10"
  }`;

function ChangeCard({
  change,
  undone,
  onOpen,
}: {
  change: StudioAgentChange;
  undone: boolean;
  onOpen: (chapterNumber: number) => void;
}) {
  const [showDiff, setShowDiff] = useState(false);
  const { diff } = change;
  return (
    <div className="rounded-2xl border border-ice-deep/15 bg-white px-4 py-3.5 dark:border-white/10 dark:bg-graphite-surface">
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide ${
            change.type === "created"
              ? "bg-success-soft text-success dark:bg-success/15 dark:text-success-bright"
              : "bg-ice-soft text-ice-deep dark:bg-white/10 dark:text-ice-bright"
          }`}
        >
          {change.type === "created" ? "Bab baru" : "Diedit"}
        </span>
        <p className="min-w-0 flex-1 truncate text-sm font-bold text-navy dark:text-white">
          Bab {change.chapterNumber} — {change.title}
        </p>
        {undone && (
          <span className="rounded-full bg-ink/[0.06] px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-ink/55 dark:bg-white/[0.08] dark:text-white/55">
            Di-undo
          </span>
        )}
      </div>
      <p className="mt-1.5 text-[13px] text-ink/60 dark:text-white/60">
        {change.words.toLocaleString("id-ID")} kata ·{" "}
        <span className="font-semibold text-success dark:text-success-bright">
          +{diff.added.toLocaleString("id-ID")}
        </span>{" "}
        <span className="font-semibold text-danger dark:text-danger-bright">
          −{diff.removed.toLocaleString("id-ID")}
        </span>{" "}
        kata berubah
      </p>

      {showDiff && (
        <div className="mt-3 space-y-2">
          {diff.beforeExcerpt ? (
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wide text-danger dark:text-danger-bright">
                Sebelum
              </p>
              <p className="mt-1 whitespace-pre-wrap rounded-xl bg-danger-soft px-3 py-2.5 text-[13px] leading-relaxed text-ink/85 dark:bg-danger/10 dark:text-white/85">
                {diff.beforeExcerpt}
              </p>
            </div>
          ) : null}
          {diff.afterExcerpt ? (
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wide text-success dark:text-success-bright">
                Sesudah
              </p>
              <p className="mt-1 whitespace-pre-wrap rounded-xl bg-success-soft px-3 py-2.5 text-[13px] leading-relaxed text-ink/85 dark:bg-success/10 dark:text-white/85">
                {diff.afterExcerpt}
              </p>
            </div>
          ) : null}
          {!diff.beforeExcerpt && !diff.afterExcerpt && (
            <p className="text-[13px] text-ink/55 dark:text-white/55">
              Server tidak mengirim cuplikan diff buat bab ini. Buka
              babnya buat lihat hasil lengkapnya.
            </p>
          )}
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => onOpen(change.chapterNumber)}
          disabled={undone}
          className="flex min-h-[44px] flex-1 items-center justify-center rounded-full bg-ice-deep px-4 text-sm font-bold text-white transition hover:bg-ice-calm active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
        >
          Buka Bab {change.chapterNumber}
        </button>
        <button
          type="button"
          onClick={() => setShowDiff((v) => !v)}
          aria-expanded={showDiff}
          className={chipClass(false)}
        >
          {showDiff ? "Tutup diff" : "Lihat diff"}
        </button>
      </div>
    </div>
  );
}

export function StudioAiPanel({
  slug,
  chapterNumber,
  wholeText,
  selectedText,
  onClose,
}: {
  slug: string;
  chapterNumber: number | null;
  wholeText: string;
  selectedText: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"agent" | "cepat">("agent");
  const [remaining, setRemaining] = useState<number | null>(null);
  const [contextTitle, setContextTitle] = useState("");
  const [contextLabel, setContextLabel] = useState("");

  // --- Nara Agent ---
  const [operation, setOperation] = useState<StudioAgentOperation>(
    selectedText.trim() ? "edit-bab" : "auto",
  );
  const [chapters, setChapters] = useState(1);
  const [words, setWords] = useState(1000);
  const [instruction, setInstruction] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [latestFiles, setLatestFiles] = useState<StudioAgentFileRead[]>([]);
  const [confirmUndoId, setConfirmUndoId] = useState<number | null>(null);
  const [undoingId, setUndoingId] = useState<number | null>(null);
  const nextId = useRef(1);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const chatRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // --- Aksi cepat (mode lama) ---
  const [quickAction, setQuickAction] = useState<StudioAiAction>(
    selectedText.trim() ? "revisi" : "bab-berikutnya",
  );
  const [quickWords, setQuickWords] = useState(1000);
  const [quickInstruction, setQuickInstruction] = useState("");
  const [quickBusy, setQuickBusy] = useState(false);
  const [quickElapsed, setQuickElapsed] = useState(0);
  const [quickError, setQuickError] = useState("");
  const [quickResult, setQuickResult] = useState("");
  const [quickCopied, setQuickCopied] = useState(false);
  const [quickCreated, setQuickCreated] = useState<{
    number: number;
    title: string;
    words: number;
  } | null>(null);
  const [quickSaveFailed, setQuickSaveFailed] = useState(false);
  const quickTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearInterval(timer.current);
      if (quickTimer.current) clearInterval(quickTimer.current);
    },
    [],
  );

  useEffect(() => {
    const el = chatRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages, busy]);

  const singleChapter = operation === "edit-bab" || operation === "lanjut-bab";
  const effectiveChapters = singleChapter ? 1 : chapters;

  const plannedFiles: StudioAgentFileRead[] = [
    chapterNumber
      ? { kind: "chapter", label: `Bab ${chapterNumber} (bab aktif)` }
      : { kind: "chapter", label: "Bab-bab karya ini" },
    ...(selectedText.trim()
      ? [{
          kind: "selection",
          label: `Teks terpilih (${countWords(selectedText).toLocaleString("id-ID")} kata)`,
        }]
      : []),
    ...(wholeText.trim()
      ? [{ kind: "draft", label: "Draf bab ini di editor" }]
      : []),
    { kind: "bible", label: "Tokoh & istilah karya" },
    { kind: "document", label: "Outline & worldbuilding" },
  ];
  const sidebarFiles = latestFiles.length > 0 ? latestFiles : plannedFiles;

  function pushMessage(message: ChatMessage) {
    setMessages((prev) => [...prev, message]);
  }

  async function runAgent() {
    const text = instruction.trim();
    if (!text || busy) return;
    pushMessage({ id: nextId.current++, role: "user", text });
    setInstruction("");
    setConfirmUndoId(null);
    setBusy(true);
    setElapsed(0);
    const started = Date.now();
    timer.current = setInterval(
      () => setElapsed(Math.floor((Date.now() - started) / 1000)),
      1000,
    );
    try {
      const result = await requestStudioAgent(slug, {
        instruction: text,
        chapters: effectiveChapters,
        words,
        operation,
        chapterNumber,
        selection: selectedText,
        draftExcerpt: wholeText,
      });
      setRemaining(result.remaining);
      if (result.contextTitle) setContextTitle(result.contextTitle);
      if (result.contextLabel) setContextLabel(result.contextLabel);
      if (result.filesRead.length > 0) setLatestFiles(result.filesRead);
      pushMessage({
        id: nextId.current++,
        role: "agent",
        result,
        undone: false,
      });
    } catch (err) {
      pushMessage({
        id: nextId.current++,
        role: "note",
        text: studioAiErrorMessage(err),
        error: true,
      });
      setInstruction(text);
    } finally {
      if (timer.current) clearInterval(timer.current);
      setBusy(false);
      textareaRef.current?.focus();
    }
  }

  async function undoMessage(message: Extract<ChatMessage, { role: "agent" }>) {
    if (undoingId !== null) return;
    setUndoingId(message.id);
    try {
      const res = await requestStudioAgentUndo(slug, message.result.changes);
      if (res.undone) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === message.id && m.role === "agent"
              ? { ...m, undone: true }
              : m,
          ),
        );
        pushMessage({
          id: nextId.current++,
          role: "note",
          text:
            res.reply ||
            "Semua perubahan agen dibatalkan. Bab baru dihapus, bab yang diedit dikembalikan seperti semula.",
          error: false,
        });
      } else {
        pushMessage({
          id: nextId.current++,
          role: "note",
          text: res.reply || "Undo belum berhasil. Coba lagi sebentar lagi.",
          error: true,
        });
      }
    } catch (err) {
      pushMessage({
        id: nextId.current++,
        role: "note",
        text: studioAiErrorMessage(err),
        error: true,
      });
    } finally {
      setUndoingId(null);
      setConfirmUndoId(null);
    }
  }

  function openChapter(number: number) {
    onClose();
    router.push(`/studio/write/${encodeURIComponent(slug)}/${number}`);
  }

  // Timeline perkiraan saat agen jalan: langkah maju mengikuti
  // elapsed terhadap estimasi kasar, mentok di "Menyimpan draf"
  // sampai respons server benar-benar datang.
  const steps = agentSteps(operation, effectiveChapters, chapterNumber);
  const estimate = 12 + effectiveChapters * (words / 1000) * 15;
  const progress = Math.min(0.94, elapsed / estimate);
  const currentStep =
    progress < 0.06 ? 0 : progress < 0.14 ? 1 : progress < 0.82 ? 2 : 3;

  const activeQuick = STUDIO_AI_ACTIONS.find((a) => a.id === quickAction);

  async function runQuick() {
    setQuickBusy(true);
    setQuickError("");
    setQuickResult("");
    setQuickCopied(false);
    setQuickCreated(null);
    setQuickSaveFailed(false);
    setQuickElapsed(0);
    const started = Date.now();
    quickTimer.current = setInterval(
      () => setQuickElapsed(Math.floor((Date.now() - started) / 1000)),
      1000,
    );
    try {
      const res = await requestStudioAi(slug, {
        action: quickAction,
        chapterNumber,
        selection: selectedText,
        draftExcerpt: wholeText,
        instruction: quickInstruction,
        words: quickWords,
      });
      setQuickResult(res.text);
      setQuickCreated(res.createdChapter);
      setQuickSaveFailed(res.saveFailed);
      if (res.contextLabel) setContextLabel(res.contextLabel);
      setRemaining(res.remaining);
    } catch (err) {
      setQuickError(studioAiErrorMessage(err));
    } finally {
      if (quickTimer.current) clearInterval(quickTimer.current);
      setQuickBusy(false);
    }
  }

  async function copyQuickResult() {
    try {
      await navigator.clipboard.writeText(quickResult);
      setQuickCopied(true);
    } catch {
      setQuickCopied(false);
    }
  }

  const subtitle = [
    contextTitle || `karya/${slug}`,
    chapterNumber ? `Bab ${chapterNumber} aktif` : "",
    selectedText.trim() ? "teks terpilih ikut dikirim" : "",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <ModalShell label="Nara Agent" onClose={onClose} panelClassName="max-w-5xl">
      <div className="flex h-[calc(100dvh-7rem)] min-h-[440px] flex-col sm:h-[min(84dvh,900px)]">
        {/* Header */}
        <div className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-ice-deep text-white"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" />
              <circle cx="12" cy="12" r="3.2" />
            </svg>
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-bold leading-tight text-navy dark:text-white">
              Nara Agent
            </h2>
            <p className="mt-0.5 truncate text-[13px] text-ink/60 dark:text-white/60">
              {subtitle}
            </p>
            {contextLabel && (
              <p className="truncate text-xs text-ink/45 dark:text-white/45">
                Konteks server: {contextLabel}
              </p>
            )}
          </div>
          {remaining !== null && (
            <span className="hidden shrink-0 rounded-full bg-ink/[0.05] px-3 py-1.5 text-xs font-semibold text-ink/70 dark:bg-white/[0.07] dark:text-white/70 sm:block">
              Sisa kuota AI hari ini: {remaining}
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panel Nara Agent"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink/[0.05] text-lg font-bold text-ink/70 transition hover:bg-ink/[0.09] active:scale-[0.98] dark:bg-white/[0.07] dark:text-white/75 dark:hover:bg-white/10"
          >
            ×
          </button>
        </div>

        {/* Tab Agent / Aksi Cepat */}
        <div
          className="mt-4 flex w-fit rounded-full bg-ink/[0.05] p-1 dark:bg-white/[0.07]"
          role="tablist"
          aria-label="Mode panel AI"
        >
          {(
            [
              { id: "agent", label: "Nara Agent" },
              { id: "cepat", label: "Aksi Cepat" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`min-h-[40px] rounded-full px-4 text-sm font-semibold transition active:scale-[0.98] ${
                tab === t.id
                  ? "bg-white text-navy shadow-sm dark:bg-graphite-surface dark:text-white"
                  : "text-ink/60 hover:text-ink dark:text-white/60 dark:hover:text-white"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === "agent" ? (
          <div className="mt-4 flex min-h-0 flex-1 flex-col gap-4 lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
            {/* File karya */}
            <aside className="shrink-0 rounded-2xl border border-ink/10 bg-ink/[0.03] p-3 dark:border-white/10 dark:bg-white/[0.04] lg:min-h-0 lg:overflow-y-auto">
              <p className="text-[11px] font-bold uppercase tracking-wide text-ink/50 dark:text-white/50">
                File karya
              </p>
              <p className="mt-0.5 text-xs text-ink/50 dark:text-white/50">
                {latestFiles.length > 0
                  ? "Terakhir dibaca Nara"
                  : "Yang akan dibaca Nara"}
              </p>
              <ul className="mt-2.5 flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
                {sidebarFiles.map((file, i) => (
                  <li
                    key={`${file.kind}-${file.label}-${i}`}
                    className="flex shrink-0 items-center gap-2 rounded-xl bg-white px-2.5 py-2 dark:bg-graphite-surface lg:shrink"
                  >
                    <span className="rounded-md bg-ice-soft px-1.5 py-0.5 font-mono text-[10px] font-bold text-ice-deep dark:bg-white/10 dark:text-ice-bright">
                      {fileKindTag(file.kind)}
                    </span>
                    <span className="whitespace-nowrap text-[13px] font-medium text-ink/85 dark:text-white/85 lg:whitespace-normal">
                      {file.label}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 hidden text-xs leading-relaxed text-ink/50 dark:text-white/50 lg:block">
                Hasil agen tersimpan sebagai draf di Studio. Kamu
                tetap yang memutuskan terbit atau tidak.
              </p>
            </aside>

            {/* Chat + composer */}
            <div className="flex min-h-0 flex-1 flex-col">
              <div
                ref={chatRef}
                className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1"
                aria-live="polite"
              >
                {messages.length === 0 && !busy && (
                  <div className="rounded-2xl bg-ink/[0.04] px-4 py-4 dark:bg-white/[0.06]">
                    <p className="text-[15px] font-semibold text-navy dark:text-white">
                      Halo, aku Nara. Mau kubantu apa di karya ini?
                    </p>
                    <p className="mt-1 text-sm leading-relaxed text-ink/65 dark:text-white/65">
                      Kasih instruksi seperti ke editor: aku baca file
                      karyamu, susun rencana, lalu buat atau edit bab
                      sebagai draf tersimpan. Semua perubahan bisa
                      kamu lihat diff-nya dan di-undo.
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {EXAMPLES.map((example) => (
                        <button
                          key={example.label}
                          type="button"
                          onClick={() => {
                            setInstruction(example.instruction);
                            setOperation(example.operation);
                            setChapters(example.chapters);
                            textareaRef.current?.focus();
                          }}
                          className={chipClass(false)}
                        >
                          {example.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {messages.map((message) => {
                  if (message.role === "user") {
                    return (
                      <div key={message.id} className="flex justify-end">
                        <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-ice-deep px-4 py-3 text-[15px] leading-relaxed text-white">
                          {message.text}
                        </p>
                      </div>
                    );
                  }
                  if (message.role === "note") {
                    return (
                      <p
                        key={message.id}
                        role={message.error ? "alert" : undefined}
                        className={`rounded-2xl px-4 py-3 text-sm font-medium ${
                          message.error
                            ? "bg-danger-soft text-danger dark:bg-danger/10 dark:text-danger-bright"
                            : "bg-success-soft text-success dark:bg-success/10 dark:text-success-bright"
                        }`}
                      >
                        {message.text}
                      </p>
                    );
                  }
                  const { result, undone } = message;
                  return (
                    <div key={message.id} className="space-y-3">
                      <div className="rounded-2xl rounded-bl-md bg-ink/[0.04] px-4 py-3.5 dark:bg-white/[0.06]">
                        <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-ink/90 dark:text-white/90">
                          {result.reply ||
                            (result.changes.length > 0
                              ? `Selesai. ${result.changes.length} bab berubah, cek kartu perubahannya di bawah ya.`
                              : "Selesai.")}
                        </p>

                        {result.plan.length > 0 && (
                          <div className="mt-3.5">
                            <p className="text-[11px] font-bold uppercase tracking-wide text-ink/50 dark:text-white/50">
                              Rencana
                            </p>
                            <ol className="mt-2 space-y-2">
                              {result.plan.map((step, i) => {
                                const kind = statusKind(step.status);
                                return (
                                  <li key={`${step.title}-${i}`} className="flex gap-2.5">
                                    <span
                                      aria-hidden="true"
                                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                                        kind === "done"
                                          ? "bg-ice-deep text-white"
                                          : kind === "error"
                                            ? "bg-danger text-white"
                                            : kind === "doing"
                                              ? "animate-pulse bg-ice-deep/20 text-ice-deep dark:text-ice-bright"
                                              : "bg-ink/[0.07] text-ink/45 dark:bg-white/[0.09] dark:text-white/45"
                                      }`}
                                    >
                                      {kind === "done" ? "✓" : kind === "error" ? "!" : i + 1}
                                    </span>
                                    <span className="min-w-0">
                                      <span className="block text-sm font-semibold text-ink/90 dark:text-white/90">
                                        {step.title}
                                      </span>
                                      {step.detail && (
                                        <span className="block text-[13px] text-ink/60 dark:text-white/60">
                                          {step.detail}
                                        </span>
                                      )}
                                    </span>
                                  </li>
                                );
                              })}
                            </ol>
                          </div>
                        )}

                        {result.filesRead.length > 0 && (
                          <div className="mt-3.5">
                            <p className="text-[11px] font-bold uppercase tracking-wide text-ink/50 dark:text-white/50">
                              File yang dibaca
                            </p>
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {result.filesRead.map((file, i) => (
                                <span
                                  key={`${file.kind}-${file.label}-${i}`}
                                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-xs font-medium text-ink/75 dark:bg-graphite-surface dark:text-white/75"
                                >
                                  <span className="font-mono text-[10px] font-bold text-ice-deep dark:text-ice-bright">
                                    {fileKindTag(file.kind)}
                                  </span>
                                  {file.label}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {result.toolEvents.length > 0 && (
                          <div className="mt-3.5">
                            <p className="text-[11px] font-bold uppercase tracking-wide text-ink/50 dark:text-white/50">
                              Langkah agen
                            </p>
                            <ul className="mt-2 space-y-1.5">
                              {result.toolEvents.map((event, i) => {
                                const kind = statusKind(event.status);
                                return (
                                  <li
                                    key={`${event.tool}-${event.label}-${i}`}
                                    className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px]"
                                  >
                                    <span
                                      aria-hidden="true"
                                      className={`h-2 w-2 shrink-0 rounded-full ${
                                        kind === "done"
                                          ? "bg-success dark:bg-success-bright"
                                          : kind === "error"
                                            ? "bg-danger dark:bg-danger-bright"
                                            : "animate-pulse bg-ice-deep dark:bg-ice-bright"
                                      }`}
                                    />
                                    {event.tool && (
                                      <span className="rounded-md bg-ink/[0.06] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-ink/70 dark:bg-white/[0.08] dark:text-white/70">
                                        {event.tool}
                                      </span>
                                    )}
                                    <span className="font-medium text-ink/85 dark:text-white/85">
                                      {event.label}
                                    </span>
                                    {event.detail && (
                                      <span className="text-ink/55 dark:text-white/55">
                                        {event.detail}
                                      </span>
                                    )}
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        )}
                      </div>

                      {result.changes.map((change) => (
                        <ChangeCard
                          key={`${change.type}-${change.chapterNumber}`}
                          change={change}
                          undone={undone}
                          onOpen={openChapter}
                        />
                      ))}

                      {result.changes.length > 0 && !undone && (
                        confirmUndoId === message.id ? (
                          <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-danger-soft px-4 py-3 dark:bg-danger/10">
                            <p className="min-w-0 flex-1 text-sm font-semibold text-danger dark:text-danger-bright">
                              Undo semua perubahan ini? Bab baru dihapus,
                              bab yang diedit dikembalikan.
                            </p>
                            <button
                              type="button"
                              onClick={() => void undoMessage(message)}
                              disabled={undoingId !== null}
                              className="min-h-[44px] rounded-full bg-danger px-4 text-sm font-bold text-white transition active:scale-[0.98] disabled:opacity-50"
                            >
                              {undoingId === message.id ? "Meng-undo…" : "Ya, undo semua"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmUndoId(null)}
                              disabled={undoingId !== null}
                              className={chipClass(false)}
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmUndoId(message.id)}
                            className="min-h-[44px] rounded-full px-4 text-sm font-semibold text-danger transition hover:bg-danger-soft active:scale-[0.98] dark:text-danger-bright dark:hover:bg-danger/10"
                          >
                            Undo semua perubahan
                          </button>
                        )
                      )}
                    </div>
                  );
                })}

                {busy && (
                  <div className="rounded-2xl rounded-bl-md bg-ink/[0.04] px-4 py-3.5 dark:bg-white/[0.06]">
                    <p className="flex items-center gap-2.5 text-sm font-bold text-navy dark:text-white">
                      <span
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-ice-deep/25 border-t-ice-deep dark:border-white/20 dark:border-t-ice-bright"
                      />
                      Nara lagi kerja… {formatElapsed(elapsed)}
                    </p>
                    <ol className="mt-3 space-y-2 text-sm">
                      {steps.map((step, i) => {
                        const done = i < currentStep;
                        const current = i === currentStep;
                        return (
                          <li key={step} className="flex items-center gap-2.5">
                            <span
                              aria-hidden="true"
                              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                                done
                                  ? "bg-ice-deep text-white"
                                  : current
                                    ? "animate-pulse bg-ice-deep/15 text-ice-deep dark:text-ice-bright"
                                    : "bg-ink/[0.06] text-ink/45 dark:bg-white/[0.08] dark:text-white/45"
                              }`}
                            >
                              {done ? "✓" : i + 1}
                            </span>
                            <span
                              className={
                                current
                                  ? "font-semibold text-ink dark:text-white"
                                  : "text-ink/60 dark:text-white/60"
                              }
                            >
                              {step}
                              {current ? "…" : ""}
                            </span>
                          </li>
                        );
                      })}
                    </ol>
                    <p className="mt-3 text-xs text-ink/50 dark:text-white/50">
                      Langkahnya perkiraan selama agen jalan. Panel
                      boleh ditutup, draf hasil agen tetap tersimpan
                      di Studio.
                    </p>
                  </div>
                )}
              </div>

              {/* Composer */}
              <div className="mt-3 shrink-0 border-t border-ink/10 pt-3 dark:border-white/10">
                <div
                  className="flex flex-wrap gap-1.5"
                  role="group"
                  aria-label="Operasi agen"
                >
                  {STUDIO_AGENT_OPERATIONS.map((op) => (
                    <button
                      key={op.id}
                      type="button"
                      onClick={() => setOperation(op.id)}
                      aria-pressed={operation === op.id}
                      disabled={busy}
                      className={smallChipClass(operation === op.id)}
                    >
                      {op.label}
                    </button>
                  ))}
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2">
                  <div className="flex items-center gap-1.5" role="group" aria-label="Jumlah bab">
                    <span className="text-xs font-semibold text-ink/55 dark:text-white/55">
                      Bab
                    </span>
                    {STUDIO_AGENT_CHAPTER_OPTIONS.map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setChapters(n)}
                        aria-pressed={effectiveChapters === n}
                        disabled={busy || singleChapter}
                        title={singleChapter ? "Edit/Lanjut hanya satu bab" : undefined}
                        className={smallChipClass(effectiveChapters === n)}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1.5" role="group" aria-label="Kata per bab">
                    <span className="text-xs font-semibold text-ink/55 dark:text-white/55">
                      Kata/bab
                    </span>
                    {STUDIO_AI_WORD_OPTIONS.map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => setWords(w)}
                        aria-pressed={words === w}
                        disabled={busy}
                        className={smallChipClass(words === w)}
                      >
                        {w.toLocaleString("id-ID")}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="mt-3 block">
                  <span className="sr-only">Instruksi buat Nara Agent</span>
                  <textarea
                    ref={textareaRef}
                    value={instruction}
                    onChange={(e) => setInstruction(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                        e.preventDefault();
                        void runAgent();
                      }
                    }}
                    rows={3}
                    maxLength={1000}
                    disabled={busy}
                    placeholder={
                      messages.length > 0
                        ? "Instruksi lanjutan… misal: bab terakhir dibuat lebih tegang"
                        : "Tulis instruksi… misal: buatin 3 bab berikutnya, Hana yang bicara duluan"
                    }
                    className="w-full resize-none rounded-2xl border border-ice-deep/15 bg-white px-3.5 py-3 text-[15px] text-ink outline-none focus:border-ice-deep/40 disabled:opacity-60 dark:border-white/10 dark:bg-graphite-surface dark:text-white"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => void runAgent()}
                  disabled={busy || !instruction.trim()}
                  className="mt-3 flex min-h-[52px] w-full items-center justify-center rounded-full bg-ice-deep px-4 text-[15px] font-bold text-white transition hover:bg-ice-calm active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {busy
                    ? `Nara lagi kerja… ${formatElapsed(elapsed)}`
                    : "Jalankan Agen"}
                </button>
                <p className="mt-2 text-center text-xs text-ink/45 dark:text-white/45">
                  Ctrl+Enter buat menjalankan
                  {remaining !== null
                    ? ` · sisa kuota AI hari ini ${remaining}`
                    : ""}
                </p>
              </div>
            </div>
          </div>
        ) : (
          /* ---- Aksi Cepat (mode lama) ---- */
          <div className="mt-4 min-h-0 flex-1 overflow-y-auto pr-1">
            <p className="text-sm text-ink/65 dark:text-white/65">
              Aksi satu hasil: Nara membaca bab aktif &amp;
              sebelumnya, tokoh &amp; istilah, outline/worldbuilding.
              Bab Berikutnya langsung dibuatkan sebagai draf bab baru
              tersimpan; aksi lain hasilnya buat disalin.
              {selectedText.trim() ? " Teks terpilih ikut dikirim." : ""}
            </p>

            <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Aksi AI">
              {STUDIO_AI_ACTIONS.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setQuickAction(a.id)}
                  aria-pressed={quickAction === a.id}
                  className={chipClass(quickAction === a.id)}
                >
                  {a.label}
                </button>
              ))}
            </div>

            {activeQuick?.words && (
              <div className="mt-4">
                <p className="text-sm font-semibold text-ink/80 dark:text-white/80">
                  Jumlah kata
                </p>
                <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Jumlah kata">
                  {STUDIO_AI_WORD_OPTIONS.map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setQuickWords(w)}
                      aria-pressed={quickWords === w}
                      className={chipClass(quickWords === w)}
                    >
                      {w.toLocaleString("id-ID")}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <label className="mt-4 block text-sm font-semibold text-ink/80 dark:text-white/80">
              Arahan tambahan (boleh kosong)
              <textarea
                value={quickInstruction}
                onChange={(e) => setQuickInstruction(e.target.value)}
                rows={2}
                maxLength={1000}
                placeholder="Misal: buat lebih tegang, Hana yang bicara duluan…"
                className="mt-2 w-full rounded-2xl border border-ice-deep/15 bg-white px-3.5 py-3 text-sm font-normal text-ink outline-none focus:border-ice-deep/40 dark:border-white/10 dark:bg-graphite-surface dark:text-white"
              />
            </label>

            <button
              type="button"
              onClick={() => void runQuick()}
              disabled={quickBusy}
              className="mt-4 flex min-h-[52px] w-full items-center justify-center rounded-full bg-ice-deep px-4 text-[15px] font-bold text-white transition hover:bg-ice-calm active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {quickBusy
                ? quickAction === "bab-berikutnya"
                  ? `Nara lagi buatin bab baru… ${formatElapsed(quickElapsed)}`
                  : `Nara lagi nulis… ${formatElapsed(quickElapsed)}`
                : quickAction === "bab-berikutnya"
                  ? "Buatin Bab Baru"
                  : `Buat ${activeQuick?.label ?? ""}`}
            </button>

            {quickBusy && (
              <ol className="mt-4 space-y-2 text-sm" aria-live="polite">
                {[
                  "Membaca konteks karya, tokoh, dan worldbuilding",
                  quickAction === "bab-berikutnya"
                    ? `Menulis bab baru ±${quickWords.toLocaleString("id-ID")} kata`
                    : "Menulis hasil",
                  ...(quickAction === "bab-berikutnya"
                    ? ["Menyimpan sebagai draf bab baru di Studio"]
                    : []),
                ].map((step, i) => {
                  const activeStep = quickElapsed < 3 ? 0 : 1;
                  const done = i < activeStep;
                  const current = i === activeStep;
                  return (
                    <li key={step} className="flex items-center gap-2.5">
                      <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${done ? "bg-ice-deep text-white" : current ? "animate-pulse bg-ice-deep/15 text-ice-deep dark:text-ice-bright" : "bg-ink/[0.06] text-ink/45 dark:bg-white/[0.08] dark:text-white/45"}`}>
                        {done ? "✓" : i + 1}
                      </span>
                      <span className={current ? "font-semibold text-ink dark:text-white" : "text-ink/60 dark:text-white/60"}>
                        {step}{current ? "…" : ""}
                      </span>
                    </li>
                  );
                })}
              </ol>
            )}

            {quickCreated && (
              <div className="mt-4 rounded-2xl border border-ice-deep/20 bg-ice-deep/[0.06] px-4 py-3.5 dark:border-white/10 dark:bg-white/[0.06]">
                <p className="text-sm font-bold text-navy dark:text-white">
                  ✓ Draf Bab {quickCreated.number} tersimpan — {quickCreated.title}
                </p>
                <p className="mt-1 text-sm text-ink/65 dark:text-white/65">
                  {quickCreated.words.toLocaleString("id-ID")} kata, status draf.
                  Buka buat edit, lalu terbitkan dari editor kalau sudah pas.
                </p>
                <button
                  type="button"
                  onClick={() => openChapter(quickCreated.number)}
                  className="mt-3 flex min-h-[48px] w-full items-center justify-center rounded-full bg-ice-deep px-4 text-sm font-bold text-white transition hover:bg-ice-calm active:scale-[0.98]"
                >
                  Buka Bab {quickCreated.number} &amp; Edit
                </button>
              </div>
            )}
            {quickSaveFailed && (
              <p role="alert" className="mt-3 rounded-2xl bg-danger-soft px-3.5 py-3 text-sm font-medium text-danger dark:bg-danger/10">
                Babnya jadi, tapi gagal tersimpan otomatis. Salin hasilnya
                di bawah ke bab baru, ya.
              </p>
            )}

            {quickError && (
              <p role="alert" className="mt-3 rounded-2xl bg-danger-soft px-3.5 py-3 text-sm font-medium text-danger dark:bg-danger/10">
                {quickError}
              </p>
            )}

            {quickResult && (
              <div className="mt-4 pb-2">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="min-w-0 flex-1 text-xs font-medium text-ink/55 dark:text-white/55">
                    {contextLabel}
                    {remaining !== null
                      ? ` · sisa kuota AI hari ini ${remaining}`
                      : ""}
                  </p>
                  <button
                    type="button"
                    onClick={() => void copyQuickResult()}
                    className={chipClass(false)}
                  >
                    {quickCopied ? "Tersalin ✓" : "Salin hasil"}
                  </button>
                </div>
                <div className="mt-2 whitespace-pre-wrap rounded-2xl bg-ink/[0.04] px-4 py-3.5 text-[15px] leading-relaxed text-ink/90 dark:bg-white/[0.06] dark:text-white/90">
                  {quickResult}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </ModalShell>
  );
}
