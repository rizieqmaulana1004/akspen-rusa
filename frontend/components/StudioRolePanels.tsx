"use client";

// Role-studio extra panels, added as sections to the existing studio
// pages: editor queue + notes + stats, translator glossary + stats,
// illustrator portfolio + stats, voice session log + pronunciation
// guide + stats. Audit #7: each panel's sub-sections sit behind tabs
// so only one shows at a time (the page no longer stacks everything),
// which also leaves one primary action per visible panel (audit #6).
// Each panel loads independently and shows honest loading / empty /
// error states.

import { useConfirm } from "@/components/ConfirmDialog";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { formatCount, useI18n, type Dict, type UiLanguage } from "@/lib/i18n";
import { humanizeKey } from "@/lib/apiShape";
import {
  ErrorBox,
  StatusBadge,
  SuccessBox,
  ghostButtonClass,
  secondaryButtonClass,
  inputClass,
  labelClass,
  primaryButtonClass,
} from "@/components/MarketplaceUi";
import { StudioSection, formatDate } from "@/components/StudioUi";
import {
  createEditorNote,
  createGlossaryEntry,
  createPortfolioItem,
  createPronunciationEntry,
  createVoiceSession,
  deleteGlossaryEntry,
  deletePortfolioItem,
  deletePronunciationEntry,
  fetchEditorNotes,
  fetchEditorQueue,
  fetchEditorStats,
  fetchIllustratorPortfolio,
  fetchIllustratorStats,
  fetchPronunciation,
  fetchTranslatorGlossary,
  fetchTranslatorStats,
  fetchVoiceSessions,
  fetchVoiceStats,
  updatePortfolioVisibility,
  uploadPortfolioImage,
  type EditorNote,
  type EditorQueueItem,
  type GlossaryEntry,
  type PortfolioItem,
  type PortfolioVisibility,
  type PronunciationEntry,
  type StatPairs,
  type VoiceSession,
  type VoiceWarmup,
} from "@/lib/studioRoleApi";
import { resolveCoverUrl } from "@/lib/api";

const STAT_LABEL_KEYS: Record<string, keyof Dict> = {
  coins_earned: "srole.statCoinsEarned",
  total_earned: "srole.statCoinsEarned",
  earnings_coins: "srole.statCoinsEarned",
  contracts: "srole.statContracts",
  total_contracts: "srole.statContracts",
  active_contracts: "srole.statActive",
  active: "srole.statActive",
  completed: "srole.statCompleted",
  completed_contracts: "srole.statCompleted",
  chapters: "srole.statChapters",
  chapters_done: "srole.statChapters",
  words: "srole.statWords",
  words_translated: "srole.statWords",
  sessions: "srole.statSessions",
  total_sessions: "srole.statSessions",
  minutes: "srole.statMinutes",
  total_minutes: "srole.statMinutes",
  items: "srole.statItems",
  portfolio_items: "srole.statItems",
  rating: "srole.statRating",
  average_rating: "srole.statRating",
  pending: "srole.statPending",
  notes: "srole.statNotes",
  total_notes: "srole.statNotes",
  warmup_minutes: "srole.statWarmupMinutes",
  recorded_minutes: "srole.statRecordedMinutes",
  total_recorded_minutes: "srole.statRecordedMinutes",
  projects: "srole.statProjects",
  total_projects: "srole.statProjects",
  jobs: "srole.statJobs",
  bids: "srole.statBids",
  reviews: "srole.statReviews",
  suggestions: "srole.statSuggestions",
  glossary_terms: "srole.statGlossary",
  portfolio_pieces: "srole.statPortfolio",
  coins_held: "srole.statHeld",
  held_coins: "srole.statHeld",
  coins_released: "srole.statReleased",
  released_coins: "srole.statReleased",
  followers: "srole.statFollowers",
  hours: "srole.statHours",
  total_hours: "srole.statHours",
  days: "srole.statDays",
  recording_minutes: "srole.statRecordedMinutes",
  projects_active: "srole.statProjectsActive",
  projects_completed: "srole.statProjectsCompleted",
  deliveries_accepted: "srole.statDeliveriesAccepted",
  deliveries_pending: "srole.statDeliveriesPending",
  deliveries_revision: "srole.statDeliveriesRevision",
  pronunciation_count: "srole.statPronunciation",
  // Editor stats (backend editorStats) — without these the raw keys
  // humanized to "Saran created / orphaned / acceptance rate percent".
  suggestions_created: "srole.statSuggestionsCreated",
  suggestions_accepted: "srole.statSuggestionsAccepted",
  suggestions_rejected: "srole.statSuggestionsRejected",
  suggestions_pending: "srole.statSuggestionsPending",
  suggestions_orphaned: "srole.statSuggestionsOrphaned",
  comments_created: "srole.statCommentsCreated",
  acceptance_rate_percent: "srole.statAcceptanceRate",
  contracts_active: "srole.statActive",
  // Translator stats (backend translatorStats).
  words_accepted: "srole.statWordsAccepted",
  words_delivered: "srole.statWordsDelivered",
  draft_words: "srole.statDraftWords",
  drafts: "srole.statDrafts",
  milestones_accepted: "srole.statMilestonesAccepted",
  milestones_delivered: "srole.statMilestonesDelivered",
  milestones_rejected: "srole.statMilestonesRejected",
  glossary_entries: "srole.statGlossaryEntries",
  termbase_entries: "srole.statTermbaseEntries",
  termbase_terms_used: "srole.statTermbaseTermsUsed",
  termbase_consistency_percent: "srole.statTermbaseConsistency",
  // Illustrator stats (backend illustratorStats).
  jobs_accepted: "srole.statJobsAccepted",
  jobs_active: "srole.statJobsActive",
  jobs_completed: "srole.statJobsCompleted",
  jobs_cancelled: "srole.statJobsCancelled",
  jobs_disputed: "srole.statJobsDisputed",
  bids_pending: "srole.statBidsPending",
  portfolio_count: "srole.statPortfolioCount",
};

