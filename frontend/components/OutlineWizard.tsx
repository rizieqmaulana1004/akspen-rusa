"use client";

// Guided outline setup (Maulana, 2026-12-13): before making an
// outline, the author fills the needs first — Premis & tema → Tokoh
// utama → Struktur konflik nodes → Akhir cerita — every step
// skippable. On finish the parent auto-fills the outline from these
// answers + novel metadata + Tokoh entries + the conflict graph.
// Direct blank-outline creation stays available in the footer.

import { useEffect, useState } from "react";
import type { Dict } from "@/lib/i18n";
import {
  emptyOutlineCharacter,
  type OutlineCharacter,
} from "@/lib/documentFormats";
import type { GraphNodeType } from "@/lib/conflictGraph";

export interface WizardAnswers {
  logline: string;
  premise: string;
  theme: string;
  genrePromise: string;
  ending: string;
  characters: OutlineCharacter[];
  /** Conflict/clue/revelation node titles for Struktur Konflik. */
  nodes: { type: GraphNodeType; title: string }[];
}

interface Props {
  t: Dict;
  busy: boolean;
  error: string | null;
  initialPremise?: string;
  onFinish: (answers: WizardAnswers) => void;
  onDirect: () => void;
  onCancel: () => void;
}

const fieldClass = "aks-input resize-y leading-6";
const labelClass = "aks-label";
// Button hierarchy from globals: primary 40 / secondary+ghost 38 / sm 34.
const primaryButton = "aks-btn-primary";
const secondaryButton = "aks-btn-secondary";
const ghostButton = "aks-btn-ghost aks-btn-sm";

