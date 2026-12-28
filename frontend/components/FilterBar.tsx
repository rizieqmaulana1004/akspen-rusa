"use client";

// Clean classification filter bar (Maulana, 2026-12-13): ONE tidy row —
// Filter button (active-count badge) + sort select — with active filters
// as removable pills in a single neat line. All facet choices live inside
// an organized panel as aligned checkbox/radio lists (Maulana,
// 2026-12-15: centang biar rapih), edited as a draft and committed with
// Terapkan. State lives in URL query params.

import { useState } from "react";
import type { NovelSort } from "@/lib/api";
import { genreLabel, useI18n, type Dict } from "@/lib/i18n";
import { LANGUAGES, type Genre, type Language } from "@/lib/mock";
import { genreOptionsFromFacets, tagLabel, type TagFacet } from "@/lib/tags";
import { ModalShell } from "./ModalShell";

export interface BrowseFilters {
  /** Free-text search from the search card (?q=...). */
  q?: string;
  genre?: Genre;
  language?: Language;
  status?: "ongoing" | "completed" | "hiatus";
  country?: string;
  tags: string[];
  sort: NovelSort;
  /** Minimum live chapters (advanced browse). */
  minChapters?: number;
  /** Chapter went live within N days (advanced browse). */
  updatedWithinDays?: number;
  /** Explicit "view all" browse mode (?browse=1): shows the results
      grid even with the default sort and no active filters. */
  browseAll?: boolean;
  /** Homepage-section source (?source=editor|ranking): editor =
      editorial-score ranking, ranking = reads ranking (popular). */
  source?: "editor" | "ranking";
  /** Manual homepage picks (?slugs=a,b): exactly these novels. */
  slugs?: string[];
}

export const EMPTY_FILTERS: BrowseFilters = { tags: [], sort: "popular" };

