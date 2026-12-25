import { redirect } from "next/navigation";
import { HomeClient } from "@/components/HomeClient";
import {
  fetchBrowseNovels,
  fetchHeroSlidesWithSource,
  fetchHomeFeed,
  fetchHomeSections,
  fetchTagsWithSource,
} from "@/lib/api";
import {
  DEFAULT_HOME_SECTIONS,
  fetchSectionNovels,
} from "@/lib/homeSectionFetch";
import { localizeHref } from "@/lib/locale";
import { serverLanguage } from "@/lib/pageTitle";
import {
  browseFiltersToHref,
  hasBrowseParams,
  parseBrowseFilters,
  type BrowseSearchParams,
} from "@/lib/browseParams";

// Rich home: Hero + Peringkat 10 + Populer + Pilihan Editor +
// Tamat + Rating + Baru Diperbarui + Genre + Pekerjaan CTA,
// de-duplicated across sections in HomeClient. Each row fetches
// its own sort/filter candidate list below. The catalogue +
// classification filters live on /jelajahi; legacy
// browse URLs (/?genre=…, /?q=…, /?browse=1, old view-all links)
// redirect there with their filters intact instead of rendering a
// dead filter zone on the home page.
export const dynamic = "force-dynamic";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<BrowseSearchParams>;
}) {
  const params = await searchParams;
  if (hasBrowseParams(params)) {
    redirect(
      localizeHref(
        browseFiltersToHref(parseBrowseFilters(params)),
        await serverLanguage(),
      ),
    );
  }
  const [feed, catalog, completed, topRated, recentlyUpdated, tags, hero, sections] =
    await Promise.all([
      fetchHomeFeed(),
      fetchBrowseNovels({ sort: "popular" }),
      fetchBrowseNovels({ status: "completed", sort: "popular" }),
      fetchBrowseNovels({ sort: "rating" }),
      fetchBrowseNovels({ sort: "updated" }),
      fetchTagsWithSource(),
      fetchHeroSlidesWithSource(),
      fetchHomeSections(),
    ]);
  const homeSections = sections.length > 0 ? sections : DEFAULT_HOME_SECTIONS;
  const pools = {
    catalog: catalog.novels,
    completed: completed.novels,
    topRated: topRated.novels,
    recentlyUpdated: recentlyUpdated.novels,
  };
  const sectionNovels: Record<string, typeof catalog.novels> = {};
  await Promise.all(
    homeSections.map(async (section) => {
      sectionNovels[section.id] = await fetchSectionNovels(section, pools);
    }),
  );
  return (
    <HomeClient
      feed={feed}
      catalog={catalog.novels}
      candidates={{
        completed: completed.novels,
        topRated: topRated.novels,
        recentlyUpdated: recentlyUpdated.novels,
      }}
      facets={tags.facets}
      homeSections={homeSections}
      sectionNovels={sectionNovels}
      promoSlides={hero.slides}
      mockParts={{
        catalog: [catalog, completed, topRated, recentlyUpdated].some(
          (part) => part.source === "mock",
        ),
        tags: tags.source === "mock",
        hero: hero.source === "fallback",
      }}
    />
  );
}
