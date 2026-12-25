// Pure helpers for the contract-extras UI (deadline countdown,
// extension decision rights, history labels). Kept free of React/API
// imports so node --test can cover them directly; the component maps
// the structured results onto dictionary templates.

export interface DeadlineParts {
  overdue: boolean;
  days: number;
  hours: number;
  minutes: number;
}

/**
 * Split a signed remaining-seconds value (deadline_remaining_seconds
 * from GET .../history; negative = past the deadline) into whole
 * days/hours/minutes of its magnitude. Sub-minute magnitudes report
 * all zeros so the UI can say "under 1 minute" instead of "0m".
 */
export function deadlineParts(remainingSeconds: number): DeadlineParts {
  const overdue = remainingSeconds < 0;
  const totalMinutes = Math.floor(Math.abs(remainingSeconds) / 60);
  return {
    overdue,
    days: Math.floor(totalMinutes / (60 * 24)),
    hours: Math.floor((totalMinutes % (60 * 24)) / 60),
    minutes: totalMinutes % 60,
  };
}

/**
 * Remaining seconds for a deadline ISO string, recomputed locally so
 * the countdown stays honest between history refetches. Null when
 * there is no deadline or it does not parse.
 */
export function remainingSecondsUntil(
  deadlineAt: string | null,
  nowMs: number = Date.now(),
): number | null {
  if (!deadlineAt) return null;
  const at = new Date(deadlineAt).getTime();
  if (Number.isNaN(at)) return null;
  return Math.floor((at - nowMs) / 1000);
}

export interface ExtensionDecisionInput {
  status: string;
  requestedBy: string;
}

/**
 * Only the other party decides a deadline extension: the requester
 * never sees approve/reject for their own request, and a decided
 * request shows no buttons at all. Unknown viewer id (empty) hides
 * the buttons too — the backend 403 stays the backstop.
 */
export function canDecideExtension(
  extension: ExtensionDecisionInput,
  viewerId: string,
): boolean {
  return (
    extension.status === "pending" &&
    viewerId !== "" &&
    extension.requestedBy !== viewerId
  );
}

/** True while an extension request is still awaiting a decision. */
export function hasPendingExtension(
  extensions: readonly ExtensionDecisionInput[],
): boolean {
  return extensions.some((e) => e.status === "pending");
}

export type HistoryLabelKey =
  | "ctHistCreated"
  | "ctHistMilestoneDelivered"
  | "ctHistMilestoneAccepted"
  | "ctHistMilestoneRejected"
  | "ctHistPayment"
  | "ctHistExtensionRequested"
  | "ctHistExtensionApproved"
  | "ctHistExtensionRejected"
  | "ctHistEnded";

/**
 * Dictionary key for a history event kind, or null for kinds the UI
 * does not know yet (the backend's detail text is shown instead).
 * Ledger payments arrive as payment_<ledger kind>.
 */
export function historyLabelKey(kind: string): HistoryLabelKey | null {
  switch (kind) {
    case "created":
      return "ctHistCreated";
    case "milestone_delivered":
      return "ctHistMilestoneDelivered";
    case "milestone_accepted":
      return "ctHistMilestoneAccepted";
    case "milestone_rejected":
      return "ctHistMilestoneRejected";
    case "deadline_extension_requested":
      return "ctHistExtensionRequested";
    case "deadline_extension_approved":
      return "ctHistExtensionApproved";
    case "deadline_extension_rejected":
      return "ctHistExtensionRejected";
    case "ended":
      return "ctHistEnded";
    default:
      return kind.startsWith("payment_") ? "ctHistPayment" : null;
  }
}

/**
 * Chapter number embedded in a backend milestone detail
 * ("Bab 3 terkirim (1.200 kata)"), so EN mode can still name the
 * chapter without showing the Indonesian detail sentence.
 */
export function historyChapterNumber(detail: string): number | null {
  const match = /\bBab\s+(\d+)\b/.exec(detail);
  return match ? Number(match[1]) : null;
}
