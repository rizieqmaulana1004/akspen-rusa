"use client";

// Original-author plagiarism claim: quiet text action on the novel
// detail page (beside Laporkan) opening a modal form, plus the
// "Klaim Saya" status list under /pengaturan/klaim-plagiarisme.
// Staff accounts never see the claim action (console-only surface);
// the novel's own author cannot claim their own work. The server
// compares publication times and both works before deciding —
// takedown / earnings redirect are staff decisions, never client
// math.

import Link from "@/components/LocaleLink";
import { usePathname } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { formatAdminDate } from "@/components/AdminUi";
import { ErrorBox, inputClass, labelClass } from "@/components/MarketplaceUi";
import { ModalShell } from "@/components/ModalShell";
import {
  PlagiarismStatusBadge,
  safeHttpUrl,
} from "@/components/PlagiarismUi";
import { isAdminRole } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { withLocale } from "@/lib/locale";
import {
  fetchMyPlagiarismClaims,
  submitPlagiarismClaim,
  type PlagiarismClaim,
} from "@/lib/platformApi";

const quietActionClass =
  "inline-flex min-h-[44px] items-center text-sm font-semibold text-ink/55 underline-offset-4 transition hover:text-ice-deep hover:underline dark:text-white/55 dark:hover:text-ice-bright";

