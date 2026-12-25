// frontend/lib/adaptations.ts — adaptation ecosystem client
// (audiobook / comic / fanfic / translation licenses, offers,
// per-chapter unlocks, chapter+audiobook bundles, VO subscriptions,
// mixed catalog). Contract paths are the backend jalur-5 routes
// under the usual /api/v1 prefix; see each fetcher.
//
// Money/share rules (concept, enforced server-side; mirrored here
// only so forms can clamp + explain): platform takes 30%, the
// original author takes at most 20% (translation: at most 50%),
// the adaptation creator keeps the rest. A creator may offer the
// author a SMALLER percent than the listed one; the author accepts,
// rejects, or counters in Penawaran. Chapter prices are set by the
// creator. The author recommends at most one adaptation per kind;
// fanfic is never recommended on the source novel.
//
// Response shapes are normalized defensively (snake_case contract,
// wrapper keys optional) so a backend field rename degrades to an
// honest empty state instead of crashing a surface. Nothing here
// invents data: unknown numbers stay null and the UI hides them.

export type AdaptationKind = "audiobook" | "comic" | "fanfic" | "translation";
export type CatalogKind = "all" | "novel" | "comic" | "audiobook" | "fanfic";

export const ADAPTATION_KINDS: AdaptationKind[] = [
  "audiobook",
  "comic",
  "fanfic",
  "translation",
];

export const CATALOG_KINDS: CatalogKind[] = [
  "all",
  "novel",
  "comic",
  "audiobook",
  "fanfic",
];

export const PLATFORM_SHARE_PERCENT = 30;

/** Author share ceiling per kind: translation 50, everything else 20. */
export function maxAuthorSharePercent(kind: AdaptationKind): number {
  return kind === "translation" ? 50 : 20;
}

export function clampAuthorSharePercent(
  kind: AdaptationKind,
  percent: number,
): number {
  if (!Number.isFinite(percent)) return 0;
  return Math.min(maxAuthorSharePercent(kind), Math.max(0, Math.round(percent)));
}

/** Creator remainder after platform 30% + author share. Never negative. */
export function creatorSharePercent(authorSharePercent: number): number {
  const author = Number.isFinite(authorSharePercent)
    ? Math.max(0, authorSharePercent)
    : 0;
  return Math.max(0, 100 - PLATFORM_SHARE_PERCENT - author);
}

/**
 * Bundle (novel chapter + audiobook chapter) price after the
 * creator's discount percent. Rounds DOWN to whole coins, matching
 * the compact-count rule; a discount can never raise the price.
 */
export function bundlePriceCoins(
  chapterPriceCoins: number,
  audioPriceCoins: number,
  discountPercent: number,
): number {
  const total =
    Math.max(0, Math.floor(chapterPriceCoins || 0)) +
    Math.max(0, Math.floor(audioPriceCoins || 0));
  const discount = Number.isFinite(discountPercent)
    ? Math.min(90, Math.max(0, discountPercent))
    : 0;
  return Math.floor((total * (100 - discount)) / 100);
}

export function isAdaptationKind(v: unknown): v is AdaptationKind {
  return (
    v === "audiobook" || v === "comic" || v === "fanfic" || v === "translation"
  );
}

export function isCatalogKind(v: unknown): v is CatalogKind {
  return (
    v === "all" ||
    v === "novel" ||
    v === "comic" ||
    v === "audiobook" ||
    v === "fanfic"
  );
}

/** Fanfic is never author-recommended on the source novel. */
export function canRecommend(kind: AdaptationKind): boolean {
  return kind !== "fanfic";
}

// ---------------------------------------------------------------------------
// Types (camelCase, UI-facing)
// ---------------------------------------------------------------------------

export interface AdaptationLicense {
  kind: AdaptationKind;
  enabled: boolean;
  authorSharePercent: number;
  terms: string;
  maxAuthorSharePercent: number;
}

export interface AdaptationPerson {
  id: string;
  displayName: string;
  username: string | null;
}

export interface AdaptationSourceNovel {
  id: string;
  slug: string;
  title: string;
  authorName: string;
}

export interface Adaptation {
  id: string;
  kind: AdaptationKind;
  title: string;
  synopsis: string;
  coverUrl: string | null;
  creator: AdaptationPerson;
  novel: AdaptationSourceNovel;
  status: string;
  chapterCount: number | null;
  /** Default per-chapter price the creator set, when listed. */
  priceCoins: number | null;
  authorSharePercent: number | null;
  recommended: boolean;
  bundleEnabled: boolean;
  bundleDiscountPercent: number | null;
  readsCount: number | null;
  likesCount: number | null;
  createdAt: string | null;
}

