"use client";

// Creator payout panel (Coins page, Penarikan tab; moved from
// Studio Penghasilan 2026-12-16 — Studio keeps the earnings
// summary + PayoutLinkCard below):
// earned balance / matured / holding, request form with saved
// destination, and request history with statuses. All numbers
// (rate, minimum, hold days) come from the server settings.

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatIdr } from "@/lib/apiShape";
import { formatCount, useI18n } from "@/lib/i18n";
import {
  cancelPayout,
  createPayout,
  fetchMyPayouts,
  type MyPayout,
  type PayoutDestination,
  type PayoutSummary,
} from "@/lib/payoutApi";
import { fillPayoutError, payoutErrorInfo } from "@/lib/payoutErrors";
import { ErrorBox, SuccessBox } from "./MarketplaceUi";
import { useConfirm } from "./ConfirmDialog";
import { PendingLink } from "./PendingLink";

function newIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `payout-${crypto.randomUUID()}`;
  }
  return `payout-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function PayoutPanel({
  embedded = false,
}: {
  /** Inside a two-column earnings layout: no top margin and a
   *  peer-sized heading so it aligns with the neighbouring column. */
  embedded?: boolean;
} = {}) {
  const sectionClass = embedded ? "min-w-0" : "mt-8";
  const headingClass = embedded ? "aks-h3" : "aks-section-title";
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const confirm = useConfirm();
  const [summary, setSummary] = useState<PayoutSummary | null>(null);
  const [payouts, setPayouts] = useState<MyPayout[]>([]);
  const [destination, setDestination] =
    useState<PayoutDestination | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [coins, setCoins] = useState("");
  const [method, setMethod] = useState("");
  // Holder name is locked to the account full name (set at
  // registration, admin-only change). This editable state only
  // serves legacy accounts that have neither a full name nor a
  // saved destination yet.
  const [accountNameInput, setAccountNameInput] = useState("");
  const [destNumber, setDestNumber] = useState("");
  const [editingDest, setEditingDest] = useState(false);
  const [busy, setBusy] = useState(false);
  const [historyVisible, setHistoryVisible] = useState(10);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // One idempotency key per form attempt: a double-click or retry
  // replays the same request instead of holding coins twice.
  const idemRef = useRef<string>(newIdempotencyKey());

  const load = useCallback(async () => {
    try {
      const data = await fetchMyPayouts();
      setSummary(data.summary);
      setPayouts(data.payouts);
      setDestination(data.destination);
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const statusLabel = (status: string) => {
    switch (status) {
      case "pending":
        return t["payout.statusPending"];
      case "approved":
        return t["payout.statusApproved"];
      case "paid":
        return t["payout.statusPaid"];
      case "rejected":
        return t["payout.statusRejected"];
      case "cancelled":
        return t["payout.statusCancelled"];
      default:
        // Never render the raw status code.
        return lang === "id" ? "Status tidak dikenal" : "Unknown status";
    }
  };

  const lockedAccountName =
    user?.fullName?.trim() || destination?.accountName?.trim() || "";
  const accountName = lockedAccountName || accountNameInput;

  const coinsIsInteger = /^\d+$/.test(coins.trim());
  const coinsNum = coinsIsInteger ? Number.parseInt(coins, 10) : NaN;
  const estimate =
    summary && Number.isFinite(coinsNum) && coinsNum > 0
      ? coinsNum * summary.settings.rateIdrPerCoin
      : 0;

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!summary || busy) return;
    // Specific client-side checks first: native min/max bubbles
    // and a generic server error left users guessing whether to
    // raise the amount or wait for coins to mature (audit HP).
    const showSpecific = (code: string) => {
      const info = payoutErrorInfo(code, null, {
        minCoins: summary.settings.minCoins,
        availableCoins: summary.availableCoins,
        requestedCoins: Number.isFinite(coinsNum) ? coinsNum : 0,
        chargebackDebtCoins: summary.chargebackDebtCoins,
        plagiarismDebtCoins: summary.plagiarismDebtCoins,
      });
      setFormError(
        fillPayoutError(
          (t as unknown as Record<string, string>)[info.key],
          info.params,
          (n) => formatCount(n, lang),
        ),
      );
    };
    if (coins.trim() !== "" && !coinsIsInteger) {
      setNotice(null);
      setFormError(t["payout.errCoinsInvalid"]);
      return;
    }
    if (!Number.isFinite(coinsNum) || coinsNum < summary.settings.minCoins) {
      setNotice(null);
      showSpecific("below_minimum");
      return;
    }
    if (coinsNum > summary.availableCoins) {
      setNotice(null);
      showSpecific("insufficient_earned");
      return;
    }
    setBusy(true);
    setFormError(null);
    setNotice(null);
    try {
      const useSaved = destination !== null && !editingDest;
      await createPayout({
        coins: coinsNum,
        method: useSaved ? undefined : method.trim(),
        accountName: useSaved ? undefined : accountName.trim(),
        destination: useSaved ? undefined : destNumber.trim(),
        idempotencyKey: idemRef.current,
      });
      idemRef.current = newIdempotencyKey();
      setCoins("");
      setDestNumber("");
      setEditingDest(false);
      setNotice(t["payout.submitted"]);
      await load();
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "";
      const info = payoutErrorInfo(
        code,
        err instanceof ApiError ? err.data : null,
        {
          minCoins: summary.settings.minCoins,
          availableCoins: summary.availableCoins,
          requestedCoins: coinsNum,
          chargebackDebtCoins: summary.chargebackDebtCoins,
          plagiarismDebtCoins: summary.plagiarismDebtCoins,
        },
      );
      setFormError(
        fillPayoutError(
          (t as unknown as Record<string, string>)[info.key],
          info.params,
          (n) => formatCount(n, lang),
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  async function onCancel(payout: MyPayout) {
    const ok = await confirm(t["payout.cancelConfirm"], {
      destructive: true,
      confirmLabel: t["payout.cancel"],
    });
    if (!ok) return;
    setBusy(true);
    try {
      await cancelPayout(payout.id);
      await load();
    } catch {
      setFormError(t["payout.errGeneric"]);
    } finally {
      setBusy(false);
    }
  }

  if (loadError) {
    return (
      <section aria-label={t["payout.title"]} className={sectionClass}>
        <h3 className={headingClass}>{t["payout.title"]}</h3>
        <div className="mt-3">
          <ErrorBox
            message={t["payout.loadError"]}
            onRetry={() => void load()}
          />
        </div>
      </section>
    );
  }
  if (summary === null) {
    return (
      <section aria-label={t["payout.title"]} className={sectionClass}>
        <h3 className={headingClass}>{t["payout.title"]}</h3>
        <div
          aria-hidden="true"
          className="mt-4 h-28 animate-pulse rounded-lg bg-ink/[0.03] dark:bg-white/5"
        />
      </section>
    );
  }

  const st = summary.settings;
  const stats: { label: string; value: string; hint?: string; note?: string }[] = [
    {
      label: t["payout.available"],
      value: `${formatCount(summary.availableCoins, lang)} ${t.coins} · ${formatIdr(summary.availableIdr, lang)}`,
    },
    {
      label: t["payout.earnedBalance"],
      value: `${formatCount(summary.earnedBalance, lang)} ${t.coins}`,
    },
  ];
  if (summary.holdingCoins > 0) {
    stats.push({
      label: t["payout.holding"],
      value: `${formatCount(summary.holdingCoins, lang)} ${t.coins}`,
      hint: t["payout.holdingHint"].replace("{days}", String(st.holdDays)),
      note: summary.nextMatureAt
        ? t["payout.nextMature"].replace(
            "{date}",
            new Date(summary.nextMatureAt).toLocaleDateString(
              lang === "en" ? "en-GB" : "id-ID",
            ),
          )
        : undefined,
    });
  }
  if (summary.pendingReviewCoins > 0) {
    stats.push({
      label: t["payout.heldReview"],
      value: `${formatCount(summary.pendingReviewCoins, lang)} ${t.coins}`,
      hint: t["payout.heldReviewHint"],
    });
  }
  if (summary.earnedFrozen) {
    stats.push({
      label: t["payout.heldFrozen"],
      value: `${formatCount(summary.earnedBalance, lang)} ${t.coins}`,
      hint: t["payout.heldFrozenHint"],
    });
  }
  if (summary.heldInPayoutsCoins > 0) {
    stats.push({
      label: t["payout.heldInPayouts"],
      value: `${formatCount(summary.heldInPayoutsCoins, lang)} ${t.coins}`,
    });
  }
  if (summary.plagiarismDebtCoins > 0) {
    stats.push({
      label: t["payout.debt"],
      value: `${formatCount(summary.plagiarismDebtCoins, lang)} ${t.coins}`,
      hint: t["payout.debtHint"],
    });
  }
  if (summary.chargebackDebtCoins > 0) {
    stats.push({
      label: t["payout.chargebackDebt"],
      value: `${formatCount(summary.chargebackDebtCoins, lang)} ${t.coins}`,
      hint: t["payout.chargebackDebtHint"],
    });
  }
  const fillNums = (template: string, params: Record<string, number>) =>
    fillPayoutError(template, params, (n) => formatCount(n, lang));

  return (
    <section aria-label={t["payout.title"]} className={embedded ? sectionClass : "mt-10"}>
      <h3 className={headingClass}>{t["payout.title"]}</h3>
      <p className="mt-1 text-sm font-semibold text-ice-deep dark:text-ice-bright">
        {t["payout.rate"].replace(
          "{amount}",
          formatIdr(st.rateIdrPerCoin, lang),
        )}
        {" · "}
        {t["payout.min"].replace("{coins}", formatCount(st.minCoins, lang))}
      </p>

      <dl className="mt-4 grid max-w-2xl gap-2.5 rounded-2xl border border-ink/10 bg-white p-4 shadow-card dark:border-white/10 dark:bg-graphite-surface sm:p-5">
        {stats.map((stat) => (
          <div key={stat.label} title={stat.hint} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
            <dt className="text-sm text-ink/60 dark:text-white/60">
              {stat.label}
              {stat.note && <span className="aks-meta"> · {stat.note}</span>}
            </dt>
            <dd className="text-sm font-bold tabular-nums text-ink dark:text-white">{stat.value}</dd>
          </div>
        ))}
      </dl>
      <details className="mt-2 max-w-2xl">
        <summary className="aks-meta cursor-pointer font-semibold">{t["payout.details"]}</summary>
        <p className="aks-meta mt-1 leading-5">{t["payout.subtitle"]} {t["payout.manualNote"]}</p>
      </details>

      {summary.chargebackDebtCoins > 0 && (
        <div
          role="alert"
          className="mt-4 max-w-2xl border-l-2 border-coin bg-coin-soft/60 px-3.5 py-2.5 dark:border-coin-bright dark:bg-coin/10"
        >
          <p className="text-sm font-semibold leading-6 text-ink dark:text-coin-bright">
            {fillNums(t["payout.chargebackDebtTitle"], {
              debt: summary.chargebackDebtCoins,
            })}
          </p>
          <p className="mt-0.5 text-sm leading-6 text-ink/80 dark:text-white/80">
            {summary.availableCoins < st.minCoins
              ? fillNums(t["payout.chargebackDebtBelowMin"], {
                  debt: summary.chargebackDebtCoins,
                  available: summary.availableCoins,
                  min: st.minCoins,
                  shortfall: st.minCoins - summary.availableCoins,
                })
              : fillNums(t["payout.chargebackDebtBody"], {
                  debt: summary.chargebackDebtCoins,
                  available: summary.availableCoins,
                })}
          </p>
        </div>
      )}
      {(summary.chargebackDebtCoins > 0 ||
        summary.plagiarismDebtCoins > 0) && (
        <p className="aks-meta mt-3 max-w-2xl leading-5 tabular-nums">
          {fillNums(t["payout.availableBreakdown"], {
            matured: summary.maturedCoins,
            chargebackDebt: summary.chargebackDebtCoins,
            plagiarismDebt: summary.plagiarismDebtCoins,
            available: summary.availableCoins,
          })}
        </p>
      )}

      {notice && (
        <div className="mt-4">
          <SuccessBox message={notice} />
        </div>
      )}
      {formError && (
        <div className="mt-4">
          <ErrorBox message={formError} />
        </div>
      )}

      {!st.enabled ? (
        <p className="aks-meta mt-4">{t["payout.disabled"]}</p>
      ) : (
        <form onSubmit={onSubmit} className="mt-4 grid max-w-2xl gap-4 rounded-2xl border border-ink/10 bg-white p-4 shadow-card dark:border-white/10 dark:bg-graphite-surface sm:p-5">
          <div>
            <label className="aks-stat-label" htmlFor="payout-coins">
              {t["payout.coinsLabel"]}
            </label>
            <input
              id="payout-coins"
              className="aks-input mt-1.5 w-full"
              type="number"
              inputMode="numeric"
              step={1}
              required
              value={coins}
              onChange={(e) => setCoins(e.target.value)}
            />
            {estimate > 0 && (
              <p className="aks-meta mt-1">
                {t["payout.estimate"].replace(
                  "{amount}",
                  formatIdr(estimate, lang),
                )}
              </p>
            )}
          </div>

          {destination && !editingDest ? (
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border border-ink/10 px-3.5 py-3 dark:border-white/10">
              <p className="text-sm font-semibold text-ink dark:text-white">
                {t["payout.savedDestination"]
                  .replace("{masked}", destination.masked)
                  .replace("{name}", destination.accountName)}
              </p>
              <button
                type="button"
                className="aks-btn-ghost aks-btn-sm"
                onClick={() => setEditingDest(true)}
              >
                {t["payout.changeDestination"]}
              </button>
            </div>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="aks-stat-label" htmlFor="payout-method">
                    {t["payout.method"]}
                  </label>
                  <input
                    id="payout-method"
                    className="aks-input mt-1.5 w-full"
                    required
                    maxLength={60}
                    placeholder={t["payout.methodPlaceholder"]}
                    value={method}
                    onChange={(e) => setMethod(e.target.value)}
                  />
                </div>
                <div>
                  <label className="aks-stat-label" htmlFor="payout-name">
                    {t["payout.accountName"]}
                  </label>
                  <input
                    id="payout-name"
                    className={`aks-input mt-1.5 w-full${
                      lockedAccountName
                        ? " bg-ink/[0.03] text-ink/70 dark:bg-white/5 dark:text-white/70"
                        : ""
                    }`}
                    required
                    maxLength={120}
                    value={accountName}
                    readOnly={Boolean(lockedAccountName)}
                    aria-readonly={Boolean(lockedAccountName)}
                    aria-describedby={
                      lockedAccountName ? "payout-name-note" : undefined
                    }
                    onChange={(e) => setAccountNameInput(e.target.value)}
                  />
                  {lockedAccountName && (
                    <p id="payout-name-note" className="aks-meta mt-1" title={t["payout.accountNameLockedNote"]}>
                      {t["payout.accountNameLockedShort"]}
                    </p>
                  )}
                </div>
              </div>
              <div>
                <label className="aks-stat-label" htmlFor="payout-dest">
                  {t["payout.destination"]}
                </label>
                <input
                  id="payout-dest"
                  className="aks-input mt-1.5 w-full"
                  required
                  maxLength={64}
                  autoComplete="off"
                  value={destNumber}
                  onChange={(e) => setDestNumber(e.target.value)}
                />
                <p className="aks-meta mt-1" title={t["payout.destinationHint"]}>
                  {t["payout.destinationHintShort"]}
                </p>
              </div>
              {destination && (
                <button
                  type="button"
                  className="aks-btn-ghost aks-btn-sm justify-self-start"
                  onClick={() => setEditingDest(false)}
                >
                  {t["payout.useSaved"]}
                </button>
              )}
            </>
          )}

          <button
            type="submit"
            disabled={busy || summary.availableCoins < st.minCoins}
            className="aks-btn-primary w-full !rounded-full disabled:opacity-50 sm:w-auto sm:justify-self-start sm:px-8"
          >
            {busy ? t["payout.submitting"] : t["payout.submit"]}
          </button>
          {summary.availableCoins < st.minCoins && (
            <p role="status" className="aks-meta leading-5">
              {fillNums(t["payout.errAvailableBelowMinimum"], {
                available: summary.availableCoins,
                min: st.minCoins,
                shortfall: st.minCoins - summary.availableCoins,
              })}
            </p>
          )}
        </form>
      )}

      <h4 className="mt-8 text-base font-semibold text-ink dark:text-white">
        {t["payout.history"]}
      </h4>
      {payouts.length === 0 ? (
        <p className="aks-meta mt-2">{t["payout.historyEmpty"]}</p>
      ) : (
        <>
        <ul className="mt-3 divide-y divide-ink/10 dark:divide-white/10">
          {payouts.slice(0, historyVisible).map((payout) => (
            <li
              key={payout.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3"
            >
              <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-warning-soft text-warning dark:bg-warning/15 dark:text-warning-bright">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]"><path d="M7 17 17 7M9 7h8v8" /></svg>
              </span>
              <span className="font-semibold tabular-nums text-ink dark:text-white">
                {`${formatIdr(payout.amountIdr, lang)} · ${formatCount(payout.coins, lang)} ${t.coins}`}
              </span>
              <strong className="tabular-nums text-ink dark:text-white">{`-${formatCount(payout.coins, lang)}`}</strong>
              <span className="aks-meta min-w-0 break-words">
                {payout.destination}
                {payout.accountName ? ` · ${payout.accountName}` : ""}
                {" · "}
                {new Date(payout.createdAt).toLocaleDateString(
                  lang === "en" ? "en-GB" : "id-ID",
                )}
              </span>
              <span className="ml-auto text-sm font-semibold text-ice-deep dark:text-ice-bright">
                {statusLabel(payout.status)}
              </span>
              {payout.transferReference && (
                <span className="aks-meta w-full">
                  {t["payout.transferRef"].replace(
                    "{ref}",
                    payout.transferReference,
                  )}
                </span>
              )}
              {payout.status === "rejected" && payout.note && (
                <span className="aks-meta w-full">
                  {t["payout.rejectReason"].replace("{reason}", payout.note)}
                </span>
              )}
              {payout.status === "pending" && (
                <button
                  type="button"
                  disabled={busy}
                  className="aks-btn-ghost aks-btn-sm"
                  onClick={() => void onCancel(payout)}
                >
                  {t["payout.cancel"]}
                </button>
              )}
            </li>
          ))}
        </ul>
        {historyVisible < payouts.length && (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              className="aks-btn-secondary aks-btn-sm"
              onClick={() => setHistoryVisible((count) => count + 10)}
            >
              {t["payout.historyShowMore"]}
            </button>
            <span className="aks-meta tabular-nums">
              {fillNums(t["payout.historyShowing"], {
                shown: Math.min(historyVisible, payouts.length),
                total: payouts.length,
              })}
            </span>
          </div>
        )}
        </>
      )}
    </section>
  );
}

/** Studio Penghasilan keeps the summary; withdrawal itself lives
 *  on the Coins page Penarikan tab. */
export function PayoutLinkCard({ embedded = false }: { embedded?: boolean } = {}) {
  const { t } = useI18n();
  return (
    <section
      aria-label={t["payout.title"]}
      className={embedded ? "min-w-0" : "mt-8"}
    >
      <h3 className={embedded ? "aks-h3" : "aks-section-title"}>
        {t["payout.title"]}
      </h3>
      <p className="aks-meta mt-2 max-w-2xl">{t["payout.movedHint"]}</p>
      <PendingLink
        href="/coins?section=payout"
        className="aks-btn-secondary mt-4 inline-flex"
      >
        {t["payout.openInCoins"]}
      </PendingLink>
    </section>
  );
}
