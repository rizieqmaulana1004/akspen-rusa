// Translator work helpers: chapter queue from contract milestones,
// per-chapter progress, and target-draft QA (termbase, numbers,
// untranslated paragraphs, length ratio). Pure logic — the workbench
// component owns fetching/autosave/deliver.

// authFetch is imported lazily inside fetch helpers so the pure
// logic stays unit-testable under plain node --test.
async function authFetch<T>(path: string): Promise<T> {
  const api = await import("./api");
  return api.authFetch<T>(path);
}
import { countWords, splitParagraphs, type QueueMilestone } from "./editorQueue.ts";

export { countWords };

export type TranslatorChapterState =
  | "not-started"
  | "delivered"
  | "accepted"
  | "revision";

export interface TranslatorChapterRow {
  number: number;
  state: TranslatorChapterState;
  milestone: QueueMilestone | null;
}

export function translatorChapterQueue(
  chaptersCount: number,
  milestones: QueueMilestone[],
  chapterNumbers?: number[],
): TranslatorChapterRow[] {
  const byNumber = new Map(milestones.map((m) => [m.chapterNumber, m]));
  // Contracted numbers from the server (novels are not always
  // numbered from 1); milestones outside the list still show so
  // delivered work never disappears from the queue.
  const contracted =
    chapterNumbers && chapterNumbers.length > 0
      ? [...new Set([...chapterNumbers, ...milestones.map((m) => m.chapterNumber)])].sort(
          (a, b) => a - b,
        )
      : null;
  const total = Math.max(
    chaptersCount,
    ...milestones.map((m) => m.chapterNumber),
    0,
  );
  const numbers =
    contracted ?? Array.from({ length: total }, (_, i) => i + 1);
  const rows: TranslatorChapterRow[] = [];
  for (const number of numbers) {
    const milestone = byNumber.get(number) ?? null;
    rows.push({
      number,
      milestone,
      state:
        milestone?.status === "rejected"
          ? "revision"
          : milestone?.status === "delivered"
            ? "delivered"
            : milestone?.status === "accepted"
              ? "accepted"
              : "not-started",
    });
  }
  return rows;
}

export function translatorProgress(
  chaptersCount: number,
  milestones: QueueMilestone[],
  chapterNumbers?: number[],
): { accepted: number; delivered: number; revision: number; total: number; percent: number } {
  const rows = translatorChapterQueue(chaptersCount, milestones, chapterNumbers);
  const accepted = rows.filter((r) => r.state === "accepted").length;
  return {
    accepted,
    delivered: rows.filter((r) => r.state === "delivered").length,
    revision: rows.filter((r) => r.state === "revision").length,
    total: rows.length,
    percent: rows.length > 0 ? Math.round((accepted / rows.length) * 100) : 0,
  };
}

export interface TranslationQa {
  missingTerms: { sourceTerm: string; targetTerm: string }[];
  /** Numbers present in source but missing (or extra) in target. */
  missingNumbers: string[];
  extraNumbers: string[];
  /** Paragraph indexes whose target text equals the source text. */
  untranslatedParagraphs: number[];
  sourceWords: number;
  targetWords: number;
  /** target/source word ratio; null when source is empty. */
  ratio: number | null;
  ratioWarning: boolean;
}

function numbersIn(text: string): string[] {
  return text.match(/\d+(?:[.,]\d+)?/g) ?? [];
}

function multisetDiff(a: string[], b: string[]): string[] {
  const counts = new Map<string, number>();
  for (const value of b) counts.set(value, (counts.get(value) ?? 0) + 1);
  const out: string[] = [];
  for (const value of a) {
    const left = counts.get(value) ?? 0;
    if (left > 0) counts.set(value, left - 1);
    else out.push(value);
  }
  return out;
}

