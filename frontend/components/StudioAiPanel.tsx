"use client";

// Panel AI Studio Sastra (agen nulis): AI membaca konteks
// karya dari server. Aksi Bab Berikutnya langsung disimpan
// server sebagai draf bab baru; penulis buka/edit/terbitkan
// dari editor. Aksi lain hasilnya ditampilkan buat disalin.

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ModalShell } from "@/components/ModalShell";
import {
  STUDIO_AI_ACTIONS,
  STUDIO_AI_WORD_OPTIONS,
  requestStudioAi,
  studioAiErrorMessage,
  type StudioAiAction,
} from "@/lib/akspenStudioAi";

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
  const [action, setAction] = useState<StudioAiAction>(
    selectedText.trim() ? "revisi" : "bab-berikutnya",
  );
  const [words, setWords] = useState<number>(1000);
  const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const [contextLabel, setContextLabel] = useState("");
  const [remaining, setRemaining] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [created, setCreated] = useState<{
    number: number; title: string; words: number;
  } | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearInterval(timer.current);
    },
    [],
  );

  const active = STUDIO_AI_ACTIONS.find((a) => a.id === action);

  async function run() {
    setBusy(true);
    setError("");
    setResult("");
    setCopied(false);
    setCreated(null);
    setSaveFailed(false);
    setElapsed(0);
    const started = Date.now();
    timer.current = setInterval(
      () => setElapsed(Math.floor((Date.now() - started) / 1000)),
      1000,
    );
    try {
      const res = await requestStudioAi(slug, {
        action,
        chapterNumber,
        selection: selectedText,
        draftExcerpt: wholeText,
        instruction,
        words,
      });
      setResult(res.text);
      setCreated(res.createdChapter);
      setSaveFailed(res.saveFailed);
      setContextLabel(res.contextLabel);
      setRemaining(res.remaining);
    } catch (err) {
      setError(studioAiErrorMessage(err));
    } finally {
      if (timer.current) clearInterval(timer.current);
      setBusy(false);
    }
  }

  async function copyResult() {
    try {
      await navigator.clipboard.writeText(result);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const chip = (selected: boolean) =>
    `min-h-[40px] rounded-full px-3.5 text-sm font-semibold transition active:scale-[0.98] ${
      selected
        ? "bg-ice-deep text-white"
        : "bg-ink/[0.05] text-ink/80 hover:bg-ink/[0.08] dark:bg-white/[0.07] dark:text-white/85 dark:hover:bg-white/10"
    }`;

  return (
    <ModalShell label="AI Studio" onClose={onClose} panelClassName="max-w-2xl">
      <div className="max-h-[calc(100dvh-6rem)] overflow-y-auto p-5 sm:p-6">
        <h2 className="text-lg font-bold text-navy dark:text-white">
          AI Studio
        </h2>
        <p className="mt-1 text-sm text-ink/65 dark:text-white/65">
          Nara membaca karya ini: bab aktif &amp; sebelumnya, tokoh
          &amp; istilah, outline/worldbuilding. Bab Berikutnya
          langsung dibuatkan sebagai draf bab baru tersimpan.
          {selectedText.trim()
            ? " Teks terpilih ikut dikirim."
            : ""}
        </p>

        <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Aksi AI">
          {STUDIO_AI_ACTIONS.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => setAction(a.id)}
              aria-pressed={action === a.id}
              className={chip(action === a.id)}
            >
              {a.label}
            </button>
          ))}
        </div>

        {active?.words && (
          <div className="mt-4">
            <p className="text-sm font-semibold text-ink/80 dark:text-white/80">
              Jumlah kata
            </p>
            <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Jumlah kata">
              {STUDIO_AI_WORD_OPTIONS.map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setWords(w)}
                  aria-pressed={words === w}
                  className={chip(words === w)}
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
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            rows={2}
            maxLength={1000}
            placeholder="Misal: buat lebih tegang, Hana yang bicara duluan…"
            className="mt-2 w-full rounded-2xl border border-ice-deep/15 bg-white px-3.5 py-3 text-sm font-normal text-ink outline-none focus:border-ice-deep/40 dark:border-white/10 dark:bg-graphite-surface dark:text-white"
          />
        </label>

        <button
          type="button"
          onClick={() => void run()}
          disabled={busy}
          className="mt-4 flex min-h-[48px] w-full items-center justify-center rounded-full bg-ice-deep px-4 text-sm font-bold text-white transition hover:bg-ice-calm active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy
            ? action === "bab-berikutnya"
              ? `Nara lagi buatin bab baru… ${elapsed} detik`
              : `Nara lagi nulis… ${elapsed} detik`
            : action === "bab-berikutnya"
              ? "Buatin Bab Baru"
              : `Buat ${active?.label ?? ""}`}
        </button>

        {busy && (
          <ol className="mt-4 space-y-2 text-sm" aria-live="polite">
            {[
              "Membaca konteks karya, tokoh, dan worldbuilding",
              action === "bab-berikutnya"
                ? `Menulis bab baru ±${words.toLocaleString("id-ID")} kata`
                : "Menulis hasil",
              ...(action === "bab-berikutnya"
                ? ["Menyimpan sebagai draf bab baru di Studio"]
                : []),
            ].map((step, i) => {
              const activeStep = elapsed < 3 ? 0 : 1;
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

        {created && (
          <div className="mt-4 rounded-2xl border border-ice-deep/20 bg-ice-deep/[0.06] px-4 py-3.5 dark:border-white/10 dark:bg-white/[0.06]">
            <p className="text-sm font-bold text-navy dark:text-white">
              ✓ Draf Bab {created.number} tersimpan — {created.title}
            </p>
            <p className="mt-1 text-sm text-ink/65 dark:text-white/65">
              {created.words.toLocaleString("id-ID")} kata, status draf.
              Buka buat edit, lalu terbitkan dari editor kalau sudah pas.
            </p>
            <button
              type="button"
              onClick={() => {
                onClose();
                router.push(`/studio/write/${encodeURIComponent(slug)}/${created.number}`);
              }}
              className="mt-3 flex min-h-[48px] w-full items-center justify-center rounded-full bg-ice-deep px-4 text-sm font-bold text-white transition hover:bg-ice-calm active:scale-[0.98]"
            >
              Buka Bab {created.number} &amp; Edit
            </button>
          </div>
        )}
        {saveFailed && (
          <p role="alert" className="mt-3 rounded-2xl bg-danger-soft px-3.5 py-3 text-sm font-medium text-danger dark:bg-danger/10">
            Babnya jadi, tapi gagal tersimpan otomatis. Salin hasilnya
            di bawah ke bab baru, ya.
          </p>
        )}

        {error && (
          <p role="alert" className="mt-3 rounded-2xl bg-danger-soft px-3.5 py-3 text-sm font-medium text-danger dark:bg-danger/10">
            {error}
          </p>
        )}

        {result && (
          <div className="mt-4">
            <div className="flex flex-wrap items-center gap-2">
              <p className="min-w-0 flex-1 text-xs font-medium text-ink/55 dark:text-white/55">
                {contextLabel}
                {remaining !== null
                  ? ` · sisa kuota AI hari ini ${remaining}`
                  : ""}
              </p>
              <button
                type="button"
                onClick={() => void copyResult()}
                className={chip(false)}
              >
                {copied ? "Tersalin ✓" : "Salin hasil"}
              </button>
            </div>
            <div className="mt-2 whitespace-pre-wrap rounded-2xl bg-ink/[0.04] px-4 py-3.5 text-[15px] leading-relaxed text-ink/90 dark:bg-white/[0.06] dark:text-white/90">
              {result}
            </div>
          </div>
        )}
      </div>
    </ModalShell>
  );
}
