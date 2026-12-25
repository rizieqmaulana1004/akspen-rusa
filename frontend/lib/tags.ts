// frontend/lib/tags.ts — Novel classification taxonomy (shared types +
// offline fallback catalog mirroring migration 000006 seed).
// Primary categories (genre/status/language/country) live on the novel;
// these bilingual facet tags are the multi-select classification.

export interface NovelTag {
  slug: string;
  facet: string;
  labelId: string;
  labelEn: string;
}

/**
 * True for 18+ stories: the backend's `is_adult` flag when present,
 * else the age_rating "age-18" tag (mock/stored novels predating the
 * flag). An explicit isAdult=false wins over the tag fallback.
 */
export function isAdultNovel(novel: {
  isAdult?: boolean;
  tags: NovelTag[];
}): boolean {
  return (
    novel.isAdult ??
    novel.tags.some((tag) => tag.facet === "age_rating" && tag.slug === "age-18")
  );
}

export interface TagFacet {
  facet: string;
  /** Bilingual facet label from the DB (GET /tags); absent in fallback. */
  labelId?: string;
  labelEn?: string;
  tags: NovelTag[];
}

/**
 * Offline fallback genre list (the canonical ten) with bilingual
 * labels, used when GET /tags has no genre facet or is unreachable.
 * The live list is admin-managed in the dashboard taxonomy.
 */
export const FALLBACK_GENRE_TAGS: NovelTag[] = [
  { slug: "romance", facet: "genre", labelId: "Romansa", labelEn: "Romance" },
  { slug: "mystery", facet: "genre", labelId: "Misteri", labelEn: "Mystery" },
  { slug: "historical", facet: "genre", labelId: "Fiksi Sejarah", labelEn: "Historical Fiction" },
  { slug: "contemporary", facet: "genre", labelId: "Kontemporer", labelEn: "Contemporary" },
  { slug: "fantasy", facet: "genre", labelId: "Fantasi", labelEn: "Fantasy" },
  { slug: "science-fiction", facet: "genre", labelId: "Fiksi Ilmiah", labelEn: "Science Fiction" },
  { slug: "thriller", facet: "genre", labelId: "Thriller", labelEn: "Thriller" },
  { slug: "horror", facet: "genre", labelId: "Horor", labelEn: "Horror" },
  { slug: "comedy", facet: "genre", labelId: "Komedi", labelEn: "Comedy" },
  { slug: "drama", facet: "genre", labelId: "Drama", labelEn: "Drama" },
];

/**
 * Genre options from the taxonomy facets (facet "genre" from
 * GET /tags, labels from the DB), falling back to the canonical
 * list when the facet is missing/empty.
 */
export function genreOptionsFromFacets(facets: TagFacet[]): NovelTag[] {
  const genreFacet = facets.find((facet) => facet.facet === "genre");
  return genreFacet && genreFacet.tags.length > 0
    ? genreFacet.tags
    : FALLBACK_GENRE_TAGS;
}

/** Keep a novel's current genre selectable even if it left the list. */
export function withCurrentGenre(options: NovelTag[], slug: string): NovelTag[] {
  if (!slug || options.some((option) => option.slug === slug)) return options;
  return [{ slug, facet: "genre", labelId: slug, labelEn: slug }, ...options];
}

export const FACET_ORDER = [
  "mc_type",
  "trope",
  "theme",
  "setting",
  "mood",
  "ending",
  "pov",
  "mc_power",
  "target_reader",
  "age_rating",
  "update_frequency",
] as const;