export function PlagiarismClaimButton({
  slug,
  title,
  authorId,
}: {
  /** Kept for caller compatibility; the claim route keys on slug. */
  novelId?: string;
  slug: string;
  title: string;
  authorId?: string;
}) {
  const { t } = useI18n();
  const { user } = useAuth();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [originalTitle, setOriginalTitle] = useState("");
  const [evidenceUrl, setEvidenceUrl] = useState("");
  const [originalNovelSlug, setOriginalNovelSlug] = useState("");
  const [evidenceExcerpt, setEvidenceExcerpt] = useState("");
  const [description, setDescription] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);

  // Staff work in the console only; authors cannot claim their own
  // novel. Everyone else (incl. logged-out, via login) may claim.
  if (isAdminRole(user?.role)) return null;
  if (user && authorId && user.id === authorId) return null;

  if (state === "sent") {
    return (
      <p role="status" className="text-sm font-semibold text-ice-deep dark:text-ice-bright">
        {`${t["plag.claimSentTitle"]}. `}
        <Link href="/pengaturan/klaim-plagiarisme" className="aks-link">
          {t["plag.myClaims"]}
        </Link>
      </p>
    );
  }

  if (!user) {
    return (
      <Link
        href={`/login?next=${encodeURIComponent(pathname)}`}
        className={quietActionClass}
      >
        {t["plag.claimButton"]}
      </Link>
    );
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (originalTitle.trim() === "") {
      setError(t["plag.claimTitleRequired"]);
      return;
    }
    // Backend: original_work_url must be https, and at least one
    // of URL / original novel slug / evidence excerpt is required.
    if (
      evidenceUrl.trim() !== "" &&
      !evidenceUrl.trim().toLowerCase().startsWith("https://")
    ) {
      setError(t["plag.claimUrlInvalid"]);
      return;
    }
    if (
      evidenceUrl.trim() === "" &&
      originalNovelSlug.trim() === "" &&
      evidenceExcerpt.trim() === ""
    ) {
      setError(t["plag.claimEvidenceRequired"]);
      return;
    }
    if (description.trim().length < 20) {
      setError(t["plag.claimDescriptionTooShort"]);
      return;
    }
    setState("sending");
    setError(null);
    try {
      await submitPlagiarismClaim({
        slug,
        originalTitle,
        evidenceUrl,
        originalNovelSlug,
        evidenceExcerpt,
        description,
      });
      setState("sent");
      setOpen(false);
    } catch {
      setState("idle");
      setError(t["plag.claimError"]);
    }
  }

  return (
    <>
      <span className="inline-flex flex-wrap items-center gap-x-4">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={quietActionClass}
        >
          {t["plag.claimButton"]}
        </button>
        <Link href="/pengaturan/klaim-plagiarisme" className={quietActionClass}>
          {t["plag.myClaims"]}
        </Link>
      </span>

      {open && (
        <ModalShell
          label={t["plag.claimTitle"]}
          onClose={() => setOpen(false)}
          closeDisabled={state === "sending"}
          panelClassName="max-w-lg"
        >
          <form onSubmit={onSubmit}>
            <p className="aks-kicker">{t["plag.nav"]}</p>
            <h2 className="aks-h2 mt-1.5">{t["plag.claimTitle"]}</h2>
            <p className="mt-2 text-sm leading-6 text-ink/70 dark:text-white/70">
              {t["plag.claimIntro"]}
            </p>
            <p className="aks-meta mt-3 font-semibold">
              {t["plag.claimForNovel"].replace("{title}", title)}
            </p>

            {error && (
              <div className="mt-4">
                <ErrorBox message={error} />
              </div>
            )}

            <div className="mt-4">
              <label className={labelClass} htmlFor="plag-original-title">
                {t["plag.originalTitleLabel"]}
              </label>
              <input
                id="plag-original-title"
                className={inputClass}
                value={originalTitle}
                maxLength={200}
                placeholder={t["plag.originalTitlePlaceholder"]}
                onChange={(event) => setOriginalTitle(event.target.value)}
                autoFocus
              />
            </div>
            <div className="mt-4">
              <label className={labelClass} htmlFor="plag-evidence-url">
                {t["plag.evidenceUrlLabel"]}
              </label>
              <input
                id="plag-evidence-url"
                className={inputClass}
                type="url"
                inputMode="url"
                value={evidenceUrl}
                maxLength={2048}
                placeholder={t["plag.evidenceUrlPlaceholder"]}
                onChange={(event) => setEvidenceUrl(event.target.value)}
              />
            </div>
            <div className="mt-4">
              <label className={labelClass} htmlFor="plag-original-slug">
                {t["plag.originalNovelSlugLabel"]}
              </label>
              <input
                id="plag-original-slug"
                className={inputClass}
                value={originalNovelSlug}
                maxLength={200}
                placeholder={t["plag.originalNovelSlugPlaceholder"]}
                onChange={(event) => setOriginalNovelSlug(event.target.value)}
              />
            </div>
            <div className="mt-4">
              <label className={labelClass} htmlFor="plag-evidence-excerpt">
                {t["plag.evidenceExcerptLabel"]}
              </label>
              <textarea
                id="plag-evidence-excerpt"
                className={inputClass}
                rows={3}
                maxLength={2000}
                value={evidenceExcerpt}
                placeholder={t["plag.evidenceExcerptPlaceholder"]}
                onChange={(event) => setEvidenceExcerpt(event.target.value)}
              />
            </div>
            <div className="mt-4">
              <label className={labelClass} htmlFor="plag-description">
                {t["plag.descriptionLabel"]}
              </label>
              <textarea
                id="plag-description"
                className={inputClass}
                rows={5}
                maxLength={5000}
                value={description}
                placeholder={t["plag.descriptionPlaceholder"]}
                onChange={(event) => setDescription(event.target.value)}
              />
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={state === "sending"}
                onClick={() => setOpen(false)}
                className="aks-btn-secondary"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                disabled={state === "sending"}
                className="aks-btn-primary"
              >
                {state === "sending" ? t.submitting : t["plag.claimSubmit"]}
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </>
  );
}

/** "Klaim Saya" — claim statuses under Pengaturan. */
export function PlagiarismMyClaims() {
  const { t, lang } = useI18n();
  const { user, loading } = useAuth();
  const [claims, setClaims] = useState<PlagiarismClaim[] | null>(null);
  const [error, setError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    setError(false);
    fetchMyPlagiarismClaims()
      .then((rows) => {
        if (!cancelled) setClaims(rows);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [user, reloadKey]);

  return (
    <div className="pb-10 pt-8">
      <p className="aks-kicker">{t["plag.nav"]}</p>
      <h1 className="aks-page-title mt-1.5">{t["plag.myClaimsTitle"]}</h1>
      <p className="aks-page-sub">{t["plag.myClaimsSubtitle"]}</p>

      {loading ? (
        <p className="aks-meta mt-8 font-semibold" aria-busy="true">
          {t.submitting}
        </p>
      ) : !user ? (
        <div className="aks-empty mt-8">
          <p className="aks-empty-title">{t["plag.loginToClaim"]}</p>
          <Link
            href={`/login?next=${encodeURIComponent(withLocale("/pengaturan/klaim-plagiarisme", lang))}`}
            className="aks-btn-primary mt-5"
          >
            {t.login}
          </Link>
        </div>
      ) : error ? (
        <div className="mt-6">
          <ErrorBox
            message={t["plag.myClaimsLoadError"]}
            onRetry={() => setReloadKey((key) => key + 1)}
          />
        </div>
      ) : claims === null ? (
        <p className="aks-meta mt-8 font-semibold" aria-busy="true">
          {t.submitting}
        </p>
      ) : claims.length === 0 ? (
        <div className="aks-empty mt-8">
          <p className="aks-empty-title">{t["plag.myClaimsEmpty"]}</p>
        </div>
      ) : (
        <div className="mt-6 border-b border-ink/10 dark:border-white/10">
          {claims.map((claim) => {
            const evidenceUrl = claim.evidenceUrl
              ? safeHttpUrl(claim.evidenceUrl)
              : null;
            return (
              <article
                key={claim.id}
                className="border-t border-ink/10 py-5 dark:border-white/10"
              >
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <PlagiarismStatusBadge status={claim.status} />
                  {claim.createdAt && (
                    <span className="aks-meta">
                      {formatAdminDate(claim.createdAt, lang)}
                    </span>
                  )}
                </div>
                <dl className="mt-3 grid gap-3 sm:grid-cols-2 sm:gap-8">
                  <div className="min-w-0">
                    <dt className="aks-stat-label">{t["plag.claimAgainst"]}</dt>
                    <dd className="mt-1 break-words font-semibold text-ink dark:text-white">
                      {claim.novel.slug ? (
                        <Link
                          href={`/novel/${claim.novel.id || claim.novel.slug}`}
                          className="underline-offset-4 hover:text-ice-deep hover:underline dark:hover:text-ice-bright"
                        >
                          {claim.novel.title || claim.novel.slug}
                        </Link>
                      ) : (
                        claim.novel.title || "—"
                      )}
                      {claim.novel.authorName && (
                        <span className="aks-meta block font-normal">
                          {claim.novel.authorName}
                        </span>
                      )}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="aks-stat-label">
                      {t["plag.originalTitleLabel"]}
                    </dt>
                    <dd className="mt-1 break-words font-semibold text-ink dark:text-white">
                      {claim.originalTitle || "—"}
                    </dd>
                  </div>
                </dl>
                {claim.originalNovelSlug && (
                  <p className="mt-2 text-sm">
                    <span className="font-semibold text-ink dark:text-white">
                      {`${t["plag.originalNovelSlugLabel"]}: `}
                    </span>
                    <Link
                      href={`/novel/${claim.originalNovelId || claim.originalNovelSlug}`}
                      className="aks-link break-all"
                    >
                      {claim.originalNovelSlug}
                    </Link>
                  </p>
                )}
                {claim.evidenceExcerpt && (
                  <blockquote className="mt-3 max-w-3xl whitespace-pre-wrap break-words border-l-2 border-ink/15 py-1 pl-4 font-reader text-[15px] leading-7 text-ink/85 dark:border-white/15 dark:text-white/85">
                    {claim.evidenceExcerpt}
                  </blockquote>
                )}
                {claim.description && (
                  <p className="mt-3 max-w-3xl whitespace-pre-wrap break-words text-sm leading-6 text-ink/85 dark:text-white/85">
                    {claim.description}
                  </p>
                )}
                {claim.evidenceUrl && (
                  <p className="mt-2 text-sm">
                    <span className="font-semibold text-ink dark:text-white">
                      {`${t["plag.evidenceUrl"]}: `}
                    </span>
                    {evidenceUrl ? (
                      <a
                        href={evidenceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="aks-link break-all"
                      >
                        {claim.evidenceUrl}
                      </a>
                    ) : (
                      <span className="break-all text-ink/70 dark:text-white/70">
                        {claim.evidenceUrl}
                      </span>
                    )}
                  </p>
                )}
                {claim.decisionReason && (
                  <p className="mt-3 max-w-3xl border-l-2 border-ice-deep/50 py-1 pl-4 text-sm leading-6 text-ink/85 dark:border-ice-bright/50 dark:text-white/85">
                    <span className="font-semibold">
                      {`${t["plag.recordedReason"]}: `}
                    </span>
                    {claim.decisionReason}
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