export interface AdaptationChapter {
  id: string;
  number: number;
  title: string;
  priceCoins: number;
  /** Server-decided entitlement (free, unlocked, subscribed, owner). */
  entitled: boolean;
  isPublished: boolean;
  /** Comic pages; only present when entitled (or owner). */
  pages: string[];
  /** Audiobook stream URL; only present when entitled (or owner). */
  audioUrl: string | null;
  /** Fanfic/translation chapter text; only when entitled. */
  body: string;
  durationSeconds: number | null;
}

export interface AdaptationOffer {
  id: string;
  kind: AdaptationKind;
  status: string;
  /** incoming = penulis sumber (keputusanmu), outgoing = kreator. */
  direction: string;
  adaptationId: string;
  adaptationTitle: string;
  novelSlug: string;
  novelTitle: string;
  creatorName: string;
  /** Percent the creator offers the author (<= listed). */
  offeredAuthorSharePercent: number | null;
  /** Percent the author listed on the license. */
  listedAuthorSharePercent: number | null;
  /** Author's counter percent, when countered. */
  counterAuthorSharePercent: number | null;
  createdAt: string | null;
}

export interface CatalogItem {
  /** Stable key: adaptation id, or novel id for novel/fanfic rows. */
  id: string;
  kind: Exclude<CatalogKind, "all">;
  title: string;
  coverUrl: string | null;
  creatorName: string;
  /** Source novel title for adaptations; "" for plain novels. */
  sourceTitle: string;
  novelSlug: string;
  chapterCount: number | null;
  priceCoins: number | null;
  recommended: boolean;
  readsCount: number | null;
  likesCount: number | null;
  status: string;
  /** Internal route (unprefixed; LocaleLink adds /[bahasa]). */
  href: string;
}

export interface AudiobookOption {
  adaptationId: string;
  title: string;
  voiceName: string;
  voiceUsername: string | null;
  coverUrl: string | null;
  chapterNumber: number;
  priceCoins: number | null;
  bundlePriceCoins: number | null;
  bundleDiscountPercent: number | null;
  entitled: boolean;
  recommended: boolean;
  subscription: VoSubscriptionPlan | null;
}

export interface VoSubscriptionPlan {
  username: string | null;
  displayName: string;
  priceCoins: number;
  durationDays: number;
  enabled: boolean;
}

export interface VoSubscription {
  id: string;
  voiceName: string;
  voiceUsername: string | null;
  status: string;
  expiresAt: string | null;
  priceCoins: number | null;
  durationDays: number | null;
}

// ---------------------------------------------------------------------------
// Defensive normalization
// ---------------------------------------------------------------------------

type Raw = Record<string, unknown>;

function asRaw(v: unknown): Raw {
  return v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Raw)
    : {};
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function strOrNull(v: unknown): string | null {
  const s = str(v).trim();
  return s ? s : null;
}

