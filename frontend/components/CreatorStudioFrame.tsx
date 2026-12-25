"use client";

// Kerangka Studio kreator = kerangka Studio Penulis/Editor
// (Rizieq, 2026-12-21/23): headline PC rata kiri di atas konten
// (HP tengah), PC sidebar blur melayang, HP floating pill Antrean|Ruang Kerja|+|
// Statistik|Penawaran (klasifikasi fitur per peran, Rizieq 2026-12-24,
// pola Editor). Dipakai Ilustrator + Voice Over.
import type { ReactNode } from "react";
import { formatCount, useI18n } from "@/lib/i18n";
import type { EarningsSeries } from "@/lib/studio";
import {
  acceptanceRate,
  analyzeByWork,
  offerSeries30,
  offerTotals,
  type CreatorOffer,
  type CreatorWork,
} from "@/lib/creatorStudio";
import { STUDIO_NAV_ICONS, StudioFloatingNav } from "./StudioFloatingNav";
import { barGeometry } from "@/lib/earningsChart";
import { formatDate } from "./StudioUi";
import { PayoutLinkCard } from "./PayoutPanel";
import { useState } from "react";

export type CreatorTopTab = "home" | "work" | "stats" | "offers" | "center";

export function CreatorHeadline({
  title,
  iconPath,
}: {
  title: string;
  iconPath: string;
}) {
  return (
    <h1 className="flex items-center justify-center gap-2.5 text-center font-reader text-[30px] font-bold leading-tight text-ink dark:text-white sm:text-[34px] lg:justify-start lg:text-left">
      <span className="text-ice-calm dark:text-ice" aria-hidden="true">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-8 w-8"
        >
          <path d={iconPath} />
        </svg>
      </span>
      {title}
    </h1>
  );
}

export function CreatorStudioFrame({
  title,
  iconPath,
  topTab,
  onTopTab,
  centerLabel,
  onCenter,
  offersBadge,
  offersContent,
  children,
}: {
  title: string;
  iconPath: string;
  topTab: CreatorTopTab;
  onTopTab: (tab: CreatorTopTab) => void;
  centerLabel: string;
  onCenter: () => void;
  offersBadge?: number;
  offersContent?: ReactNode;
  children: ReactNode;
}) {
  const { t, lang } = useI18n();
  return (
    <div className="mx-auto w-full max-w-[880px] min-w-0 px-4 pb-28 pt-6 sm:px-6 sm:pt-8 lg:grid lg:max-w-none lg:grid-cols-[auto_minmax(0,1fr)] lg:items-start lg:gap-8 lg:px-0 lg:pb-16 lg:pt-10">
      <StudioFloatingNav
        label={title}
        centerLabel={centerLabel}
        centerActive={topTab === "center"}
        onCenter={onCenter}
        left={[
          { key: "home", label: lang === "id" ? "Antrean" : "Queue", icon: STUDIO_NAV_ICONS.queue, active: topTab === "home", onClick: () => onTopTab("home") },
          { key: "work", label: lang === "id" ? "Ruang Kerja" : "Workspace", icon: STUDIO_NAV_ICONS.edit, active: topTab === "work", onClick: () => onTopTab("work") },
        ]}
        right={[
          { key: "stats", label: t.wr2TabStats, icon: STUDIO_NAV_ICONS.chart, active: topTab === "stats", onClick: () => onTopTab("stats") },
          {
            key: "offers",
            label: lang === "id" ? "Penawaran" : "Offers",
            icon: STUDIO_NAV_ICONS.offers,
            active: topTab === "offers",
            badge: offersBadge,
            onClick: () => onTopTab("offers"),
          },
        ]}
      />
      <div className="min-w-0">
        <CreatorHeadline title={title} iconPath={iconPath} />
        {topTab === "offers" || topTab === "center" ? (
          <div className="min-w-0">
            {offersContent}
            <div className="min-w-0">{children}</div>
          </div>
        ) : (
          <div className="min-w-0">{children}</div>
        )}
      </div>
    </div>
  );
}

/** Daftar Penawaran kreator: bid/lamaran mereka + status + harga.
 * Baris bisa diklik (ke lowongannya), fetch gagal tampil error
 * (bukan kosong), dan halaman berikutnya dimuat jujur pakai total. */
