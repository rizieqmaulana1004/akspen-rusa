"use client";

// Shared Creator Studio UI pieces: page header, empty/loading states,
// tag picker (compact two-column facet cards), novel form
// fields, chapter editor form, error mapping.
// Style: white + ice blue light, graphite + ice blue dark, flat.

import { useState, type FormEvent, type ReactNode } from "react";
import { useI18n, type Dict, type UiLanguage } from "@/lib/i18n";
import { MARKET_LANGUAGES } from "@/lib/marketplace";
import {
  uploadCover,
  type MyCapability,
  type NovelStatus,
  type StudioCapability,
} from "@/lib/studio";
import {
  genreOptionsFromFacets,
  tagLabel,
  withCurrentGenre,
  type TagFacet,
} from "@/lib/tags";
import { humanizeKey } from "@/lib/apiShape";
import { CoverUpload } from "./CoverUpload";
import { AccordionPanel } from "./UiPrimitives";
import { PublishDialog } from "./PublishDialog";
import {
  chapterTooShortDetail,
  missingChapterWords,
} from "@/lib/chapterPublish";
import {
  countSynopsisWords,
  synopsisExcessWords,
} from "@/lib/synopsisLimit";
import { countTitleWords, titleExcessWords } from "@/lib/titleLimit";
import {
  ErrorBox,
  StatusBadge,
  errorCode,
  inputClass,
  labelClass,
  languageName,
  marketplaceErrorMessage,
  primaryButtonClass,
  secondaryButtonClass,
} from "./MarketplaceUi";

export { inputClass, labelClass, primaryButtonClass, secondaryButtonClass };

// ---------------------------------------------------------------------------
// Labels & formatting
// ---------------------------------------------------------------------------

export function studioGenreLabel(t: Dict, genre: string): string {
  switch (genre) {
    case "romance":
      return t.genreRomance;
    case "mystery":
      return t.genreMystery;
    case "historical":
      return t.genreHistorical;
    case "contemporary":
      return t.genreContemporary;
    case "fantasy":
      return t.genreFantasy;
    case "science-fiction":
      return t.genreScienceFiction;
    case "thriller":
      return t.genreThriller;
    case "horror":
      return t.genreHorror;
    case "comedy":
      return t.genreComedy;
    case "drama":
      return t.genreDrama;
    default:
      return genre;
  }
}

export function novelStatusLabel(t: Dict, status: NovelStatus): string {
  switch (status) {
    case "completed":
      return t.completed;
    case "hiatus":
      return t.statusHiatus;
    default:
      return t.ongoing;
  }
}

export function NovelStatusBadge({ status }: { status: NovelStatus }) {
  const { t } = useI18n();
  return (
    <StatusBadge
      label={novelStatusLabel(t, status)}
      tone={status === "ongoing" ? "green" : status === "completed" ? "navy" : "muted"}
    />
  );
}

/** Curated country-of-origin options (ISO alpha-2); labels via Intl. */
export const STUDIO_COUNTRIES = [
  "ID", "MY", "SG", "TH", "PH", "VN", "JP", "KR", "CN", "IN",
  "US", "GB", "ES", "BR", "FR", "DE", "TR", "EG", "SA", "AU",
];

export function countryName(code: string, lang: UiLanguage): string {
  try {
    return (
      new Intl.DisplayNames([lang === "id" ? "id-ID" : "en-US"], {
        type: "region",
      }).of(code) ?? code
    );
  } catch {
    return code;
  }
}