/** Raw queue status -> localized label (never leak "in_review"). */
function queueStatusLabel(t: Dict, lang: UiLanguage, status: string): string {
  const keys: Record<string, keyof Dict> = {
    open: "admx.queueStatusOpen",
    pending: "admx.queueStatusPending",
    in_review: "admx.queueStatusInReview",
    reviewing: "admx.queueStatusInReview",
    resolved: "admx.queueStatusResolved",
    completed: "admx.queueStatusResolved",
    rejected: "admx.queueStatusRejected",
    escalated: "admx.queueStatusEscalated",
    closed: "admx.queueStatusClosed",
  };
  const key = keys[status.toLowerCase()];
  return key ? t[key] : humanizeKey(status, lang);
}

function StatsGrid({ stats }: { stats: StatPairs | null }) {
  const { t, lang } = useI18n();
  if (stats === null) {
    return (
      <div aria-busy="true" className="grid gap-3 sm:grid-cols-3">
        <div className="aks-skeleton h-20" />
        <div className="aks-skeleton h-20" />
        <div className="aks-skeleton h-20" />
      </div>
    );
  }
  if (stats.length === 0) return <EmptyNote text={t["srole.statsEmpty"]} />;
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-y aks-divider py-4 sm:grid-cols-3">
      {stats.map(([key, value]) => {
        const labelKey = STAT_LABEL_KEYS[key];
        return (
          <div key={key}>
            <dt className="aks-stat-label">
              {labelKey ? t[labelKey] : humanizeKey(key, lang)}
            </dt>
            <dd className="aks-stat-num mt-1">
              {formatCount(value, lang)}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function EmptyNote({ text }: { text: string }) {
  return (
    <div className="aks-empty !py-5">
      <p className="aks-empty-sub !mt-0 italic">{text}</p>
    </div>
  );
}

/** Judul section bertumpuk (sub-tab dibuang 2026-12-24). */
function SubHeading({ children }: { children: ReactNode }) {
  return <h3 className="aks-h3">{children}</h3>;
}

function PanelNotices({
  error,
  notice,
  onRetry,
}: {
  error: boolean;
  notice: string | null;
  onRetry: () => void;
}) {
  const { t } = useI18n();
  return (
    <>
      {notice && <SuccessBox message={notice} />}
      {error && <ErrorBox message={t["srole.loadError"]} onRetry={onRetry} />}
    </>
  );
}

function dateLabel(iso: string, lang: UiLanguage): string {
  return iso ? formatDate(iso, lang) : "";
}

// ---------------------------------------------------------------------------
// Editor: queue + notes + stats
// ---------------------------------------------------------------------------

export function EditorRolePanel({ className }: { className?: string } = {}) {
  const { t, lang } = useI18n();
  const [queue, setQueue] = useState<EditorQueueItem[] | null>(null);
  const [notes, setNotes] = useState<EditorNote[] | null>(null);
  const [stats, setStats] = useState<StatPairs | null>(null);
  const [error, setError] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [noteTitle, setNoteTitle] = useState("");
  const [noteBody, setNoteBody] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const [queueResult, notesResult, statsResult] = await Promise.allSettled([
      fetchEditorQueue(),
      fetchEditorNotes(),
      fetchEditorStats(),
    ]);
    let failed = false;
    if (queueResult.status === "fulfilled") setQueue(queueResult.value);
    else failed = true;
    if (notesResult.status === "fulfilled") setNotes(notesResult.value);
    else failed = true;
    if (statsResult.status === "fulfilled") setStats(statsResult.value);
    else failed = true;
    setError(failed);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function onAddNote(e: FormEvent) {
    e.preventDefault();
    if (!noteBody.trim()) return;
    setSaving(true);
    setNotice(null);
    try {
      await createEditorNote({ title: noteTitle.trim(), body: noteBody.trim() });
      setNoteTitle("");
      setNoteBody("");
      setNotice(t["srole.saved"]);
      await load();
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <StudioSection
      title={t["srole.editorTitle"]}
      subtitle={t["srole.editorSubtitle"]}
    className={className}>
      <PanelNotices error={error} notice={notice} onRetry={() => void load()} />

      <div className="mt-6 border-t aks-divider pt-5 first:mt-0 first:border-t-0 first:pt-0">
      <SubHeading>{t["srole.queue"]}</SubHeading>
      {queue === null ? (
        <div aria-busy="true" className="aks-skeleton mt-3 h-20" />
      ) : queue.length === 0 ? (
        <EmptyNote text={t["srole.queueEmpty"]} />
      ) : (
        // Same concise table as the main Editor queue (Rizieq,
        // 2026-12-22: table ringkas, baris jangan kepanjangan) —
        // this panel queue must not stay a stacked list.
        <div className="mt-2 max-h-[26rem] overflow-y-auto overscroll-contain rounded-2xl border aks-divider bg-white/60 backdrop-blur dark:bg-white/[0.03] sm:max-h-[30rem]">
          <table className="w-full table-fixed border-collapse text-left [&_td:last-child]:pr-5 [&_th:last-child]:pr-5">
            <thead>
              <tr className="text-[10px] font-bold uppercase tracking-wide text-ink/50 dark:text-white/50 [&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:border-b [&>th]:border-ink/10 dark:[&>th]:border-white/10 [&>th]:bg-white dark:[&>th]:bg-graphite-surface">
                <th scope="col" className="w-[58%] px-3 py-2 sm:px-4">
                  {lang === "id" ? "Pekerjaan" : "Work"}
                </th>
                <th scope="col" className="w-[24%] px-1.5 py-2">
                  {lang === "id" ? "Status" : "Status"}
                </th>
                <th scope="col" className="w-[18%] px-1.5 py-2">
                  {lang === "id" ? "Tenggat" : "Due"}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
              {queue.map((item) => {
                const due = item.dueAt ? new Date(item.dueAt) : null;
                const dueLabel =
                  due && !Number.isNaN(due.getTime())
                    ? new Intl.DateTimeFormat(lang === "id" ? "id-ID" : "en-US", {
                        day: "numeric",
                        month: "short",
                      }).format(due)
                    : "—";
                return (
                  <tr key={item.id || item.title}>
                    <td className="px-3 py-2 sm:px-4">
                      <span
                        className="block truncate text-[13px] font-semibold text-ink dark:text-white"
                        title={item.detail ? `${item.title} · ${item.detail}` : item.title}
                      >
                        {item.title}
                        {item.detail && (
                          <span className="font-medium text-ink/55 dark:text-white/55">
                            {` · ${item.detail}`}
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="px-1.5 py-2">
                      {item.status ? (
                        <StatusBadge
                          label={queueStatusLabel(t, lang, item.status)}
                          tone="ice"
                        />
                      ) : (
                        <span className="text-[13px] text-ink/50 dark:text-white/50">—</span>
                      )}
                    </td>
                    <td
                      className="truncate px-1.5 py-2 text-[13px] font-medium text-ink/70 dark:text-white/70"
                      title={item.dueAt ? dateLabel(item.dueAt, lang) : undefined}
                    >
                      {dueLabel}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      </div>

      <div className="mt-6 border-t aks-divider pt-5 first:mt-0 first:border-t-0 first:pt-0">
      <SubHeading>{t["srole.notes"]}</SubHeading>
      {notes === null ? (
        <div aria-busy="true" className="aks-skeleton mt-3 h-20" />
      ) : notes.length === 0 ? (
        <EmptyNote text={t["srole.notesEmpty"]} />
      ) : (
        <ul className="mt-2 divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
          {notes.map((note) => (
            <li key={note.id || `${note.title}-${note.createdAt}`} className="py-3">
              {note.title && (
                <p className="font-reader text-[16px] font-semibold text-ink dark:text-white">{note.title}</p>
              )}
              <p className="whitespace-pre-wrap font-reader text-[16px] leading-relaxed text-ink/85 dark:text-white/85">
                {note.body}
              </p>
              {note.createdAt && (
                <p className="mt-0.5 aks-meta">
                  {dateLabel(note.createdAt, lang)}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={onAddNote} className="mt-4 grid gap-3">
        <div>
          <label className={labelClass} htmlFor="editor-note-title">
            {t["srole.noteTitle"]}
          </label>
          <input
            id="editor-note-title"
            className={inputClass}
            value={noteTitle}
            onChange={(e) => setNoteTitle(e.target.value)}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="editor-note-body">
            {t["srole.noteBody"]}
          </label>
          <textarea
            id="editor-note-body"
            required
            className={`${inputClass} min-h-[80px] resize-y`}
            value={noteBody}
            onChange={(e) => setNoteBody(e.target.value)}
          />
        </div>
        <div>
          <button type="submit" disabled={saving} className={primaryButtonClass}>
            {saving ? t.submitting : t["srole.noteAdd"]}
          </button>
        </div>
      </form>
      </div>

      <div className="mt-6 border-t aks-divider pt-5 first:mt-0 first:border-t-0 first:pt-0">
        <SubHeading>{t["srole.stats"]}</SubHeading>
        <StatsGrid stats={stats} />
      </div>
    </StudioSection>
  );
}

// ---------------------------------------------------------------------------
// Translator: glossary + stats
// ---------------------------------------------------------------------------

export function TranslatorRolePanel({ className }: { className?: string } = {}) {
  const { t } = useI18n();
  const [stats, setStats] = useState<StatPairs | null>(null);
  const [entries, setEntries] = useState<GlossaryEntry[] | null>(null);
  const [error, setError] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [sourceTerm, setSourceTerm] = useState("");
  const [targetTerm, setTargetTerm] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [statsResult, glossaryResult] = await Promise.allSettled([
      fetchTranslatorStats(),
      fetchTranslatorGlossary(),
    ]);
    let failed = false;
    if (statsResult.status === "fulfilled") setStats(statsResult.value);
    else failed = true;
    if (glossaryResult.status === "fulfilled") setEntries(glossaryResult.value);
    else failed = true;
    setError(failed);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function onAdd(e: FormEvent) {
    e.preventDefault();
    if (!sourceTerm.trim() || !targetTerm.trim()) return;
    setSaving(true);
    setNotice(null);
    try {
      await createGlossaryEntry({
        sourceTerm: sourceTerm.trim(),
        targetTerm: targetTerm.trim(),
        note: note.trim(),
      });
      setSourceTerm("");
      setTargetTerm("");
      setNote("");
      setNotice(t["srole.saved"]);
      await load();
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  async function onDelete(entry: GlossaryEntry) {
    setBusyId(entry.id);
    setNotice(null);
    try {
      await deleteGlossaryEntry(entry.id);
      setEntries((prev) => (prev ?? []).filter((row) => row.id !== entry.id));
      setNotice(t["srole.deleted"]);
    } catch {
      setError(true);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <StudioSection
      title={t["srole.translatorTitle"]}
      subtitle={t["srole.translatorSubtitle"]}
    className={className}>
      <PanelNotices error={error} notice={notice} onRetry={() => void load()} />

      <div className="mt-6 border-t aks-divider pt-5 first:mt-0 first:border-t-0 first:pt-0">
      <SubHeading>{t["srole.glossary"]}</SubHeading>
      {entries === null ? (
        <div aria-busy="true" className="aks-skeleton mt-3 h-20" />
      ) : entries.length === 0 ? (
        <EmptyNote text={t["srole.glossaryEmpty"]} />
      ) : (
        <ul className="mt-2 divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
          {entries.map((entry) => (
            <li
              key={entry.id || `${entry.sourceTerm}-${entry.targetTerm}`}
              className="flex flex-wrap items-center justify-between gap-3 py-3"
            >
              <span className="min-w-0">
                <span className="font-reader text-[16px] font-semibold text-ink dark:text-white">
                  {`${entry.sourceTerm} → ${entry.targetTerm}`}
                </span>
                {entry.note && (
                  <span className="block aks-meta">
                    {entry.note}
                  </span>
                )}
              </span>
              {entry.id && (
                <button
                  type="button"
                  disabled={busyId === entry.id}
                  onClick={() => void onDelete(entry)}
                  className={`${ghostButtonClass} aks-btn-sm`}
                >
                  {busyId === entry.id ? t.submitting : t["srole.delete"]}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={onAdd} className="mt-4 grid gap-3 sm:grid-cols-3">
        <div>
          <label className={labelClass} htmlFor="glossary-source">
            {t["srole.sourceTerm"]}
          </label>
          <input
            id="glossary-source"
            required
            className={inputClass}
            value={sourceTerm}
            onChange={(e) => setSourceTerm(e.target.value)}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="glossary-target">
            {t["srole.targetTerm"]}
          </label>
          <input
            id="glossary-target"
            required
            className={inputClass}
            value={targetTerm}
            onChange={(e) => setTargetTerm(e.target.value)}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="glossary-note">
            {t["srole.note"]}
          </label>
          <input
            id="glossary-note"
            className={inputClass}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
        <div>
          <button type="submit" disabled={saving} className={primaryButtonClass}>
            {saving ? t.submitting : t["srole.add"]}
          </button>
        </div>
      </form>
      </div>

      <div className="mt-6 border-t aks-divider pt-5 first:mt-0 first:border-t-0 first:pt-0">
        <SubHeading>{t["srole.stats"]}</SubHeading>
        <StatsGrid stats={stats} />
      </div>
    </StudioSection>
  );
}

// ---------------------------------------------------------------------------
// Illustrator: portfolio + stats
// ---------------------------------------------------------------------------

export function IllustratorRolePanel({ className }: { className?: string } = {}) {
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  const L = (id: string, en: string) => (lang === "id" ? id : en);
  const [items, setItems] = useState<PortfolioItem[] | null>(null);
  const [itemsTotal, setItemsTotal] = useState(0);
  const [uploadPreview, setUploadPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const uploadPreviewRef = useRef<string | null>(null);
  useEffect(
    () => () => {
      if (uploadPreviewRef.current) URL.revokeObjectURL(uploadPreviewRef.current);
    },
    [],
  );
  const [stats, setStats] = useState<StatPairs | null>(null);
  const [error, setError] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [description, setDescription] = useState("");
  // New images start private; publishing is an explicit choice.
  const [visibility, setVisibility] = useState<PortfolioVisibility>("private");
  const [filter, setFilter] = useState<"all" | PortfolioVisibility>("all");
  const [saving, setSaving] = useState(false);
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(new Set());
  const busyRef = useRef<ReadonlySet<string>>(new Set());
  const setItemBusy = (id: string, busy: boolean) => {
    const next = new Set(busyRef.current);
    if (busy) next.add(id);
    else next.delete(id);
    busyRef.current = next;
    setBusyIds(next);
  };

  const load = useCallback(async () => {
    const [portfolioResult, statsResult] = await Promise.allSettled([
      fetchIllustratorPortfolio(),
      fetchIllustratorStats(),
    ]);
    let failed = false;
    if (portfolioResult.status === "fulfilled") {
      setItems(portfolioResult.value.items);
      setItemsTotal(portfolioResult.value.total);
    } else failed = true;
    if (statsResult.status === "fulfilled") setStats(statsResult.value);
    else failed = true;
    setError(failed);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function onAdd(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || !imageUrl.trim() || saving) return;
    setSaving(true);
    setNotice(null);
    try {
      await createPortfolioItem({
        title: title.trim(),
        imageUrl: imageUrl.trim(),
        description: description.trim(),
        visibility,
      });
      setTitle("");
      setImageUrl("");
      setDescription("");
      setVisibility("private");
      if (uploadPreviewRef.current) URL.revokeObjectURL(uploadPreviewRef.current);
      uploadPreviewRef.current = null;
      setUploadPreview(null);
      setNotice(t["srole.saved"]);
      await load();
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  async function onVisibility(item: PortfolioItem, next: PortfolioVisibility) {
    if (!item.id || item.visibility === next || busyRef.current.has(item.id)) return;
    setItemBusy(item.id, true);
    setNotice(null);
    // Optimistic: badge langsung pindah, gagal dikembalikan.
    setItems((prev) =>
      (prev ?? []).map((row) =>
        row.id === item.id ? { ...row, visibility: next } : row,
      ),
    );
    try {
      await updatePortfolioVisibility(item.id, next);
      setNotice(
        next === "public"
          ? L("Gambar diterbitkan ke profil publik.", "Published to your public profile.")
          : next === "commission"
            ? L("Gambar jadi pesanan, tidak tampil di profil publik.", "Marked as commission, hidden from your public profile.")
            : L("Gambar jadi pribadi, hanya kamu yang lihat.", "Made private, only you can see it."),
      );
    } catch {
      setItems((prev) =>
        (prev ?? []).map((row) =>
          row.id === item.id ? { ...row, visibility: item.visibility } : row,
        ),
      );
      setError(true);
    } finally {
      setItemBusy(item.id, false);
    }
  }

  async function onDelete(item: PortfolioItem) {
    if (!item.id || busyRef.current.has(item.id)) return;
    const ok = await confirm(
      L(
        `Hapus gambar "${item.title}" dari galeri? Tindakan ini tidak bisa dibatalkan.`,
        `Delete "${item.title}" from your gallery? This cannot be undone.`,
      ),
      { destructive: true, confirmLabel: t["srole.delete"] },
    );
    if (!ok || busyRef.current.has(item.id)) return;
    setItemBusy(item.id, true);
    setNotice(null);
    try {
      await deletePortfolioItem(item.id);
      setItems((prev) => (prev ?? []).filter((row) => row.id !== item.id));
      setNotice(t["srole.deleted"]);
    } catch {
      setError(true);
    } finally {
      setItemBusy(item.id, false);
    }
  }

  const VIS: { key: PortfolioVisibility; label: string; hint: string; tone: "green" | "ice" | "muted" }[] = [
    { key: "public", label: L("Publik", "Public"), hint: L("Tampil di profil publik", "Shown on public profile"), tone: "green" },
    { key: "commission", label: L("Pesanan", "Commission"), hint: L("Label pesanan saja: tidak tampil di profil publik dan belum bisa dibagikan ke klien dari sini", "Commission label only: hidden from your public profile and not shareable to a client from here yet"), tone: "ice" },
    { key: "private", label: L("Pribadi", "Private"), hint: L("Hanya kamu yang lihat", "Only you can see it"), tone: "muted" },
  ];
  const visOf = (key: PortfolioItem["visibility"]) =>
    VIS.find((v) => v.key === key) ?? {
      key: "private" as PortfolioVisibility,
      label: L("Tidak diketahui", "Unknown"),
      hint: L(
        "Status visibilitas dari server tidak dikenal. Pilih status di bawah untuk memperbaikinya.",
        "The server returned an unknown visibility. Pick a status below to fix it.",
      ),
      tone: "muted" as const,
    };
  const counts = {
    all: items?.length ?? 0,
    public: items?.filter((i) => i.visibility === "public").length ?? 0,
    commission: items?.filter((i) => i.visibility === "commission").length ?? 0,
    private: items?.filter((i) => i.visibility === "private").length ?? 0,
  };
  const shown = (items ?? []).filter((i) => filter === "all" || i.visibility === filter);
  const chipClass = (on: boolean) =>
    `inline-flex min-h-[44px] min-w-0 items-center justify-center gap-1 truncate rounded-full px-2 text-[13px] font-semibold ring-1 transition motion-safe:active:scale-[0.97] sm:px-3.5 sm:text-sm ${
      on
        ? "bg-ice-deep text-white ring-ice-deep dark:bg-ice dark:text-navy dark:ring-ice"
        : "bg-white text-ice-deep ring-ice-deep/25 hover:bg-ice-soft dark:bg-graphite-surface dark:text-ice-bright dark:ring-white/15"
    }`;

  return (
    <StudioSection
      title={L("Galeri Ruang Kerja", "Workspace Gallery")}
      subtitle={L(
        "Tentukan sendiri mana yang publish ke profil publik, mana pesanan, mana pribadi.",
        "Choose what publishes to your public profile, what is commission work, and what stays private.",
      )}
    className={className}>
      <PanelNotices error={error} notice={notice} onRetry={() => void load()} />
      <div className="grid grid-cols-4 gap-1.5 sm:flex sm:flex-wrap sm:gap-2" role="group" aria-label={L("Saring visibilitas", "Filter visibility")}>
        <button type="button" aria-pressed={filter === "all"} onClick={() => setFilter("all")} className={chipClass(filter === "all")}>
          {`${L("Semua", "All")} ${counts.all}`}
        </button>
        {VIS.map((v) => (
          <button key={v.key} type="button" aria-pressed={filter === v.key} onClick={() => setFilter(v.key)} className={chipClass(filter === v.key)}>
            {`${v.label} ${counts[v.key]}`}
          </button>
        ))}
      </div>

      {items !== null && itemsTotal > items.length && (
        <p className="aks-meta mt-3 tabular-nums" role="status">
          {L(
            `Menampilkan ${items.length} dari ${itemsTotal} gambar.`,
            `Showing ${items.length} of ${itemsTotal} images.`,
          )}
        </p>
      )}
      {items === null ? (
        <div aria-busy="true" className="aks-skeleton mt-4 h-24" />
      ) : shown.length === 0 ? (
        <EmptyNote
          text={
            items.length === 0
              ? t["srole.portfolioEmpty"]
              : L("Tidak ada gambar dengan status ini.", "No images with this status.")
          }
        />
      ) : (
        <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((item) => (
            <li key={item.id || item.imageUrl} className="min-w-0">
              <div className="relative">
                {item.imageUrl ? (
                  // Rasio cover 2:3 utuh, tidak terpotong crop 4:3.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={resolveCoverUrl(item.imageUrl) ?? item.imageUrl}
                    alt={item.title}
                    loading="lazy"
                    onError={(e) => {
                      e.currentTarget.style.display = "none";
                      e.currentTarget.nextElementSibling?.removeAttribute("hidden");
                    }}
                    className={`aspect-[2/3] w-full rounded-lg bg-ice-soft/60 object-cover dark:bg-white/5 ${item.visibility === "private" ? "opacity-60" : ""}`}
                  />
                ) : null}
                <div
                  hidden={Boolean(item.imageUrl)}
                  className="flex aspect-[2/3] w-full items-center justify-center rounded-lg bg-ice-soft/60 px-3 text-center text-sm font-semibold text-ink/50 dark:bg-white/5 dark:text-white/50"
                >
                  {L("Gambar tidak terbaca", "Image could not be loaded")}
                </div>
                <span className="absolute left-2 top-2">
                  <StatusBadge label={visOf(item.visibility).label} tone={visOf(item.visibility).tone} />
                </span>
              </div>
              <div className="pt-3">
                <p className="font-reader text-[16px] font-semibold text-ink dark:text-white">{item.title}</p>
                {item.description && <p className="aks-meta mt-1">{item.description}</p>}
                <div
                  className="mt-3 flex rounded-full bg-ink/[0.04] p-1 ring-1 ring-ink/10 dark:bg-white/[0.06] dark:ring-white/10"
                  role="group"
                  aria-label={`${L("Visibilitas", "Visibility")} ${item.title}`}
                >
                  {VIS.map((v) => (
                    <button
                      key={v.key}
                      type="button"
                      aria-pressed={item.visibility === v.key}
                      disabled={busyIds.has(item.id)}
                      onClick={() => void onVisibility(item, v.key)}
                      className={`min-h-[44px] flex-1 rounded-full px-2 text-[13px] font-semibold transition motion-safe:active:scale-[0.97] disabled:opacity-50 ${
                        item.visibility === v.key
                          ? "bg-white text-ice-deep shadow-sm ring-1 ring-ice-deep/25 dark:bg-graphite-surface dark:text-ice-bright dark:ring-ice/40"
                          : "text-ink/60 hover:text-ink dark:text-white/60 dark:hover:text-white"
                      }`}
                    >
                      {v.label}
                    </button>
                  ))}
                </div>
                {item.id && (
                  <button
                    type="button"
                    disabled={busyIds.has(item.id)}
                    onClick={() => void onDelete(item)}
                    className={`${ghostButtonClass} aks-btn-sm mt-3`}
                  >
                    {busyIds.has(item.id) ? t.submitting : t["srole.delete"]}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={onAdd} className="mt-6 grid gap-3 border-t aks-divider pt-5 sm:grid-cols-2">
        <h3 className="aks-h3 sm:col-span-2">{L("Tambah Gambar", "Add Image")}</h3>
        <div>
          <label className={labelClass} htmlFor="portfolio-title">
            {t["srole.portfolioTitleField"]}
          </label>
          <input
            id="portfolio-title"
            required
            className={inputClass}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div>
          <span className={labelClass}>{L("Gambar", "Image")}</span>
          <label className={`${secondaryButtonClass} cursor-pointer`}>
            {uploading
              ? L("Mengunggah…", "Uploading…")
              : L("Unggah Gambar", "Upload Image")}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              disabled={uploading || saving}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                if (file.size > 5 * 1024 * 1024) {
                  setNotice(
                    L("Gambar maksimal 5 MB.", "Image must be at most 5 MB."),
                  );
                  return;
                }
                const preview = URL.createObjectURL(file);
                if (uploadPreviewRef.current) {
                  URL.revokeObjectURL(uploadPreviewRef.current);
                }
                uploadPreviewRef.current = preview;
                setUploadPreview(preview);
                setUploading(true);
                setNotice(null);
                try {
                  const path = await uploadPortfolioImage(file);
                  setImageUrl(path);
                  setNotice(
                    L(
                      "Gambar terunggah. Isi judul lalu tekan Tambah untuk menyimpannya ke galeri.",
                      "Image uploaded. Add a title, then press Add to save it to your gallery.",
                    ),
                  );
                } catch {
                  // Pratinjau tetap tampil; URL https manual tetap
                  // bisa dipakai sebagai jalan lain.
                  setNotice(
                    L(
                      "Unggahan gagal. Coba lagi, atau tempel URL https gambar di bawah.",
                      "Upload failed. Try again, or paste an https image URL below.",
                    ),
                  );
                } finally {
                  setUploading(false);
                }
              }}
            />
          </label>
          {uploadPreview && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={uploadPreview}
              alt={L("Pratinjau gambar galeri", "Gallery image preview")}
              className="mt-3 aspect-[2/3] w-32 rounded-lg object-cover ring-1 ring-black/10 dark:ring-white/10"
            />
          )}
          <label className={`${labelClass} mt-4`} htmlFor="portfolio-url">
            {t["srole.portfolioUrl"]}
          </label>
          <input
            id="portfolio-url"
            required
            type="text"
            inputMode="url"
            placeholder="https://…"
            className={inputClass}
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
          />
          <p className="aks-meta mt-1.5">
            {L(
              "Unggah JPG/PNG/WebP maks 5 MB, atau tempel URL https. Gambar baru mulai sebagai Pribadi.",
              "Upload a JPG/PNG/WebP up to 5 MB, or paste an https URL. New images start as Private.",
            )}
          </p>
        </div>
        <div className="sm:col-span-2">
          <label className={labelClass} htmlFor="portfolio-desc">
            {t["srole.portfolioDesc"]}
          </label>
          <textarea
            id="portfolio-desc"
            className={`${inputClass} min-h-[72px] resize-y`}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
        <fieldset className="sm:col-span-2">
          <legend className={labelClass}>{L("Visibilitas", "Visibility")}</legend>
          <div className="mt-2 grid grid-cols-3 gap-1.5 sm:flex sm:flex-wrap sm:gap-2">
            {VIS.map((v) => (
              <button
                key={v.key}
                type="button"
                aria-pressed={visibility === v.key}
                onClick={() => setVisibility(v.key)}
                className={chipClass(visibility === v.key)}
              >
                {v.label}
              </button>
            ))}
          </div>
          <p className="aks-meta mt-2">{visOf(visibility).hint}</p>
        </fieldset>
        <div>
          <button type="submit" disabled={saving || uploading} className={primaryButtonClass}>
            {saving ? t.submitting : t["srole.add"]}
          </button>
        </div>
      </form>

      <div className="mt-8 border-t aks-divider pt-5">
        <SubHeading>{t["srole.stats"]}</SubHeading>
        <StatsGrid stats={stats} />
      </div>
    </StudioSection>
  );
}

// ---------------------------------------------------------------------------
// Voice: session log + pronunciation + stats
// ---------------------------------------------------------------------------

export function VoiceRolePanel({ className }: { className?: string } = {}) {
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  const L = (id: string, en: string) => (lang === "id" ? id : en);
  const [sessions, setSessions] = useState<VoiceSession[] | null>(null);
  const [warmups, setWarmups] = useState<VoiceWarmup[]>([]);
  const [stats, setStats] = useState<StatPairs | null>(null);
  const [entries, setEntries] = useState<PronunciationEntry[] | null>(null);
  const [error, setError] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [minutes, setMinutes] = useState("");
  const [sessionNote, setSessionNote] = useState("");
  const [word, setWord] = useState("");
  const [pronunciation, setPronunciation] = useState("");
  const [pronNote, setPronNote] = useState("");
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [sessionsResult, statsResult, pronResult] = await Promise.allSettled([
      fetchVoiceSessions(),
      fetchVoiceStats(),
      fetchPronunciation(),
    ]);
    let failed = false;
    if (sessionsResult.status === "fulfilled") {
      setSessions(sessionsResult.value.sessions);
      setWarmups(sessionsResult.value.warmups);
    } else failed = true;
    if (statsResult.status === "fulfilled") setStats(statsResult.value);
    else failed = true;
    if (pronResult.status === "fulfilled") setEntries(pronResult.value);
    else failed = true;
    setError(failed);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function onLogSession(e: FormEvent) {
    e.preventDefault();
    const parsed = Number(minutes);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    setSavingKey("session");
    setNotice(null);
    try {
      await createVoiceSession({ minutes: parsed, note: sessionNote.trim() });
      setMinutes("");
      setSessionNote("");
      setNotice(t["srole.saved"]);
      await load();
    } catch {
      setError(true);
    } finally {
      setSavingKey(null);
    }
  }

  async function onAddPronunciation(e: FormEvent) {
    e.preventDefault();
    if (!word.trim() || !pronunciation.trim()) return;
    setSavingKey("pronunciation");
    setNotice(null);
    try {
      await createPronunciationEntry({
        word: word.trim(),
        pronunciation: pronunciation.trim(),
        note: pronNote.trim(),
      });
      setWord("");
      setPronunciation("");
      setPronNote("");
      setNotice(t["srole.saved"]);
      await load();
    } catch {
      setError(true);
    } finally {
      setSavingKey(null);
    }
  }

  async function onDelete(entry: PronunciationEntry) {
    const ok = await confirm(
      L(
        `Hapus panduan pelafalan "${entry.word}"?`,
        `Delete the pronunciation guide for "${entry.word}"?`,
      ),
      { destructive: true, confirmLabel: t["srole.delete"] },
    );
    if (!ok) return;
    setBusyId(entry.id);
    setNotice(null);
    try {
      await deletePronunciationEntry(entry.id);
      setEntries((prev) => (prev ?? []).filter((row) => row.id !== entry.id));
      setNotice(t["srole.deleted"]);
    } catch {
      setError(true);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <StudioSection
      title={t["srole.voiceTitle"]}
      subtitle={t["srole.voiceSubtitle"]}
    className={className}>
      <PanelNotices error={error} notice={notice} onRetry={() => void load()} />

      {warmups.length > 0 && (
        <div className="mt-6 border-t aks-divider pt-5 first:mt-0 first:border-t-0 first:pt-0">
          <SubHeading>{L("Pemanasan Suara", "Voice Warmup")}</SubHeading>
          <p className="aks-meta mt-1">
            {L(
              "Rutinitas sebelum merekam. Selesai satu, catat sebagai sesi pemanasan.",
              "A routine before recording. Finish one, then log it as a warmup session.",
            )}
          </p>
          <ol className="mt-3 divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
            {warmups.map((warmup, i) => (
              <li key={warmup.id || i} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="min-w-0 font-reader text-[16px] font-semibold text-ink dark:text-white">
                    {`${i + 1}. ${lang === "id" ? warmup.titleId : warmup.titleEn}`}
                  </p>
                  <span className="flex shrink-0 items-center gap-2">
                    <StatusBadge
                      label={t["srole.minutes"].replace(
                        "{count}",
                        formatCount(warmup.minutes, lang),
                      )}
                      tone="ice"
                    />
                    <button
                      type="button"
                      disabled={savingKey !== null}
                      className={`${secondaryButtonClass} aks-btn-sm`}
                      onClick={async () => {
                        setSavingKey(`warmup-${warmup.id}`);
                        setNotice(null);
                        try {
                          await createVoiceSession({
                            minutes: warmup.minutes,
                            note: lang === "id" ? warmup.titleId : warmup.titleEn,
                            kind: "warmup",
                          });
                          setNotice(t["srole.saved"]);
                          await load();
                        } catch {
                          setError(true);
                        } finally {
                          setSavingKey(null);
                        }
                      }}
                    >
                      {savingKey === `warmup-${warmup.id}`
                        ? t.submitting
                        : L("Selesai", "Done")}
                    </button>
                  </span>
                </div>
                <p className="aks-meta mt-1 leading-relaxed">
                  {lang === "id" ? warmup.instructionsId : warmup.instructionsEn}
                </p>
              </li>
            ))}
          </ol>
        </div>
      )}

      <div className="mt-6 border-t aks-divider pt-5 first:mt-0 first:border-t-0 first:pt-0">
      <SubHeading>{t["srole.sessions"]}</SubHeading>
      {sessions === null ? (
        <div aria-busy="true" className="aks-skeleton mt-3 h-20" />
      ) : sessions.length === 0 ? (
        <EmptyNote text={t["srole.sessionsEmpty"]} />
      ) : (
        <ul className="mt-2 divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
          {sessions.map((session) => (
            <li
              key={session.id || `${session.createdAt}-${session.minutes}`}
              className="flex flex-wrap items-center justify-between gap-3 py-3"
            >
              <span className="min-w-0">
                <span className="block font-reader text-[16px] font-semibold text-ink dark:text-white">
                  {session.title ||
                    (session.kind === "warmup"
                      ? L("Pemanasan suara", "Voice warmup")
                      : session.kind === "practice"
                        ? L("Latihan", "Practice")
                        : t["srole.minutes"].replace(
                            "{count}",
                            formatCount(session.minutes, lang),
                          ))}
                </span>
                <span className="block aks-meta">
                  {dateLabel(session.createdAt, lang)}
                  {session.note && ` · ${session.note}`}
                </span>
              </span>
              {session.title && session.minutes > 0 && (
                <StatusBadge
                  label={t["srole.minutes"].replace(
                    "{count}",
                    formatCount(session.minutes, lang),
                  )}
                  tone="ice"
                />
              )}
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={onLogSession} className="mt-4 grid gap-3 sm:grid-cols-2">
        <div>
          <label className={labelClass} htmlFor="voice-session-minutes">
            {t["srole.sessionMinutes"]}
          </label>
          <input
            id="voice-session-minutes"
            required
            type="number"
            min={1}
            className={inputClass}
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="voice-session-note">
            {t["srole.sessionNote"]}
          </label>
          <input
            id="voice-session-note"
            className={inputClass}
            value={sessionNote}
            onChange={(e) => setSessionNote(e.target.value)}
          />
        </div>
        <div>
          <button
            type="submit"
            disabled={savingKey !== null}
            className={primaryButtonClass}
          >
            {savingKey === "session" ? t.submitting : t["srole.sessionLog"]}
          </button>
        </div>
      </form>
      </div>

      <div className="mt-6 border-t aks-divider pt-5 first:mt-0 first:border-t-0 first:pt-0">
      <SubHeading>{t["srole.pronunciation"]}</SubHeading>
      {entries === null ? (
        <div aria-busy="true" className="aks-skeleton mt-3 h-20" />
      ) : entries.length === 0 ? (
        <EmptyNote text={t["srole.pronunciationEmpty"]} />
      ) : (
        <ul className="mt-2 divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
          {entries.map((entry) => (
            <li
              key={entry.id || entry.word}
              className="flex flex-wrap items-center justify-between gap-3 py-3"
            >
              <span className="min-w-0">
                <span className="font-reader text-[16px] font-semibold text-ink dark:text-white">
                  {`${entry.word} `}
                </span>
                <span className="font-reader italic text-ice-deep dark:text-ice-bright">
                  {entry.pronunciation}
                </span>
                {entry.note && (
                  <span className="block aks-meta">
                    {entry.note}
                  </span>
                )}
              </span>
              {entry.id && (
                <button
                  type="button"
                  disabled={busyId === entry.id}
                  onClick={() => void onDelete(entry)}
                  className={`${ghostButtonClass} aks-btn-sm`}
                >
                  {busyId === entry.id ? t.submitting : t["srole.delete"]}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <form
        onSubmit={onAddPronunciation}
        className="mt-4 grid gap-3 sm:grid-cols-3"
      >
        <div>
          <label className={labelClass} htmlFor="pron-word">
            {t["srole.word"]}
          </label>
          <input
            id="pron-word"
            required
            className={inputClass}
            value={word}
            onChange={(e) => setWord(e.target.value)}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="pron-value">
            {t["srole.pronunciationField"]}
          </label>
          <input
            id="pron-value"
            required
            className={inputClass}
            value={pronunciation}
            onChange={(e) => setPronunciation(e.target.value)}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="pron-note">
            {t["srole.note"]}
          </label>
          <input
            id="pron-note"
            className={inputClass}
            value={pronNote}
            onChange={(e) => setPronNote(e.target.value)}
          />
        </div>
        <div>
          <button
            type="submit"
            disabled={savingKey !== null}
            className={primaryButtonClass}
          >
            {savingKey === "pronunciation" ? t.submitting : t["srole.add"]}
          </button>
        </div>
      </form>
      </div>

      <div className="mt-6 border-t aks-divider pt-5 first:mt-0 first:border-t-0 first:pt-0">
        <SubHeading>{t["srole.stats"]}</SubHeading>
        <StatsGrid stats={stats} />
      </div>
    </StudioSection>
  );
}
