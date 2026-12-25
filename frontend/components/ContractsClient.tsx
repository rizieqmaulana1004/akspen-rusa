"use client";

// My contracts dashboard + earnings summary (total earned/spent and the
// most recent marketplace coin entries).

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useStudioHost } from "@/components/useStudioHost";
import { formatCount, relativeTime, useI18n } from "@/lib/i18n";
import {
  fetchMyContracts,
  type Contract,
  type ContractStatus,
} from "@/lib/marketplace";
import {
  fetchEarningsBreakdown,
  type EarningsBreakdown,
} from "@/lib/studio";
import {
  ErrorBox,
  LoginPrompt,
  StatusBadge,
  contractStatusLabel,
  contractStatusTone,
  languageName,
  marketplaceErrorMessage,
  schemeLabel,
  termsText,
  typeLabel,
} from "./MarketplaceUi";
import { PendingLink } from "./PendingLink";
import { kindLabel } from "./StudioUi";

function ContractCard({ contract, userId }: { contract: Contract; userId: string }) {
  const { t, lang } = useI18n();
  const isWriter = contract.writer.id === userId;
  const terms = termsText(t, contract, lang);
  const accepted = contract.milestones.filter((m) => m.status === "accepted").length;
  return (
    <article className="border-t border-ink/10 py-4 dark:border-white/10">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
        <p className="aks-kicker text-ice-deep dark:text-ice-bright">
          {typeLabel(t, contract.type)}
          <span aria-hidden="true" className="mx-1.5 text-ink/30 dark:text-white/30">{" · "}</span>
          <span className="font-semibold normal-case tracking-normal text-ink/60 dark:text-white/60">
            {schemeLabel(t, contract.scheme)}
          </span>
        </p>
        <span className="ml-auto">
          <StatusBadge
            label={contractStatusLabel(t, contract.status)}
            tone={contractStatusTone(contract.status)}
          />
        </span>
      </div>
      {/* One link per contract: the title. No duplicate button below. */}
      <h2 className="mt-2.5 font-reader text-[22px] font-bold leading-snug text-ink dark:text-white">
        <PendingLink
          href={`/contracts/${contract.id}`}
          className="break-words underline-offset-4 transition hover:text-ice-deep hover:underline dark:hover:text-ice-bright"
        >
          {contract.novel.title}
          <span aria-hidden="true" className="ml-1.5 text-ice-deep/60 dark:text-ice-bright/70">{" →"}</span>
        </PendingLink>
      </h2>
      <p className="mt-1 text-sm text-ink/70 dark:text-white/70">
        {`${languageName(contract.sourceLanguage, lang)}${contract.targetLanguage ? ` → ${languageName(contract.targetLanguage, lang)}` : ""} · ${isWriter ? t.ctYouWriter : t.ctYouWorker} · ${isWriter ? contract.worker.displayName : contract.writer.displayName}`}
      </p>
      {terms && <p className="mt-1.5 font-semibold tabular-nums text-ice-deep dark:text-ice-bright">{terms}</p>}
      <dl className="mt-3 flex flex-wrap gap-x-7 gap-y-2 border-t border-ink/10 pt-3 dark:border-white/[0.07]">
        {[
          { label: t.ctEscrowHeld, value: formatCount(contract.escrow.held, lang) },
          { label: t.ctEscrowReleased, value: formatCount(contract.escrow.released, lang) },
          { label: t.ctProgress, value: `${accepted}/${contract.chaptersCount}` },
        ].map((stat) => (
          <div key={stat.label}>
            <dt className="aks-stat-label">
              {stat.label}
            </dt>
            <dd className="aks-stat-num mt-0.5">
              {stat.value}
            </dd>
          </div>
        ))}
      </dl>
    </article>
  );
}