function numOrNull(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

function bool(v: unknown): boolean {
  return v === true || v === 1 || v === "true";
}

/** First present value among alias keys. */
function pick(raw: Raw, ...keys: string[]): unknown {
  for (const key of keys) {
    if (raw[key] !== undefined && raw[key] !== null) return raw[key];
  }
  return undefined;
}

/** Unwrap {items|data|<key>: [...]} or a bare array. */
function listOf(data: unknown, ...keys: string[]): Raw[] {
  if (Array.isArray(data)) return data.map(asRaw);
  const raw = asRaw(data);
  for (const key of [...keys, "items", "data", "results"]) {
    if (Array.isArray(raw[key])) return (raw[key] as unknown[]).map(asRaw);
  }
  return [];
}

/** Unwrap {<key>: {...}} or the object itself. */
function oneOf(data: unknown, ...keys: string[]): Raw {
  const raw = asRaw(data);
  for (const key of keys) {
    const inner = raw[key];
    if (inner !== null && typeof inner === "object" && !Array.isArray(inner)) {
      return inner as Raw;
    }
  }
  return raw;
}

function toKind(v: unknown, fallback: AdaptationKind = "comic"): AdaptationKind {
  const s = str(v).toLowerCase();
  if (s === "audio" || s === "audio_book") return "audiobook";
  if (s === "translation" || s === "translated") return "translation";
  return isAdaptationKind(s) ? s : fallback;
}

function toPerson(raw: Raw, flatName: unknown, flatUsername?: unknown): AdaptationPerson {
  return {
    id: str(raw.id),
    displayName:
      str(pick(raw, "display_name", "displayName", "name")) || str(flatName),
    username:
      strOrNull(pick(raw, "username")) ?? strOrNull(flatUsername),
  };
}

export function toLicense(rawInput: unknown, kindHint?: AdaptationKind): AdaptationLicense {
  const raw = asRaw(rawInput);
  const kind = toKind(pick(raw, "kind", "type"), kindHint ?? "comic");
  return {
    kind,
    enabled: bool(pick(raw, "enabled", "is_enabled", "open", "is_open")),
    authorSharePercent: clampAuthorSharePercent(
      kind,
      numOrNull(
        pick(raw, "author_share_percent", "share_percent", "author_percent", "percent"),
      ) ?? 0,
    ),
    terms: str(pick(raw, "terms", "license_terms", "note")),
    maxAuthorSharePercent:
      numOrNull(pick(raw, "max_author_share_percent", "max_percent")) ??
      maxAuthorSharePercent(kind),
  };
}

/** All four kinds, defaults filled for kinds the API omitted. */
export function toLicenseSet(data: unknown): AdaptationLicense[] {
  const rows = listOf(data, "licenses", "adaptation_licenses");
  const byKind = new Map<AdaptationKind, AdaptationLicense>();
  for (const row of rows) {
    const lic = toLicense(row);
    byKind.set(lic.kind, lic);
  }
  // Some backends key licenses by kind: {licenses: {comic: {...}}}.
  const keyed = asRaw(asRaw(data).licenses ?? asRaw(data).adaptation_licenses);
  for (const kind of ADAPTATION_KINDS) {
    if (!byKind.has(kind) && keyed[kind] !== undefined) {
      byKind.set(kind, toLicense(keyed[kind], kind));
    }
  }
  return ADAPTATION_KINDS.map(
    (kind) =>
      byKind.get(kind) ?? {
        kind,
        enabled: false,
        authorSharePercent: 0,
        terms: "",
        maxAuthorSharePercent: maxAuthorSharePercent(kind),
      },
  );
}

export function toAdaptation(rawInput: unknown): Adaptation {
  const raw = oneOf(rawInput, "adaptation");
  const kind = toKind(pick(raw, "kind", "type", "adaptation_kind"));
  const novelRaw = asRaw(pick(raw, "novel", "source_novel", "source"));
  const bundleRaw = asRaw(pick(raw, "bundle", "bundle_config"));
  return {
    id: str(pick(raw, "id", "adaptation_id")),
    kind,
    title: str(pick(raw, "title", "name")),
    synopsis: str(pick(raw, "synopsis", "description")),
    coverUrl: strOrNull(pick(raw, "cover_url", "coverUrl", "cover")),
    creator: toPerson(
      asRaw(pick(raw, "creator", "owner", "author", "voice", "illustrator")),
      pick(raw, "creator_name", "owner_name", "author_name"),
      pick(raw, "creator_username", "owner_username"),
    ),
    novel: {
      id: str(novelRaw.id) || str(pick(raw, "novel_id")),
      slug: str(novelRaw.slug) || str(pick(raw, "novel_slug", "source_slug")),
      title: str(novelRaw.title) || str(pick(raw, "novel_title", "source_title")),
      authorName:
        str(pick(novelRaw, "author_name")) ||
        str(asRaw(novelRaw.author).display_name) ||
        str(pick(raw, "novel_author_name")),
    },
    status: str(pick(raw, "status")) || "active",
    chapterCount: numOrNull(
      pick(raw, "chapter_count", "total_chapters", "chapters_count"),
    ),
    priceCoins: numOrNull(
      pick(raw, "price_coins", "chapter_price_coins", "default_price_coins"),
    ),
    authorSharePercent: numOrNull(
      pick(raw, "author_share_percent", "agreed_author_share_percent"),
    ),
    recommended: bool(pick(raw, "recommended", "is_recommended", "author_recommended")),
    bundleEnabled: bool(
      pick(raw, "bundle_enabled") ?? pick(bundleRaw, "enabled", "is_enabled"),
    ),
    bundleDiscountPercent: numOrNull(
      pick(raw, "bundle_discount_percent") ??
        pick(bundleRaw, "discount_percent", "bundle_discount_percent"),
    ),
    readsCount: numOrNull(pick(raw, "reads_count", "readers_count")),
    likesCount: numOrNull(pick(raw, "likes_count")),
    createdAt: strOrNull(pick(raw, "created_at")),
  };
}

export function toAdaptationChapter(rawInput: unknown): AdaptationChapter {
  const raw = oneOf(rawInput, "chapter");
  const rawPages = pick(raw, "pages", "page_urls", "images");
  const pages = Array.isArray(rawPages)
    ? rawPages
        .map((p) =>
          typeof p === "string" ? p : str(pick(asRaw(p), "url", "image_url")),
        )
        .filter(Boolean)
    : [];
  const price =
    numOrNull(pick(raw, "price_coins", "unlock_cost_coins", "cost_coins")) ?? 0;
  const entitledRaw = pick(
    raw,
    "entitled",
    "is_entitled",
    "unlocked",
    "is_unlocked",
    "owned",
  );
  return {
    id: str(raw.id),
    number:
      numOrNull(pick(raw, "number", "chapter_number", "sort_order")) ?? 0,
    title: str(raw.title),
    priceCoins: Math.max(0, Math.floor(price)),
    // Locked flag is the inverse signal; free chapters are entitled
    // only when the server says so or sends the content itself.
    entitled:
      entitledRaw !== undefined
        ? bool(entitledRaw)
        : pick(raw, "is_locked", "locked") !== undefined
          ? !bool(pick(raw, "is_locked", "locked"))
          : pages.length > 0 ||
            Boolean(strOrNull(pick(raw, "audio_url"))) ||
            Boolean(str(raw.body)),
    isPublished:
      pick(raw, "is_published", "published") !== undefined
        ? bool(pick(raw, "is_published", "published"))
        : str(raw.status) !== "draft",
    pages,
    audioUrl: strOrNull(pick(raw, "audio_url", "audioUrl", "stream_url")),
    body: str(pick(raw, "body", "content", "text")),
    durationSeconds: numOrNull(pick(raw, "duration_seconds")),
  };
}

export function toOffer(rawInput: unknown): AdaptationOffer {
  const raw = oneOf(rawInput, "offer");
  const adaptationRaw = asRaw(pick(raw, "adaptation"));
  const novelRaw = asRaw(pick(raw, "novel", "source_novel"));
  return {
    id: str(raw.id),
    kind: toKind(pick(raw, "kind", "type") ?? adaptationRaw.kind),
    status: str(raw.status) || "pending",
    direction: str(raw.direction),
    adaptationId:
      str(pick(raw, "adaptation_id")) || str(adaptationRaw.id),
    adaptationTitle:
      str(pick(raw, "adaptation_title", "title")) || str(adaptationRaw.title),
    novelSlug: str(pick(raw, "novel_slug")) || str(novelRaw.slug),
    novelTitle: str(pick(raw, "novel_title")) || str(novelRaw.title),
    creatorName:
      str(pick(raw, "creator_name")) ||
      str(asRaw(pick(raw, "creator")).display_name) ||
      str(asRaw(adaptationRaw.creator).display_name),
    offeredAuthorSharePercent: numOrNull(
      pick(
        raw,
        "offered_author_share_percent",
        "proposed_author_share_percent",
        "author_share_percent",
        "percent",
      ),
    ),
    listedAuthorSharePercent: numOrNull(
      pick(raw, "listed_author_share_percent", "license_author_share_percent"),
    ),
    counterAuthorSharePercent: numOrNull(
      pick(raw, "counter_author_share_percent", "counter_percent"),
    ),
    createdAt: strOrNull(raw.created_at),
  };
}

export function toCatalogItem(rawInput: unknown): CatalogItem {
  const raw = asRaw(rawInput);
  const kindRaw = str(pick(raw, "kind", "type")).toLowerCase();
  const adaptationRaw = asRaw(pick(raw, "adaptation"));
  const novelRaw = asRaw(pick(raw, "novel", "source_novel"));
  const merged: Raw = { ...novelRaw, ...adaptationRaw, ...raw };
  const kind: CatalogItem["kind"] =
    kindRaw === "comic" || kindRaw === "audiobook" || kindRaw === "fanfic"
      ? kindRaw
      : kindRaw === "audio"
        ? "audiobook"
        : "novel";
  const adaptationId =
    str(pick(raw, "adaptation_id")) ||
    (kind === "comic" || kind === "audiobook" ? str(merged.id) : "");
  const novelId =
    str(pick(raw, "novel_id")) ||
    str(novelRaw.id) ||
    (kind === "novel" || kind === "fanfic" ? str(merged.id) : "");
  const slug = str(merged.slug) || str(pick(raw, "novel_slug"));
  const id = adaptationId || novelId || str(merged.id) || slug;
  const href =
    kind === "comic" || kind === "audiobook"
      ? `/adaptasi/${encodeURIComponent(id)}`
      : kind === "fanfic" && adaptationId
        ? `/adaptasi/${encodeURIComponent(adaptationId)}`
        : `/novel/${encodeURIComponent(novelId || slug || id)}`;
  const adaptation = toAdaptation(merged);
  return {
    id,
    kind,
    title: str(merged.title),
    coverUrl: strOrNull(pick(merged, "cover_url", "coverUrl")),
    creatorName:
      adaptation.creator.displayName ||
      str(asRaw(merged.author).display_name) ||
      str(pick(merged, "author_name")),
    sourceTitle:
      kind === "novel"
        ? ""
        : str(novelRaw.title) || str(pick(raw, "source_title", "novel_title")),
    novelSlug: slug,
    chapterCount: numOrNull(
      pick(merged, "chapter_count", "total_chapters", "chapters_count"),
    ),
    priceCoins: numOrNull(
      pick(merged, "price_coins", "chapter_price_coins", "unlock_cost_coins"),
    ),
    recommended: adaptation.recommended,
    readsCount: numOrNull(pick(merged, "reads_count", "readers_count")),
    likesCount: numOrNull(pick(merged, "likes_count")),
    status: str(merged.status) || "ongoing",
    href,
  };
}

export function toVoPlan(rawInput: unknown): VoSubscriptionPlan | null {
  const raw = oneOf(rawInput, "plan", "subscription_plan", "vo_subscription_plan");
  const price = numOrNull(pick(raw, "price_coins", "price"));
  const days = numOrNull(pick(raw, "duration_days", "days"));
  if (price === null && days === null) return null;
  return {
    username: strOrNull(pick(raw, "username", "voice_username")),
    displayName: str(pick(raw, "display_name", "voice_name", "name")),
    priceCoins: Math.max(0, Math.floor(price ?? 0)),
    durationDays: Math.max(0, Math.floor(days ?? 0)),
    enabled:
      pick(raw, "enabled", "is_enabled", "active") !== undefined
        ? bool(pick(raw, "enabled", "is_enabled", "active"))
        : true,
  };
}

export function toAudiobookOption(
  rawInput: unknown,
  chapterNumber: number,
): AudiobookOption {
  const raw = asRaw(rawInput);
  const adaptation = toAdaptation(raw);
  const chapterRaw = asRaw(pick(raw, "chapter"));
  return {
    adaptationId: adaptation.id || str(pick(raw, "adaptation_id")),
    title: adaptation.title,
    voiceName: adaptation.creator.displayName,
    voiceUsername: adaptation.creator.username,
    coverUrl: adaptation.coverUrl,
    chapterNumber:
      numOrNull(pick(raw, "chapter_number") ?? chapterRaw.number) ??
      chapterNumber,
    priceCoins: numOrNull(
      pick(raw, "price_coins", "chapter_price_coins") ??
        pick(chapterRaw, "price_coins", "unlock_cost_coins"),
    ) ?? adaptation.priceCoins,
    bundlePriceCoins: numOrNull(pick(raw, "bundle_price_coins")),
    bundleDiscountPercent:
      numOrNull(pick(raw, "bundle_discount_percent")) ??
      adaptation.bundleDiscountPercent,
    entitled: bool(
      pick(raw, "entitled", "is_entitled", "unlocked") ??
        pick(chapterRaw, "entitled", "unlocked"),
    ),
    recommended: adaptation.recommended,
    subscription: toVoPlan(pick(raw, "subscription", "subscription_plan", "vo_plan")),
  };
}

export function toVoSubscription(rawInput: unknown): VoSubscription {
  const raw = oneOf(rawInput, "subscription");
  return {
    id: str(raw.id),
    voiceName:
      str(pick(raw, "voice_name", "display_name")) ||
      str(asRaw(pick(raw, "voice", "creator")).display_name),
    voiceUsername:
      strOrNull(pick(raw, "voice_username", "username")) ??
      strOrNull(asRaw(pick(raw, "voice", "creator")).username),
    status: str(raw.status) || "active",
    expiresAt: strOrNull(pick(raw, "expires_at", "ends_at", "expiry_at")),
    priceCoins: numOrNull(pick(raw, "price_coins")),
    durationDays: numOrNull(pick(raw, "duration_days")),
  };
}

/**
 * Detail-section model: recommended comic first (author pick, max
 * one), then the rest of comic+audiobook. Fanfic never appears as
 * a recommendation here, even if the API flags it.
 */
export function novelAdaptationSection(items: Adaptation[]): {
  recommendedComic: Adaptation | null;
  others: Adaptation[];
} {
  const visible = items.filter((a) => a.kind === "comic" || a.kind === "audiobook");
  const recommendedComic =
    visible.find((a) => a.kind === "comic" && a.recommended) ?? null;
  const others = visible.filter((a) => a.id !== recommendedComic?.id);
  // Recommended audiobook leads the rest; stable otherwise.
  others.sort(
    (a, b) => Number(b.recommended) - Number(a.recommended),
  );
  return { recommendedComic, others };
}

// ---------------------------------------------------------------------------
// Fetch (lazy api import keeps this module node-testable)
// ---------------------------------------------------------------------------

const BASE = "/api/v1";

async function api() {
  return import("./api");
}

/** Resolve /uploads/... media against the API origin, like covers. */
async function resolveMedia<T>(value: T): Promise<T> {
  const { resolveCoverUrl } = await api();
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (v !== null && typeof v === "object") {
      const out: Raw = {};
      for (const [k, inner] of Object.entries(v as Raw)) {
        if (
          (k === "coverUrl" || k === "audioUrl") &&
          typeof inner === "string"
        ) {
          out[k] = resolveCoverUrl(inner);
        } else if (k === "pages" && Array.isArray(inner)) {
          out[k] = inner.map((p) =>
            typeof p === "string" ? (resolveCoverUrl(p) ?? p) : p,
          );
        } else {
          out[k] = walk(inner);
        }
      }
      return out;
    }
    return v;
  };
  return walk(value) as T;
}

