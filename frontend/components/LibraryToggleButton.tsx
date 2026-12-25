"use client";

// Add/remove-from-library toggle, shared by the quick-view modal and the
// novel detail page. Saved state comes from LibraryProvider (single
// cache); the button only flips after the API confirms, so a down API
// shows an error instead of fake saved state. Logged out it becomes a
// login link that returns to the current page.

import Link from "@/components/LocaleLink";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useLibrary } from "@/lib/library";
import type { Novel } from "@/lib/mock";

function BookmarkIcon({ filled }: { filled: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-5 w-5 shrink-0"
    >
      <path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4.5L5 21V4a1 1 0 0 1 1-1z" />
    </svg>
  );
}

// Secondary height (40) from the sizing system; the modal overrides
// to 44 via className so its footer buttons share one height.
const baseClass = "aks-btn-secondary";

export function LibraryToggleButton({
  novel,
  className = "",
  onNavigate,
  iconOnly = false,
  readLater = false,
}: {
  novel: Novel;
  className?: string;
  /** Social row: bookmark icon only, label in aria/title. */
  iconOnly?: boolean;
  /** Detail page: label reads Baca Nanti / Di Perpustakaan. */
  readLater?: boolean;
  /** Called when the logged-out login link is followed (e.g. close modal). */
  onNavigate?: () => void;
}) {
  const { t } = useI18n();
  const { user, loading: authLoading } = useAuth();
  const { isSaved, pending, toggle } = useLibrary();
  const pathname = usePathname();
  const [error, setError] = useState(false);

  if (!authLoading && !user) {
    return (
      <Link
        href={`/login?next=${encodeURIComponent(pathname)}`}
        onClick={onNavigate}
        aria-label={readLater ? t.readLater : t.addToLibrary}
        title={readLater ? t.readLater : t.addToLibrary}
        className={`${
          iconOnly
            ? "inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-ink/70 transition hover:text-ice-deep dark:text-white/70 dark:hover:text-ice-bright"
            : baseClass
        } ${className}`}
      >
        <BookmarkIcon filled={false} />
        {!iconOnly && (readLater ? t.readLater : t.libraryLoginPrompt)}
      </Link>
    );
  }

  const saved = isSaved(novel.slug);
  const busy = pending.has(novel.slug) || authLoading;

  async function onToggle() {
    setError(false);
    try {
      await toggle(novel);
    } catch {
      setError(true);
    }
  }

  return (
    <span className="inline-flex flex-col items-stretch gap-2">
      <button
        type="button"
        onClick={() => void onToggle()}
        disabled={busy}
        aria-pressed={saved}
        aria-label={saved ? t.inLibrary : readLater ? t.readLater : t.addToLibrary}
        title={saved ? t.inLibrary : readLater ? t.readLater : t.addToLibrary}
        className={`${
          iconOnly
            ? `inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full transition disabled:opacity-60 ${
                saved
                  ? "text-ice-deep dark:text-ice-bright"
                  : "text-ink/70 hover:text-ice-deep dark:text-white/70 dark:hover:text-ice-bright"
              }`
            : `${baseClass} ${
                saved
                  ? "border-ice bg-ice-soft text-ice-deep hover:text-ice-deep dark:border-ice/60 dark:bg-ice/15 dark:text-ice-bright dark:hover:text-ice-bright"
                  : ""
              }`
        } ${className}`}
      >
        <BookmarkIcon filled={saved} />
        {!iconOnly && (busy ? t.submitting : saved ? (readLater ? t.inLibraryShort : t.inLibrary) : readLater ? t.readLater : t.addToLibrary)}
      </button>
      {error && (
        <span role="alert" className="text-center text-[13px] font-semibold text-danger dark:text-danger-bright">
          {t.libraryToggleError}
        </span>
      )}
    </span>
  );
}