export function qaTranslation(
  sourceBody: string,
  targetBody: string,
  terms: { sourceTerm: string; targetTerm: string }[],
): TranslationQa {
  const sourceLower = sourceBody.toLowerCase();
  const targetLower = targetBody.toLowerCase();
  const missingTerms = terms.filter(
    (term) =>
      term.sourceTerm.trim() &&
      term.targetTerm.trim() &&
      sourceLower.includes(term.sourceTerm.trim().toLowerCase()) &&
      !targetLower.includes(term.targetTerm.trim().toLowerCase()),
  );
  const sourceNumbers = numbersIn(sourceBody);
  const targetNumbers = numbersIn(targetBody);
  const sourceParagraphs = splitParagraphs(sourceBody);
  const targetParagraphs = splitParagraphs(targetBody);
  const untranslatedParagraphs: number[] = [];
  const shared = Math.min(sourceParagraphs.length, targetParagraphs.length);
  for (let i = 0; i < shared; i++) {
    // Short lines (names, "—", numbers) may legitimately match.
    if (
      sourceParagraphs[i] === targetParagraphs[i] &&
      countWords(sourceParagraphs[i]) >= 4
    ) {
      untranslatedParagraphs.push(i);
    }
  }
  const sourceWords = countWords(sourceBody);
  const targetWords = countWords(targetBody);
  const ratio = sourceWords > 0 ? targetWords / sourceWords : null;
  return {
    missingTerms,
    missingNumbers: multisetDiff(sourceNumbers, targetNumbers),
    extraNumbers: multisetDiff(targetNumbers, sourceNumbers),
    untranslatedParagraphs,
    sourceWords,
    targetWords,
    ratio,
    ratioWarning: ratio !== null && targetWords > 0 && (ratio < 0.5 || ratio > 1.8),
  };
}

/** Cap a QA list for display: a chapter can miss hundreds of
 * numbers, and dumping them all floods a phone screen. The UI
 * shows `shown` plus an honest "+N more" from `hidden`. */
export function summarizeQaList<T>(
  items: readonly T[],
  cap = 8,
): { shown: T[]; hidden: number } {
  const shown = items.slice(0, Math.max(0, cap));
  return { shown, hidden: items.length - shown.length };
}

/** Total QA findings, for the one-line summary above the details. */
export function qaIssueCount(qa: TranslationQa): number {
  return (
    qa.missingTerms.length +
    qa.missingNumbers.length +
    qa.extraNumbers.length +
    qa.untranslatedParagraphs.length +
    (qa.ratioWarning ? 1 : 0)
  );
}

// --- Draft versions (worker-only, backend translation_draft_versions) -------

export interface DraftVersionMeta {
  id: string;
  title: string;
  wordCount: number;
  createdAt: string;
}

export async function fetchDraftVersions(
  contractId: string,
  chapterNumber: number,
): Promise<DraftVersionMeta[]> {
  const data = await authFetch<{
    versions?: { id: string; title: string; word_count: number; created_at: string }[];
  }>(
    `/api/v1/marketplace/contracts/${encodeURIComponent(contractId)}/drafts/${chapterNumber}/versions`,
  );
  return (data.versions ?? []).map((v) => ({
    id: v.id,
    title: v.title,
    wordCount: v.word_count,
    createdAt: v.created_at,
  }));
}

export async function fetchDraftVersionBody(
  contractId: string,
  chapterNumber: number,
  versionId: string,
): Promise<{ title: string; body: string }> {
  const data = await authFetch<{ version: { title: string; body: string } }>(
    `/api/v1/marketplace/contracts/${encodeURIComponent(contractId)}/drafts/${chapterNumber}/versions/${encodeURIComponent(versionId)}`,
  );
  return { title: data.version.title, body: data.version.body };
}

// --- Local backup vs server draft -------------------------------------------
// The server draft endpoint returns no updated_at, so freshness is
// anchored on content: every backup records the server body it
// diverged from (baseBody) plus when it was written (savedAt). The
// backup may only win while the server still holds that exact base
// (unsaved local work). If the server body moved on — another
// tab/device saved newer work — the backup is stale and must never
// overwrite it. Legacy backups without timestamp/base are stale by
// definition: their age is unknowable.

export interface TranslatorDraftBackup {
  title: string;
  body: string;
  savedAt: number;
  baseBody: string;
}

export type TranslatorBackupDecision =
  | "use"
  | "same-as-server"
  | "stale-server-newer"
  | "none";

export function decideTranslatorBackup(
  backup: Partial<TranslatorDraftBackup> | null | undefined,
  serverBody: string,
  serverTitle?: string,
): TranslatorBackupDecision {
  if (!backup || typeof backup.body !== "string") {
    return "none";
  }
  // Edit judul saja dan pengosongan isi adalah edit sah: dulu
  // keduanya dianggap tidak ada/sama dengan server, jadi backup
  // dibuang dan editnya hilang diam-diam.
  const bodySame = backup.body === serverBody;
  const titleSame =
    serverTitle === undefined ||
    typeof backup.title !== "string" ||
    backup.title === serverTitle;
  if (bodySame && titleSame) return "same-as-server";
  if (
    typeof backup.savedAt !== "number" ||
    !Number.isFinite(backup.savedAt) ||
    typeof backup.baseBody !== "string" ||
    backup.baseBody !== serverBody
  ) {
    return "stale-server-newer";
  }
  return "use";
}
