"use client";

import { useConfirm } from "@/components/ConfirmDialog";

// Job detail: terms, bid/apply form (fields depend on scheme; bidding
// auto-grants the translator/editor role), and for the writer:
// incoming bids with ratings + accept, plus cancel job.

import Link from "@/components/LocaleLink";
import { useRouter } from "next/navigation";
import { useStudioHost } from "@/components/useStudioHost";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatCount, relativeTime, useI18n } from "@/lib/i18n";
import { withLocale } from "@/lib/locale";
import {
  acceptBid,
  cancelJob,
  fetchJob,
  placeBid,
  type Bid,
  type Job,
} from "@/lib/marketplace";
import { withdrawJobBid } from "@/lib/roleWorkflows";
import {
  ErrorBox,
  LoginPrompt,
  RatingText,
  StatusBadge,
  SuccessBox,
  bidStatusLabel,
  bidStatusTone,
  inputClass,
  jobStatusLabel,
  jobStatusTone,
  labelClass,
  languageName,
  marketplaceErrorMessage,
  primaryButtonClass,
  schemeLabel,
  secondaryButtonClass,
  termsText,
  typeLabel,
} from "./MarketplaceUi";
import { PendingLink } from "./PendingLink";
import { fetchStudioTool, saveStudioTool } from "@/lib/studioToolsSync";

