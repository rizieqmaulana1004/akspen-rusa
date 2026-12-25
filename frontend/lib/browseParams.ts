// Browse (/jelajahi) URL params <-> filters, shared by the server
// page, the browse client, and the legacy-home redirect. Pure and
// server-safe: BrowseFilters is a type-only import (FilterBar is a
// client component; spreading its runtime exports on the server
// yields {} — that bug once stuck the homepage in filtering mode).

import type { BrowseFilters } from "@/components/FilterBar";
import { isCatalogKind } from "./adaptations.ts";
import type { NovelSort } from "@/lib/api";
import type { Language } from "@/lib/mock";

export interface BrowseSearchParams {
  /** Klasifikasi katalog: all|novel|comic|audiobook|fanfic. */
  kind?: string;
  q?: string;
  genre?: string;
  language?: string;
  status?: string;
  country?: string;
  tags?: string;
  sort?: string;
  min_chapters?: string;
  updated_within_days?: string;
  browse?: string;
  /** Homepage-section source: editor | ranking. */
  source?: string;
  /** Taxonomy facet + value (?facet=mood&value=dark); facet=genre
   *  maps to the genre filter, other facets to the tag filter. */
  facet?: string;
  value?: string;
  /** Manual picks: comma-separated novel slugs. */
  slugs?: string;
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function parseBrowseFilters(params: BrowseSearchParams): BrowseFilters {
  const filters: BrowseFilters = { tags: [], sort: "popular" };
  if (isCatalogKind(params.kind) && params.kind !== "novel") {
    filters.kind = params.kind;
  }
  const q = params.q?.trim().slice(0, 80);
  if (q) filters.q = q;
  // Genres are admin-managed taxonomy; accept any well-formed slug.
  if (params.genre && SLUG.test(params.genre)) filters.genre = params.genre;
  if (params.language === "id" || params.language === "en") {
    filters.language = params.language as Language;
  }
  if (
    params.status === "ongoing" ||
    params.status === "completed" ||
    params.status === "hiatus"
  ) {
    filters.status = params.status;
  }
  if (params.country && /^[A-Za-z]{2}$/.test(params.country)) {
    filters.country = params.country.toUpperCase();
  }
  if (params.tags) {
    filters.tags = params.tags
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter((s) => SLUG.test(s))
      .slice(0, 30);
  }
  const minChapters = Number(params.min_chapters);
  if (Number.isInteger(minChapters) && minChapters > 0 && minChapters <= 10000) {
    filters.minChapters = minChapters;
  }
  const updatedWithin = Number(params.updated_within_days);
  if (Number.isInteger(updatedWithin) && updatedWithin > 0 && updatedWithin <= 365) {
    filters.updatedWithinDays = updatedWithin;
  }
  if (params.browse === "1") filters.browseAll = true;
  if (params.source === "editor" || params.source === "ranking") {
    filters.source = params.source;
    // Ranking is the reads order; make it explicit so a stray
    // sort param cannot silently re-order the ranking view.
    if (params.source === "ranking") filters.sort = "popular";
  }
  if (
    params.facet &&
    params.value &&
    /^[a-z0-9]+([_-][a-z0-9]+)*$/.test(params.facet) &&
    SLUG.test(params.value)
  ) {
    if (params.facet === "genre") {
      if (!filters.genre) filters.genre = params.value;
    } else if (!filters.tags.includes(params.value)) {
      filters.tags = [...filters.tags, params.value].slice(0, 30);
    }
  }
  if (params.slugs) {
    const slugs = params.slugs
      .split(",")
      .map((slug) => slug.trim().toLowerCase())
      .filter((slug) => SLUG.test(slug))
      .slice(0, 60);
    if (slugs.length > 0) filters.slugs = slugs;
  }
  if (
    filters.source !== "ranking" &&
    (params.sort === "popular" ||
    params.sort === "latest" ||
    params.sort === "rating" ||
    params.sort === "chapters" ||
      params.sort === "updated")
  ) {
    filters.sort = params.sort as NovelSort;
  }
  return filters;
}

/** Canonical /jelajahi URL for a filter set (default sort omitted). */
export function browseFiltersToHref(f: BrowseFilters): string {
  const params = new URLSearchParams();
  if (f.kind && f.kind !== "novel") params.set("kind", f.kind);
  if (f.q) params.set("q", f.q);
  if (f.genre) params.set("genre", f.genre);
  if (f.language) params.set("language", f.language);
  if (f.status) params.set("status", f.status);
  if (f.country) params.set("country", f.country);
  if (f.tags.length > 0) params.set("tags", f.tags.join(","));
  if (f.minChapters) params.set("min_chapters", String(f.minChapters));
  if (f.updatedWithinDays) params.set("updated_within_days", String(f.updatedWithinDays));
  if (f.source) params.set("source", f.source);
  if (f.slugs && f.slugs.length > 0) params.set("slugs", f.slugs.join(","));
  if (f.sort !== "popular") params.set("sort", f.sort);
  const qs = params.toString();
  return qs ? `/jelajahi?${qs}` : "/jelajahi";
}

/** True when a legacy home URL carries browse intent (/?genre=…
 * etc.) and should land on /jelajahi instead of the slim home. */
export function hasBrowseParams(params: BrowseSearchParams): boolean {
  return Boolean(
    params.kind ||
      params.q ||
      params.genre ||
      params.language ||
      params.status ||
      params.country ||
      params.tags ||
      params.sort ||
      params.min_chapters ||
      params.updated_within_days ||
      params.browse ||
      params.source ||
      params.facet ||
      params.slugs,
  );
}
