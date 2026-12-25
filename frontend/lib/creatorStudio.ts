// Shared Beranda|Pekerjaan|Statistik aggregation for creator
// studios without their own dashboard endpoint (Ilustrator, Voice
// Over). Pure + node-testable; fetchers live below the pure part
// only through lib/api authFetch (kept dynamic-free for tests by
// separating types from I/O in creatorOffersApi.ts).
export interface CreatorOffer {
  id: string;
  jobId: string;
  status: string; // pending|accepted|rejected|withdrawn
  createdAt: string;
  updatedAt: string;
  novel: { id: string; slug: string; title: string };
  /** Harga tawaranmu (koin) bila ada; VO counter mengalahkan
   * terms job, cover bid selalu harga bid. */
  priceCoins?: number | null;
  /** Bagi hasil % tawaranmu / terms job VO. */
  revenuePercent?: number | null;
  scheme?: string | null;
}

/** Sisipkan/perbarui satu tawaran tanpa dobel (bid/lamar baru
 * langsung masuk Penawaran + badge tanpa reload). Urutan:
 * terbaru di depan, sama seperti server. */
export function upsertOffer(
  offers: CreatorOffer[],
  next: CreatorOffer,
): CreatorOffer[] {
  const rest = offers.filter((o) => o.id !== next.id);
  return [next, ...rest].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
}

/** Gabung halaman berikutnya tanpa dobel id. */
export function mergeOfferPage(
  offers: CreatorOffer[],
  page: CreatorOffer[],
): CreatorOffer[] {
  const seen = new Set(offers.map((o) => o.id));
  return [...offers, ...page.filter((o) => !seen.has(o.id))];
}

export interface CreatorWork {
  novelId: string;
  title: string;
  status: string; // active|delivered|completed|cancelled|disputed
  earningsCoins: number;
  createdAt: string;
}

export interface OfferTotals {
  offers: number;
  pending: number;
  accepted: number;
  rejected: number;
  withdrawn: number;
  contractsActive: number;
  contractsCompleted: number;
}

export function offerTotals(
  offers: CreatorOffer[],
  works: CreatorWork[],
): OfferTotals {
  const count = (status: string) =>
    offers.filter((o) => o.status === status).length;
  return {
    offers: offers.length,
    pending: count("pending"),
    accepted: count("accepted"),
    rejected: count("rejected"),
    withdrawn: count("withdrawn"),
    contractsActive: works.filter(
      (w) => w.status === "active" || w.status === "delivered",
    ).length,
    contractsCompleted: works.filter((w) => w.status === "completed").length,
  };
}

export function acceptanceRate(t: {
  accepted: number;
  rejected: number;
}): number | null {
  const decided = t.accepted + t.rejected;
  return decided > 0 ? Math.round((t.accepted / decided) * 100) : null;
}

/** 30 Asia/Jakarta-ish day buckets ending at `now` (date strings
 *  from the earnings series when given, else trailing days). */
export function offerSeries30(
  offers: CreatorOffer[],
  dates: string[],
): { date: string; sent: number; accepted: number; rejected: number }[] {
  const day = (iso: string) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Jakarta",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(iso));
  return dates.map((date) => ({
    date,
    sent: offers.filter((o) => day(o.createdAt) === date).length,
    accepted: offers.filter(
      (o) => o.status === "accepted" && day(o.updatedAt) === date,
    ).length,
    rejected: offers.filter(
      (o) => o.status === "rejected" && day(o.updatedAt) === date,
    ).length,
  }));
}

export interface WorkAnalysis {
  novelId: string;
  title: string;
  earningsCoins: number;
  offers: number;
  pending: number;
  accepted: number;
  rejected: number;
  contractsActive: number;
  contractsCompleted: number;
  lastOfferAt: string | null;
}

/** Analisis per karya: earnings + offers grouped by novel. */
export function analyzeByWork(
  offers: CreatorOffer[],
  works: CreatorWork[],
): WorkAnalysis[] {
  const map = new Map<string, WorkAnalysis>();
  const row = (novelId: string, title: string) => {
    let r = map.get(novelId);
    if (!r) {
      r = {
        novelId,
        title,
        earningsCoins: 0,
        offers: 0,
        pending: 0,
        accepted: 0,
        rejected: 0,
        contractsActive: 0,
        contractsCompleted: 0,
        lastOfferAt: null,
      };
      map.set(novelId, r);
    }
    return r;
  };
  for (const w of works) {
    const r = row(w.novelId, w.title);
    r.earningsCoins += w.earningsCoins;
    if (w.status === "active" || w.status === "delivered")
      r.contractsActive += 1;
    if (w.status === "completed") r.contractsCompleted += 1;
  }
  for (const o of offers) {
    const r = row(o.novel.id, o.novel.title);
    r.offers += 1;
    if (o.status === "pending") r.pending += 1;
    if (o.status === "accepted") r.accepted += 1;
    if (o.status === "rejected") r.rejected += 1;
    if (!r.lastOfferAt || o.createdAt > r.lastOfferAt)
      r.lastOfferAt = o.createdAt;
  }
  return [...map.values()].sort(
    (a, b) =>
      b.earningsCoins - a.earningsCoins || b.offers - a.offers,
  );
}
