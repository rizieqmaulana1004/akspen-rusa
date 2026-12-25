"use client";

// Plain-language rendering of one abuse flag: label, severity,
// signal lines, related accounts by name, recommendation. Used by
// every staff surface so raw detector JSON/UUIDs never show.

import {
  deviceDetailRows,
  explainAbuseFlag,
  type DeviceDetail,
} from "@/lib/abuseFlagExplain";
import { useI18n } from "@/lib/i18n";

export interface RelatedAccountName {
  id: string;
  displayName: string;
  email: string;
}

export function AbuseFlagExplain({
  reason,
  evidence,
  riskScore,
  relatedAccounts,
  deviceDetail,
  showLabel = true,
}: {
  reason: string;
  evidence: string;
  riskScore: number;
  relatedAccounts?: RelatedAccountName[];
  deviceDetail?: DeviceDetail | null;
  showLabel?: boolean;
}) {
  const { lang } = useI18n();
  const ex = explainAbuseFlag(reason, evidence, riskScore, lang === "en" ? "en" : "id");
  const tone =
    ex.severity === "high"
      ? "bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-200"
      : ex.severity === "medium"
        ? "bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-200"
        : "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright";
  const related = (relatedAccounts ?? []).filter(
    (a) => a.displayName || a.email,
  );
  return (
    <div className="mt-1.5">
      {showLabel && (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <strong className="font-semibold text-ink dark:text-white">{`${ex.label} `}</strong>
          <span className={`aks-badge normal-case tracking-normal ${tone}`}>
            {lang === "en"
              ? `Severity ${ex.severityLabel} · risk ${riskScore}`
              : `Keparahan ${ex.severityLabel} · risiko ${riskScore}`}
          </span>
        </p>
      )}
      <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-sm leading-6 text-ink/85 dark:text-white/85">
        {ex.lines.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ul>
      {related.length > 0 && (
        <p className="mt-2 text-sm leading-6 text-ink/85 dark:text-white/85">
          <span className="font-semibold">
            {lang === "en" ? "Related accounts: " : "Akun terkait: "}
          </span>
          {related
            .map((a) =>
              a.displayName && a.email
                ? `${a.displayName} (${a.email})`
                : a.displayName || a.email,
            )
            .join(", ")}
        </p>
      )}
      {deviceDetail && <DeviceDetailLines detail={deviceDetail} />}
      <p className="mt-1.5 text-sm leading-6 text-ink/65 dark:text-white/65">
        {ex.recommendation}
      </p>
    </div>
  );
}

export function DeviceDetailLines({ detail }: { detail: DeviceDetail }) {
  const { lang } = useI18n();
  const en = lang === "en";
  const rows = deviceDetailRows(detail, en ? "en" : "id");
  if (rows.length === 0) return null;
  return (
    <dl className="mt-2 space-y-1 text-sm leading-6">
      {rows.map(([k, v]) => (
        <div key={k} className="flex flex-wrap gap-x-2">
          <dt className="font-semibold text-ink dark:text-white">{k}:</dt>
          <dd className="min-w-0 break-all text-ink/85 dark:text-white/85">{v}</dd>
        </div>
      ))}
      {!detail.rawAvailable && (
        <p className="text-ink/60 dark:text-white/60">
          {en
            ? "Raw IP/device for older flags was not stored (hash only); new activity records it encrypted for staff."
            : "IP/perangkat mentah flag lama tidak tersimpan (hanya hash); aktivitas baru dicatat terenkripsi untuk staff."}
        </p>
      )}
    </dl>
  );
}
