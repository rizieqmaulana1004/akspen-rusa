"use client";

// Daily check-in card — the one check-in claim UI, reused on the
// coins page (Beli Koin top + Event section) since Maulana moved it
// out of the profile dropdown. Claim logic stays in lib/auth
// (checkIn/checkedInToday, one backend core shared with streak).

import { useState } from "react";
import { useAuth } from "@/lib/auth";
import { checkInToast } from "@/lib/checkInToast";
import { formatCount, useI18n } from "@/lib/i18n";

export function DailyCheckIn({
  onCheckedIn,
  className = "",
}: {
  /** Called after a successful claim (e.g. to refetch the streak). */
  onCheckedIn?: () => void;
  className?: string;
}) {
  const { t, lang } = useI18n();
  const { checkIn, checkedInToday } = useAuth();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  async function onCheckIn() {
    setBusy(true);
    setMessage(null);
    setFailed(false);
    try {
      const result = await checkIn();
      setMessage(
        checkInToast(
          result.granted,
          { done: t.checkInDone, already: t.checkInAlready, coins: t.coins },
          (n) => formatCount(n, lang),
        ),
      );
      onCheckedIn?.();
    } catch {
      setFailed(true);
      setMessage(t.checkInError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-label={t["cn.checkInTitle"]}
      className={`aks-card aks-card-pad flex flex-wrap items-center gap-x-5 gap-y-3 ${className}`}
    >
      <span
        aria-hidden="true"
        className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-5 w-5"
        >
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M8 3v4M16 3v4M3 10h18M9 16l2 2 4-4" />
        </svg>
      </span>
      <div className="min-w-0 flex-1 basis-56">
        <h2 className="aks-h3">
          {t["cn.checkInTitle"]}
        </h2>
        <p className="aks-meta mt-0.5">
          {checkedInToday ? t.checkInAlready : t.checkInHint}
        </p>
        {message && (
          <p
            role={failed ? "alert" : "status"}
            className={`mt-1.5 text-sm font-semibold ${
              failed
                ? "text-danger dark:text-danger-bright"
                : "text-success dark:text-success-bright"
            }`}
          >
            {message}
          </p>
        )}
      </div>
      <button
        type="button"
        disabled={busy || checkedInToday}
        onClick={() => void onCheckIn()}
        className="aks-btn-primary shrink-0"
      >
        {busy ? t.submitting : checkedInToday ? t.checkInAlready : t.checkIn}
      </button>
    </section>
  );
}