export function OutlineWizard({
  t,
  busy,
  error,
  initialPremise = "",
  onFinish,
  onDirect,
  onCancel,
}: Props) {
  const [step, setStep] = useState(0);
  const [moreOpen, setMoreOpen] = useState(false);
  const [logline, setLogline] = useState("");
  const [premise, setPremise] = useState(initialPremise);
  const [theme, setTheme] = useState("");
  const [genrePromise, setGenrePromise] = useState("");
  const [ending, setEnding] = useState("");
  const [characters, setCharacters] = useState<OutlineCharacter[]>([
    emptyOutlineCharacter(),
  ]);
  const [nodes, setNodes] = useState<{ type: GraphNodeType; title: string }[]>(
    [
      { type: "conflict", title: "" },
      { type: "clue", title: "" },
      { type: "revelation", title: "" },
    ],
  );

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !busy) {
        e.preventDefault();
        onCancel();
      }
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [busy, onCancel]);

  const steps = [
    t.wrWizardStepPremise,
    t.wrWizardStepCharacters,
    t.wrWizardStepConflicts,
    t.wrWizardStepEnding,
  ];
  const finish = () =>
    onFinish({
      logline,
      premise,
      theme,
      genrePromise,
      ending,
      characters: characters.filter((c) => c.name.trim()),
      nodes: nodes.filter((n) => n.title.trim()),
    });

  const nodeTypeLabel = (type: GraphNodeType) =>
    type === "conflict"
      ? t.wrNodeConflict
      : type === "clue"
        ? t.wrNodeClue
        : t.wrNodeRevelation;

  return (
    <div
      className="aks-modal-backdrop fixed inset-0 z-[70] flex items-center justify-center bg-ink/45 p-3 backdrop-blur-md dark:bg-black/60 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={t.wrWizardTitle}
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        className="aks-modal-panel flex max-h-[calc(100dvh-1rem)] w-full max-w-xl flex-col overflow-hidden rounded-[24px] border border-ink/10 bg-white/70 shadow-[0_12px_32px_-16px_rgba(16,24,40,0.30)] dark:border-white/10 dark:bg-graphite-surface sm:max-h-[92dvh] [@media(max-height:600px)]:max-h-[calc(100dvh-1rem)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky header: title + steps never scroll away. */}
        <div className="shrink-0 border-b border-ink/[0.08] px-5 pb-4 pt-5 dark:border-white/10 [@media(max-height:600px)]:px-4 [@media(max-height:600px)]:pb-2 [@media(max-height:600px)]:pt-3">
        <h2 className="font-reader text-[22px] font-bold leading-tight text-ink dark:text-white">
          {t.wrWizardTitle}
        </h2>
        <p className="aks-meta mt-1.5 [@media(max-height:600px)]:hidden">
          {t.wrWizardHint}
        </p>
        <ol className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 [@media(max-height:600px)]:mt-2" aria-label={t.wrWizardTitle}>
          {steps.map((label, i) => (
            <li
              key={label}
              aria-current={i === step ? "step" : undefined}
              className={`flex items-center gap-1.5 text-xs ${
                i === step
                  ? "font-semibold text-ink dark:text-white"
                  : i < step
                    ? "font-medium text-ice-deep dark:text-ice-bright"
                    : "font-medium text-ink/45 dark:text-white/45"
              }`}
            >
              <span
                aria-hidden="true"
                className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border text-[11px] font-semibold tabular-nums ${
                  i === step
                    ? "border-ice-calm bg-ice-calm text-white"
                    : i < step
                      ? "border-ice-deep/30 bg-ice-soft text-ice-deep dark:border-ice/30 dark:bg-ice/15 dark:text-ice-bright"
                      : "border-ink/15 text-ink/45 dark:border-white/20 dark:text-white/45"
                }`}
              >
                {`${i + 1} `}
              </span>
              {label}
            </li>
          ))}
        </ol>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 [@media(max-height:600px)]:px-4 [@media(max-height:600px)]:py-2">
        {error && (
          <p role="alert" className="mt-1 rounded-[24px] border border-danger/25 bg-danger-soft px-3.5 py-2.5 text-sm font-medium leading-6 text-danger dark:border-danger-bright/30 dark:bg-danger/10 dark:text-danger-bright">
            {error}
          </p>
        )}

        <div className="mt-4 space-y-4 [@media(max-height:600px)]:mt-2 [@media(max-height:600px)]:space-y-3">
          {step === 0 && (
            <>
              <label className={labelClass}>
                {t.wrOutlineLogline}
                <textarea value={logline} rows={2} onChange={(e) => setLogline(e.target.value)} className={`${fieldClass}`} />
              </label>
              <label className={labelClass}>
                {t.wrOutlinePremise}
                <textarea value={premise} rows={4} onChange={(e) => setPremise(e.target.value)} className={`${fieldClass}`} />
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className={labelClass}>
                  {t.wrOutlineTheme}
                  <textarea value={theme} rows={2} onChange={(e) => setTheme(e.target.value)} className={`${fieldClass}`} />
                </label>
                <label className={labelClass}>
                  {t.wrOutlineGenrePromise}
                  <textarea value={genrePromise} rows={2} onChange={(e) => setGenrePromise(e.target.value)} className={`${fieldClass}`} />
                </label>
              </div>
            </>
          )}

          {step === 1 && (
            <>
              {characters.map((character, i) => {
                const update = (patch: Partial<OutlineCharacter>) =>
                  setCharacters((prev) =>
                    prev.map((c, j) => (j === i ? { ...c, ...patch } : c)),
                  );
                return (
                  <div key={i} className="space-y-3 rounded-[24px] border border-ink/10 p-4 dark:border-white/10">
                    <input
                      aria-label={t.wrOutlineCharName}
                      placeholder={t.wrOutlineCharName}
                      value={character.name}
                      onChange={(e) => update({ name: e.target.value })}
                      className="aks-input !mt-0 font-reader text-[17px] font-semibold"
                    />
                    <div className="grid gap-3 sm:grid-cols-2">
                      {(
                        [
                          ["want", t.wrOutlineWant],
                          ["need", t.wrOutlineNeed],
                          ["wound", t.wrOutlineWound],
                          ["arc", t.wrOutlineArc],
                        ] as const
                      ).map(([key, label]) => (
                        <label key={key} className={labelClass}>
                          {label}
                          <textarea
                            value={character[key]}
                            rows={2}
                            onChange={(e) => update({ [key]: e.target.value })}
                            className={`${fieldClass}`}
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                );
              })}
              <button
                type="button"
                onClick={() =>
                  setCharacters((prev) => [...prev, emptyOutlineCharacter()])
                }
                className={ghostButton}
              >
                {t.wrOutlineAddCharacter}
              </button>
            </>
          )}

          {step === 2 && (
            <>
              <p className="aks-meta">
                {t.wrWizardConflictsHint}
              </p>
              {nodes.map((node, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="aks-badge w-28 shrink-0 justify-center bg-ink/[0.05] px-2 py-1.5 text-ink/65 dark:bg-white/[0.07] dark:text-white/70">
                    {nodeTypeLabel(node.type)}
                  </span>
                  <input
                    aria-label={`${nodeTypeLabel(node.type)} — ${t.wrWizardNodeTitle}`}
                    placeholder={t.wrWizardNodeTitle}
                    value={node.title}
                    onChange={(e) =>
                      setNodes((prev) =>
                        prev.map((n, j) =>
                          j === i ? { ...n, title: e.target.value } : n,
                        ),
                      )
                    }
                    className="aks-input !mt-0 min-w-0 flex-1"
                  />
                  {nodes.length > 1 && (
                    <button
                      type="button"
                      aria-label={t.wrRemoveBlock}
                      onClick={() =>
                        setNodes((prev) => prev.filter((_, j) => j !== i))
                      }
                      className="aks-icon-btn shrink-0 text-danger hover:bg-danger-soft hover:text-danger dark:text-danger-bright dark:hover:bg-danger/10 dark:hover:text-danger-bright"
                    >
                      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" className="h-[18px] w-[18px]"><path d="M6 6l12 12M18 6L6 18" /></svg>
                    </button>
                  )}
                </div>
              ))}
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ["conflict", t.wrWizardAddConflict],
                    ["clue", t.wrWizardAddClue],
                    ["revelation", t.wrWizardAddRevelation],
                  ] as const
                ).map(([type, label]) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() =>
                      setNodes((prev) => [...prev, { type, title: "" }])
                    }
                    className={ghostButton}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </>
          )}

          {step === 3 && (
            <label className={labelClass}>
              {t.wrOutlineEnding}
              <textarea
                value={ending}
                rows={5}
                onChange={(e) => setEnding(e.target.value)}
                className={`${fieldClass}`}
              />
              <span className="aks-meta mt-1.5 block">
                {t.wrOutlineEndingHint}
              </span>
            </label>
          )}
        </div>

        </div>
        {/* Sticky footer exits, one hierarchy: Lanjut primary,
            Lewati secondary, Batal ghost. Skip-all / blank outline
            used to be a second full row of exits competing with
            these; they now live behind one small "Cara lain" link. */}
        <div className="shrink-0 border-t border-ink/[0.08] bg-white px-5 py-3 [padding-bottom:calc(0.75rem+env(safe-area-inset-bottom))] dark:border-white/10 dark:bg-graphite-surface [@media(max-height:600px)]:px-4 [@media(max-height:600px)]:py-2">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={busy} onClick={onCancel} className={ghostButton}>
            {t.wrNewPageCancel}
          </button>
          {step > 0 && (
            <button type="button" disabled={busy} onClick={() => setStep(step - 1)} className={ghostButton}>
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]"><path d="M19 12H5M11 6l-6 6 6 6" /></svg>
              {t.wrWizardBack}
            </button>
          )}
          <span className="flex-1" />
          {step < steps.length - 1 ? (
            <>
              <button type="button" disabled={busy} onClick={() => setStep(step + 1)} className={secondaryButton}>
                {t.wrWizardSkip}
              </button>
              <button type="button" disabled={busy} onClick={() => setStep(step + 1)} className={primaryButton}>
                {t.wrWizardNext}
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
              </button>
            </>
          ) : (
            <button type="button" disabled={busy} onClick={finish} className={primaryButton}>
              {t.wrWizardFinish}
            </button>
          )}
        </div>
        <div className="mt-1 flex flex-wrap items-center justify-end gap-x-4 gap-y-1">
          {moreOpen && (
            <>
              <button type="button" disabled={busy} onClick={finish} className="inline-flex min-h-[44px] items-center text-[13px] font-medium text-ink/60 underline decoration-ink/25 underline-offset-4 transition-colors hover:text-ice-deep disabled:opacity-60 dark:text-white/60 dark:decoration-white/30 dark:hover:text-ice-bright">
                {t.wrWizardSkipAll}
              </button>
              <button type="button" disabled={busy} onClick={onDirect} className="inline-flex min-h-[44px] items-center text-[13px] font-medium text-ink/60 underline decoration-ink/25 underline-offset-4 transition-colors hover:text-ice-deep disabled:opacity-60 dark:text-white/60 dark:decoration-white/30 dark:hover:text-ice-bright">
                {t.wrWizardDirect}
              </button>
            </>
          )}
          <button
            type="button"
            disabled={busy}
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen((open) => !open)}
            className="inline-flex min-h-[44px] items-center gap-1 text-[13px] font-medium text-ink/55 transition-colors hover:text-ice-deep disabled:opacity-60 dark:text-white/55 dark:hover:text-ice-bright"
          >
            {/* No i18n key for this yet; infer from the Next label. */}
            {t.wrWizardNext === "Lanjut" ? "Cara lain" : "Other ways"}
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={`h-4 w-4 transition-transform duration-200 ${moreOpen ? "rotate-180" : ""}`}><path d="m6 9 6 6 6-6" /></svg>
          </button>
        </div>
        </div>
      </div>
    </div>
  );
}
