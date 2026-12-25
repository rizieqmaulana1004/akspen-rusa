"use client";

// Synopsis with a real ellipsis + expand affordance. Short synopses
// render whole with no button; long ones clamp to a few lines and
// offer "Baca selengkapnya" / "Tutup" instead of dumping a wall of
// text (quick-view modal) or truncating silently (detail page).

import { useId, useState } from "react";
import { useI18n } from "@/lib/i18n";

export function SynopsisText({
  text,
  clampClass = "line-clamp-4",
  className = "",
  /** Roughly how much text fits the clamp; below this, no toggle. */
  expandThreshold = 320,
}: {
  text: string;
  clampClass?: string;
  className?: string;
  expandThreshold?: number;
}) {
  const { lang } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const regionId = useId();
  const trimmed = text.trim();
  const needsToggle = trimmed.length > expandThreshold;

  return (
    <div>
      <p
        id={regionId}
        className={`whitespace-pre-line break-words ${expanded || !needsToggle ? "" : clampClass} ${className}`}
      >
        {trimmed}
      </p>
      {needsToggle && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={regionId}
          onClick={() => setExpanded((v) => !v)}
          className="mt-1.5 inline-flex min-h-[44px] items-center text-sm font-semibold text-ice-deep underline-offset-4 transition hover:underline dark:text-ice-bright"
        >
          {expanded
            ? lang === "id"
              ? "Tutup"
              : "Show less"
            : lang === "id"
              ? "Baca selengkapnya"
              : "Read more"}
          <span aria-hidden="true" className="ml-1">
            {expanded ? " ↑" : " ↓"}
          </span>
        </button>
      )}
    </div>
  );
}
