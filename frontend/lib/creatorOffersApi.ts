import { authFetch } from "./api";
import type { CreatorOffer } from "./creatorStudio";

interface ApiOffer {
  id: string;
  job_id: string;
  status: string;
  created_at: string;
  updated_at?: string;
  novel: { id: string; slug: string; title: string };
  price_coins?: number | null;
  proposed_price_coins?: number | null;
  proposed_revenue_percent?: number | null;
  revenue_share_percent?: number | null;
  scheme?: string | null;
}

const map = (o: ApiOffer): CreatorOffer => ({
  id: o.id,
  jobId: o.job_id,
  status: o.status,
  createdAt: o.created_at,
  updatedAt: o.updated_at ?? o.created_at,
  novel: o.novel,
  // Counter-offer VO mengalahkan terms job; cover bid memakai
  // price_coins bid itu sendiri.
  priceCoins: o.proposed_price_coins ?? o.price_coins ?? null,
  revenuePercent:
    o.proposed_revenue_percent ?? o.revenue_share_percent ?? null,
  scheme: o.scheme ?? null,
});

export interface CreatorOffersPage {
  offers: CreatorOffer[];
  total: number;
  pendingTotal: number;
}

async function fetchOffers(
  path: string,
  offset: number,
): Promise<CreatorOffersPage> {
  const data = await authFetch<{
    offers: ApiOffer[];
    total?: number;
    pending_total?: number;
  }>(`${path}?limit=100&offset=${offset}`);
  const offers = (data.offers ?? []).map(map);
  return {
    offers,
    total: data.total ?? offers.length,
    pendingTotal:
      data.pending_total ??
      offers.filter((o) => o.status === "pending").length,
  };
}

export function fetchMyCoverOffers(
  offset = 0,
): Promise<CreatorOffersPage> {
  return fetchOffers("/api/v1/me/cover-bids", offset);
}

export function fetchMyVoiceOffers(
  offset = 0,
): Promise<CreatorOffersPage> {
  return fetchOffers("/api/v1/me/audiobook-applications", offset);
}