/** Public GET with the session cookie attached (entitlement-aware). */
async function publicGet<T>(path: string): Promise<T> {
  const { API_URL, ApiError } = await api();
  const res = await fetch(`${API_URL}${path}`, {
    credentials: "include",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
  });
  const data: unknown = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(res.status, asRaw(data));
  }
  return data as T;
}

async function authGet<T>(path: string): Promise<T> {
  const { authFetch } = await api();
  return authFetch<T>(path);
}

async function authSend<T>(
  path: string,
  method: string,
  body?: Record<string, unknown>,
): Promise<T> {
  const { authFetch } = await api();
  return authFetch<T>(path, {
    method,
    body: JSON.stringify(body ?? {}),
  });
}

const enc = encodeURIComponent;

export async function fetchCatalog(
  kind: CatalogKind,
  q?: string,
): Promise<CatalogItem[]> {
  const params = new URLSearchParams({ kind });
  if (q?.trim()) params.set("q", q.trim());
  const data = await publicGet<unknown>(`${BASE}/catalog?${params}`);
  return resolveMedia(listOf(data, "catalog", "novels", "adaptations").map(toCatalogItem));
}

export async function fetchAuthorLicenses(
  slug: string,
): Promise<AdaptationLicense[]> {
  const data = await authGet<unknown>(
    `${BASE}/author/novels/${enc(slug)}/adaptation-licenses`,
  );
  return toLicenseSet(data);
}