export function activeFilterCount(f: BrowseFilters): number {
  return (
    (f.q ? 1 : 0) +
    (f.genre ? 1 : 0) +
    (f.language ? 1 : 0) +
    (f.status ? 1 : 0) +
    (f.country ? 1 : 0) +
    (f.minChapters ? 1 : 0) +
    (f.updatedWithinDays ? 1 : 0) +
    (f.source ? 1 : 0) +
    (f.slugs?.length ? 1 : 0) +
    f.tags.length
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

// Curated country-of-origin options (ISO alpha-2); labels via Intl.
const COUNTRIES = ["ID", "KR", "JP", "CN", "TH", "PH", "MY", "US", "GB"];

function countryName(code: string, lang: "id" | "en"): string {
  try {
    return new Intl.DisplayNames([lang === "id" ? "id" : "en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

export interface FilterOption {
  key: string;
  label: string;
  checked: boolean;
  onChange: () => void;
}

/** One facet as a foldable checklist. Categories are admin-managed and
    can grow to dozens of tags per facet, so: the section collapses
    (accordion, one open at a time — Maulana, 2026-12-15), long lists
    get an in-facet search, and the option list scrolls inside a
    bounded height instead of exploding the dialog. Open state is
    owned by FilterBar so opening one section closes the others. */
export function Section({
  title,
  type,
  name,
  options,
  open,
  onToggle,
  searchPlaceholder,
  noMatchLabel,
}: {
  title: string;
  type: "radio" | "checkbox";
  name: string;
  options: FilterOption[];
  open: boolean;
  onToggle: () => void;
  searchPlaceholder: string;
  noMatchLabel: string;
}) {
  const [query, setQuery] = useState("");
  const selected = options.filter((o) => o.checked && o.key !== "__all").length;
  const searchable = options.length > 8;
  const visible = query.trim()
    ? options.filter((o) =>
        o.label.toLowerCase().includes(query.trim().toLowerCase()),
      )
    : options;
  return (
    <fieldset className="mb-1 min-w-0 break-inside-avoid border-b border-ink/10 pb-1 dark:border-white/10 sm:mb-6 sm:border-b-0 sm:pb-0">
      <legend className="float-left w-full">
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className="flex min-h-[44px] w-full items-center gap-2 rounded-md px-1 text-left text-sm font-semibold text-ink transition-colors hover:text-ice-deep dark:text-white dark:hover:text-ice-bright"
        >
          <span className="min-w-0 flex-1 truncate">{title}</span>
          {selected > 0 && (
            <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded bg-ice-calm px-1 text-[11px] font-semibold tabular-nums text-white">
              {selected}
            </span>
          )}
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`h-[18px] w-[18px] shrink-0 text-ink/65 transition-transform dark:text-white/65 ${open ? "rotate-180" : ""}`}
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
      </legend>
      {open && (
        <div className="clear-both">
          {searchable && (
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              aria-label={`${searchPlaceholder}: ${title}`}
              className="aks-input mb-1.5 mt-0 text-sm"
            />
          )}
          {/* No nested scroll: the dialog itself scrolls (sticky
              header/footer keep Terapkan reachable); a max-h list
              inside a scrolling dialog trapped the wheel. */}
          <div className="flex flex-col">
            {visible.map((option) => (
              <CheckOption
                key={option.key}
                type={type}
                name={name}
                checked={option.checked}
                onChange={option.onChange}
              >
                {option.label}
              </CheckOption>
            ))}
            {visible.length === 0 && (
              <p className="aks-meta px-2 py-2">
                {noMatchLabel}
              </p>
            )}
          </div>
        </div>
      )}
    </fieldset>
  );
}

/** One aligned check row. Native input keeps keyboard/screen-reader
    semantics honest: radio = single choice (genre/status/language/
    country, one value each in the API), checkbox = multi (tags). */
export function CheckOption({
  type,
  name,
  checked,
  onChange,
  children,
}: {
  type: "radio" | "checkbox";
  name: string;
  checked: boolean;
  onChange: () => void;
  children: React.ReactNode;
}) {
  return (
    <label
      className={`flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-md px-2 text-sm transition-colors hover:bg-ink/[0.03] dark:hover:bg-white/[0.04] ${
        checked
          ? "font-semibold text-ice-deep dark:text-ice-bright"
          : "font-medium text-ink/80 dark:text-white/80"
      }`}
    >
      <input
        type={type}
        name={name}
        checked={checked}
        onChange={onChange}
        className="h-6 w-6 shrink-0 cursor-pointer accent-ice-deep"
      />
      <span className="min-w-0">{children}</span>
    </label>
  );
}

export function FilterBar({
  filters,
  facets,
  resultCount,
  resultCapped = false,
  onChange,
}: {
  filters: BrowseFilters;
  facets: TagFacet[];
  resultCount: number;
  /** True when the API page cap was hit, so the count is a floor. */
  resultCapped?: boolean;
  onChange: (next: BrowseFilters) => void;
}) {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState(false);
  // Draft edits inside the dialog; nothing reaches the URL/results
  // until Terapkan. Reset clears the draft, closing discards it.
  const [draft, setDraft] = useState<BrowseFilters>(filters);
  // Accordion: exactly one section open at a time (or none).
  // All sections start closed: a dozen open groups read as a wall
  // on phones; the user opens the one they need (audit klik user).
  const [openSection, setOpenSection] = useState<string | null>(null);
  const sectionProps = (name: string) => ({
    open: openSection === name,
    onToggle: () =>
      setOpenSection((cur) => (cur === name ? null : name)),
  });
  const count = activeFilterCount(filters);
  // The panel renders through ModalShell, which portals to <body>:
  // as an absolutely-positioned popover inside the browse section
  // it was buried under the "Sedang Populer" cards below (later
  // Reveal sections create their own stacking contexts, so the
  // panel's z-50 never won) and its genre buttons were unclickable.
  // ModalShell also owns Esc, backdrop click, the focus trap, and
  // returning focus to the Filter button on close.

  const tagBySlug = new Map(facets.flatMap((f) => f.tags.map((tag) => [tag.slug, tag])));
  // Genres are admin-managed taxonomy (facet "genre" from GET /tags,
  // DB labels); the facet itself is not repeated as a tag section.
  const genreOptions = genreOptionsFromFacets(facets);
  const tagFacets = facets.filter((facet) => facet.facet !== "genre");

  function toggleTag(slug: string) {
    const tags = filters.tags.includes(slug)
      ? filters.tags.filter((s) => s !== slug)
      : [...filters.tags, slug];
    onChange({ ...filters, tags });
  }

  function toggleDraftTag(slug: string) {
    setDraft((d) => ({
      ...d,
      tags: d.tags.includes(slug)
        ? d.tags.filter((s) => s !== slug)
        : [...d.tags, slug],
    }));
  }

  const draftCount = activeFilterCount(draft);

  const activePills: { key: string; label: string; clear: () => void }[] = [];
  if (filters.q) {
    activePills.push({
      key: "q",
      label: `\u201C${filters.q}\u201D`,
      clear: () => onChange({ ...filters, q: undefined }),
    });
  }
  if (filters.genre) {
    const genreTag = genreOptions.find((option) => option.slug === filters.genre);
    activePills.push({
      key: "genre",
      label: genreTag ? tagLabel(genreTag, lang) : genreLabel(t, filters.genre),
      clear: () => onChange({ ...filters, genre: undefined }),
    });
  }
  if (filters.status) {
    activePills.push({
      key: "status",
      label:
        filters.status === "completed"
          ? t.completed
          : filters.status === "hiatus"
            ? t.statusHiatus
            : t.ongoing,
      clear: () => onChange({ ...filters, status: undefined }),
    });
  }
  if (filters.language) {
    activePills.push({
      key: "language",
      label: filters.language === "id" ? t.languageId : t.languageEn,
      clear: () => onChange({ ...filters, language: undefined }),
    });
  }
  if (filters.country) {
    activePills.push({
      key: "country",
      label: countryName(filters.country, lang),
      clear: () => onChange({ ...filters, country: undefined }),
    });
  }
  if (filters.minChapters) {
    activePills.push({
      key: "min-chapters",
      label: lang === "id" ? `Minimal ${filters.minChapters} bab` : `At least ${filters.minChapters} chapters`,
      clear: () => onChange({ ...filters, minChapters: undefined }),
    });
  }
  if (filters.updatedWithinDays) {
    activePills.push({
      key: "updated-within",
      label: lang === "id" ? `Update ${filters.updatedWithinDays} hari terakhir` : `Updated in last ${filters.updatedWithinDays} days`,
      clear: () => onChange({ ...filters, updatedWithinDays: undefined }),
    });
  }
  if (filters.source) {
    activePills.push({
      key: "source",
      label: filters.source === "editor" ? t.editorPick : t.top10Ranking,
      clear: () => onChange({ ...filters, source: undefined }),
    });
  }
  if (filters.slugs && filters.slugs.length > 0) {
    activePills.push({
      key: "slugs",
      label: t.filterManualPicks,
      clear: () => onChange({ ...filters, slugs: undefined }),
    });
  }
  for (const slug of filters.tags) {
    const tag = tagBySlug.get(slug);
    activePills.push({
      key: `tag-${slug}`,
      label: tag ? tagLabel(tag, lang) : slug,
      clear: () => toggleTag(slug),
    });
  }

  // Summary of what the draft currently selects, shown above the
  // Terapkan/Reset footer so the choice is readable before applying.
  const draftSummary: string[] = [];
  if (draft.q) draftSummary.push(`\u201C${draft.q}\u201D`);
  if (draft.genre) {
    const g = genreOptions.find((option) => option.slug === draft.genre);
    draftSummary.push(g ? tagLabel(g, lang) : genreLabel(t, draft.genre));
  }
  if (draft.status) {
    draftSummary.push(
      draft.status === "completed"
        ? t.completed
        : draft.status === "hiatus"
          ? t.statusHiatus
          : t.ongoing,
    );
  }
  if (draft.language) {
    draftSummary.push(draft.language === "id" ? t.languageId : t.languageEn);
  }
  if (draft.country) draftSummary.push(countryName(draft.country, lang));
  if (draft.minChapters)
    draftSummary.push(lang === "id" ? `Minimal ${draft.minChapters} bab` : `At least ${draft.minChapters} chapters`);
  if (draft.updatedWithinDays)
    draftSummary.push(lang === "id" ? `Update ${draft.updatedWithinDays} hari terakhir` : `Updated in last ${draft.updatedWithinDays} days`);
  if (draft.source)
    draftSummary.push(draft.source === "editor" ? t.editorPick : t.top10Ranking);
  if (draft.slugs && draft.slugs.length > 0)
    draftSummary.push(t.filterManualPicks);
  for (const slug of draft.tags) {
    const tag = tagBySlug.get(slug);
    draftSummary.push(tag ? tagLabel(tag, lang) : slug);
  }

  const panel = (
    <div>
      <div className="sticky -top-5 z-10 -mx-5 -mt-5 flex items-center justify-between gap-3 bg-white/70 px-5 pb-3 pt-5 backdrop-blur-xl dark:bg-graphite-surface/70 sm:-top-6 sm:-mx-6 sm:-mt-6 sm:px-6 sm:pt-6 [@media(max-height:600px)]:-top-4 [@media(max-height:600px)]:-mx-4 [@media(max-height:600px)]:-mt-4 [@media(max-height:600px)]:px-4 [@media(max-height:600px)]:pt-4">
        <h3 className="aks-h2">
          {t.filterTitle}
        </h3>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label={t.filterClose}
          className="aks-icon-btn"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-5 w-5">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>

      {/* Columns, not grid: a tall open section in a grid row left
          the other columns of that row empty (audit #5). Sections
          pack down each column instead. */}
      <div className="mt-3 gap-x-8 sm:mt-5 sm:columns-2 lg:columns-3">
        <Section
          title={t.genreFilterLabel}
          type="radio"
          name="filter-genre"
          {...sectionProps("filter-genre")}
          searchPlaceholder={t.filterSearchOption}
          noMatchLabel={t.filterNoMatch}
          options={[
            {
              key: "__all",
              label: t.allGenres,
              checked: !draft.genre,
              onChange: () => setDraft({ ...draft, genre: undefined }),
            },
            ...genreOptions.map((genre) => ({
              key: genre.slug,
              label: tagLabel(genre, lang),
              checked: draft.genre === genre.slug,
              onChange: () => setDraft({ ...draft, genre: genre.slug }),
            })),
          ]}
        />

        <Section
          title={t.statusLabel}
          type="radio"
          name="filter-status"
          {...sectionProps("filter-status")}
          searchPlaceholder={t.filterSearchOption}
          noMatchLabel={t.filterNoMatch}
          options={[
            {
              key: "__all",
              label: t.statusAll,
              checked: !draft.status,
              onChange: () => setDraft({ ...draft, status: undefined }),
            },
            ...(
              [
                ["ongoing", t.ongoing],
                ["completed", t.completed],
                ["hiatus", t.statusHiatus],
              ] as const
            ).map(([value, label]) => ({
              key: value,
              label,
              checked: draft.status === value,
              onChange: () => setDraft({ ...draft, status: value }),
            })),
          ]}
        />

        <Section
          title={t.novelLanguage}
          type="radio"
          name="filter-language"
          {...sectionProps("filter-language")}
          searchPlaceholder={t.filterSearchOption}
          noMatchLabel={t.filterNoMatch}
          options={[
            {
              key: "__all",
              label: t.allLanguages,
              checked: !draft.language,
              onChange: () => setDraft({ ...draft, language: undefined }),
            },
            ...LANGUAGES.map((l) => ({
              key: l,
              label: l === "id" ? t.languageId : t.languageEn,
              checked: draft.language === l,
              onChange: () => setDraft({ ...draft, language: l }),
            })),
          ]}
        />

        <Section
          title={t.countryLabel}
          type="radio"
          name="filter-country"
          {...sectionProps("filter-country")}
          searchPlaceholder={t.filterSearchOption}
          noMatchLabel={t.filterNoMatch}
          options={[
            {
              key: "__all",
              label: t.countryAll,
              checked: !draft.country,
              onChange: () => setDraft({ ...draft, country: undefined }),
            },
            ...COUNTRIES.map((code) => ({
              key: code,
              label: countryName(code, lang),
              checked: draft.country === code,
              onChange: () => setDraft({ ...draft, country: code }),
            })),
          ]}
        />

        <Section
          title={lang === "id" ? "Jumlah Bab" : "Chapter Count"}
          type="radio"
          name="filter-min-chapters"
          {...sectionProps("filter-min-chapters")}
          searchPlaceholder={t.filterSearchOption}
          noMatchLabel={t.filterNoMatch}
          options={[
            {
              key: "__all",
              label: lang === "id" ? "Berapa pun" : "Any length",
              checked: !draft.minChapters,
              onChange: () => setDraft({ ...draft, minChapters: undefined }),
            },
            ...[10, 50, 100, 300].map((n) => ({
              key: String(n),
              label: lang === "id" ? `Minimal ${n} bab` : `At least ${n} chapters`,
              checked: draft.minChapters === n,
              onChange: () => setDraft({ ...draft, minChapters: n }),
            })),
          ]}
        />

        <Section
          title={lang === "id" ? "Terakhir Update" : "Recently Updated"}
          type="radio"
          name="filter-updated-within"
          {...sectionProps("filter-updated-within")}
          searchPlaceholder={t.filterSearchOption}
          noMatchLabel={t.filterNoMatch}
          options={[
            {
              key: "__all",
              label: lang === "id" ? "Kapan pun" : "Any time",
              checked: !draft.updatedWithinDays,
              onChange: () => setDraft({ ...draft, updatedWithinDays: undefined }),
            },
            ...[7, 30, 90].map((n) => ({
              key: String(n),
              label: lang === "id" ? `${n} hari terakhir` : `Last ${n} days`,
              checked: draft.updatedWithinDays === n,
              onChange: () => setDraft({ ...draft, updatedWithinDays: n }),
            })),
          ]}
        />

        {tagFacets.map((facet) => (
          <Section
            key={facet.facet}
            title={
              (lang === "id" ? facet.labelId : facet.labelEn) ||
              (FACET_LABEL_KEY[facet.facet]
                ? String(t[FACET_LABEL_KEY[facet.facet]])
                : facet.facet.replace(/_/g, " "))
            }
            type="checkbox"
            name={`filter-${facet.facet}`}
            {...sectionProps(`filter-${facet.facet}`)}
            searchPlaceholder={t.filterSearchOption}
            noMatchLabel={t.filterNoMatch}
            options={facet.tags.map((tag) => ({
              key: tag.slug,
              label: tagLabel(tag, lang),
              checked: draft.tags.includes(tag.slug),
              onChange: () => toggleDraftTag(tag.slug),
            }))}
          />
        ))}
      </div>

      <div className="sticky -bottom-5 -mx-5 mt-2 border-t border-ink/10 bg-white/70 px-5 pb-5 pt-4 backdrop-blur-xl dark:border-white/10 dark:bg-graphite-surface/70 sm:-bottom-6 sm:-mx-6 sm:px-6 sm:pb-6 [@media(max-height:600px)]:-bottom-4 [@media(max-height:600px)]:-mx-4 [@media(max-height:600px)]:px-4 [@media(max-height:600px)]:pb-4">
        <p className="aks-meta" aria-live="polite">
          {draftCount > 0
            ? `${t.filterActive.replace("{count}", String(draftCount))}: ${draftSummary.join(", ")}`
            : t.filterNoneActive}
        </p>
        <div className="mt-3 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() =>
              setDraft({
                ...EMPTY_FILTERS,
                sort: draft.sort,
                q: draft.q,
                source: draft.source,
                slugs: draft.slugs,
              })
            }
            className="aks-btn-secondary"
          >
            {t.filterReset}
          </button>
          <button
            type="button"
            onClick={() => {
              onChange(draft);
              setOpen(false);
            }}
            className="aks-btn-primary"
          >
            {t.filterApply}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="relative">
      {/* Baris atas katalog (screenshot Rizieq): tombol Filter
          (corong) + teks jumlah novel + dropdown urutan, dalam
          pill melayang blur navy-putih yang nempel di bawah
          navbar pas scroll. */}
      <div className="aks-glass-chrome sticky top-[4.75rem] z-30 flex items-center gap-2 rounded-full border border-ink/10 bg-white/70 p-1.5 shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite/70 sm:gap-3 sm:p-2">
        <button
          type="button"
          onClick={() => { setDraft(filters); setOpen((v) => !v); }}
          aria-expanded={open}
          aria-haspopup="dialog"
          className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold sm:gap-2 sm:px-4 transition active:scale-[0.97] ${
            count > 0
              ? "bg-ice-calm text-white shadow-card hover:bg-ice-calmHover dark:bg-ice-calmDark"
              : "bg-ice-soft text-ice-deep hover:bg-ice/20 dark:bg-ice/15 dark:text-ice-bright dark:hover:bg-ice/25"
          }`}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]">
            <path d="M4 5h16l-6.2 7.2V19l-3.6-2v-4.8L4 5Z" />
          </svg>
          {t.filter}
          {count > 0 && " "}
          {count > 0 && (
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-white/25 px-1 text-[11px] font-bold tabular-nums text-white">
              {count}
            </span>
          )}
        </button>

        <p aria-live="polite" className="aks-meta shrink-0 whitespace-nowrap tabular-nums">
          {t.filterResults.replace(
            "{count}",
            resultCapped ? `${resultCount}+` : String(resultCount),
          )}
        </p>

        <label className="ml-auto flex min-w-0 items-center justify-end gap-2 text-sm font-medium text-ink/70 dark:text-white/65">
          <span className="hidden sm:inline">{t.sortLabel}</span>
          {/* Dropdown urutan: native select (a11y/keyboard utuh),
              chevron custom. Pilihan = sort yang backend dukung
              (popular/updated/latest/rating/chapters), default
              Terpopuler. */}
          <span className="relative inline-flex min-w-0">
            <select
              value={filters.sort}
              onChange={(e) =>
                onChange({ ...filters, sort: e.target.value as NovelSort })
              }
              aria-label={t.sortLabel}
              className="min-h-[44px] w-full min-w-0 cursor-pointer appearance-none truncate rounded-full border border-transparent bg-ink/[0.05] py-2 pl-3.5 pr-9 text-sm font-semibold text-ink outline-none transition hover:bg-ink/[0.08] focus:border-ice-deep focus:ring-2 focus:ring-ice/25 active:scale-[0.98] dark:bg-white/[0.08] dark:text-white dark:hover:bg-white/[0.12] [&>option]:bg-white [&>option]:text-ink dark:[&>option]:bg-graphite-surface dark:[&>option]:text-white"
            >
              <option value="popular">{t.sortPopular}</option>
              <option value="updated">{t.sortUpdated}</option>
              <option value="latest">{t.sortLatest}</option>
              <option value="rating">{t.sortRating}</option>
              <option value="chapters">{lang === "id" ? "Bab Terbanyak" : "Most Chapters"}</option>
            </select>
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="pointer-events-none absolute right-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-ink/65 dark:text-white/65"
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          </span>
        </label>
      </div>

      {/* Active filters: one neat removable-pill line, only when active */}
      {activePills.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {activePills.map((pill) => (
            <button
              key={pill.key}
              type="button"
              onClick={pill.clear}
              aria-label={`${t.filterClear}: ${pill.label}`}
              className="aks-fade-in aks-pill max-w-full !bg-ice-soft text-ice-deep hover:!bg-ice/25 dark:!bg-ice/15 dark:text-ice-bright dark:hover:!bg-ice/25"
            >
              <span className="min-w-0 truncate">{pill.label}</span>
              <span aria-hidden="true" className="shrink-0 text-base leading-none">×</span>
            </button>
          ))}
          <button
            type="button"
            onClick={() => onChange({ ...EMPTY_FILTERS, sort: filters.sort })}
            className="inline-flex min-h-[44px] items-center rounded-md px-2.5 text-[13px] font-semibold text-ink/70 underline-offset-4 transition hover:text-ice-deep hover:underline dark:text-white/60 dark:hover:text-ice-bright"
          >
            {t.filterClear}
          </button>
        </div>
      )}

      {open && (
        <ModalShell
          label={t.filterTitle}
          onClose={() => setOpen(false)}
          closeOnBack
          frosted
          panelClassName="max-w-4xl"
        >
          {panel}
        </ModalShell>
      )}
    </div>
  );
}
