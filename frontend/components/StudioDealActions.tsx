"use client";

// Dispute + rating actions shared by cover contracts and audiobook
// projects. Dispute freezes escrow until staff resolve; rating
// opens once the deal is completed or cancelled.

import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import {
  disputeAudiobookProject,
  disputeCoverContract,
  rateStudioDeal,
} from "@/lib/studio";
import { secondaryButtonClass } from "./MarketplaceUi";

export function StudioDealActions({
  refType,
  id,
  status,
  onChanged,
}: {
  refType: "cover_contract" | "audiobook_project";
  id: string;
  status: string;
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [stars, setStars] = useState(5);
  const [rated, setRated] = useState(false);

  async function onDispute() {
    const reason = window.prompt(t.studioDisputePrompt);
    if (!reason || reason.trim().length < 3) return;
    setBusy(true);
    try {
      if (refType === "cover_contract") {
        await disputeCoverContract(id, reason.trim());
      } else {
        await disputeAudiobookProject(id, reason.trim());
      }
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  async function onRate() {
    setBusy(true);
    try {
      await rateStudioDeal(refType, id, stars);
      setRated(true);
    } catch {
      setRated(true); // already rated counts as done from the user's side
    } finally {
      setBusy(false);
    }
  }

  if (status === "disputed") {
    return (
      <p className="mt-3 text-sm font-semibold text-ice-deep dark:text-ice-bright" role="status">
        {t.studioDisputed}
      </p>
    );
  }
  if (status === "completed" || status === "cancelled") {
    if (rated) return null;
    return (
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="text-sm font-semibold text-ink/70 dark:text-white/70">
          {t.studioRatePartner}
          <select
            value={stars}
            onChange={(e) => setStars(Number(e.target.value))}
            className="ml-2 min-h-[44px] rounded-xl border border-ice-deep/25 bg-white px-2 font-semibold text-ink dark:border-white/20 dark:bg-graphite dark:text-white"
            aria-label={t.studioRatePrompt}
          >
            {[5, 4, 3, 2, 1].map((value) => (
              <option key={value} value={value}>
                {`${value} ★`}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={busy}
          onClick={() => void onRate()}
          className={secondaryButtonClass}
        >
          {t.studioRatePartner}
        </button>
      </div>
    );
  }
  return (
    <div className="mt-3">
      <button
        type="button"
        disabled={busy}
        onClick={() => void onDispute()}
        className={secondaryButtonClass}
      >
        {t.studioDispute}
      </button>
    </div>
  );
}
