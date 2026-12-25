// frontend/lib/illustratorApi.ts — cover-contract fetch with the
// brief/deadline/revision fields the illustrator queue shows.
//
// lib/studio.ts fetchMyCoverContracts maps the base contract; this
// reads the same endpoint with the extra fields the backend now
// exposes (brief, style_notes, deadline_at, revisions_included,
// revision_count, reject_reason). Older backends omit them and the
// mapping degrades to empty/null — the UI then simply does not show
// a brief/deadline instead of inventing one.

import { authFetch, resolveCoverUrl } from "./api";
import type { IllustratorContract } from "./illustratorStudio";
import type { CoverJob } from "./studio";
import {
  toCoverSketch,
  type ApiCoverSketch,
} from "./roleWorkflows";

interface ApiPerson {
  id: string;
  display_name: string;
}

interface ApiIllustratorContract {
  id: string;
  job_id: string;
  writer: ApiPerson;
  illustrator: ApiPerson;
  novel: {
    id: string;
    slug: string;
    title: string;
    language: string;
    cover_url?: string | null;
  };
  price_coins?: number | null;
  escrow?: {
    total?: number | null;
    released?: number | null;
    refunded?: number | null;
    held?: number | null;
  } | null;
  platform_fee_percent?: number | null;
  status: string;
  brief?: string | null;
  style_notes?: string | null;
  deadline_at?: string | null;
  revisions_included?: number | null;
  revision_count?: number | null;
  reject_reason?: string | null;
  delivered_cover_url?: string | null;
  delivered_cover_preview_url?: string | null;
  cover_preview_watermarked?: boolean | null;
  sketch?: ApiCoverSketch | null;
  created_at: string;
}

function toIllustratorContract(
  api: ApiIllustratorContract,
): IllustratorContract {
  return {
    id: api.id,
    jobId: api.job_id,
    writer: { id: api.writer.id, displayName: api.writer.display_name },
    illustrator: {
      id: api.illustrator.id,
      displayName: api.illustrator.display_name,
    },
    novel: {
      id: api.novel.id,
      slug: api.novel.slug,
      title: api.novel.title,
      language: api.novel.language,
      coverUrl: resolveCoverUrl(api.novel.cover_url),
    },
    priceCoins: api.price_coins ?? 0,
    escrow: {
      total: api.escrow?.total ?? 0,
      released: api.escrow?.released ?? 0,
      refunded: api.escrow?.refunded ?? 0,
      held: api.escrow?.held ?? 0,
    },
    status: api.status,
    // Final URL: the server redacts this for the writer until the
    // contract completes; we pass through exactly what it sends.
    deliveredCoverUrl: resolveCoverUrl(api.delivered_cover_url),
    deliveredCoverPreviewUrl: api.delivered_cover_preview_url ?? null,
    coverPreviewWatermarked: Boolean(api.cover_preview_watermarked),
    sketch: toCoverSketch(api.sketch),
    createdAt: api.created_at,
    brief: api.brief ?? "",
    styleNotes: api.style_notes ?? "",
    deadlineAt: api.deadline_at ?? null,
    revisionsIncluded: api.revisions_included ?? 0,
    revisionCount: api.revision_count ?? 0,
    rejectReason: api.reject_reason ?? "",
    platformFeePercent: api.platform_fee_percent ?? 0,
  };
}

export async function fetchIllustratorContracts(): Promise<
  IllustratorContract[]
> {
  const data = await authFetch<{ contracts: ApiIllustratorContract[] }>(
    "/api/v1/me/cover-contracts",
  );
  return (data.contracts ?? []).map(toIllustratorContract);
}

/** Cover job plus the writer's deadline/revision terms (000033). */
export interface CoverJobDetailed extends CoverJob {
  deadlineDays: number | null;
  revisionsIncluded: number;
}

interface ApiCoverJobDetailed {
  id: string;
  writer: ApiPerson;
  novel: ApiIllustratorContract["novel"];
  brief?: string | null;
  style_notes?: string | null;
  budget_coins?: number | null;
  deadline_days?: number | null;
  revisions_included?: number | null;
  status: string;
  bid_count?: number | null;
  pending_bid_count?: number | null;
  created_at: string;
}

function toCoverJobDetailed(api: ApiCoverJobDetailed): CoverJobDetailed {
  const statuses = ["open", "filled", "cancelled", "completed"] as const;
  return {
    id: api.id,
    writer: { id: api.writer.id, displayName: api.writer.display_name },
    novel: {
      id: api.novel.id,
      slug: api.novel.slug,
      title: api.novel.title,
      language: api.novel.language,
      coverUrl: resolveCoverUrl(api.novel.cover_url),
    },
    brief: api.brief ?? "",
    styleNotes: api.style_notes ?? "",
    budgetCoins: api.budget_coins ?? 0,
    status: (statuses as readonly string[]).includes(api.status)
      ? (api.status as CoverJob["status"])
      : "open",
    bidCount: api.bid_count ?? 0,
    pendingBidCount: api.pending_bid_count ?? 0,
    createdAt: api.created_at,
    deadlineDays: api.deadline_days ?? null,
    revisionsIncluded: api.revisions_included ?? 0,
  };
}

export interface CoverJobsPage {
  jobs: CoverJobDetailed[];
  total: number;
}

/** Open jobs by default; `mine` returns the writer's own cover
 * jobs. Total disertakan supaya limit tidak memotong diam-diam. */
export async function fetchCoverJobsDetailedPage(
  mine = false,
  offset = 0,
): Promise<CoverJobsPage> {
  const params = new URLSearchParams();
  if (mine) params.set("mine", "1");
  params.set("limit", "100");
  params.set("offset", String(offset));
  const data = await authFetch<{ jobs: ApiCoverJobDetailed[]; total?: number }>(
    `/api/v1/cover-jobs?${params.toString()}`,
  );
  const jobs = (data.jobs ?? []).map(toCoverJobDetailed);
  return { jobs, total: data.total ?? jobs.length };
}

export async function fetchCoverJobsDetailed(
  mine = false,
): Promise<CoverJobDetailed[]> {
  return (await fetchCoverJobsDetailedPage(mine)).jobs;
}