export async function saveAuthorLicense(
  slug: string,
  license: AdaptationLicense,
): Promise<AdaptationLicense> {
  const data = await authSend<unknown>(
    `${BASE}/author/novels/${enc(slug)}/adaptation-licenses/${license.kind}`,
    "PUT",
    {
      enabled: license.enabled,
      author_share_percent: clampAuthorSharePercent(
        license.kind,
        license.authorSharePercent,
      ),
      terms: license.terms,
    },
  );
  const rows = listOf(data, "licenses");
  if (rows.length > 0) return toLicense(rows[0], license.kind);
  const one = oneOf(data, "license");
  return Object.keys(one).length > 0
    ? toLicense(one, license.kind)
    : { ...license };
}

export async function fetchNovelLicenses(
  slug: string,
): Promise<AdaptationLicense[]> {
  const data = await publicGet<unknown>(
    `${BASE}/novels/${enc(slug)}/adaptation-licenses`,
  );
  return toLicenseSet(data);
}

export interface CreateAdaptationInput {
  kind: AdaptationKind;
  title: string;
  /** Offered author percent; must be <= the listed license percent. */
  authorSharePercent: number;
  priceCoins?: number;
  coverUrl?: string;
  synopsis?: string;
}

export async function createAdaptation(
  novelSlug: string,
  input: CreateAdaptationInput,
): Promise<Adaptation> {
  const data = await authSend<unknown>(
    `${BASE}/novels/${enc(novelSlug)}/adaptations`,
    "POST",
    {
      kind: input.kind,
      title: input.title,
      author_share_percent: clampAuthorSharePercent(
        input.kind,
        input.authorSharePercent,
      ),
      ...(input.priceCoins !== undefined
        ? { price_coins: Math.max(0, Math.floor(input.priceCoins)) }
        : {}),
      ...(input.coverUrl ? { cover_url: input.coverUrl } : {}),
      ...(input.synopsis ? { synopsis: input.synopsis } : {}),
    },
  );
  return resolveMedia(toAdaptation(data));
}

