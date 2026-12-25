"use client";

// Studio dashboard (props-driven, no API calls — parent wires data):
// continue-writing card, today's stats,
// recent documents, and quick actions. Empty state uses the AKSPEN RUSA logo.
// Flat ice blue #38BDF8; white light / graphite dark; Plus Jakarta Sans
// via the existing aks-* classes and font-display.

import { useEffect, useState, type ReactNode } from "react";
import { formatCount, relativeTime, useI18n, wordReadMeta } from "@/lib/i18n";
import { NovelCover } from "./NovelCover";
import { StudioEmptyState, useStudio2Text } from "./StudioEmptyState";

export interface StudioDashboardContinue {
  novelId?: string;
  novelTitle: string;
  /** e.g. "Bab 12" — parent formats label + number. */
  chapterLabel?: string;
  chapterTitle?: string;
  wordCount?: number;
  updatedAt?: string | null;
  coverUrl?: string | null;
  /** 0-100 progress toward this chapter's word target, if any. */
  progressPercent?: number;
}

export interface StudioDashboardStats {
  wordsToday: number;
  streakDays: number;
  totalWords?: number;
  chaptersPublished?: number;
}

export type StudioDashboardDocumentKind =
  | "chapter"
  | "outline"
  | "structure"
  | "notes"
  | "character"
  | "term"
  | (string & {});

export interface StudioDashboardDocument {
  id: string;
  title: string;
  kind?: StudioDashboardDocumentKind;
  novelTitle?: string;
  wordCount?: number;
  updatedAt: string;
  status?: "draft" | "published" | (string & {});
}

export interface StudioDashboardQuickAction {
  id: string;
  label: string;
  hint?: string;
  icon?: ReactNode;
  disabled?: boolean;
}

export interface StudioDashboardProps {
  authorName?: string;
  continueWriting?: StudioDashboardContinue | null;
  stats: StudioDashboardStats;
  recentDocuments: StudioDashboardDocument[];
  /** Explicit actions; when omitted, defaults are built from the
   *  onCreateNovel / onImportManuscript callbacks. */
  quickActions?: StudioDashboardQuickAction[];
  onContinue?: (item: StudioDashboardContinue) => void;
  onOpenDocument?: (doc: StudioDashboardDocument) => void;
  onQuickAction?: (action: StudioDashboardQuickAction) => void;
  onCreateNovel?: () => void;
  onImportManuscript?: () => void;
  /** Inside StudioShell the shell owns the page h1 — hide this
   *  dashboard's own greeting header so titles never stack. */
  embedded?: boolean;
}

const KIND_FALLBACK: Record<string, [string, string]> = {
  chapter: ["Bab", "Chapter"],
  outline: ["Outline", "Outline"],
  structure: ["Struktur Konflik", "Conflict Structure"],
  notes: ["Catatan", "Notes"],
  character: ["Tokoh", "Character"],
  term: ["Kata", "Term"],
};