export function CreatorOffersList({
  offers,
  total,
  error = false,
  onRetry,
  onSelect,
  onLoadMore,
  loadingMore = false,
}: {
  offers: CreatorOffer[];
  total?: number;
  error?: boolean;
  onRetry?: () => void;
  onSelect?: (offer: CreatorOffer) => void;
  onLoadMore?: () => void;
  loadingMore?: boolean;
}) {
  const { t, lang } = useI18n();
  const L = (id: string, en: string) => (lang === "id" ? id : en);
  const statusLabel = (status: string) =>
    status === "pending"
      ? L("Menunggu", "Pending")
      : status === "accepted"
        ? L("Diterima", "Accepted")
        : status === "rejected"
          ? L("Ditolak", "Rejected")
          : status === "withdrawn"
            ? L("Ditarik", "Withdrawn")
            : status;
  const priceLabel = (offer: CreatorOffer) =>
    offer.scheme === "revenue_share" || (offer.priceCoins == null && offer.revenuePercent != null)
      ? offer.revenuePercent != null
        ? `${offer.revenuePercent}% ${t.mpRevenueShare}`
        : null
      : offer.priceCoins != null
        ? `${formatCount(offer.priceCoins, lang)} ${t.coins}`
        : null;
  const shownTotal = total ?? offers.length;
  return (
    <section aria-label={L("Penawaran", "Offers")} className="aks-page-in mt-6">
      <h2 className="aks-section-title">{L("Penawaran", "Offers")}</h2>
      {error ? (
        <div role="alert" className="mt-3 border-l-[3px] border-danger bg-danger-soft px-4 py-3 font-semibold text-danger dark:border-danger-bright dark:bg-danger/10 dark:text-danger-bright">
          <p>
            {L(
              "Daftar penawaranmu gagal dimuat. Ini bukan berarti kamu belum punya tawaran.",
              "Your offers failed to load. This does not mean you have no offers.",
            )}
          </p>
          {onRetry && (
            <button type="button" onClick={onRetry} className="aks-btn-secondary mt-3">
              {t.retry}
            </button>
          )}
        </div>
      ) : offers.length === 0 ? (
        <p className="aks-meta mt-3">
          {L("Belum ada tawaran. Tekan + buat terima job baru.", "No offers yet. Tap + to take a new job.")}
        </p>
      ) : (
        <>
          <ul className="aks-stagger aks-stagger-in mt-3 divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
            {offers.map((offer) => {
              const price = priceLabel(offer);
              const inner = (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-reader text-[17px] font-bold text-ink dark:text-white">
                      {offer.novel.title}
                    </span>
                    <span className="aks-meta mt-0.5 block tabular-nums">
                      {formatDate(offer.createdAt, lang)}
                      {price ? ` · ${price}` : ""}
                    </span>
                  </span>
                  <span className="aks-badge shrink-0 bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
                    {statusLabel(offer.status)}
                  </span>
                  {onSelect && (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5 shrink-0 text-ice-deep dark:text-ice-bright" aria-hidden="true">
                      <path d="m9 6 6 6-6 6" />
                    </svg>
                  )}
                </>
              );
              return (
                <li key={offer.id}>
                  {onSelect ? (
                    <button
                      type="button"
                      onClick={() => onSelect(offer)}
                      className="flex min-h-[56px] w-full items-center gap-3 py-3 pr-5 text-left transition hover:bg-ice-soft/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice/60 dark:hover:bg-white/[0.04]"
                    >
                      {inner}
                    </button>
                  ) : (
                    <div className="flex min-h-[56px] items-center gap-3 py-3 pr-5">{inner}</div>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="aks-meta mt-3 tabular-nums" aria-live="polite">
            {L(
              `Menampilkan ${offers.length} dari ${shownTotal} tawaran.`,
              `Showing ${offers.length} of ${shownTotal} offers.`,
            )}
          </p>
          {onLoadMore && offers.length < shownTotal && (
            <button
              type="button"
              disabled={loadingMore}
              onClick={onLoadMore}
              className="aks-btn-secondary mt-3"
            >
              {loadingMore ? t.mpLoading : L("Muat tawaran berikutnya", "Load more offers")}
            </button>
          )}
        </>
      )}
    </section>
  );
}

/** Bar chart 30 hari. Hari negatif (clawback) menggantung di
 * bawah garis nol, bukan stub positif kecil (audit 2026-12-24). */
export function CreatorBars({
  values,
  label,
  empty,
}: {
  values: { date: string; value: number; title: string }[];
  label: string;
  empty: string;
}) {
  const geo = barGeometry(values.map((v) => v.value));
  return (
    <div className="relative mt-4 flex h-28 gap-1" role="img" aria-label={label}>
      {values.length === 0 ? (
        <p className="aks-meta">{empty}</p>
      ) : (
        <>
          {geo.baselinePct > 0 && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 border-t border-ink/25 dark:border-white/25"
              style={{ bottom: `${geo.baselinePct}%` }}
            />
          )}
          {values.map((v, i) => {
            const bar = geo.bars[i];
            return (
              <div key={v.date} title={v.title} className="relative h-full min-w-0 flex-1">
                <div
                  className={`absolute w-full transition-all duration-500 ${
                    bar.negative
                      ? "rounded-b-full bg-danger/70 dark:bg-danger-bright/70"
                      : "rounded-t-full bg-ice-calm/80 dark:bg-ice/80"
                  }`}
                  style={
                    v.value === 0
                      ? { bottom: `${geo.baselinePct}%`, height: "3px" }
                      : {
                          height: `${bar.heightPct}%`,
                          bottom: bar.negative
                            ? `${geo.baselinePct - bar.heightPct}%`
                            : `${geo.baselinePct}%`,
                        }
                  }
                />
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}

const Bars = CreatorBars;

function Cards({ rows }: { rows: [string, string][] }) {
  return (
    <div className="aks-stagger aks-stagger-in mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
      {rows.map(([label, value]) => (
        <div key={label} className="aks-card aks-card-pad-compact">
          <p className="aks-stat-label">{label}</p>
          <p className="aks-stat-num mt-1">{value}</p>
        </div>
      ))}
    </div>
  );
}

export interface CreatorHomeRow {
  key: string;
  title: string;
  meta: string;
  onClick?: () => void;
}

function HomeSectionHead({
  title,
  onMore,
}: {
  title: string;
  onMore?: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-2">
      <h2 className="aks-h2 min-w-0 grow truncate">{title}</h2>
      {onMore && (
        <button
          type="button"
          onClick={onMore}
          aria-label={`${t.wr2SeeAll}: ${title}`}
          title={t.wr2SeeAll}
          className="aks-icon-btn shrink-0 text-ice-deep transition hover:translate-x-0.5 dark:text-ice-bright"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6" aria-hidden="true">
            <path d="m9 6 6 6-6 6" />
          </svg>
        </button>
      )}
    </div>
  );
}

function HomeRows({ rows, empty }: { rows: CreatorHomeRow[]; empty: string }) {
  if (rows.length === 0) return <p className="aks-meta mt-3">{empty}</p>;
  return (
    <ul className="aks-stagger aks-stagger-in mt-3 divide-y divide-ink/10 border-y aks-divider dark:divide-white/10">
      {rows.slice(0, 5).map((row) => {
        const inner = (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-reader text-[17px] font-bold text-ink dark:text-white">{row.title}</span>
              <span className="aks-meta mt-0.5 block tabular-nums">{row.meta}</span>
            </span>
            {row.onClick && (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5 shrink-0 text-ice-deep dark:text-ice-bright" aria-hidden="true">
                <path d="m9 6 6 6-6 6" />
              </svg>
            )}
          </>
        );
        return (
          <li key={row.key}>
            {row.onClick ? (
              <button type="button" onClick={row.onClick} className="flex min-h-[56px] w-full items-center gap-3 py-3 pr-5 text-left transition hover:bg-ice-soft/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice/60 dark:hover:bg-white/[0.04]">
                {inner}
              </button>
            ) : (
              <div className="flex min-h-[56px] items-center gap-3 py-3 pr-5">{inner}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function HomeSummary({ rows }: { rows: [string, string][] }) {
  return (
    <div className="mt-4 flex flex-wrap gap-x-8 gap-y-3">
      {rows.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <p className="aks-stat-label">{label}</p>
          <p className="aks-stat-num mt-0.5 break-words">{value}</p>
        </div>
      ))}
    </div>
  );
}

/** Beranda kreator job = susunan Beranda Penulis (Rizieq,
 *  2026-12-21): sekilas, klik ke source. Urutan: Pekerjaan
 *  Terakhir, Analisis Pendapatan, Statistik Pendapatan, Analisis
 *  Tawaran, Statistik Tawaran. Tanpa kartu ringkasan dobel.
 *  Desktop 1 baris 2 section, HP satu kolom urutan sama. */
export function CreatorHomeSections({
  greeting,
  gelarLabel,
  continueCard,
  earningsAnalysisRows,
  earningsBars,
  earningsSummary,
  offerAnalysisRows,
  offerBars,
  offerSummary,
  onAnalysis,
  onStats,
}: {
  greeting: string;
  gelarLabel?: string | null;
  continueCard: ReactNode;
  earningsAnalysisRows: CreatorHomeRow[];
  earningsBars: { date: string; value: number; title: string }[];
  earningsSummary: [string, string][];
  offerAnalysisRows: CreatorHomeRow[];
  offerBars: { date: string; value: number; title: string }[];
  offerSummary: [string, string][];
  onAnalysis: () => void;
  onStats: () => void;
}) {
  const { lang } = useI18n();
  const L = (id: string, en: string) => (lang === "id" ? id : en);
  return (
    <div className="aks-page-in">
      <div className="mt-6 flex flex-wrap items-center gap-2 sm:mt-8">
        <h2 className="text-xl font-extrabold text-ink dark:text-white">{greeting}</h2>
        {gelarLabel && (
          <span className="aks-badge bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright">{gelarLabel}</span>
        )}
      </div>
      {continueCard}
      <div className="lg:mt-2 lg:grid lg:grid-cols-2 lg:gap-x-6 lg:gap-y-10">
        <section aria-label={L("Analisis Pendapatan", "Earnings Analysis")} className="mt-10 min-w-0 scroll-mt-24 lg:mt-6">
          <HomeSectionHead title={L("Analisis Pendapatan", "Earnings Analysis")} onMore={onAnalysis} />
          <HomeRows rows={earningsAnalysisRows} empty={L("Belum ada karya kontrak.", "No contracted works yet.")} />
        </section>
        <section aria-label={L("Statistik Pendapatan", "Earnings Statistics")} className="mt-10 min-w-0 scroll-mt-24 lg:mt-0">
          <HomeSectionHead title={L("Statistik Pendapatan", "Earnings Statistics")} onMore={onStats} />
          <p className="aks-meta mt-1 font-semibold">{L("30 hari terakhir", "Last 30 days")}</p>
          <Bars label={L("Statistik Pendapatan", "Earnings Statistics")} empty={L("Belum ada data pendapatan.", "No earnings data yet.")} values={earningsBars} />
          <HomeSummary rows={earningsSummary} />
        </section>
        <section aria-label={L("Analisis Tawaran & Job", "Job Offer Analysis")} className="mt-10 min-w-0 scroll-mt-24 lg:mt-0">
          <HomeSectionHead title={L("Analisis Tawaran & Job", "Job Offer Analysis")} onMore={onAnalysis} />
          <HomeRows rows={offerAnalysisRows} empty={L("Belum ada tawaran job.", "No job offers yet.")} />
        </section>
        <section aria-label={L("Statistik Tawaran & Penerimaan Job", "Job Offer & Acceptance Statistics")} className="mt-10 min-w-0 scroll-mt-24 lg:mt-0">
          <HomeSectionHead title={L("Statistik Tawaran & Penerimaan Job", "Job Offer & Acceptance Statistics")} onMore={onStats} />
          <p className="aks-meta mt-1 font-semibold">{L("30 hari terakhir", "Last 30 days")}</p>
          <Bars label={L("Statistik Tawaran & Penerimaan Job", "Job Offer & Acceptance Statistics")} empty={L("Belum ada tawaran job.", "No job offers yet.")} values={offerBars} />
          <HomeSummary rows={offerSummary} />
        </section>
      </div>
    </div>
  );
}

/** Beranda Ilustrator/Voice Over dari data tawaran+seri yang sama
 *  dengan tab Statistik, jadi angka sekilas = angka source. */
export function CreatorHomeDataSections({
  category,
  greeting,
  gelarLabel,
  continueCard,
  series,
  offers,
  works,
  onAnalysis,
  onStats,
}: {
  category: "illustrator" | "voice_over";
  greeting: string;
  gelarLabel?: string | null;
  continueCard: ReactNode;
  series: EarningsSeries | null;
  offers: CreatorOffer[];
  works: CreatorWork[];
  onAnalysis: () => void;
  onStats: () => void;
}) {
  const { t, lang } = useI18n();
  const L = (id: string, en: string) => (lang === "id" ? id : en);
  const series30 = series ? series.points.slice(-30) : [];
  const value = (pt: { byCategory: Record<string, number> }) => pt.byCategory[category] ?? 0;
  const total30 = series30.reduce((s, pt) => s + value(pt), 0);
  const monthPrefix = new Intl.DateTimeFormat("en-CA", {
    timeZone: series?.timezone ?? "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
  }).format(new Date()).slice(0, 7);
  const monthEarnings = series
    ? series.points.filter((pt) => pt.date.startsWith(monthPrefix)).reduce((s, pt) => s + value(pt), 0)
    : 0;
  const totals = offerTotals(offers, works);
  const rate = acceptanceRate(totals);
  const byWork = analyzeByWork(offers, works);
  const job30 = offerSeries30(offers, series30.map((pt) => pt.date));
  return (
    <CreatorHomeSections
      greeting={greeting}
      gelarLabel={gelarLabel}
      continueCard={continueCard}
      onAnalysis={onAnalysis}
      onStats={onStats}
      earningsAnalysisRows={byWork.map((w) => ({
        key: w.novelId,
        title: w.title,
        meta: `${L("Pendapatan dari karya ini", "Earnings from this work")}: ${formatCount(w.earningsCoins, lang)} ${t.coins}`,
        onClick: onAnalysis,
      }))}
      earningsBars={series30.map((pt) => ({
        date: pt.date,
        value: value(pt),
        title: `${pt.date}: ${formatCount(value(pt), lang)} ${t.coins}`,
      }))}
      earningsSummary={[
        [L("Pendapatan bulan ini", "Earnings this month"), `${formatCount(monthEarnings, lang)} ${t.coins}`],
        [L("30 hari terakhir", "Last 30 days"), `${formatCount(total30, lang)} ${t.coins}`],
      ]}
      offerAnalysisRows={byWork.map((w) => {
        const r = acceptanceRate(w);
        return {
          key: w.novelId,
          title: w.title,
          meta: `${L("Tawaran", "Offers")} ${formatCount(w.offers, lang)} · ${L("diterima", "accepted")} ${formatCount(w.accepted, lang)} · ${L("ditolak", "rejected")} ${formatCount(w.rejected, lang)} · ${L("menunggu", "pending")} ${formatCount(w.pending, lang)}${r === null ? "" : ` · ${r}% ${L("diterima", "accepted")}`}`,
          onClick: onAnalysis,
        };
      })}
      offerBars={job30.map((pt) => ({
        date: pt.date,
        value: pt.sent,
        title: `${pt.date}: ${pt.sent} ${L("tawaran", "offers")} · ${pt.accepted} ${L("diterima", "accepted")} · ${pt.rejected} ${L("ditolak", "rejected")}`,
      }))}
      offerSummary={[
        [L("Tawaran job", "Job offers"), formatCount(totals.offers, lang)],
        [L("Diterima", "Accepted"), formatCount(totals.accepted, lang)],
        [L("Tingkat penerimaan", "Acceptance rate"), rate === null ? "—" : `${rate}%`],
        [L("Kontrak aktif", "Active contracts"), formatCount(totals.contractsActive, lang)],
      ]}
    />
  );
}

/** Statistik kreator: hanya Pendapatan + Tawaran & Penerimaan
 *  Job; Analisis per karya juga dua itu. */
export function CreatorStats({
  category,
  roleLabelId,
  roleLabelEn,
  totalEarnings,
  series,
  offers,
  works,
}: {
  category: "illustrator" | "voice_over";
  roleLabelId: string;
  roleLabelEn: string;
  totalEarnings: number;
  series: EarningsSeries | null;
  offers: CreatorOffer[];
  works: CreatorWork[];
}) {
  const { t, lang } = useI18n();
  const L = (id: string, en: string) => (lang === "id" ? id : en);
  const value = (pt: { byCategory: Record<string, number> }) =>
    pt.byCategory[category] ?? 0;
  const series30 = series ? series.points.slice(-30) : [];
  const total30 = series30.reduce((s, pt) => s + value(pt), 0);
  const monthParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: series?.timezone ?? "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const monthPrefix = `${monthParts.find((p) => p.type === "year")?.value ?? ""}-${monthParts.find((p) => p.type === "month")?.value ?? ""}`;
  const monthEarnings = series
    ? series.points
        .filter((pt) => pt.date.startsWith(monthPrefix))
        .reduce((s, pt) => s + value(pt), 0)
    : 0;
  const best = series30.reduce<{ date: string; value: number } | null>(
    (b, pt) => (!b || value(pt) > b.value ? { date: pt.date, value: value(pt) } : b),
    null,
  );
  const totals = offerTotals(offers, works);
  const rate = acceptanceRate(totals);
  const job30 = offerSeries30(offers, series30.map((pt) => pt.date));
  const job30Totals = job30.reduce(
    (a, pt) => ({
      sent: a.sent + pt.sent,
      accepted: a.accepted + pt.accepted,
      rejected: a.rejected + pt.rejected,
    }),
    { sent: 0, accepted: 0, rejected: 0 },
  );
  const byWork = analyzeByWork(offers, works);

  return (
    <div className="aks-page-in mt-5">
      <div className="flex flex-wrap gap-x-10 gap-y-4 border-y aks-divider py-4">
        {[
          [
            L(`Pendapatan ${roleLabelId}`, `${roleLabelEn} earnings`),
            `${formatCount(totalEarnings, lang)} ${t.coins}`,
          ],
          [L("Tawaran job", "Job offers"), formatCount(totals.offers, lang)],
          [
            L("Tingkat penerimaan", "Acceptance rate"),
            rate === null ? "—" : `${rate}%`,
          ],
          [
            L("Kontrak aktif / selesai", "Active / completed contracts"),
            `${formatCount(totals.contractsActive, lang)} / ${formatCount(totals.contractsCompleted, lang)}`,
          ],
        ].map(([label, v]) => (
          <div key={label} className="min-w-0">
            <p className="aks-stat-label">{label}</p>
            <p className="aks-stat-num mt-1 break-words">{v}</p>
          </div>
        ))}
      </div>
      <div className="mt-6 border-t aks-divider pt-5 first:mt-0 first:border-t-0 first:pt-0">
        <div className="aks-page-in mt-5">
          <h2 className="aks-section-title">{L("Statistik Pendapatan", "Earnings Statistics")}</h2>
          <p className="aks-meta mt-1 font-semibold">{L("30 hari terakhir", "Last 30 days")}</p>
          <Bars
            label={L(
              `Pendapatan bulan ini ${formatCount(monthEarnings, lang)} ${t.coins}`,
              `Earnings this month ${formatCount(monthEarnings, lang)} ${t.coins}`,
            )}
            empty={L("Belum ada data pendapatan.", "No earnings data yet.")}
            values={series30.map((pt) => ({
              date: pt.date,
              value: value(pt),
              title: `${pt.date}: ${formatCount(value(pt), lang)} ${t.coins}`,
            }))}
          />
          <Cards
            rows={[
              [L("Pendapatan bulan ini", "Earnings this month"), `${formatCount(monthEarnings, lang)} ${t.coins}`],
              [L("30 hari terakhir", "Last 30 days"), `${formatCount(total30, lang)} ${t.coins}`],
              [L("Rata-rata per hari", "Daily average"), `${formatCount(Math.round(total30 / Math.max(1, series30.length)), lang)} ${t.coins}`],
              [L("Hari terbaik", "Best day"), best && best.value > 0 ? `${formatCount(best.value, lang)} ${t.coins} · ${formatDate(`${best.date}T12:00:00`, lang)}` : "—"],
            ]}
          />
          <h2 className="aks-section-title mt-10">{L("Statistik Tawaran & Penerimaan Job", "Job Offer & Acceptance Statistics")}</h2>
          <p className="aks-meta mt-1 font-semibold">{L("30 hari terakhir", "Last 30 days")}</p>
          <Bars
            label={L(
              `Tawaran 30 hari ${job30Totals.sent}, diterima ${job30Totals.accepted}, ditolak ${job30Totals.rejected}`,
              `Offers in 30 days ${job30Totals.sent}, accepted ${job30Totals.accepted}, rejected ${job30Totals.rejected}`,
            )}
            empty={L("Belum ada tawaran job.", "No job offers yet.")}
            values={job30.map((pt) => ({
              date: pt.date,
              value: pt.sent,
              title: `${pt.date}: ${pt.sent} ${L("tawaran", "offers")} · ${pt.accepted} ${L("diterima", "accepted")} · ${pt.rejected} ${L("ditolak", "rejected")}`,
            }))}
          />
          <Cards
            rows={[
              [L("Tawaran job", "Job offers"), formatCount(totals.offers, lang)],
              [L("Diterima", "Accepted"), formatCount(totals.accepted, lang)],
              [L("Ditolak", "Rejected"), formatCount(totals.rejected, lang)],
              [L("Menunggu keputusan", "Awaiting decision"), formatCount(totals.pending, lang)],
              [L("Tingkat penerimaan", "Acceptance rate"), rate === null ? "—" : `${rate}%`],
              [L("Tawaran 30 hari", "Offers, 30 days"), formatCount(job30Totals.sent, lang)],
              [L("Kontrak aktif", "Active contracts"), formatCount(totals.contractsActive, lang)],
              [L("Kontrak selesai", "Completed contracts"), formatCount(totals.contractsCompleted, lang)],
            ]}
          />
        </div>
      </div>
      <div className="mt-6 border-t aks-divider pt-5 first:mt-0 first:border-t-0 first:pt-0">
        <div className="aks-page-in mt-5">
          <h2 className="aks-section-title">{L("Analisis Pendapatan", "Earnings Analysis")}</h2>
          <p className="aks-meta mt-1 font-semibold">{L("Per karya", "By work")}</p>
          <div className="aks-stagger aks-stagger-in mt-4 grid gap-3 md:grid-cols-2">
            {byWork.length === 0 ? (
              <p className="aks-meta">{L("Belum ada karya kontrak.", "No contracted works yet.")}</p>
            ) : (
              byWork.map((w) => (
                <div key={w.novelId} className="aks-card aks-card-pad">
                  <span className="block truncate font-reader text-[18px] font-bold text-ink dark:text-white">{w.title}</span>
                  <span className="aks-meta mt-2 block tabular-nums">
                    {`${L("Pendapatan dari karya ini", "Earnings from this work")}: ${formatCount(w.earningsCoins, lang)} ${t.coins}`}
                  </span>
                </div>
              ))
            )}
          </div>
          <h2 className="aks-section-title mt-10">{L("Analisis Tawaran & Job", "Job Offer Analysis")}</h2>
          <p className="aks-meta mt-1 font-semibold">{L("Per karya", "By work")}</p>
          <div className="aks-stagger aks-stagger-in mt-4 grid gap-3 md:grid-cols-2">
            {byWork.length === 0 ? (
              <p className="aks-meta">{L("Belum ada tawaran job.", "No job offers yet.")}</p>
            ) : (
              byWork.map((w) => {
                const r = acceptanceRate(w);
                return (
                  <div key={w.novelId} className="aks-card aks-card-pad">
                    <span className="block truncate font-reader text-[18px] font-bold text-ink dark:text-white">{w.title}</span>
                    <span className="aks-meta mt-2 block tabular-nums">
                      {`${L("Tawaran", "Offers")} ${formatCount(w.offers, lang)} · ${L("diterima", "accepted")} ${formatCount(w.accepted, lang)} · ${L("ditolak", "rejected")} ${formatCount(w.rejected, lang)} · ${L("menunggu", "pending")} ${formatCount(w.pending, lang)}${r === null ? "" : ` · ${r}% ${L("diterima", "accepted")}`}`}
                    </span>
                    <span className="aks-meta mt-1 block tabular-nums">
                      {`${L("Kontrak aktif", "Active contracts")} ${formatCount(w.contractsActive, lang)} · ${L("selesai", "completed")} ${formatCount(w.contractsCompleted, lang)}${w.lastOfferAt ? ` · ${L("tawaran terakhir", "last offer")} ${formatDate(w.lastOfferAt, lang)}` : ""}`}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
      <PayoutLinkCard />
    </div>
  );
}