function ContractsSkeleton({ label }: { label: string }) {
  // Route-skeleton pattern: shaped like the list, label announced
  // to assistive tech only — no visible "Memuat…" line above grey
  // boxes (the two loading languages used to stack here).
  return (
    <div role="status" aria-label={label} aria-busy="true" className="py-8 sm:py-10">
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="border-t border-ink/10 pt-4 dark:border-white/10">
            <div className="aks-skeleton h-3.5 w-2/5" />
            <div className="aks-skeleton mt-3 h-6 w-4/5" />
            <div className="aks-skeleton mt-2.5 h-4 w-3/5" />
            <div className="mt-4 flex gap-7 border-t border-ink/10 pt-3 dark:border-white/[0.07]">
              <div className="aks-skeleton h-8 w-16" />
              <div className="aks-skeleton h-8 w-16" />
              <div className="aks-skeleton h-8 w-16" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ContractsClient() {
  const { t, lang } = useI18n();
  const { href: creatorHref } = useStudioHost();
  const { user, loading: authLoading } = useAuth();
  const [contracts, setContracts] = useState<Contract[] | null>(null);
  const [earnings, setEarnings] = useState<EarningsBreakdown | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [statusFilter, setStatusFilter] = useState<string>("all");

  const load = useCallback(async () => {
    setError(null);
    setNeedsLogin(false);
    // Each panel renders as soon as ITS fetch lands: awaiting both
    // (allSettled) made the slower earnings summary hold the whole
    // contract list hostage behind the skeleton.
    void fetchEarningsBreakdown()
      .then(setEarnings)
      .catch(() => setEarnings(null));
    try {
      setContracts(await fetchMyContracts());
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setNeedsLogin(true);
        setContracts([]);
      } else {
        setError(marketplaceErrorMessage(t, err));
        setContracts([]);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  // Keyed by user id, not the user object: a /me roles refresh
  // replaces the object for the SAME account and must not reset
  // the list to a skeleton + refetch everything.
  const userId = user?.id ?? null;
  const loadedForRef = useRef<string | null>(null);
  useEffect(() => {
    if (authLoading || !userId) return;
    // Skeleton only for a different account's first load; an
    // explicit retry keeps the current list on screen.
    if (loadedForRef.current !== userId) {
      loadedForRef.current = userId;
      setContracts(null);
      setEarnings(null);
    }
    void load();
  }, [authLoading, userId, load]);

  if (authLoading) {
    return <ContractsSkeleton label={t.mpLoading} />;
  }
  if (!user || needsLogin) {
    return <LoginPrompt redirect next="/contracts" />;
  }

  return (
    <div className="py-8 sm:py-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 basis-64">
          <h1 className="aks-page-title break-words text-balance">{t.ctTitle}</h1>
          <p className="aks-page-sub">{t.ctSubtitle}</p>
        </div>
        <PendingLink href={creatorHref("/studio")} className="aks-btn-secondary">
          {t.studioBackToStudio}
        </PendingLink>
      </div>


      {error && <ErrorBox message={error} onRetry={() => setReloadKey((k) => k + 1)} />}

      {!error && contracts === null && <ContractsSkeleton label={t.mpLoading} />}
      {!error && contracts !== null && contracts.length === 0 && (
        <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-16">
          <div className="min-w-0">
          <h2 className="aks-section-title">
            {t.ctEmpty}
          </h2>
          <p className="aks-page-sub">
            {lang === "id"
              ? "Kontrak terbentuk saat tawaran diterima di Pekerjaan. Koin ditahan (escrow) sampai bab atau pekerjaan diterima."
              : "A contract forms when a bid is accepted on the Jobs page. Coins are held in escrow until the chapter or work is accepted."}
          </p>
          <PendingLink href={creatorHref("/marketplace")} className="aks-btn-primary mt-5">
            {`${t.navMarketplace} →`}
          </PendingLink>
          </div>
          <div className="border-t border-ink/10 pt-4 dark:border-white/10 lg:border-l lg:border-t-0 lg:pl-10 lg:pt-0 dark:lg:border-white/15">
            <h3 className="aks-kicker text-ice-deep dark:text-ice-bright">
              {lang === "id" ? "Dari lowongan jadi kontrak" : "From job to contract"}
            </h3>
            <ol className="mt-3 space-y-3.5 text-[15px] leading-relaxed text-ink/75 dark:text-white/75">
              {(lang === "id"
                ? [
                    "Terima satu tawaran di Pekerjaan — kontrak terbentuk otomatis.",
                    "Koin masuk escrow; pekerja mengerjakan bab demi bab.",
                    "Setiap bab yang kamu terima mencairkan koinnya. Sengketa dapat diajukan kapan pun.",
                  ]
                : [
                    "Accept a bid on the Jobs page — the contract forms automatically.",
                    "Coins move into escrow while the work proceeds chapter by chapter.",
                    "Each accepted chapter releases its coins. Disputes can be raised anytime.",
                  ]).map((step, i) => (
                <li key={step} className="flex gap-3">
                  <span aria-hidden="true" className="font-reader text-lg font-semibold leading-snug text-ice-deep dark:text-ice-bright">
                    {`${i + 1}. `}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
      {contracts !== null && contracts.length > 0 && (
        <>
          {/* Filter status (audit UI 2026-12-16): hanya status yang
              benar-benar ada, dengan hitungannya. */}
          <div
            className="mt-8 flex flex-wrap gap-2"
            role="group"
            aria-label={lang === "id" ? "Saring kontrak menurut status" : "Filter contracts by status"}
          >
            {(
              [
                "all",
                ...(
                  ["active", "completed", "disputed", "payment_failed", "cancelled"] as ContractStatus[]
                ).filter((status) => contracts.some((c) => c.status === status)),
              ] as string[]
            ).map((status) => {
              const count =
                status === "all"
                  ? contracts.length
                  : contracts.filter((c) => c.status === status).length;
              const active = statusFilter === status;
              return (
                <button
                  key={status}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setStatusFilter(status)}
                  className={`aks-pill ${active ? "aks-pill-active" : ""}`}
                >
                  {status === "all"
                    ? lang === "id"
                      ? "Semua"
                      : "All"
                    : contractStatusLabel(t, status as ContractStatus)}
                  {` (${formatCount(count, lang)})`}
                </button>
              );
            })}
          </div>
          {(() => {
            const visible =
              statusFilter === "all"
                ? contracts
                : contracts.filter((c) => c.status === statusFilter);
            if (visible.length === 0) {
              return (
                <div className="aks-empty mt-6">
                  <p className="aks-empty-sub mt-0">
                    {lang === "id"
                      ? "Tidak ada kontrak dengan status ini."
                      : "No contracts with this status."}
                  </p>
                  <button
                    type="button"
                    onClick={() => setStatusFilter("all")}
                    className="aks-btn-secondary mt-4"
                  >
                    {lang === "id" ? "Lihat Semua" : "Show All"}
                  </button>
                </div>
              );
            }
            return (
              <div
                className={`mt-4 grid gap-x-8 gap-y-2 ${
                  visible.length === 1 ? "" : "sm:grid-cols-2"
                }`}
              >
                {visible.map((contract) => (
                  <ContractCard key={contract.id} contract={contract} userId={user.id} />
                ))}
              </div>
            );
          })()}
        </>
      )}

      {/* Penghasilan setelah daftar kontrak (audit UI 2026-12-16):
          daftar adalah pekerjaan utama halaman ini. */}
      {/* Earnings placeholder while both fetches are in flight, so
          the summary does not pop in and shove the list down. It
          leaves with the list skeleton once contracts land, even
          if the earnings fetch failed. */}
      {earnings === null && contracts !== null && contracts.length > 0 && !error && (
        <div aria-hidden="true" className="mt-8 border-y border-ink/10 py-6 dark:border-white/10">
          <div className="aks-skeleton h-7 w-40" />
          <div className="mt-5 grid gap-6 sm:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i}>
                <div className="aks-skeleton h-3.5 w-24" />
                <div className="aks-skeleton mt-2 h-8 w-32 max-w-full" />
              </div>
            ))}
          </div>
        </div>
      )}

      {earnings &&
        // Empty state stays human: no row of zeros above it when
        // there are no contracts and nothing has moved yet. Balance
        // still shows in the header/profile.
        !(
          contracts !== null &&
          contracts.length === 0 &&
          earnings.totalEarned === 0 &&
          earnings.totalSpent === 0 &&
          earnings.entries.length === 0
        ) && (
        <section aria-label={t.ctEarnings} className="mt-8 border-y border-ink/10 py-6 text-ink dark:border-white/10 dark:text-white">
          <h2 className="aks-section-title">{t.ctEarnings}</h2>
          <div className="mt-4 grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-16">
          <div className="min-w-0">
          <div className="grid grid-cols-1 content-start gap-5 min-[560px]:grid-cols-3 lg:grid-cols-1 lg:gap-6">
            <div>
              <p className="aks-stat-label">
                {t.yourBalance}
              </p>
              <p className="aks-stat-num mt-1 break-words sm:text-[28px]">
                {`${formatCount(earnings.balance, lang)} ${t.coins}`}
              </p>
            </div>
            <div>
              <p className="aks-stat-label">
                {t.ctTotalEarned}
              </p>
              <p className="aks-stat-num mt-1 break-words text-ice-deep dark:text-ice-bright sm:text-[28px]">
                {`${formatCount(earnings.totalEarned, lang)} ${t.coins}`}
              </p>
            </div>
            <div>
              <p className="aks-stat-label">
                {t.ctTotalSpent}
              </p>
              <p className="aks-stat-num mt-1 break-words sm:text-[28px]">
                {`${formatCount(earnings.totalSpent, lang)} ${t.coins}`}
              </p>
            </div>
          </div>
          <p className="mt-3 aks-meta">
            {lang === "id"
              ? "Total dikeluarkan mencakup buka bab berbayar dan dana kontrak (escrow/retainer). Total penghasilan hanya koin dari karya & kontrak — absen harian dan imbalan membaca tidak dihitung sebagai penghasilan, jadi aktivitas di bawah bisa lebih besar dari total penghasilan."
              : "Total spent covers paid-chapter unlocks and contract funds (escrow/retainer). Total earned only counts coins from your work and contracts — check-ins and reading rewards are not earnings, so the activity below can exceed total earned."}
          </p>
          </div>
          <div className="min-w-0 lg:border-l lg:border-ink/10 lg:pl-10 dark:lg:border-white/10">
          <h3 className="aks-h3">
            {t.ctRecentEntries}
          </h3>
          {earnings.entries.length === 0 ? (
            <div className="aks-empty mt-3"><p className="aks-empty-sub mt-0">{t.ctNoEntries}</p></div>
          ) : (
            <div className="mt-2 overflow-x-auto">
            <table className="aks-table [&_td:last-child]:pr-5 [&_th:last-child]:pr-5">
              <caption className="sr-only">{t.ctRecentEntries}</caption>
              <tbody>
              {earnings.entries.slice(0, 10).map((entry) => (
                <tr key={entry.id}>
                  <td className="!pl-0">
                  <span className="block min-w-0 truncate">
                    {kindLabel(t, entry.kind, lang)}
                    <span className="text-ink/60 dark:text-white/60"> · {relativeTime(entry.createdAt, lang)}</span>
                  </span>
                  </td>
                  <td className="text-right">
                  <span
                    className={`whitespace-nowrap font-semibold tabular-nums ${entry.amount >= 0 ? "text-emerald-700 dark:text-emerald-300" : "text-danger dark:text-danger-bright"}`}
                  >
                    {entry.amount >= 0 ? "+" : "−"}
                    {`${formatCount(Math.abs(entry.amount), lang)} ${t.coins}`}
                  </span>
                  </td>
                </tr>
              ))}
              </tbody>
            </table>
            </div>
          )}
          </div>
          </div>
        </section>
      )}
    </div>
  );
}