export function StudioDashboard({
  authorName,
  continueWriting,
  stats,
  recentDocuments,
  quickActions,
  onContinue,
  onOpenDocument,
  onQuickAction,
  onCreateNovel,
  onImportManuscript,
  embedded = false,
}: StudioDashboardProps) {
  const { t, lang } = useI18n();
  const s2 = useStudio2Text();
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  // Pending is only a navigation grace state: if the parent does
  // not navigate away, controls must come back instead of dying.
  useEffect(() => {
    if (!pendingAction) return;
    const timer = window.setTimeout(() => setPendingAction(null), 3000);
    return () => window.clearTimeout(timer);
  }, [pendingAction]);
  // Recent documents fold away on mobile; always open on desktop.
  const [recentOpen, setRecentOpen] = useState(false);
  const isEmpty = !continueWriting && recentDocuments.length === 0;

  const defaultActions: StudioDashboardQuickAction[] = [];
  if (onCreateNovel)
    defaultActions.push({
      id: "new-novel",
      label: s2("quickNewNovel", "Novel Baru", "New Novel"),
      hint: s2(
        "quickNewNovelHint",
        "Mulai cerita baru dari nol",
        "Start a new story from scratch",
      ),
    });
  if (onImportManuscript)
    defaultActions.push({
      id: "import-manuscript",
      label: s2("quickImport", "Impor Naskah", "Import Manuscript"),
      hint: s2(
        "quickImportHint",
        "Dari file .txt atau .md",
        "From a .txt or .md file",
      ),
    });
  const actions = quickActions ?? defaultActions;

  function handleQuickAction(action: StudioDashboardQuickAction) {
    setPendingAction(action.id);
    if (onQuickAction) {
      onQuickAction(action);
      return;
    }
    if (action.id === "new-novel") onCreateNovel?.();
    else if (action.id === "import-manuscript") onImportManuscript?.();
  }

  return (
    <div className="grid gap-5">
      {!embedded && (
      <header>
        <h1 className="aks-page-title">
          {authorName
            ? s2("dashboardGreeting", "Halo, {name}", "Hello, {name}", {
                name: authorName,
              })
            : s2("dashboardTitle", "Dashboard Penulis", "Author Dashboard")}
        </h1>
        <p className="aks-page-sub">
          {s2(
            "dashboardSubtitle",
            "Lanjutkan bab terakhirmu dan lompat ke dokumen terbaru.",
            "Pick up your last chapter and jump to recent documents.",
          )}
        </p>
      </header>
      )}

      {isEmpty ? (
        <StudioEmptyState
          title={s2(
            "dashboardEmptyTitle",
            "Belum ada novel",
            "No novels yet",
          )}
          hint={s2(
            "dashboardEmptyHint",
            "Buat novel pertamamu, atau impor naskah yang sudah kamu tulis.",
            "Create your first novel, or import a manuscript you have already written.",
          )}
          ctaLabel={
            onCreateNovel
              ? s2("dashboardEmptyCta", "Buat Novel Pertama", "Create Your First Novel")
              : undefined
          }
          onCta={onCreateNovel}
          secondaryLabel={
            onImportManuscript
              ? s2("quickImport", "Impor Naskah", "Import Manuscript")
              : undefined
          }
          onSecondary={onImportManuscript}
        />
      ) : (
        continueWriting && (
          <section className="border-y aks-divider py-5" aria-label={s2("continueWriting", "Lanjut Menulis", "Continue Writing")}>
            <div className="flex flex-wrap items-center gap-4">
              <NovelCover
                title={continueWriting.novelTitle}
                author={authorName}
                coverUrl={continueWriting.coverUrl ?? null}
                coverTone=""
                bare
                compact
                alt=""
                className="aspect-[3/4] w-[60px] shrink-0"
              />
              <div className="min-w-0 flex-1">
                <h2 className="aks-h2 break-words">
                  {continueWriting.novelTitle}
                </h2>
                {(continueWriting.chapterLabel || continueWriting.chapterTitle) && (
                  <p className="mt-0.5 break-words text-sm font-semibold leading-snug text-ink/75 dark:text-white/75">
                    {[continueWriting.chapterLabel, continueWriting.chapterTitle]
                      .filter(Boolean)
                      .join(" — ")}
                  </p>
                )}
                <p className="aks-meta mt-1 font-semibold tabular-nums">
                  {[
                    continueWriting.wordCount != null
                      ? wordReadMeta(continueWriting.wordCount, lang)
                      : null,
                    continueWriting.updatedAt
                      ? relativeTime(continueWriting.updatedAt, lang)
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {continueWriting.progressPercent != null && (
                  <div
                    className="mt-3 h-1 w-full max-w-xl overflow-hidden rounded-full bg-ink/10 dark:bg-white/10"
                    role="progressbar"
                    aria-valuenow={Math.round(
                      Math.max(0, Math.min(100, continueWriting.progressPercent)),
                    )}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={s2("chapterProgress", "Progres bab", "Chapter progress")}
                  >
                    <div
                      className="h-full rounded-full bg-ice-calm dark:bg-ice"
                      style={{
                        width: `${Math.max(0, Math.min(100, continueWriting.progressPercent))}%`,
                      }}
                    />
                  </div>
                )}
              </div>
              <button
                type="button"
                disabled={pendingAction !== null}
                aria-busy={pendingAction === "continue"}
                onClick={() => {
                  if (!onContinue) return;
                  setPendingAction("continue");
                  onContinue(continueWriting);
                }}
                className="aks-btn-primary"
              >
                {pendingAction === "continue" && (
                  <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                )}
                {s2("continueWritingCta", "Lanjut Menulis", "Continue Writing")}
              </button>
            </div>
          </section>
        )
      )}

      <div
        className={`grid min-w-0 items-start gap-x-10 gap-y-6 ${
          actions.length > 0 ? "lg:grid-cols-[minmax(0,1fr)_300px]" : ""
        }`}
      >
        <section className="min-w-0">
          <h2 className="aks-h2">
            {s2("statsTitle", "Statistik Hari Ini", "Today's Stats")}
          </h2>
          <div className="mt-4 border-y aks-divider py-4">
            <dl
              className={`grid min-w-0 flex-1 grid-cols-2 gap-x-4 gap-y-4 ${
                stats.totalWords != null && stats.chaptersPublished != null
                  ? "sm:grid-cols-4"
                  : stats.totalWords != null || stats.chaptersPublished != null
                    ? "sm:grid-cols-3"
                    : ""
              }`}
            >
              <div>
                <dt className="aks-stat-label">
                  {s2("wordsToday", "Kata Hari Ini", "Words Today")}
                </dt>
                <dd className="aks-stat-num mt-1">
                  {formatCount(stats.wordsToday, lang)}
                </dd>
              </div>
              <div>
                <dt className="aks-stat-label">
                  {s2("writingStreak", "Menulis Beruntun", "Writing Streak")}
                </dt>
                <dd className="aks-stat-num mt-1">
                  {`${formatCount(stats.streakDays, lang)} `}
                  <span className="aks-meta font-semibold">
                    {s2("streakDaysUnit", "hari", "days")}
                  </span>
                </dd>
              </div>
              {stats.totalWords != null && (
                <div>
                  <dt className="aks-stat-label">
                    {s2("totalWords", "Total Kata", "Total Words")}
                  </dt>
                  <dd className="aks-stat-num mt-1">
                    {formatCount(stats.totalWords, lang)}
                  </dd>
                </div>
              )}
              {stats.chaptersPublished != null && (
                <div>
                  <dt className="aks-stat-label">
                    {s2("chaptersPublished", "Bab Terbit", "Chapters Published")}
                  </dt>
                  <dd className="aks-stat-num mt-1">
                    {formatCount(stats.chaptersPublished, lang)}
                  </dd>
                </div>
              )}
            </dl>
          </div>
        </section>

        {actions.length > 0 && (
          <section className="min-w-0">
            <h2 className="aks-h2">
              {t.studioQuickTitle}
            </h2>
            <div className="mt-2 divide-y divide-ink/10 border-t aks-divider dark:divide-white/[0.07]">
              {actions.map((action) => (
                <button
                  key={action.id}
                  type="button"
                  disabled={action.disabled || pendingAction !== null}
                  aria-busy={pendingAction === action.id}
                  onClick={() => handleQuickAction(action)}
                  className="group flex min-h-[52px] w-full items-center gap-3 py-2.5 text-left transition hover:bg-ink/[0.03] disabled:cursor-not-allowed disabled:text-ink/35 disabled:hover:bg-transparent dark:hover:bg-white/5 dark:disabled:text-white/30 dark:disabled:hover:bg-transparent"
                >
                  {action.icon && (
                    <span aria-hidden="true" className="shrink-0 text-ice-deep dark:text-ice-bright">
                      {action.icon}
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-sm font-semibold leading-snug text-ink dark:text-white">
                      {action.label}
                    </span>
                    {action.hint && (
                      <span className="block break-words aks-meta font-semibold">
                        {action.hint}
                      </span>
                    )}
                  </span>
                  {pendingAction === action.id ? (
                    <span aria-hidden="true" className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-ice-deep border-t-transparent dark:border-ice-bright dark:border-t-transparent" />
                  ) : (
                    <span aria-hidden="true" className="shrink-0 font-semibold text-ice-deep dark:text-ice-bright">{" →"}</span>
                  )}
                </button>
              ))}
            </div>
          </section>
        )}
      </div>

      {!isEmpty && (
        <section>
          <button
            type="button"
            aria-expanded={recentOpen}
            onClick={() => setRecentOpen((v) => !v)}
            className="flex min-h-[48px] w-full items-center justify-between gap-3 text-left xl:hidden"
          >
            <span className="aks-h2">
              {s2("recentDocuments", "Dokumen Terbaru", "Recent Documents")}
            </span>
            <span
              aria-hidden="true"
              className={`shrink-0 text-ice-deep transition-transform dark:text-ice-bright ${recentOpen ? "rotate-180" : ""}`}
            >
              ▾
            </span>
          </button>
          <h2 className="aks-h2 hidden xl:block">
            {s2("recentDocuments", "Dokumen Terbaru", "Recent Documents")}
          </h2>
          <div className={recentOpen ? "block" : "hidden xl:block"}>
          {recentDocuments.length === 0 ? (
            <p className="aks-meta mt-2 border-b aks-divider pb-3 italic">
              {s2(
                "recentDocumentsEmpty",
                "Belum ada dokumen yang baru diubah.",
                "No recently edited documents yet.",
              )}
            </p>
          ) : (
            <ul className="mt-1 divide-y divide-ink/10 border-b aks-divider dark:divide-white/10">
              {recentDocuments.map((doc) => {
                const kindFallback = doc.kind ? KIND_FALLBACK[doc.kind] : undefined;
                return (
                  <li key={doc.id}>
                    <button
                      type="button"
                      disabled={pendingAction !== null}
                      aria-busy={pendingAction === doc.id}
                      onClick={() => {
                        if (!onOpenDocument) return;
                        setPendingAction(doc.id);
                        onOpenDocument(doc);
                      }}
                      className="flex min-h-[44px] w-full items-center gap-3 py-2 text-left transition hover:bg-ink/[0.03] dark:hover:bg-white/5"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block break-words text-sm font-semibold leading-snug text-ink dark:text-white">
                          {`${doc.title || t.wrUntitled} `}
                        </span>
                        <span className="block break-words aks-meta font-semibold">
                          {[
                            kindFallback
                              ? lang === "id"
                                ? kindFallback[0]
                                : kindFallback[1]
                              : null,
                            doc.novelTitle,
                            doc.status
                              ? doc.status === "published"
                                ? t.studioPublished
                                : t.studioDraft
                              : null,
                            doc.wordCount != null
                              ? wordReadMeta(doc.wordCount, lang)
                              : null,
                            relativeTime(doc.updatedAt, lang),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          </div>
        </section>
      )}
    </div>
  );
}
