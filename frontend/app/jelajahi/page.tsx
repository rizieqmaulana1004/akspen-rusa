import { BrowseClient } from "@/components/BrowseClient";
import { fetchBrowseNovels, fetchTagsWithSource } from "@/lib/api";
import {
  parseBrowseFilters,
  type BrowseSearchParams,
} from "@/lib/browseParams";
import { rankEditorPicks } from "@/lib/homeSections";
import { pageTitle } from "@/lib/pageTitle";

export const generateMetadata = () => pageTitle("browseTitle");

// Full catalogue browse (audit 2026-12-16): classification filters
// come from searchParams, so filtered views are shareable URLs.
// Every fetch falls back to labeled mock data when the API is
// unreachable, so this page also builds/renders with no backend.
export const dynamic = "force-dynamic";

export default async function JelajahiPage({
  searchParams,
}: {
  searchParams: Promise<BrowseSearchParams>;
}) {
  const filters = parseBrowseFilters(await searchParams);
  const { source, ...fetchFilters } = filters;
  const hasOtherFilters = Boolean(
    fetchFilters.q ||
      fetchFilters.genre ||
      fetchFilters.status ||
      fetchFilters.tags.length > 0 ||
      fetchFilters.slugs?.length,
  );
  const [browse, tags] = await Promise.all([
    (async () => {
      if (source === "editor" && !hasOtherFilters) {
        // Pilihan Editor has no backend flag: the editorial blend
        // ranks the popular + top-rated pools, same as Beranda.
        const [popular, rated] = await Promise.all([
          fetchBrowseNovels({ ...fetchFilters, sort: "popular" }),
          fetchBrowseNovels({ ...fetchFilters, sort: "rating" }),
        ]);
        return {
          novels: rankEditorPicks([...popular.novels, ...rated.novels]).slice(0, 60),
          source: popular.source,
        };
      }
      const result = await fetchBrowseNovels(fetchFilters);
      return source === "editor"
        ? { ...result, novels: rankEditorPicks(result.novels) }
        : result;
    })(),
    fetchTagsWithSource(),
  ]);
  return (
    <BrowseClient
      browse={browse.novels}
      filters={filters}
      facets={tags.facets}
      mockParts={{
        browse: browse.source === "mock",
        tags: tags.source === "mock",
      }}
    />
  );
}
