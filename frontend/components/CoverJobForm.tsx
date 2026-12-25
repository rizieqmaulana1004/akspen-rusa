"use client";

// Post-a-cover-job form, shared by the novel manager ("Pesan Cover" for
// that novel) and Illustrator Studio (writer picks one of their novels).
// Payment is direct coin escrow once a bid is accepted — noted in copy.

import Link from "@/components/LocaleLink";
import { useEffect, useState, type FormEvent } from "react";
import { useI18n } from "@/lib/i18n";
import { createCoverJob, type CoverJob } from "@/lib/studio";
import { ErrorBox, SuccessBox } from "./MarketplaceUi";
import {
  inputClass,
  labelClass,
  primaryButtonClass,
  secondaryButtonClass,
  studioErrorMessage,
} from "./StudioUi";

export function CoverJobForm({
  novelSlug,
  novels,
  onCreated,
  showManageLink = true,
}: {
  /** Fixed novel (novel manager). Omit to show a novel picker. */
  novelSlug?: string;
  novels?: { slug: string; title: string }[];
  onCreated?: (job: CoverJob) => void;
  showManageLink?: boolean;
}) {
  const { t } = useI18n();
  const [pickedSlug, setPickedSlug] = useState("");
  const [brief, setBrief] = useState("");
  const [styleNotes, setStyleNotes] = useState("");
  const [budget, setBudget] = useState("");
  const [deadlineDays, setDeadlineDays] = useState("");
  const [revisions, setRevisions] = useState("2");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [posted, setPosted] = useState(false);

  // Pre-pick the author's first novel so "Pesan Cover" is one tap
  // away; keep the pick valid if the novel list changes.
  useEffect(() => {
    if (novelSlug || !novels || novels.length === 0) return;
    if (!novels.some((novel) => novel.slug === pickedSlug)) {
      setPickedSlug(novels[0].slug);
    }
  }, [novelSlug, novels, pickedSlug]);

  const slug = novelSlug ?? pickedSlug;

  if (!novelSlug && novels !== undefined && novels.length === 0) {
    return (
      <div className="aks-empty">
        <p className="aks-empty-sub mt-0">
          {t.illNoNovels}
        </p>
        <Link href="/studio/novels/new" className={`${primaryButtonClass} mt-4`}>
          {t.studioWriteNew}
        </Link>
      </div>
    );
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPosted(false);
    if (!slug) {
      setError(t.studioErrPickNovel);
      return;
    }
    if (!brief.trim()) {
      setError(t.illErrBrief);
      return;
    }
    const budgetCoins = Number(budget);
    if (!Number.isInteger(budgetCoins) || budgetCoins < 1) {
      setError(t.studioErrPriceCoins);
      return;
    }
    setBusy(true);
    try {
      const job = await createCoverJob({
        novelSlug: slug,
        brief,
        styleNotes,
        budgetCoins,
        deadlineDays: deadlineDays ? Number(deadlineDays) : undefined,
        revisionsIncluded: revisions ? Number(revisions) : undefined,
      });
      setBrief("");
      setStyleNotes("");
      setBudget("");
      setPosted(true);
      onCreated?.(job);
    } catch (err) {
      setError(studioErrorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate>
      {posted && <SuccessBox message={t.illJobPosted} />}
      {error && <ErrorBox message={error} />}
      <div className="grid gap-4 sm:grid-cols-2">
        {!novelSlug && (
          <div>
            <label className={labelClass} htmlFor="cover-job-novel">
              {t.studioPickNovel}
            </label>
            <select
              id="cover-job-novel"
              value={pickedSlug}
              onChange={(e) => setPickedSlug(e.target.value)}
              className={inputClass}
            >
              <option value="">{t.studioPickNovel}</option>
              {(novels ?? []).map((novel) => (
                <option key={novel.slug} value={novel.slug}>
                  {novel.title}
                </option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label className={labelClass} htmlFor="cover-job-budget">
            {t.illBudgetCoins}
          </label>
          <input
            id="cover-job-budget"
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
            className={inputClass}
            placeholder="500"
          />
        </div>
        <div className="sm:col-span-2">
          <label className={labelClass} htmlFor="cover-job-brief">
            {t.illBrief}
          </label>
          <textarea
            id="cover-job-brief"
            value={brief}
            onChange={(e) => setBrief(e.target.value)}
            className={`${inputClass} min-h-[96px] resize-y`}
            placeholder={t.illBriefPlaceholder}
          />
        </div>
        <div className="sm:col-span-2">
          <label className={labelClass} htmlFor="cover-job-style">
            {`${t.illStyleNotes} `}
            <span className="font-normal text-ink/50 dark:text-white/50">
              ({t.mpOptional})
            </span>
          </label>
          <textarea
            id="cover-job-style"
            value={styleNotes}
            onChange={(e) => setStyleNotes(e.target.value)}
            className={`${inputClass} min-h-[72px] resize-y`}
            placeholder={t.illStyleNotesPlaceholder}
          />
        </div>
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <label className={labelClass} htmlFor="cover-job-deadline">{t.jobDeadlineDays}</label>
          <input id="cover-job-deadline" type="number" min={1} max={365} value={deadlineDays} onChange={(e) => setDeadlineDays(e.target.value)} className={inputClass} />
        </div>
        <div>
          <label className={labelClass} htmlFor="cover-job-revisions">{t.jobRevisionsIncluded}</label>
          <input id="cover-job-revisions" type="number" min={0} max={20} value={revisions} onChange={(e) => setRevisions(e.target.value)} className={inputClass} />
        </div>
      </div>
      <p className="mt-3 aks-meta">
        {t.illEscrowNote}
      </p>
      <div className="mt-5 flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={primaryButtonClass}>
          {busy ? t.submitting : t.illCreateJob}
        </button>
        {showManageLink && (
          <Link href="/studio/writer?tab=offers&part=cover" className={secondaryButtonClass}>
            {t.illManageBids}
          </Link>
        )}
      </div>
    </form>
  );
}
