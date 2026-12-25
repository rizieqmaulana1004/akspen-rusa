"use client";

// Shared anti-plagiarism UI bits: localized status/source labels,
// status badge, and the flat similarity bar. Used by the admin case
// queue (PlagiarismAdminSection) and the author claim surfaces
// (PlagiarismClaim). Editorial calm: flat ice blue, semibold,
// radius 8, no gradients.

import { AdminBadge, type AdminBadgeTone } from "@/components/AdminUi";
import { useI18n, type Dict } from "@/lib/i18n";

export function plagiarismStatusLabel(t: Dict, status: string): string {
  switch (status.toLowerCase()) {
    case "open":
      return t["plag.statusOpen"];
    case "reviewing":
    case "under_review":
    case "in_review":
      return t["plag.statusReviewing"];
    case "confirmed":
      return t["plag.statusConfirmed"];
    case "rejected":
    case "dismissed":
      return t["plag.statusRejected"];
    default:
      return status;
  }
}

export function plagiarismStatusTone(status: string): AdminBadgeTone {
  switch (status.toLowerCase()) {
    case "open":
      return "ice";
    case "reviewing":
    case "under_review":
    case "in_review":
      return "navy";
    case "confirmed":
      return "red";
    default:
      return "muted";
  }
}

export function PlagiarismStatusBadge({ status }: { status: string }) {
  const { t } = useI18n();
  if (!status) return null;
  return (
    <AdminBadge
      label={plagiarismStatusLabel(t, status)}
      tone={plagiarismStatusTone(status)}
    />
  );
}

export function plagiarismSourceLabel(t: Dict, source: string): string {
  switch (source.toLowerCase()) {
    case "auto_publish":
    case "auto_scan":
    case "detection":
    case "detected":
    case "automatic":
      return t["plag.sourceDetection"];
    case "claim":
    case "author_claim":
      return t["plag.sourceClaim"];
    default:
      return source;
  }
}

/** "87%" from a 0..1 fraction; one decimal below 10% stays honest. */
export function similarityPercent(similarity: number): string {
  const percent = similarity * 100;
  return `${percent >= 10 || Number.isInteger(percent) ? Math.round(percent) : percent.toFixed(1)}%`;
}

/**
 * Similarity score with a flat ice bar. Null renders the honest
 * "no score yet" note instead of a fabricated 0%.
 */
export function SimilarityMeter({
  similarity,
  compact = false,
}: {
  similarity: number | null;
  compact?: boolean;
}) {
  const { t } = useI18n();
  if (similarity === null) {
    return <span className="aks-meta font-semibold">{t["plag.similarityUnknown"]}</span>;
  }
  const percent = similarityPercent(similarity);
  return (
    <span
      className={`inline-flex items-center gap-2 ${compact ? "" : "w-full max-w-[220px]"}`}
      role="img"
      aria-label={`${t["plag.similarity"]} ${percent}`}
    >
      <span
        aria-hidden="true"
        className={`h-1.5 overflow-hidden rounded-full bg-ink/[0.08] dark:bg-white/[0.1] ${compact ? "w-14" : "flex-1"}`}
      >
        <span
          className={`block h-full rounded-full ${
            similarity >= 0.8
              ? "bg-danger dark:bg-danger-bright"
              : "bg-ice-calm dark:bg-ice"
          }`}
          style={{ width: `${Math.max(2, Math.round(similarity * 100))}%` }}
        />
      </span>
      <span className="text-sm font-semibold tabular-nums text-ink dark:text-white">
        {` ${percent}`}
      </span>
    </span>
  );
}

/** Only http(s) evidence links become anchors (never javascript:). */
export function safeHttpUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}