export function formatDate(iso: string | null, lang: UiLanguage): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(lang === "id" ? "id-ID" : "en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

export function countWords(body: string): number {
  const trimmed = body.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

const KIND_LABEL_KEY: Record<string, keyof Dict> = {
  checkin: "studioKindCheckin",
  read_reward: "studioKindReadReward",
  purchase: "studioKindPurchase",
  unlock_spend: "studioKindUnlockSpend",
  refund: "studioKindRefund",
  adjustment: "studioKindAdjustment",
  penalty: "studioKindPenalty",
  escrow_hold: "studioKindEscrowHold",
  escrow_release: "studioKindEscrowRelease",
  escrow_refund: "studioKindEscrowRefund",
  revenue_share: "studioKindRevenueShare",
  platform_fee: "studioKindPlatformFee",
  retainer: "studioKindRetainer",
  payout_hold: "studioKindPayoutHold",
  payout_return: "studioKindPayoutReturn",
};

/** Bilingual ledger-kind label; unknown kinds degrade to a
 * localized readable form (never raw English in the ID UI). */
export function kindLabel(
  t: Dict,
  kind: string,
  lang: UiLanguage = "en",
): string {
  const key = KIND_LABEL_KEY[kind];
  if (key) return String(t[key]);
  return humanizeKey(kind, lang);
}

/** Localized message for a studio API failure (extends marketplace codes). */
export function studioErrorMessage(t: Dict, err: unknown): string {
  switch (errorCode(err)) {
    case "slug_taken":
      return t.studioErrSlugTaken;
    case "chapter_exists":
      return t.studioErrChapterExists;
    case "chapter_has_unlocks":
      return t.studioErrChapterHasUnlocks;
    case "chapter_too_short": {
      // Name the server counts (640/700, -60), never a bare code:
      // the author must see how far short the edit landed.
      const detail = chapterTooShortDetail(err);
      return detail ? `${t.errChapterTooShort} ${detail}` : t.errChapterTooShort;
    }
    case "title_too_long":
      return t.errTitleTooLong;
    case "synopsis_too_long":
      return t.errSynopsisTooLong;
    case "already_applied":
    case "duplicate_application":
      return t.studioErrAlreadyApplied;
    case "invalid_body":
      return t.errValidation;
    default:
      return marketplaceErrorMessage(t, err);
  }
}

// ---------------------------------------------------------------------------
// Page scaffolding
// ---------------------------------------------------------------------------

/**
 * Roomy page container for every studio surface (shell, hub,
 * loading/login states). The AppShell <main> already pads, but
 * studio content sat too close to the screen edge (Maulana,
 * 2026-12-17), so studios add their own breathing room.
 */
export const studioPageClass =
  "mx-auto w-full px-3 pb-10 sm:px-6 lg:px-10";

export function StudioHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 pt-6 sm:pt-8">
      <div className="min-w-0 flex-1 basis-64 max-w-2xl">
        <h1 className="aks-page-title break-words">
          {title}
        </h1>
        {subtitle && (
          <p className="aks-page-sub">
            {subtitle}
          </p>
        )}
      </div>
      {actions && <div className="flex max-w-full flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function StudioSection({
  title,
  subtitle,
  actions,
  className = "mt-10",
  hideTitleOnMobile = false,
  hideTitle = false,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  /** Accordion header already shows the title below xl. */
  hideTitleOnMobile?: boolean;
  /** Active sub-tab/nav already names this block; keep the
   *  subtitle/actions, drop the repeated heading. */
  hideTitle?: boolean;
  /** Margin/placement override, e.g. "mt-0" inside a two-column grid. */
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={hideTitle ? title : undefined}
      className={`${className} min-w-0 ${
        hideTitleOnMobile
          ? "pt-1 xl:border-t aks-divider xl:pt-5"
          : "border-t aks-divider pt-5"
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-56">
          {!hideTitle && (
            <h2
              className={`aks-h2 ${hideTitleOnMobile ? "hidden xl:block" : ""}`}
            >
              {title}
            </h2>
          )}
          {subtitle && (
            <p className="aks-meta mt-1 max-w-2xl">
              {subtitle}
            </p>
          )}
        </div>
        {actions && <div className="max-w-full shrink-0">{actions}</div>}
      </div>
      <div className="mt-3 min-w-0">{children}</div>
    </section>
  );
}

export function EmptyState({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="aks-empty">
      <p className="aks-empty-title break-words">{title}</p>
      {hint && <p className="aks-empty-sub">{hint}</p>}
      {action && <div className="mt-4 flex flex-wrap gap-2">{action}</div>}
    </div>
  );
}

export function LoadingCards({ count = 3 }: { count?: number }) {
  const { t } = useI18n();
  return (
    <div role="status" aria-label={t.mpLoading} className="mt-6 min-h-[60dvh]">
      <p className="text-sm font-semibold text-ink/60 dark:text-white/60">{t.mpLoading}</p>
      <div aria-hidden="true" className="mt-4 divide-y divide-ink/10 border-y aks-divider dark:divide-white/[0.07]">
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="py-3.5">
            <div className="aks-skeleton h-4 w-2/5" />
            <div className="aks-skeleton mt-2 h-3.5 w-3/5" />
          </div>
        ))}
      </div>
    </div>
  );
}

const FACET_LABEL_KEY: Record<string, keyof Dict> = {
  mc_type: "facetMcType",
  trope: "facetTrope",
  theme: "facetTheme",
  setting: "facetSetting",
  mood: "facetMood",
  ending: "facetEnding",
  pov: "facetPov",
  mc_power: "facetMcPower",
  target_reader: "facetTargetReader",
  age_rating: "facetAgeRating",
  update_frequency: "facetUpdateFrequency",
};

export function facetLabel(t: Dict, facet: string): string {
  const key = FACET_LABEL_KEY[facet];
  return key ? String(t[key]) : facet.replace(/_/g, " ");
}

/** Facet label preferring the admin-managed DB label when present. */
export function facetDisplayLabel(
  t: Dict,
  facet: TagFacet,
  lang: UiLanguage,
): string {
  return (
    (lang === "id" ? facet.labelId : facet.labelEn) || facetLabel(t, facet.facet)
  );
}

// ---------------------------------------------------------------------------
// Tag picker: compact two-column facet cards (~44px select-like rows).
// Selected tags summarised as removable pills on top; opening a facet
// (one at a time) expands an inline chip picker inside its card.
// ---------------------------------------------------------------------------

export function TagPicker({
  facets,
  selected,
  onChange,
}: {
  facets: TagFacet[];
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  const { t, lang } = useI18n();
  const [openFacet, setOpenFacet] = useState<string | null>(null);
  // Genre is the novel's primary category (its own select), not a tag.
  const tagFacets = facets.filter((facet) => facet.facet !== "genre");
  const selectedSet = new Set(selected);
  const tagBySlug = new Map(
    facets.flatMap((facet) => facet.tags.map((tag) => [tag.slug, tag] as const)),
  );

  function toggle(slug: string) {
    onChange(
      selectedSet.has(slug)
        ? selected.filter((s) => s !== slug)
        : [...selected, slug],
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <span className={labelClass}>{t.studioTagsTitle}</span>
        <span className="aks-meta font-semibold" aria-live="polite">
          {selected.length > 0
            ? t.studioTagsSelected.replace("{count}", String(selected.length))
            : t.studioTagsNone}
        </span>
      </div>
      <p className="mt-0.5 aks-meta">
        {t.studioTagsHint}
      </p>

      {selected.length > 0 && (
        <ul className="mt-2.5 flex flex-wrap gap-1.5" aria-label={t.studioTagsTitle}>
          {selected.map((slug) => {
            const tag = tagBySlug.get(slug);
            const label = tag ? tagLabel(tag, lang) : slug;
            return (
              <li key={slug}>
                <button
                  type="button"
                  onClick={() => toggle(slug)}
                  aria-label={`${t.studioDelete}: ${label}`}
                  title={tag ? facetLabel(t, tag.facet) : undefined}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md bg-ice-soft py-1 pl-3 pr-2 text-[13px] font-semibold leading-none text-ice-deep transition hover:bg-ice/25 active:scale-[0.98] dark:bg-ice/15 dark:text-ice-bright dark:hover:bg-ice/25"
                >
                  {label}
                  <span aria-hidden="true" className="text-sm font-semibold leading-none">
                    ×
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-3 grid items-start gap-2 sm:grid-cols-2">
        {tagFacets.map((facet) => {
          const chosen = facet.tags.filter((tag) => selectedSet.has(tag.slug));
          const isOpen = openFacet === facet.facet;
          return (
            <div
              key={facet.facet}
              className={`rounded-lg border transition ${
                isOpen
                  ? "border-ink/25 dark:border-white/25"
                  : "border-ink/10 dark:border-white/10"
              }`}
            >
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpenFacet(isOpen ? null : facet.facet)}
                className="flex min-h-[44px] w-full items-center gap-2 rounded-lg px-3 py-2 text-left transition hover:bg-ink/[0.03] dark:hover:bg-white/[0.04]"
              >
                <span className="shrink-0 aks-h3 !text-[13px]">
                  {facetDisplayLabel(t, facet, lang)}
                </span>
                {chosen.length > 0 && (
                  <span className="min-w-0 flex-1 truncate text-right text-[13px] font-semibold text-ice-deep dark:text-ice-bright">
                    {chosen.map((tag) => tagLabel(tag, lang)).join(", ")}
                  </span>
                )}
                <span
                  aria-hidden="true"
                  className={`ml-auto shrink-0 text-[13px] text-ink/45 transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] dark:text-white/45 ${isOpen ? "rotate-180" : ""}`}
                >
                  ▾
                </span>
              </button>
              <AccordionPanel open={isOpen} className="flex flex-wrap gap-1.5 px-3 pb-3">
                  {facet.tags.map((tag) => {
                    const active = selectedSet.has(tag.slug);
                    return (
                      <button
                        key={tag.slug}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggle(tag.slug)}
                        className={`inline-flex min-h-[38px] items-center rounded-md px-3 py-1.5 text-[13px] font-semibold leading-none transition active:scale-[0.98] sm:min-h-[36px] ${
                          active
                            ? "bg-ice-calm text-white hover:bg-ice-calmHover dark:bg-ice-calmDark dark:hover:bg-ice-calm"
                            : "bg-ink/[0.03] text-ink/75 hover:bg-ice/25 hover:text-ice-deep dark:bg-white/[0.07] dark:text-white/75 dark:hover:bg-ice/20 dark:hover:text-ice-bright"
                        }`}
                      >
                        {tagLabel(tag, lang)}
                      </button>
                    );
                  })}
              </AccordionPanel>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Novel form fields (create + manager metadata edit share this)
// ---------------------------------------------------------------------------

export interface NovelFormValue {
  title: string;
  synopsis: string;
  genre: string;
  language: string;
  country: string;
  status: NovelStatus;
  coverUrl: string;
  tags: string[];
}

export function NovelFormFields({
  value,
  onChange,
  facets,
  showCover = true,
  idPrefix,
}: {
  value: NovelFormValue;
  onChange: (patch: Partial<NovelFormValue>) => void;
  facets: TagFacet[];
  showCover?: boolean;
  idPrefix: string;
}) {
  const { t, lang } = useI18n();
  // Admin-managed genres (taxonomy facet "genre", DB labels) with
  // the canonical list as offline fallback.
  const genreOptions = withCurrentGenre(genreOptionsFromFacets(facets), value.genre);
  const countries = STUDIO_COUNTRIES.includes(value.country)
    ? STUDIO_COUNTRIES
    : [value.country, ...STUDIO_COUNTRIES];
  const languages = (MARKET_LANGUAGES as readonly string[]).includes(value.language)
    ? MARKET_LANGUAGES
    : [value.language, ...MARKET_LANGUAGES];
  // Title cap: 15 words (backend title_too_long); synopsis cap:
  // 200 words (backend synopsis_too_long). Both counters are live
  // so authors see the limits before submitting.
  const titleWords = countTitleWords(value.title);
  const titleExcess = titleExcessWords(value.title);
  const synopsisWords = countSynopsisWords(value.synopsis);
  const synopsisExcess = synopsisExcessWords(value.synopsis);

  return (
    <div className="grid gap-4">
      <div>
        <label className={labelClass} htmlFor={`${idPrefix}-title`}>
          {t.studioNovelTitle}
        </label>
        <input
          id={`${idPrefix}-title`}
          className={inputClass}
          value={value.title}
          maxLength={200}
          placeholder={t.studioNovelTitlePlaceholder}
          aria-invalid={titleExcess > 0}
          aria-describedby={`${idPrefix}-title-count`}
          onChange={(e) => onChange({ title: e.target.value })}
        />
        <p
          id={`${idPrefix}-title-count`}
          aria-live="polite"
          className={`mt-1 text-right text-[13px] font-semibold tabular-nums ${
            titleExcess > 0
              ? "text-red-700 dark:text-red-300"
              : "text-ink/50 dark:text-white/50"
          }`}
        >
          {t.studioTitleWordCount.replace("{count}", String(titleWords))}
        </p>
        {titleExcess > 0 && (
          <p
            role="alert"
            className="mt-1 text-[13px] font-semibold text-red-700 dark:text-red-300"
          >
            {t.studioTitleTooLong
              .replace("{count}", String(titleWords))
              .replace("{excess}", String(titleExcess))}
          </p>
        )}
      </div>
      <div>
        <label className={labelClass} htmlFor={`${idPrefix}-synopsis`}>
          {t.synopsis}
        </label>
        <textarea
          id={`${idPrefix}-synopsis`}
          className={`${inputClass} min-h-[96px] resize-y leading-relaxed`}
          value={value.synopsis}
          placeholder={t.studioSynopsisPlaceholder}
          aria-invalid={synopsisExcess > 0}
          aria-describedby={`${idPrefix}-synopsis-count`}
          onChange={(e) => onChange({ synopsis: e.target.value })}
        />
        <p
          id={`${idPrefix}-synopsis-count`}
          aria-live="polite"
          className={`mt-1 text-right text-[13px] font-semibold tabular-nums ${
            synopsisExcess > 0
              ? "text-red-700 dark:text-red-300"
              : "text-ink/50 dark:text-white/50"
          }`}
        >
          {t.studioSynopsisWordCount.replace("{count}", String(synopsisWords))}
        </p>
        {synopsisExcess > 0 && (
          <p
            role="alert"
            className="mt-1 text-[13px] font-semibold text-red-700 dark:text-red-300"
          >
            {t.studioSynopsisTooLong
              .replace("{count}", String(synopsisWords))
              .replace("{excess}", String(synopsisExcess))}
          </p>
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label className={labelClass} htmlFor={`${idPrefix}-genre`}>
            {t.studioGenre}
          </label>
          <select
            id={`${idPrefix}-genre`}
            className={inputClass}
            value={value.genre}
            onChange={(e) => onChange({ genre: e.target.value })}
          >
            {genreOptions.map((genre) => (
              <option key={genre.slug} value={genre.slug}>
                {tagLabel(genre, lang)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor={`${idPrefix}-language`}>
            {t.novelLanguage}
          </label>
          <select
            id={`${idPrefix}-language`}
            className={inputClass}
            value={value.language}
            onChange={(e) => onChange({ language: e.target.value })}
          >
            {languages.map((code) => (
              <option key={code} value={code}>
                {languageName(code, lang)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor={`${idPrefix}-country`}>
            {t.countryLabel}
          </label>
          <select
            id={`${idPrefix}-country`}
            className={inputClass}
            value={value.country}
            onChange={(e) => onChange({ country: e.target.value })}
          >
            {countries.map((code) => (
              <option key={code} value={code}>
                {countryName(code, lang)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor={`${idPrefix}-status`}>
            {t.statusLabel}
          </label>
          <select
            id={`${idPrefix}-status`}
            className={inputClass}
            value={value.status}
            onChange={(e) => onChange({ status: e.target.value as NovelStatus })}
          >
            <option value="ongoing">{t.ongoing}</option>
            <option value="completed">{t.completed}</option>
            <option value="hiatus">{t.statusHiatus}</option>
          </select>
        </div>
      </div>
      {showCover && (
        <div>
          <span className={labelClass}>
            {`${t.studioCoverUpload} `}
            <span className="font-semibold text-ink/50 dark:text-white/50">
              ({t.mpOptional})
            </span>
          </span>
          <CoverUpload
            currentUrl={value.coverUrl || null}
            title={value.title}
            genre={studioGenreLabel(t, value.genre)}
            onUpload={async (file) => {
              const path = await uploadCover(file);
              onChange({ coverUrl: path });
              return path;
            }}
            onRemove={
              value.coverUrl
                ? async () => onChange({ coverUrl: "" })
                : undefined
            }
            noCoverHref="/studio/illustrator"
          />
        </div>
      )}
      <TagPicker
        facets={facets}
        selected={value.tags}
        onChange={(tags) => onChange({ tags })}
      />
    </div>
  );
}

/** Client-side novel form validation; returns a localized message or null. */
export function validateNovelForm(t: Dict, value: NovelFormValue): string | null {
  if (!value.title.trim() || value.title.trim().length > 200) return t.studioErrTitle;
  const titleExcess = titleExcessWords(value.title);
  if (titleExcess > 0) {
    return t.studioTitleTooLong
      .replace("{count}", String(countTitleWords(value.title)))
      .replace("{excess}", String(titleExcess));
  }
  const synopsisExcess = synopsisExcessWords(value.synopsis);
  if (synopsisExcess > 0) {
    return t.studioSynopsisTooLong
      .replace("{count}", String(countSynopsisWords(value.synopsis)))
      .replace("{excess}", String(synopsisExcess));
  }
  const cover = value.coverUrl.trim();
  if (
    cover &&
    !/^https?:\/\/\S+$/.test(cover) &&
    !/^\/uploads\/covers\/[a-f0-9]{32}\.(jpg|png|webp)$/.test(cover)
  ) {
    return t.studioErrCoverUrl;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Chapter editor form (manager create/edit + editor contract editing)
// ---------------------------------------------------------------------------

export interface ChapterFormValue {
  number: number;
  title: string;
  body: string;
  isLocked: boolean;
  isPublished: boolean;
  unlockCostCoins: number;
  /** Schedule chosen in the publish dialog; null = publish now. */
  scheduledAt?: string | null;
}

export function ChapterEditorForm({
  initial,
  mode,
  submitLabel,
  onSubmit,
  onCancel,
  idPrefix,
}: {
  initial: ChapterFormValue;
  /** create: number editable, no price; edit: owner controls; editor: title/body only. */
  mode: "create" | "edit" | "editor";
  submitLabel: string;
  onSubmit: (value: ChapterFormValue) => Promise<void>;
  onCancel?: () => void;
  idPrefix: string;
}) {
  const { t, lang } = useI18n();
  const [value, setValue] = useState<ChapterFormValue>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPublish, setShowPublish] = useState(false);
  const words = countWords(value.body);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (mode === "create" && (!Number.isInteger(value.number) || value.number < 1)) {
      setError(t.studioErrChapterNumber);
      return;
    }
    if (!value.title.trim() || !value.body.trim()) {
      setError(t.studioErrChapterFields);
      return;
    }
    if (
      mode !== "editor" &&
      value.isLocked &&
      (!Number.isInteger(value.unlockCostCoins) ||
        value.unlockCostCoins < 1 ||
        value.unlockCostCoins > 1000)
    ) {
      setError(t.pubPriceError);
      return;
    }
    // Publishing a not-yet-published chapter goes through the
    // explicit free/locked + author-price dialog first.
    if (mode !== "editor" && value.isPublished && !initial.isPublished) {
      setShowPublish(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit(value);
    } catch (err) {
      setError(studioErrorMessage(t, err));
    } finally {
      setBusy(false);
    }
  }

  const toggleRow =
    "flex min-h-[48px] cursor-pointer items-center justify-between gap-3 border-y aks-divider px-1 py-2";
  // Proper switch shape for the publish/locked toggles: pill track +
  // sliding knob (native checkbox semantics kept for a11y/forms).
  const switchClass =
    "relative h-7 w-12 shrink-0 cursor-pointer appearance-none rounded-full bg-ink/[0.08] ring-1 ring-ink/15 transition-colors duration-300 after:absolute after:left-1 after:top-1 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow-card after:ring-1 after:ring-ink/10 after:transition-transform after:duration-300 checked:bg-ice-calm checked:after:translate-x-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice-deep/60 dark:bg-graphite-raised dark:ring-white/20 dark:after:bg-graphite-muted dark:after:ring-white/25 dark:checked:bg-ice-calm dark:checked:after:bg-ice-bright";

  return (
    <form onSubmit={handleSubmit} className="grid gap-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-[140px_1fr]">
        <div>
          <label className={labelClass} htmlFor={`${idPrefix}-number`}>
            {t.ctChapterNumber}
          </label>
          <input
            id={`${idPrefix}-number`}
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            className={inputClass}
            value={value.number}
            disabled={mode !== "create"}
            onChange={(e) => setValue((v) => ({ ...v, number: Number(e.target.value) }))}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor={`${idPrefix}-title`}>
            {t.ctChapterTitle}
          </label>
          <input
            id={`${idPrefix}-title`}
            className={inputClass}
            value={value.title}
            maxLength={200}
            onChange={(e) => setValue((v) => ({ ...v, title: e.target.value }))}
          />
        </div>
      </div>
      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <label className={labelClass} htmlFor={`${idPrefix}-body`}>
            {t.studioChapterBody}
          </label>
          <span className="aks-meta font-semibold tabular-nums" aria-live="polite">
            {`${new Intl.NumberFormat(lang === "id" ? "id-ID" : "en-US").format(words)} ${t.words}`}
            {!initial.isPublished && missingChapterWords(words) > 0
              ? ` · ${t.pubMinWordsShort.replace("{missing}", new Intl.NumberFormat(lang === "id" ? "id-ID" : "en-US").format(missingChapterWords(words)))}`
              : ""}
          </span>
        </div>
        <textarea
          id={`${idPrefix}-body`}
          className={`${inputClass} min-h-[280px] resize-y font-reader text-[17px] leading-relaxed`}
          value={value.body}
          placeholder={t.studioBodyPlaceholder}
          onChange={(e) => setValue((v) => ({ ...v, body: e.target.value }))}
        />
      </div>
      {mode !== "editor" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={toggleRow}>
            <span className="aks-h3">
              {t.studioPublishToggle}
            </span>
            <input
              type="checkbox"
              checked={value.isPublished}
              onChange={(e) => setValue((v) => ({ ...v, isPublished: e.target.checked }))}
              className={switchClass}
            />
          </label>
          <label className={toggleRow}>
            <span className="aks-h3">
              {t.studioLockedToggle}
            </span>
            <input
              type="checkbox"
              checked={value.isLocked}
              onChange={(e) =>
                setValue((v) => ({
                  ...v,
                  isLocked: e.target.checked,
                  // Free chapters persist price 0; locking seeds a
                  // valid default price (author-editable below).
                  unlockCostCoins:
                    e.target.checked && v.unlockCostCoins < 1
                      ? 10
                      : v.unlockCostCoins,
                }))
              }
              className={switchClass}
            />
          </label>
          {value.isLocked && (
            <div className="sm:col-span-2 sm:max-w-xs">
              <label className={labelClass} htmlFor={`${idPrefix}-cost`}>
                {t.studioUnlockCost}
              </label>
              <input
                id={`${idPrefix}-cost`}
                type="number"
                min={1}
                max={1000}
                step={1}
                inputMode="numeric"
                className={inputClass}
                value={value.unlockCostCoins}
                onChange={(e) =>
                  setValue((v) => ({ ...v, unlockCostCoins: Number(e.target.value) }))
                }
              />
              <p className="aks-meta mt-1">
                {t.studioUnlockCostHint}
              </p>
            </div>
          )}
        </div>
      )}
      {error && <ErrorBox message={error} />}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={primaryButtonClass}>
          {busy ? t.studioSaving : submitLabel}
        </button>
        {onCancel && (
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className={secondaryButtonClass}
          >
            {t.studioCancel}
          </button>
        )}
      </div>
      {showPublish && (
        <PublishDialog
          initialLocked={value.isLocked}
          initialPrice={value.unlockCostCoins}
          initialScheduledAt={value.scheduledAt}
          wordCount={words}
          onCancel={() => setShowPublish(false)}
          onConfirm={(locked, price, scheduledAt) => {
            setShowPublish(false);
            const next = { ...value, isLocked: locked, unlockCostCoins: price, isPublished: true, scheduledAt };
            setValue(next);
            setBusy(true);
            setError(null);
            void onSubmit(next)
              .catch((err) => setError(studioErrorMessage(t, err)))
              .finally(() => setBusy(false));
          }}
        />
      )}
    </form>
  );
}

