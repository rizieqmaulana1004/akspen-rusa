// Open-case badge counts per admin console section. Pure module
// so the dedupe rule is unit-tested: every case counts ONCE in
// the Moderasi group total. Open abuse flags badge only
// "anti-abuse" (exact count from the dashboard totals) — they
// used to also be added into "holds" (the Hold & Flag section
// lists them too), so 32 flags showed as a 64 group badge.
// "holds" now counts unreleased dispute holds only.

export interface AdminBadgeCounts {
  reports?: number;
  disputes?: number;
  holds?: number;
  "anti-abuse"?: number;
  payouts?: number;
  plagiarism?: number;
  chat?: number;
  "post-reports"?: number;
}

export interface AdminBadgeSources {
  /** GET /admin/dashboard totals; null when that fetch failed. */
  dashboard: {
    reportsOpen: number;
    disputesOpen: number;
    abuseFlagsOpen: number;
  } | null;
  /** Unreleased dispute holds from GET /admin/overview; null on failure. */
  disputeHolds: number | null;
  /** Pending payout count; null on failure. */
  payoutsPending: number | null;
  /** Open plagiarism cases; null on failure. */
  plagiarismOpen: number | null;
  /** Unread support-chat messages; null/absent on failure. */
  chatUnread?: number | null;
  /** Open community post reports; null/absent on failure. */
  postReportsOpen?: number | null;
}

export function computeAdminBadges(
  sources: AdminBadgeSources,
): AdminBadgeCounts {
  const badges: AdminBadgeCounts = {};
  const put = (key: keyof AdminBadgeCounts, value: number | null) => {
    if (value !== null && value > 0) badges[key] = value;
  };
  if (sources.dashboard) {
    put("reports", sources.dashboard.reportsOpen);
    put("disputes", sources.dashboard.disputesOpen);
    put("anti-abuse", sources.dashboard.abuseFlagsOpen);
  }
  put("holds", sources.disputeHolds);
  put("payouts", sources.payoutsPending);
  put("plagiarism", sources.plagiarismOpen);
  put("chat", sources.chatUnread ?? null);
  put("post-reports", sources.postReportsOpen ?? null);
  return badges;
}
