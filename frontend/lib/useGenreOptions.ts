"use client";

// Dynamic genre options for client components that don't already
// receive taxonomy facets as props (search card, fanfic dialog).
// Reads facet "genre" from GET /tags (labels from the DB, admin-
// managed in the dashboard taxonomy); fetchTags already falls back
// to the built-in catalog when the API is unreachable, and
// genreOptionsFromFacets falls back to the canonical genre list
// when the facet is absent. The fetch is shared/cached per page.

import { useEffect, useState } from "react";
import { fetchTags } from "./api";
import {
  FALLBACK_GENRE_TAGS,
  genreOptionsFromFacets,
  type NovelTag,
} from "./tags";

let cached: Promise<NovelTag[]> | null = null;

function loadGenreOptions(): Promise<NovelTag[]> {
  cached ??= fetchTags()
    .then((facets) => genreOptionsFromFacets(facets))
    .catch(() => FALLBACK_GENRE_TAGS);
  return cached;
}

/** Pass enabled=false to defer the fetch until the UI opens. */
export function useGenreOptions(enabled = true): NovelTag[] {
  const [options, setOptions] = useState<NovelTag[]>(FALLBACK_GENRE_TAGS);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void loadGenreOptions().then((loaded) => {
      if (alive) setOptions(loaded);
    });
    return () => {
      alive = false;
    };
  }, [enabled]);
  return options;
}
