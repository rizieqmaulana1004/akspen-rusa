"use client";

// "18+" pill on adult-story covers — same flat style as the rating
// badge (NovelCard), positioned by the caller via className
// (absolute right-2 top-2, or stacked under the rating pill).

import { useI18n } from "@/lib/i18n";

export function AdultBadge({ className = "" }: { className?: string }) {
  const { lang } = useI18n();
  return (
    <span
      role="img"
      aria-label={lang === "id" ? "Cerita dewasa 18+" : "Adult story 18+"}
      className={`aks-badge bg-navy-deeper/85 px-2 text-white ${className}`}
    >
      18+
    </span>
  );
}