export async function fetchMyAdaptationOffers(): Promise<AdaptationOffer[]> {
  const data = await authGet<unknown>(`${BASE}/me/adaptation-offers`);
  return listOf(data, "offers", "adaptation_offers").map(toOffer);
}

export type OfferAction = "accept" | "reject" | "counter";

export async function respondAdaptationOffer(
  offerId: string,
  action: OfferAction,
  counterAuthorSharePercent?: number,
): Promise<AdaptationOffer> {
  const data = await authSend<unknown>(
    `${BASE}/adaptation-offers/${enc(offerId)}/respond`,
    "POST",
    {
      action,
      ...(action === "counter" && counterAuthorSharePercent !== undefined
        ? {
            counter_author_share_percent: Math.max(
              0,
              Math.round(counterAuthorSharePercent),
            ),
          }
        : {}),
    },
  );
  return toOffer(data);
}

export async function fetchAdaptation(id: string): Promise<Adaptation> {
  const data = await publicGet<unknown>(`${BASE}/adaptations/${enc(id)}`);
  return resolveMedia(toAdaptation(data));
}

export async function patchAdaptation(
  id: string,
  patch: {
    title?: string;
    synopsis?: string;
    coverUrl?: string;
    priceCoins?: number;
    status?: string;
  },
): Promise<Adaptation> {
  const data = await authSend<unknown>(`${BASE}/adaptations/${enc(id)}`, "PATCH", {
    ...(patch.title !== undefined ? { title: patch.title } : {}),
    ...(patch.synopsis !== undefined ? { synopsis: patch.synopsis } : {}),
    ...(patch.coverUrl !== undefined ? { cover_url: patch.coverUrl } : {}),
    ...(patch.priceCoins !== undefined
      ? { price_coins: Math.max(0, Math.floor(patch.priceCoins)) }
      : {}),
    ...(patch.status !== undefined ? { status: patch.status } : {}),
  });
  return resolveMedia(toAdaptation(data));
}