/** Offline fallback when GET /api/v1/tags is unreachable. */
export const MOCK_TAG_FACETS: TagFacet[] = [
  { facet: "mc_type", tags: [
    { slug: "quiet", facet: "mc_type", labelId: "Pendiam", labelEn: "Quiet" },
    { slug: "badass", facet: "mc_type", labelId: "Sangar", labelEn: "Badass" },
    { slug: "antisocial", facet: "mc_type", labelId: "Antisosial", labelEn: "Antisocial" },
    { slug: "perfectionist", facet: "mc_type", labelId: "Perfeksionis", labelEn: "Perfectionist" },
    { slug: "cold", facet: "mc_type", labelId: "Dingin", labelEn: "Cold" },
    { slug: "cheerful", facet: "mc_type", labelId: "Ceria", labelEn: "Cheerful" },
    { slug: "genius", facet: "mc_type", labelId: "Jenius", labelEn: "Genius" },
    { slug: "naive", facet: "mc_type", labelId: "Polos", labelEn: "Naive" },
    { slug: "warm", facet: "mc_type", labelId: "Hangat", labelEn: "Warm" },
    { slug: "mysterious", facet: "mc_type", labelId: "Misterius", labelEn: "Mysterious" },
    { slug: "stubborn", facet: "mc_type", labelId: "Keras Kepala", labelEn: "Stubborn" },
    { slug: "gentle", facet: "mc_type", labelId: "Lembut", labelEn: "Gentle" },
  ] },
  { facet: "trope", tags: [
    { slug: "revenge", facet: "trope", labelId: "Balas Dendam", labelEn: "Revenge" },
    { slug: "reincarnation", facet: "trope", labelId: "Reinkarnasi", labelEn: "Reincarnation" },
    { slug: "transmigration", facet: "trope", labelId: "Transmigrasi", labelEn: "Transmigration" },
    { slug: "contract-marriage", facet: "trope", labelId: "Kawin Kontrak", labelEn: "Contract Marriage" },
    { slug: "ceo", facet: "trope", labelId: "CEO", labelEn: "CEO" },
    { slug: "enemies-to-lovers", facet: "trope", labelId: "Musuh Jadi Cinta", labelEn: "Enemies to Lovers" },
    { slug: "slow-burn", facet: "trope", labelId: "Cinta Perlahan", labelEn: "Slow Burn" },
    { slug: "second-chance", facet: "trope", labelId: "Kesempatan Kedua", labelEn: "Second Chance" },
    { slug: "secret-identity", facet: "trope", labelId: "Identitas Rahasia", labelEn: "Secret Identity" },
    { slug: "childhood-friends", facet: "trope", labelId: "Teman Masa Kecil", labelEn: "Childhood Friends" },
    { slug: "amnesia", facet: "trope", labelId: "Amnesia", labelEn: "Amnesia" },
    { slug: "time-travel", facet: "trope", labelId: "Perjalanan Waktu", labelEn: "Time Travel" },
  ] },
  { facet: "theme", tags: [
    { slug: "family", facet: "theme", labelId: "Keluarga", labelEn: "Family" },
    { slug: "friendship", facet: "theme", labelId: "Persahabatan", labelEn: "Friendship" },
    { slug: "love", facet: "theme", labelId: "Cinta", labelEn: "Love" },
    { slug: "loss", facet: "theme", labelId: "Kehilangan", labelEn: "Loss" },
    { slug: "ambition", facet: "theme", labelId: "Ambisi", labelEn: "Ambition" },
    { slug: "redemption", facet: "theme", labelId: "Penebusan", labelEn: "Redemption" },
    { slug: "identity", facet: "theme", labelId: "Jati Diri", labelEn: "Identity" },
    { slug: "power", facet: "theme", labelId: "Kekuasaan", labelEn: "Power" },
    { slug: "justice", facet: "theme", labelId: "Keadilan", labelEn: "Justice" },
    { slug: "coming-of-age", facet: "theme", labelId: "Pendewasaan", labelEn: "Coming of Age" },
  ] },
  { facet: "setting", tags: [
    { slug: "kingdom", facet: "setting", labelId: "Kerajaan", labelEn: "Kingdom" },
    { slug: "school", facet: "setting", labelId: "Sekolah", labelEn: "School" },
    { slug: "office", facet: "setting", labelId: "Kantor", labelEn: "Office" },
    { slug: "modern-city", facet: "setting", labelId: "Kota Modern", labelEn: "Modern City" },
    { slug: "apocalypse", facet: "setting", labelId: "Kiamat", labelEn: "Apocalypse" },
    { slug: "isekai", facet: "setting", labelId: "Isekai", labelEn: "Isekai" },
    { slug: "village", facet: "setting", labelId: "Desa", labelEn: "Village" },
    { slug: "small-town", facet: "setting", labelId: "Kota Kecil", labelEn: "Small Town" },
    { slug: "port-city", facet: "setting", labelId: "Kota Pelabuhan", labelEn: "Port City" },
  ] },
  { facet: "mood", tags: [
    { slug: "dark", facet: "mood", labelId: "Gelap", labelEn: "Dark" },
    { slug: "fluffy", facet: "mood", labelId: "Lembut Hangat", labelEn: "Fluffy" },
    { slug: "angst", facet: "mood", labelId: "Gelisah", labelEn: "Angst" },
    { slug: "comedy", facet: "mood", labelId: "Komedi", labelEn: "Comedy" },
    { slug: "thrilling", facet: "mood", labelId: "Menegangkan", labelEn: "Thrilling" },
    { slug: "heartwarming", facet: "mood", labelId: "Menyentuh", labelEn: "Heartwarming" },
    { slug: "melancholic", facet: "mood", labelId: "Melankolis", labelEn: "Melancholic" },
    { slug: "cozy", facet: "mood", labelId: "Nyaman", labelEn: "Cozy" },
  ] },
  { facet: "ending", tags: [
    { slug: "happy-ending", facet: "ending", labelId: "Akhir Bahagia", labelEn: "Happy Ending" },
    { slug: "sad-ending", facet: "ending", labelId: "Akhir Sedih", labelEn: "Sad Ending" },
    { slug: "open-ending", facet: "ending", labelId: "Akhir Terbuka", labelEn: "Open Ending" },
    { slug: "bittersweet-ending", facet: "ending", labelId: "Pahit Manis", labelEn: "Bittersweet Ending" },
  ] },
  { facet: "pov", tags: [
    { slug: "first-person", facet: "pov", labelId: "Sudut Pandang Orang Pertama", labelEn: "First Person" },
    { slug: "third-person", facet: "pov", labelId: "Sudut Pandang Orang Ketiga", labelEn: "Third Person" },
    { slug: "female-lead", facet: "pov", labelId: "Tokoh Utama Perempuan", labelEn: "Female Lead" },
    { slug: "male-lead", facet: "pov", labelId: "Tokoh Utama Laki-laki", labelEn: "Male Lead" },
    { slug: "dual-pov", facet: "pov", labelId: "Dua Sudut Pandang", labelEn: "Dual POV" },
  ] },
  { facet: "mc_power", tags: [
    { slug: "overpowered", facet: "mc_power", labelId: "Terlalu Kuat", labelEn: "Overpowered" },
    { slug: "underdog-growth", facet: "mc_power", labelId: "Underdog Bertumbuh", labelEn: "Underdog Growth" },
    { slug: "hidden-genius", facet: "mc_power", labelId: "Jenius Tersembunyi", labelEn: "Hidden Genius" },
    { slug: "ordinary", facet: "mc_power", labelId: "Orang Biasa", labelEn: "Ordinary" },
  ] },
  { facet: "target_reader", tags: [
    { slug: "teen", facet: "target_reader", labelId: "Remaja", labelEn: "Teen" },
    { slug: "adult", facet: "target_reader", labelId: "Dewasa", labelEn: "Adult" },
  ] },
  { facet: "age_rating", tags: [
    { slug: "age-13", facet: "age_rating", labelId: "13+", labelEn: "13+" },
    { slug: "age-16", facet: "age_rating", labelId: "16+", labelEn: "16+" },
    { slug: "age-18", facet: "age_rating", labelId: "18+", labelEn: "18+" },
  ] },
  { facet: "update_frequency", tags: [
    { slug: "daily", facet: "update_frequency", labelId: "Harian", labelEn: "Daily" },
    { slug: "weekly", facet: "update_frequency", labelId: "Mingguan", labelEn: "Weekly" },
    { slug: "irregular", facet: "update_frequency", labelId: "Tidak Tentu", labelEn: "Irregular" },
  ] },
];