export function JobDetailClient({ jobId }: { jobId: string }) {
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  const { user, loading: authLoading, refreshBalance } = useAuth();
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();

  const [job, setJob] = useState<Job | null>(null);
  const [bids, setBids] = useState<Bid[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  // Bid form
  const [price, setPrice] = useState("");
  const [percent, setPercent] = useState("");
  const [retainer, setRetainer] = useState("");
  const [message, setMessage] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);


  const [savedTemplate, setSavedTemplate] = useState<string | null>(null);
  const [templateNotice, setTemplateNotice] = useState<string | null>(null);
  const [templateBusy, setTemplateBusy] = useState(false);

  useEffect(() => {
    if (!user) {
      setSavedTemplate(null);
      return;
    }
    let cancelled = false;
    fetchStudioTool<string>("bid_template", "marketplace")
      .then((template) => {
        if (!cancelled) setSavedTemplate(template);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [user]);

  const [busyBidId, setBusyBidId] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    setNotFound(false);
    setNeedsLogin(false);
    try {
      const data = await fetchJob(jobId);
      setJob(data.job);
      setBids(data.bids);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setNotFound(true);
      else if (err instanceof ApiError && err.status === 401) setNeedsLogin(true);
      else setLoadError(marketplaceErrorMessage(t, err));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId, reloadKey]);

  useEffect(() => {
    void load();
  }, [load]);

  const isWriter = Boolean(user && job && user.id === job.writer.id);
  const ownBid = user ? bids.find((b) => b.bidder.id === user.id) : undefined;


  if (authLoading || (!job && !loadError && !notFound && !needsLogin)) {
    return (
      <div className="mx-auto max-w-2xl py-14" aria-label={t.mpLoading}>
        <div aria-hidden="true" className="aks-skeleton h-10 w-2/3" />
        <div aria-hidden="true" className="aks-skeleton mt-5 h-48" />
        <p className="mt-6 text-center font-semibold text-ink/60 dark:text-white/60">{t.mpLoading}</p>
      </div>
    );
  }
  if (needsLogin) {
    return <LoginPrompt next={`/marketplace/jobs/${jobId}`} />;
  }
  if (notFound) {
    return (
      <div className="aks-empty my-10 text-center">
        <p className="aks-section-title">{t.mpJobNotFound}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <PendingLink href="/marketplace" className="aks-btn-primary">
            {t.mpBackToMarketplace}
          </PendingLink>
          <PendingLink href="/studio" className="aks-btn-secondary">
            {t.studioBackToStudio}
          </PendingLink>
        </div>
      </div>
    );
  }
  if (loadError || !job) {
    return (
      <div className="py-8 sm:py-10">
        <ErrorBox
          message={loadError ?? t.mpLoadError}
          onRetry={() => setReloadKey((k) => k + 1)}
        />
      </div>
    );
  }

  const terms = termsText(t, job, lang);
  const canBid =
    Boolean(user) &&
    !isWriter &&
    job.status === "open" &&
    !(ownBid && (ownBid.status === "pending" || ownBid.status === "accepted"));

  async function submitBid(): Promise<boolean> {
    if (!job) return false;
    setFormError(null);
    const input: Parameters<typeof placeBid>[1] = { message };
    if (job.scheme === "bidding") {
      const value = Number(price);
      if (!Number.isInteger(value) || value < 1) {
        setFormError(t.mpErrPrice);
        return false;
      }
      input.pricePer1000Words = value;
    }
    if (job.scheme === "revenue_share") {
      const value = Number(percent);
      if (!Number.isFinite(value) || value < 1 || value > 100) {
        setFormError(t.mpErrPercent);
        return false;
      }
      input.revenueSharePercent = value;
      if (retainer.trim() !== "") {
        const retainerValue = Number(retainer);
        if (!Number.isInteger(retainerValue) || retainerValue < 0) {
          setFormError(t.mpErrRetainer);
          return false;
        }
        input.retainerCoinsPerMonth = retainerValue;
      }
    }
    setSubmitting(true);
    try {
      await placeBid(job.id, input);
      setSuccess(t.mpBidSubmitted);
      await load();
      return true;
    } catch (err) {
      setFormError(marketplaceErrorMessage(t, err));
      return false;
    } finally {
      setSubmitting(false);
    }
  }

  async function onBidSubmit(e: FormEvent) {
    e.preventDefault();
    await submitBid();
  }


  async function onAcceptBid(bid: Bid) {
    if (!job || !(await confirm(t.mpConfirmAcceptBid))) return;
    setBusyBidId(bid.id);
    setActionError(null);
    try {
      const contract = await acceptBid(job.id, bid.id);
      void refreshBalance();
      router.push(localizedHref(`/contracts/${contract.id}`));
    } catch (err) {
      setActionError(marketplaceErrorMessage(t, err));
      setBusyBidId(null);
    }
  }

  async function onCancelJob() {
    if (!job || !(await confirm(t.mpConfirmCancelJob, { destructive: true }))) return;
    setCancelling(true);
    setActionError(null);
    try {
      const updated = await cancelJob(job.id);
      setJob(updated);
    } catch (err) {
      setActionError(marketplaceErrorMessage(t, err));
    } finally {
      setCancelling(false);
    }
  }

  return (
    <div className="py-8 sm:py-10">
      <nav aria-label={t.mpBackToMarketplace} className="flex flex-wrap gap-2">
        <PendingLink href="/marketplace" className="aks-btn-ghost aks-btn-sm">
          ← {t.mpBackToMarketplace}
        </PendingLink>
        {user && (
          <PendingLink href="/studio" className="aks-btn-ghost aks-btn-sm">
            {t.studioBackToStudio}
          </PendingLink>
        )}
      </nav>

      <section className="mt-4 border-t border-ink/10 pt-6 text-ink dark:border-white/10 dark:text-white">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge label={typeLabel(t, job.type)} tone="ice" />
          <StatusBadge label={schemeLabel(t, job.scheme)} tone="ice" />
          <StatusBadge label={jobStatusLabel(t, job.status)} tone={jobStatusTone(job.status)} />
        </div>
        <h1 className="aks-page-title mt-3 break-words text-balance">
          <Link href={`/novel/${job.novel.id}`} className="hover:text-ice-deep dark:hover:text-ice-bright">
            {job.novel.title}
          </Link>
        </h1>
        <p className="aks-page-sub">
          {`${languageName(job.sourceLanguage, lang)}${job.targetLanguage ? ` → ${languageName(job.targetLanguage, lang)}` : ""} · ${job.chaptersCount} ${t.chapters} · ${job.bidCount} ${t.mpBids}${job.deadlineDays !== null && job.deadlineDays > 0 ? ` · ${t.mpDeadlineDays.replace("{days}", formatCount(job.deadlineDays, lang))}` : ""} · ${relativeTime(job.createdAt, lang)}`}
        </p>
        {terms && <p className="mt-2 text-lg font-semibold tabular-nums text-ice-deep dark:text-ice-bright">{terms}</p>}
        <p className="aks-meta mt-2">
          {`${t.mpWriter}: ${job.writer.displayName}`}
        </p>
      </section>

      {job.status === "cancelled" && (
        <p role="status" className="mt-5 rounded-lg border border-ink/10 bg-ink/[0.04] px-4 py-3 text-sm font-semibold text-ink/75 dark:border-white/10 dark:bg-white/[0.06] dark:text-white/75">
          {t.mpJobCancelledMsg}
        </p>
      )}
      {job.status === "filled" && (
        <p role="status" className="mt-5 rounded-lg border border-ink/10 bg-ice-soft px-4 py-3 text-sm font-semibold text-ink dark:border-white/10 dark:bg-white/10 dark:text-white">
          {t.mpJobFilledMsg}
        </p>
      )}
      {success && <SuccessBox message={success} />}
      {actionError && <ErrorBox message={actionError} />}

      <section className="mt-6 aks-card aks-card-pad">
        <h2 className="aks-h2">{t.mpDescription}</h2>
        <p className="mt-2 whitespace-pre-wrap break-words leading-7 text-ink/85 dark:text-white/85">
          {job.description || t.mpNoDescription}
        </p>
      </section>

      {ownBid && !isWriter && (
        <section className="mt-6 aks-card aks-card-pad">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="aks-h2">{t.mpYourBid}</h2>
            <StatusBadge label={bidStatusLabel(t, ownBid.status)} tone={bidStatusTone(ownBid.status)} />
          </div>
          {termsText(t, ownBid, lang) && (
            <p className="mt-2 font-semibold tabular-nums text-ice-deep dark:text-ice-bright">{termsText(t, ownBid, lang)}</p>
          )}
          {ownBid.message && <p className="mt-2 whitespace-pre-wrap break-words leading-7 text-ink/85 dark:text-white/85">{ownBid.message}</p>}
          {ownBid.status === "pending" && job.status === "open" && (
            <button
              type="button"
              disabled={busyBidId === ownBid.id}
              className="aks-btn-secondary mt-4"
              onClick={async () => {
                setBusyBidId(ownBid.id);
                setActionError(null);
                try {
                  await withdrawJobBid(job.id, ownBid.id);
                  setSuccess(lang === "id" ? "Tawaranmu ditarik." : "Your bid was withdrawn.");
                  await load();
                } catch (err) {
                  setActionError(marketplaceErrorMessage(t, err));
                } finally {
                  setBusyBidId(null);
                }
              }}
            >
              {busyBidId === ownBid.id ? t.submitting : lang === "id" ? "Tarik tawaran" : "Withdraw bid"}
            </button>
          )}
        </section>
      )}

      {!user && job.status === "open" && (
        <section className="mt-6 aks-card aks-card-pad text-center">
          <h2 className="aks-h2">{t.mpBidTitle}</h2>
          <p className="aks-empty-sub mx-auto">
            {lang === "id"
              ? "Lowongan ini bisa kamu lihat tanpa akun. Masuk atau daftar untuk mengajukan tawaran."
              : "You can view this job without an account. Log in or register to place a bid."}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            <Link
              href={`/login?next=${encodeURIComponent(withLocale(`/marketplace/jobs/${jobId}`, lang))}`}
              className={primaryButtonClass}
            >
              {t.login}
            </Link>
            <Link
              href={`/register?next=${encodeURIComponent(withLocale(`/marketplace/jobs/${jobId}`, lang))}`}
              className={secondaryButtonClass}
            >
              {t.register}
            </Link>
          </div>
        </section>
      )}

      {canBid && (
        <section className="mt-6 aks-card aks-card-pad">
          <h2 className="aks-h2">{t.mpBidTitle}</h2>

          <form onSubmit={onBidSubmit} className="mt-4 max-w-lg space-y-4" noValidate>
              {job.scheme === "bidding" && (
                <div>
                  <label htmlFor="bid-price" className={labelClass}>
                    {t.mpBidPrice}
                  </label>
                  <input
                    id="bid-price"
                    type="number"
                    min={1}
                    step={1}
                    inputMode="numeric"
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    className={inputClass}
                    required
                  />
                </div>
              )}
              {job.scheme === "revenue_share" && (
                <>
                  <div>
                    <label htmlFor="bid-percent" className={labelClass}>
                      {t.mpBidPercent}
                    </label>
                    <input
                      id="bid-percent"
                      type="number"
                      min={1}
                      max={100}
                      step="any"
                      inputMode="decimal"
                      value={percent}
                      onChange={(e) => setPercent(e.target.value)}
                      className={inputClass}
                      required
                    />
                  </div>
                  <div>
                    <label htmlFor="bid-retainer" className={labelClass}>
                      {t.mpBidRetainer} ({t.mpOptional})
                    </label>
                    <input
                      id="bid-retainer"
                      type="number"
                      min={0}
                      step={1}
                      inputMode="numeric"
                      value={retainer}
                      onChange={(e) => setRetainer(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                </>
              )}
              <div>
                <label htmlFor="bid-message" className={labelClass}>
                  {t.mpBidMessage} ({t.mpOptional})
                </label>
                <textarea
                  id="bid-message"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder={t.mpBidMessagePlaceholder}
                  rows={4}
                  className={inputClass}
                />
              </div>
              {savedTemplate ? (
                <div className="border-y border-ink/10 py-3 dark:border-white/10">
                  <p className="aks-kicker text-ice-deep dark:text-ice-bright">
                    {lang === "id" ? "Template tersimpan" : "Saved template"}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-ink/75 dark:text-white/75">
                    {savedTemplate}
                  </p>
                </div>
              ) : (
                <p className="text-sm text-ink/60 dark:text-white/60">
                  {lang === "id"
                    ? "Belum ada template tawaran. Tulis pesanmu, lalu simpan sebagai template untuk lowongan berikutnya."
                    : "No bid template yet. Write your message, then save it as a template for the next job."}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!savedTemplate}
                  onClick={() => {
                    if (savedTemplate) setMessage(savedTemplate);
                  }}
                  className="aks-btn-secondary aks-btn-sm"
                >
                  {t.mpBidTemplateUse}
                </button>
                <button
                  type="button"
                  disabled={!message.trim() || templateBusy}
                  onClick={async () => {
                    setTemplateBusy(true);
                    try {
                      await saveStudioTool("bid_template", message, "marketplace");
                      setSavedTemplate(message);
                      setTemplateNotice(
                        lang === "id" ? "Template tersimpan." : "Template saved.",
                      );
                    } catch {
                      setTemplateNotice(t.mpLoadError);
                    } finally {
                      setTemplateBusy(false);
                    }
                  }}
                  className="aks-btn-secondary aks-btn-sm"
                >
                  {t.mpBidTemplateSave}
                </button>
                {savedTemplate && (
                  <button
                    type="button"
                    disabled={templateBusy}
                    onClick={async () => {
                      setTemplateBusy(true);
                      try {
                        // No DELETE endpoint: clearing = saving null.
                        await saveStudioTool("bid_template", null, "marketplace");
                        setSavedTemplate(null);
                        setTemplateNotice(
                          lang === "id" ? "Template dihapus." : "Template deleted.",
                        );
                      } catch {
                        setTemplateNotice(t.mpLoadError);
                      } finally {
                        setTemplateBusy(false);
                      }
                    }}
                    className="aks-btn-danger aks-btn-sm"
                  >
                    {t.deleteComment}
                  </button>
                )}
                {templateNotice && (
                  <span role="status" className="text-sm font-semibold text-ice-deep dark:text-ice-bright">
                    {templateNotice}
                  </span>
                )}
              </div>
              {formError && (
                <p role="alert" className="rounded-lg border border-danger/25 dark:border-danger-bright/30 bg-danger-soft dark:bg-danger/10 px-4 py-3 text-sm font-semibold text-danger dark:text-danger-bright">
                  {formError}
                </p>
              )}
              <button type="submit" disabled={submitting} className={primaryButtonClass}>
                {submitting ? t.submitting : t.mpSubmitBid}
              </button>
          </form>
        </section>
      )}

      {isWriter && (
        <section className="mt-6 aks-card aks-card-pad">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="aks-h2">
              {t.mpBidsReceived} ({bids.length})
            </h2>
            {job.status === "open" && (
              <button
                type="button"
                onClick={() => void onCancelJob()}
                disabled={cancelling}
                className={secondaryButtonClass}
              >
                {cancelling ? t.submitting : t.mpCancelJob}
              </button>
            )}
          </div>
          <p className="mt-1 text-sm text-ink/65 dark:text-white/65">{t.mpOwnJobNote}</p>
          {bids.length === 0 ? (
            <div className="aks-empty mt-4"><p className="aks-empty-sub mt-0">{t.mpNoBids}</p></div>
          ) : (
            <ul className="mt-2">
              {bids.map((bid) => (
                <li key={bid.id} className="border-t border-ink/10 py-4 dark:border-white/10">
                  <div className="flex flex-wrap items-center gap-3">
                    <p className="aks-h3">
                      {bid.bidder.displayName}
                    </p>
                    <StatusBadge
                      label={bidStatusLabel(t, bid.status)}
                      tone={bidStatusTone(bid.status)}
                    />
                    <span className="aks-meta">
                      {`${t.mpRating}: `}
                      <RatingText rating={bid.bidder.rating} />
                      {` · ${relativeTime(bid.createdAt, lang)}`}
                    </span>
                  </div>
                  {termsText(t, bid, lang) && (
                    <p className="mt-1 font-semibold tabular-nums text-ice-deep dark:text-ice-bright">{termsText(t, bid, lang)}</p>
                  )}
                  {bid.message && (
                    <p className="mt-2 whitespace-pre-wrap break-words leading-7 text-ink/85 dark:text-white/85">{bid.message}</p>
                  )}
                  {job.status === "open" && bid.status === "pending" && (
                    <button
                      type="button"
                      onClick={() => void onAcceptBid(bid)}
                      disabled={busyBidId !== null}
                      className={`mt-3 ${primaryButtonClass}`}
                    >
                      {busyBidId === bid.id ? t.submitting : t.mpAcceptBid}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