export async function fetchMyAdaptations(
  kind?: AdaptationKind,
): Promise<Adaptation[]> {
  const qs = kind ? `?kind=${kind}` : "";
  const data = await authGet<unknown>(`${BASE}/me/adaptations${qs}`);
  const items = listOf(data, "adaptations").map(toAdaptation);
  return resolveMedia(kind ? items.filter((a) => a.kind === kind) : items);
}

export async function recommendAdaptation(
  novelSlug: string,
  adaptationId: string,
  recommended = true,
): Promise<void> {
  await authSend(
    `${BASE}/author/novels/${enc(novelSlug)}/adaptations/${enc(adaptationId)}/recommend`,
    "POST",
    { recommended },
  );
}

export async function fetchNovelAdaptations(
  slug: string,
  kind?: AdaptationKind,
): Promise<Adaptation[]> {
  const qs = kind ? `?kind=${kind}` : "";
  const data = await publicGet<unknown>(
    `${BASE}/novels/${enc(slug)}/adaptations${qs}`,
  );
  return resolveMedia(listOf(data, "adaptations").map(toAdaptation));
}

export async function fetchAdaptationChapters(
  adaptationId: string,
): Promise<AdaptationChapter[]> {
  const data = await publicGet<unknown>(
    `${BASE}/adaptations/${enc(adaptationId)}/chapters`,
  );
  const chapters = listOf(data, "chapters").map(toAdaptationChapter);
  chapters.sort((a, b) => a.number - b.number);
  return resolveMedia(chapters);
}

