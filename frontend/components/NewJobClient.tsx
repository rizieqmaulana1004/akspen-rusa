"use client";

// Post-a-job form. Novel is picked from the author's own novels
// (dropdown, never a hand-typed slug). Editor jobs force revenue_share.
// Client validation mirrors the server contract; server error codes are
// shown readably via marketplaceErrorMessage.

import { useRouter } from "next/navigation";
import { useStudioHost } from "@/components/useStudioHost";
import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import {
  MARKET_LANGUAGES,
  createJob,
  type JobType,
  type Scheme,
} from "@/lib/marketplace";
import {
  LoginPrompt,
  inputClass,
  labelClass,
  languageName,
  marketplaceErrorMessage,
  primaryButtonClass,
} from "./MarketplaceUi";
import { PendingLink } from "./PendingLink";
import { SkeletonLines } from "@/components/LogoLoader";
import { fetchMyNovels, type StudioNovel } from "@/lib/studio";
import { fetchPublicProfile } from "@/lib/platformApi";
import Link from "@/components/LocaleLink";

export function NewJobClient() {
  const { t, lang } = useI18n();
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const { href: localizedHref } = useStudioHost();

  const [novelSlug, setNovelSlug] = useState("");
  const [type, setType] = useState<JobType>("translation");
  const [scheme, setScheme] = useState<Scheme>("direct");
  const [targetLanguage, setTargetLanguage] = useState("");
  const [price, setPrice] = useState("");
  const [percent, setPercent] = useState("");
  const [retainer, setRetainer] = useState("");
  const [chaptersCount, setChaptersCount] = useState("");
  const [description, setDescription] = useState("");
  const [deadlineDays, setDeadlineDays] = useState("");
  const [revisionsIncluded, setRevisionsIncluded] = useState("2");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [myNovels, setMyNovels] = useState<StudioNovel[] | null>(null);
  const [novelsError, setNovelsError] = useState(false);
  const [novelsReload, setNovelsReload] = useState(0);
  // Rekrut langsung dari tab Talenta: ?talent=<id>&role=<capability>.
  const [talentId, setTalentId] = useState("");
  const [talentRole, setTalentRole] = useState("");
  const [talentName, setTalentName] = useState("");
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const talent = params.get("talent") ?? "";
    const role = params.get("role") ?? "";
    setTalentId(talent);
    setTalentRole(role);
    if (role === "editor") {
      setType("editor");
      setScheme("revenue_share");
    } else if (role === "translator") {
      setType("translation");
    }
    if (talent) {
      let cancelled = false;
      fetchPublicProfile(talent)
        .then((profile) => {
          if (!cancelled) setTalentName(profile.displayName);
        })
        .catch(() => undefined);
      return () => {
        cancelled = true;
      };
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    setNovelsError(false);
    fetchMyNovels()
      .then((novels) => {
        if (cancelled) return;
        setMyNovels(novels);
        // Preselect ?novel=<slug> when it is one of mine, else the first.
        const wanted = new URLSearchParams(window.location.search).get("novel");
        setNovelSlug((prev) =>
          prev && novels.some((n) => n.slug === prev)
            ? prev
            : (novels.find((n) => n.slug === wanted)?.slug ?? novels[0]?.slug ?? ""),
        );
      })
      .catch(() => {
        if (!cancelled) setNovelsError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [user, novelsReload]);

  if (authLoading) {
    return (
      <div className="mx-auto max-w-2xl py-14" aria-label={t.mpLoading}>
        <div aria-hidden="true" className="aks-skeleton h-10 w-2/3" />
        <div aria-hidden="true" className="aks-skeleton mt-5 h-48" />
        <p className="mt-6 text-center font-semibold text-ink/60 dark:text-white/60">{t.mpLoading}</p>
      </div>
    );
  }
  if (!user) {
    // Pertahankan ?talent= melewati login supaya rekrut tidak hilang.
    const next =
      typeof window !== "undefined"
        ? `${window.location.pathname}${window.location.search}`
        : "/marketplace/new";
    return <LoginPrompt redirect next={next} />;
  }

  function onTypeChange(next: JobType) {
    setType(next);
    // Editors stay responsible while the novel is ongoing → revenue share.
    if (next === "editor") setScheme("revenue_share");
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const slug = novelSlug.trim();
    if (!slug) return setError(t.mpErrSlug);
    if (!description.trim()) {
      return setError(
        lang === "id"
          ? "Deskripsi wajib diisi — jelaskan kebutuhanmu untuk pelamar."
          : "Description is required — tell applicants what you need.",
      );
    }
    if (type === "translation" && !targetLanguage) return setError(t.mpErrTargetLang);

    const chapters = Number(chaptersCount);
    if (!Number.isInteger(chapters) || chapters < 1) return setError(t.mpErrChapters);

    const input: Parameters<typeof createJob>[0] = {
      novelSlug: slug,
      type,
      scheme,
      chaptersCount: chapters,
      description,
      ...(talentId ? { invitedTalentId: talentId } : {}),
    };
    if (type === "translation") input.targetLanguage = targetLanguage;
    if (deadlineDays.trim() !== "") {
      const value = Number(deadlineDays);
      if (!Number.isInteger(value) || value < 1 || value > 365) {
        return setError(lang === "id" ? "Tenggat harus 1–365 hari." : "Deadline must be 1–365 days.");
      }
      input.deadlineDays = value;
    }
    if (revisionsIncluded.trim() !== "") {
      const value = Number(revisionsIncluded);
      if (!Number.isInteger(value) || value < 0 || value > 20) {
        return setError(lang === "id" ? "Revisi termasuk harus 0–20." : "Included revisions must be 0–20.");
      }
      input.revisionsIncluded = value;
    }

    if (scheme === "direct") {
      const value = Number(price);
      if (!Number.isInteger(value) || value < 1) return setError(t.mpErrPrice);
      input.pricePer1000Words = value;
    }
    if (scheme === "bidding" && price.trim() !== "") {
      const value = Number(price);
      if (!Number.isInteger(value) || value < 1) return setError(t.mpErrPrice);
      input.pricePer1000Words = value;
    }
    if (scheme === "revenue_share") {
      const value = Number(percent);
      if (!Number.isFinite(value) || value < 1 || value > 100) {
        return setError(t.mpErrPercent);
      }
      input.revenueSharePercent = value;
      if (retainer.trim() !== "") {
        const retainerValue = Number(retainer);
        if (!Number.isInteger(retainerValue) || retainerValue < 0) {
          return setError(t.mpErrRetainer);
        }
        input.retainerCoinsPerMonth = retainerValue;
      }
    }

    setSubmitting(true);
    try {
      const job = await createJob(input);
      router.push(localizedHref(`/marketplace/jobs/${job.id}`));
    } catch (err) {
      setError(marketplaceErrorMessage(t, err));
      setSubmitting(false);
    }
  }

  const typeOptions: { value: JobType; label: string }[] = [
    { value: "translation", label: t.mpTypeTranslation },
    { value: "editor", label: t.mpTypeEditor },
  ];
  const schemeOptions: { value: Scheme; label: string }[] = [
    { value: "direct", label: t.mpSchemeDirect },
    { value: "revenue_share", label: t.mpSchemeRevenueShare },
    { value: "bidding", label: t.mpSchemeBidding },
  ];

  return (
    <div className="mx-auto max-w-2xl py-8 sm:py-10">
      <nav aria-label={t.mpBackToMarketplace} className="flex flex-wrap gap-2">
        <PendingLink href="/marketplace" className="aks-btn-ghost aks-btn-sm">
          ← {t.mpBackToMarketplace}
        </PendingLink>
        <PendingLink href="/studio" className="aks-btn-ghost aks-btn-sm">
          {t.studioBackToStudio}
        </PendingLink>
      </nav>
      <h1 className="aks-page-title mt-3 text-balance">
        {t.mpNewTitle}
      </h1>
      <p className="aks-page-sub">{t.mpNewSubtitle}</p>

      {talentId && (
        <div className="mt-5 rounded-lg border border-ice/30 bg-ice-soft px-4 py-3 text-sm leading-relaxed text-ice-deep dark:bg-ice/10 dark:text-ice-bright">
          <p className="font-semibold">
            {lang === "id"
              ? `Merekrut ${talentName || "talenta ini"}`
              : `Recruiting ${talentName || "this talent"}`}
            {talentRole
              ? ` · ${
                  talentRole === "editor"
                    ? t.mpTypeEditor
                    : talentRole === "translator"
                      ? t.mpTranslator
                      : talentRole === "illustrator"
                        ? t.studioRoleIllustrator
                        : t.studioRoleVoice
                }`
              : ""}
          </p>
          <p className="mt-1">
            {talentRole === "illustrator" || talentRole === "voice_over"
              ? lang === "id"
                ? "Lowongan cover dan audiobook dipasang dari studio masing-masing — talenta ini tetap terbawa ke sana."
                : "Cover and audiobook jobs are posted from their own studios — this talent carries over there."
              : lang === "id"
                ? "Isi lowongannya; setelah terpasang, dia menerima notifikasi undangan untuk melamar."
                : "Fill in the job; once posted, they get an invitation notification to apply."} 
            <Link href={`/users/${encodeURIComponent(talentId)}`} className="aks-link font-semibold">
              {lang === "id" ? "Lihat profil" : "View profile"}
            </Link>
          </p>
          {(talentRole === "illustrator" || talentRole === "voice_over") && (
            <p className="mt-3 flex flex-wrap gap-2">
              <PendingLink
                href={
                  talentRole === "illustrator"
                    ? `/studio/illustrator?section=jobs&talent=${encodeURIComponent(talentId)}`
                    : `/studio/voice?section=post&talent=${encodeURIComponent(talentId)}`
                }
                className={primaryButtonClass}
              >
                {talentRole === "illustrator"
                  ? lang === "id"
                    ? "Pasang Lowongan Cover"
                    : "Post a Cover Job"
                  : lang === "id"
                    ? "Pasang Lowongan Audiobook"
                    : "Post an Audiobook Job"}
              </PendingLink>
              <button
                type="button"
                onClick={() => {
                  setTalentId("");
                  setTalentRole("");
                  setTalentName("");
                  window.history.replaceState(null, "", localizedHref("/marketplace/new"));
                }}
                className="aks-btn-ghost"
              >
                {lang === "id"
                  ? "Atau pasang lowongan penerjemah/editor"
                  : "Or post a translator/editor job"}
              </button>
            </p>
          )}
        </div>
      )}

      {talentRole !== "illustrator" && talentRole !== "voice_over" && (
      <form onSubmit={onSubmit} className="mt-6 space-y-5 aks-card aks-card-pad" noValidate>
        <div>
          <label htmlFor="novel-slug" className={labelClass}>
            {lang === "id" ? "Novel kamu" : "Your novel"}
          </label>
          {novelsError ? (
            <div role="alert" className="rounded-lg bg-danger-soft px-4 py-3 text-sm font-semibold text-danger dark:bg-danger/10 dark:text-danger-bright">
              {`${lang === "id" ? "Daftar novelmu gagal dimuat." : "Your novel list failed to load."} `}
              <button type="button" onClick={() => setNovelsReload((k) => k + 1)} className="font-semibold underline">
                {t.retry}
              </button>
            </div>
          ) : myNovels === null ? (
            <SkeletonLines label={t.mpLoading} lines={1} />
          ) : myNovels.length === 0 ? (
            <p className="rounded-lg bg-ice-soft px-4 py-3 text-sm font-semibold text-ice-deep dark:bg-ice/10 dark:text-ice-bright">
              {`${lang === "id" ? "Kamu belum punya novel. Buat novel dulu di Studio, lalu pasang lowongan untuk novel itu." : "You have no novels yet. Create one in Studio first, then post a job for it."} `}
              <PendingLink href="/studio/novels/new" className="font-semibold underline">
                {lang === "id" ? "Buat novel" : "Create a novel"}
              </PendingLink>
            </p>
          ) : (
            <select
              id="novel-slug"
              value={novelSlug}
              onChange={(e) => setNovelSlug(e.target.value)}
              className={inputClass}
              required
            >
              {myNovels.map((novel) => (
                <option key={novel.slug} value={novel.slug}>
                  {novel.title}
                </option>
              ))}
            </select>
          )}
        </div>

        <fieldset>
          <legend className={labelClass}>{t.mpJobType}</legend>
          <div className="mt-2 flex flex-wrap gap-3">
            {typeOptions.map((option) => (
              <label
                key={option.value}
                className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold transition ${
                  type === option.value
                    ? "border-ice-calm bg-ice-calm text-white dark:border-ice-calmDark dark:bg-ice-calmDark"
                    : "border-ink/15 bg-white text-ink hover:border-ice/60 hover:text-ice-deep dark:border-white/20 dark:bg-graphite-surface dark:text-white dark:hover:text-ice-bright"
                }`}
              >
                <input
                  type="radio"
                  name="job-type"
                  value={option.value}
                  checked={type === option.value}
                  onChange={() => onTypeChange(option.value)}
                  className="sr-only"
                />
                {option.label}
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className={labelClass}>{t.mpScheme}</legend>
          <div className="mt-2 flex flex-wrap gap-3">
            {schemeOptions.map((option) => {
              const disabled = type === "editor" && option.value !== "revenue_share";
              return (
                <label
                  key={option.value}
                  className={`flex min-h-[44px] items-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold transition ${
                    disabled
                      ? "cursor-not-allowed border border-ink/15 dark:border-white/15 bg-ink/5 dark:bg-white/5 text-ink/40 dark:text-white/40"
                      : scheme === option.value
                        ? "cursor-pointer border-ice-calm bg-ice-calm text-white dark:border-ice-calmDark dark:bg-ice-calmDark"
                        : "cursor-pointer border-ink/15 bg-white text-ink hover:border-ice/60 hover:text-ice-deep dark:border-white/20 dark:bg-graphite-surface dark:text-white dark:hover:text-ice-bright"
                  }`}
                >
                  <input
                    type="radio"
                    name="job-scheme"
                    value={option.value}
                    checked={scheme === option.value}
                    disabled={disabled}
                    onChange={() => setScheme(option.value)}
                    className="sr-only"
                  />
                  {option.label}
                </label>
              );
            })}
          </div>
          {type === "editor" && <p className="aks-meta mt-2">{t.mpEditorSchemeNote}</p>}
        </fieldset>

        {type === "translation" && (
          <div>
            <label htmlFor="target-language" className={labelClass}>
              {t.mpTargetLanguage}
            </label>
            <select
              id="target-language"
              value={targetLanguage}
              onChange={(e) => setTargetLanguage(e.target.value)}
              className={inputClass}
              required
            >
              <option value="">—</option>
              {MARKET_LANGUAGES.map((code) => (
                <option key={code} value={code}>
                  {languageName(code, lang)}
                </option>
              ))}
            </select>
          </div>
        )}

        {(scheme === "direct" || scheme === "bidding") && (
          <div>
            <label htmlFor="price" className={labelClass}>
              {t.mpPricePer1000}
              {scheme === "bidding" ? ` (${t.mpOptional})` : ""}
            </label>
            <input
              id="price"
              type="number"
              min={1}
              step={1}
              inputMode="numeric"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              className={inputClass}
              required={scheme === "direct"}
            />
            {scheme === "bidding" && (
              <p className="aks-meta mt-1">{t.mpBiddingPriceHint}</p>
            )}
          </div>
        )}

        {scheme === "revenue_share" && (
          <>
            <div>
              <label htmlFor="percent" className={labelClass}>
                {t.mpPercent}
              </label>
              <input
                id="percent"
                type="number"
                min={1}
                max={100}
                step="any"
                inputMode="decimal"
                value={percent}
                onChange={(e) => setPercent(e.target.value)}
                className={inputClass}
                required
              />
            </div>
            <div>
              <label htmlFor="retainer" className={labelClass}>
                {t.mpRetainer} ({t.mpOptional})
              </label>
              <input
                id="retainer"
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                value={retainer}
                onChange={(e) => setRetainer(e.target.value)}
                className={inputClass}
              />
            </div>
          </>
        )}

        <div>
          <label htmlFor="chapters-count" className={labelClass}>
            {t.mpChaptersCount}
          </label>
          <input
            id="chapters-count"
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            value={chaptersCount}
            onChange={(e) => setChaptersCount(e.target.value)}
            className={inputClass}
            required
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="deadline-days" className={labelClass}>{t.jobDeadlineDays}</label>
            <input id="deadline-days" type="number" min={1} max={365} step={1} inputMode="numeric" value={deadlineDays} onChange={(e) => setDeadlineDays(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label htmlFor="revisions-included" className={labelClass}>{t.jobRevisionsIncluded}</label>
            <input id="revisions-included" type="number" min={0} max={20} step={1} inputMode="numeric" value={revisionsIncluded} onChange={(e) => setRevisionsIncluded(e.target.value)} className={inputClass} />
          </div>
        </div>


        <div>
          <label htmlFor="description" className={labelClass}>
            {t.mpDescription}
          </label>
          <textarea
            id="description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t.mpDescriptionPlaceholder}
            rows={4}
            required
            aria-describedby="post-job-hint"
            className={inputClass}
          />
        </div>

        {error && (
          <p role="alert" className="rounded-lg border border-danger/25 dark:border-danger-bright/30 bg-danger-soft dark:bg-danger/10 px-4 py-3 text-sm font-semibold text-danger dark:text-danger-bright">
            {error}
          </p>
        )}

        {(() => {
          // Post Job stays disabled until the novel (with its title)
          // is chosen and the description is written; the hint names
          // exactly what is still missing.
          const selectedNovel = myNovels?.find((n) => n.slug === novelSlug);
          const missing: string[] = [];
          if (!selectedNovel?.title.trim()) {
            missing.push(lang === "id" ? "pilih novel" : "choose a novel");
          }
          if (!description.trim()) {
            missing.push(lang === "id" ? "isi deskripsi" : "write a description");
          }
          const ready = missing.length === 0 && !submitting;
          return (
            <>
              <button
                type="submit"
                disabled={!ready}
                aria-describedby={missing.length > 0 ? "post-job-hint" : undefined}
                className={`w-full ${primaryButtonClass}`}
              >
                {submitting ? t.submitting : t.mpCreateJob}
              </button>
              {missing.length > 0 && (
                <p id="post-job-hint" className="aks-meta text-center font-semibold">
                  {myNovels === null
                    ? t.mpLoading
                    : myNovels.length === 0
                      ? lang === "id"
                        ? "Buat novel dulu di Studio untuk bisa pasang lowongan."
                        : "Create a novel in Studio first to post a job."
                      : lang === "id"
                        ? `Tinggal ${missing.join(" dan ")} untuk bisa pasang lowongan.`
                        : `Just ${missing.join(" and ")} to post this job.`}
                </p>
              )}
            </>
          );
        })()}
      </form>
      )}
    </div>
  );
}
