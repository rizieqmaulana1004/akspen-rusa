// Writer offer badge semantics, one source for the Studio gate
// and Studio Penulis (audit 2026-12-24): the badge counts only
// what is waiting on the AUTHOR's decision —
//   fanfic: incoming pending + outgoing countered (my turn;
//           incoming countered waits on the other side),
//   editor/translator jobs: pending bids on own open jobs
//           (marketplace bid_count is already pending-only),
//   cover jobs: pendingBidCount on own open jobs,
//   audiobook jobs: pendingApplicationCount on own open jobs,
//   adaptation offers: incoming pending (author decides;
//           incoming countered waits on the creator).
// Callers pass only their own jobs; counting lives here so the
// gate and the writer studio can never drift apart again.

export interface FanficOfferLike {
  direction: string;
  status: string;
}

/** Fanfic offer waiting on this author's decision. */
export function isFanficMyTurn(offer: FanficOfferLike): boolean {
  return (
    (offer.direction === "incoming" && offer.status === "pending") ||
    (offer.direction === "outgoing" && offer.status === "countered")
  );
}

export interface WriterOfferCounts {
  fanfic: number;
  adaptation: number;
  market: number;
  cover: number;
  audio: number;
  /** Job bids awaiting the author (gate "Pekerjaan" badge). */
  jobs: number;
  /** Everything awaiting the author (Studio Penulis badge). */
  total: number;
}

export function countWriterOffers(input: {
  fanfic?: readonly FanficOfferLike[];
  adaptationOffers?: readonly FanficOfferLike[];
  marketJobs?: readonly { status: string; bidCount: number }[];
  coverJobs?: readonly { status: string; pendingBidCount: number }[];
  audioJobs?: readonly {
    status: string;
    pendingApplicationCount: number;
  }[];
}): WriterOfferCounts {
  const fanfic = (input.fanfic ?? []).filter(isFanficMyTurn).length;
  const adaptation = (input.adaptationOffers ?? []).filter(
    (offer) => offer.direction === "incoming" && offer.status === "pending",
  ).length;
  const market = (input.marketJobs ?? [])
    .filter((job) => job.status === "open")
    .reduce((sum, job) => sum + Math.max(0, job.bidCount), 0);
  const cover = (input.coverJobs ?? [])
    .filter((job) => job.status === "open")
    .reduce((sum, job) => sum + Math.max(0, job.pendingBidCount), 0);
  const audio = (input.audioJobs ?? [])
    .filter((job) => job.status === "open")
    .reduce(
      (sum, job) => sum + Math.max(0, job.pendingApplicationCount),
      0,
    );
  const jobs = market + cover + audio;
  return {
    fanfic,
    adaptation,
    market,
    cover,
    audio,
    jobs,
    total: jobs + fanfic + adaptation,
  };
}

/**
 * Author-facing offers destination. Cover/audio bids and
 * contracts are decided in Studio Penulis tab Penawaran — never
 * by sending a pure author into the illustrator/voice studio,
 * whose role gate would bounce them back to the gateway.
 */
export function writerOffersHref(
  part?: "fanfic" | "cover" | "audio",
  params?: Record<string, string>,
): string {
  const query = new URLSearchParams({ tab: "offers" });
  if (part) query.set("part", part);
  for (const [key, value] of Object.entries(params ?? {})) {
    query.set(key, value);
  }
  return `/studio/writer?${query.toString()}`;
}