export interface AdaptationChapterInput {
  number: number;
  title: string;
  priceCoins: number;
  pages?: string[];
  audioUrl?: string;
  body?: string;
  durationSeconds?: number;
  isPublished?: boolean;
}

function chapterBody(input: Partial<AdaptationChapterInput>): Record<string, unknown> {
  return {
    ...(input.number !== undefined ? { number: input.number } : {}),
    ...(input.title !== undefined ? { title: input.title } : {}),
    ...(input.priceCoins !== undefined
      ? { price_coins: Math.max(0, Math.floor(input.priceCoins)) }
      : {}),
    ...(input.pages !== undefined ? { pages: input.pages } : {}),
    ...(input.audioUrl !== undefined ? { audio_url: input.audioUrl } : {}),
    ...(input.body !== undefined ? { body: input.body } : {}),
    ...(input.durationSeconds !== undefined
      ? { duration_seconds: Math.round(input.durationSeconds) }
      : {}),
    ...(input.isPublished !== undefined
      ? { is_published: input.isPublished }
      : {}),
  };
}

export async function createAdaptationChapter(
  adaptationId: string,
  input: AdaptationChapterInput,
): Promise<AdaptationChapter> {
  const data = await authSend<unknown>(
    `${BASE}/adaptations/${enc(adaptationId)}/chapters`,
    "POST",
    chapterBody(input),
  );
  return resolveMedia(toAdaptationChapter(data));
}

export async function patchAdaptationChapter(
  adaptationId: string,
  number: number,
  patch: Partial<AdaptationChapterInput>,
): Promise<AdaptationChapter> {
  const data = await authSend<unknown>(
    `${BASE}/adaptations/${enc(adaptationId)}/chapters/${number}`,
    "PATCH",
    chapterBody(patch),
  );
  return resolveMedia(toAdaptationChapter(data));
}

export async function unlockAdaptationChapter(
  adaptationId: string,
  number: number,
): Promise<AdaptationChapter | null> {
  const data = await authSend<unknown>(
    `${BASE}/adaptations/${enc(adaptationId)}/chapters/${number}/unlock`,
    "POST",
  );
  const chapter = toAdaptationChapter(data);
  return chapter.number > 0 ? resolveMedia(chapter) : null;
}

export async function saveBundleConfig(
  adaptationId: string,
  discountPercent: number,
  enabled = true,
): Promise<void> {
  await authSend(`${BASE}/adaptations/${enc(adaptationId)}/bundle-config`, "POST", {
    enabled,
    discount_percent: Math.min(90, Math.max(0, Math.round(discountPercent))),
  });
}

export async function fetchAudiobookOptions(
  novelSlug: string,
  chapter: number,
): Promise<AudiobookOption[]> {
  const data = await publicGet<unknown>(
    `${BASE}/novels/${enc(novelSlug)}/audiobook-options?chapter=${chapter}`,
  );
  return resolveMedia(
    listOf(data, "options", "audiobooks", "adaptations").map((row) =>
      toAudiobookOption(row, chapter),
    ),
  );
}

export async function bundleUnlockChapter(
  adaptationId: string,
  number: number,
): Promise<void> {
  await authSend(
    `${BASE}/adaptations/${enc(adaptationId)}/chapters/${number}/bundle-unlock`,
    "POST",
  );
}

export async function saveVoSubscriptionPlan(plan: {
  priceCoins: number;
  durationDays: number;
  enabled: boolean;
}): Promise<VoSubscriptionPlan | null> {
  const data = await authSend<unknown>(`${BASE}/me/vo-subscription-plan`, "PUT", {
    price_coins: Math.max(0, Math.floor(plan.priceCoins)),
    duration_days: Math.max(1, Math.floor(plan.durationDays)),
    enabled: plan.enabled,
  });
  return toVoPlan(data);
}

export async function fetchVoSubscriptionPlan(
  username: string,
): Promise<VoSubscriptionPlan | null> {
  const data = await publicGet<unknown>(
    `${BASE}/users/${enc(username)}/vo-subscription-plan`,
  );
  return toVoPlan(data);
}

export async function subscribeToVoice(username: string): Promise<void> {
  await authSend(`${BASE}/users/${enc(username)}/vo-subscribe`, "POST");
}

export async function fetchMyVoSubscriptions(): Promise<VoSubscription[]> {
  const data = await authGet<unknown>(`${BASE}/me/vo-subscriptions`);
  return listOf(data, "subscriptions", "vo_subscriptions").map(toVoSubscription);
}