export const TAG_BY_SLUG: Record<string, NovelTag> = Object.fromEntries(
  MOCK_TAG_FACETS.flatMap((f) => f.tags.map((t) => [t.slug, t])),
);

/** Resolve seed tag slugs to full tag objects (mock novels). */
export function tagsOf(slugs: string[]): NovelTag[] {
  return slugs.flatMap((slug) => {
    const tag = TAG_BY_SLUG[slug];
    return tag ? [tag] : [];
  });
}

// Legacy DB seed rows carried English label_id values ("Badass",
// "Happy Ending", …). Fresh seeds are Indonesian now, but an
// existing database keeps the old row until an admin edits the
// taxonomy — map the exact legacy values so ID chips never leak
// English. An admin-renamed label (anything else) passes through.
const LEGACY_LABEL_ID: Record<string, string> = {
  Badass: "Sangar",
  "Slow Burn": "Cinta Perlahan",
  Apocalypse: "Kiamat",
  Fluffy: "Lembut Hangat",
  Angst: "Gelisah",
  Cozy: "Nyaman",
  "Happy Ending": "Akhir Bahagia",
  "Sad Ending": "Akhir Sedih",
  "Open Ending": "Akhir Terbuka",
  Bittersweet: "Pahit Manis",
  Overpowered: "Terlalu Kuat",
  // Genre/visibility slugs that leaked raw into ID chips.
  Historical: "Fiksi Sejarah",
  historical: "Fiksi Sejarah",
  Public: "Publik",
  PUBLIC: "Publik",
  public: "Publik",
  Deadline: "Tenggat",
  Budget: "Anggaran",
};

export function tagLabel(tag: NovelTag, lang: "id" | "en"): string {
  if (lang === "en") return tag.labelEn;
  return LEGACY_LABEL_ID[tag.labelId] ?? tag.labelId;
}
