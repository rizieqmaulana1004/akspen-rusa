// frontend/lib/api.ts — Novelovia API client (contract: snake_case JSON).
//
// Base URL: NEXT_PUBLIC_API_URL, default http://localhost:8080.
// Public reads (novels) run on the server with mock fallback so the UI
// renders without a backend. Authenticated calls run in the browser and go
// through authFetch(), which refreshes the access token once on a 401.
//
// SSO session (2026-12-19): the API sets domain-wide httpOnly
// cookies (access + refresh) on the parent domain, so login on
// the root domain is login on studio.<domain> and logout anywhere
// logs out everywhere. JS never sees the tokens. Mutations carry
// the double-submit CSRF token (readable novelovia_csrf cookie,
// also returned in auth/me JSON and held in memory here) as
// X-CSRF-Token; every fetch sends credentials:"include".
// Pre-SSO localStorage tokens are migrated once: the first
// refresh presents the legacy refresh token in the body, the API
// answers with cookies, and the stored tokens are deleted — no
// forced mass logout. Never log tokens.

import {
  mockChapters,
  mockFilterNovels,
  mockHomeFeed,
  mockNovelBySlug,
  mockNovels,
  type ChapterSummary,
  type Genre,
  type HomeFeed,
  type Language,
  type Novel,
} from "./mock";
import {
  parseCoinBalanceSplit,
  type CoinBalanceSplit,
} from "./coinBalance";
import { seedCoverUrl } from "./seedCovers";
import { chapterTooShortDetail } from "./chapterPublish";
import {
  isUsableHeroPromoSlide,
  PROMO_SLIDES,
  type PromoSlide,
} from "./heroSlides";
import { MOCK_TAG_FACETS, type NovelTag, type TagFacet } from "./tags";
import {
  REFRESH_LOCK_WAIT_MS,
  REFRESH_TIMEOUT_MS,
  TimeoutError,
  withTimeout,
} from "./loadTimeout";
import {
  isTransientApiError,
  mutationTimeoutMs,
  readAttemptTimeoutMs,
  retryDelayMs,
  shouldRetryRead,
  sleep,
} from "./apiRetry";
import { normalizeCheckInGranted } from "./checkInToast";
import { getDeviceSignalHeaders } from "./deviceSignals";
import {
  toAchievementSummary,
  toMyAchievements,
  type AchievementSummary,
  type MyAchievements,
} from "./achievements.ts";
import { toDeviceDetail, type DeviceDetail } from "./abuseFlagExplain.ts";
import {
  googleStartUrl as buildGoogleStartUrl,
  normalizeUsername,
  type AccountType,
} from "./registerFlow";
import {
  normalizeShareCard,
  type ShareCard,
  type ShareCardInput,
} from "./shareCard";

export type { ShareCard, ShareCardInput };

export type { AccountType };

export type { NovelTag, TagFacet };

function resolveApiUrl(): string {
  const env = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/$/, "");
  if (typeof window !== "undefined") {
    const host = window.location.hostname.toLowerCase();
    const local = host === "localhost" || host.endsWith(".localhost");
    if (!local) {
      // Public host: never call localhost (a stale/unset env on
      // the tunnel sent browsers to their own :8080). The API
      // lives on api.<root domain>.
      if (!env || /\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(env)) {
        const root = host.replace(/^(studio|www)\./, "");
        return `${window.location.protocol}//api.${root}`;
      }
      return env;
    }
  }
  return env || "http://localhost:8080";
}

export const API_URL = resolveApiUrl();

export type Role =
  | "reader"
  /** Fresh creator account, no role activity yet (derived). */
  | "creator"
  | "author"
  | "editor"
  | "translator"
  | "illustrator"
  | "voice_over"
  | "partner"
  | "admin"
  | "super_admin";

/** Parse an API role string; anything unrecognized degrades to reader. */
export function toRole(raw: string | undefined | null): Role {
  switch (raw) {
    case "creator":
    case "author":
    case "editor":
    case "translator":
    case "illustrator":
    case "voice_over":
    case "partner":
    case "admin":
    case "super_admin":
      return raw;
    default:
      return "reader";
  }
}

export function isAdminRole(role: Role | undefined | null): boolean {
  return role === "admin" || role === "super_admin";
}

export interface ProfileStats {
  followers: number;
  following: number;
  likes: number;
  novels: number;
}

/** Pembaca vs Creator grouping (staff stay admin/super_admin). */
export type UserClassification =
  | "reader"
  | "creator"
  | "admin"
  | "super_admin";

export interface User {
  id: string;
  displayName: string;
  /** Legal full name from registration; locked for the user
   *  (admin-only change) because it is the Creator payout holder
   *  name. Undefined on sessions stored before it existed. */
  fullName?: string;
  /** Chosen at registration; null/absent on older accounts. */
  accountType?: AccountType | null;
  classification?: UserClassification | null;
  username?: string | null;
  penName?: string;
  bio?: string;
  avatarUrl?: string | null;
  bannerUrl?: string | null;
  /** Private contact number, own payload only. */
  phoneNumber?: string | null;
  socialLinks?: Record<string, string>;
  stats?: ProfileStats;
  email: string;
  role: Role;
  /** Activity-derived roles from /me (author/translator/editor/...). */
  roles?: string[];
  preferredLanguage: Language;
  /** From auth responses / GET /me (email_verified); undefined on
   *  older stored sessions until /me refreshes them. */
  emailVerified?: boolean;
  /** "Tampilkan cerita dewasa (18+)": opt-in, default false. 18+
   *  stories stay hidden from catalog/search/detail until enabled. */
  showAdultContent: boolean;
  achievements?: AchievementSummary | null;
}

export interface AuthResponse {
  user: User;
  /** Double-submit CSRF token for X-CSRF-Token (not a credential). */
  csrfToken: string;
  tokenType: string;
  expiresIn: number;
  emailVerified: boolean;
  /** Dev-only (non-production backend): raw verification token so
   *  local flows can complete without a mailer. Never log/store. */
  verificationToken?: string;
}

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;
  /** Retry-After seconds on a 429, when the server sent one. */
  retryAfterSeconds: number | null = null;
  /** Machine error code (data.error), "" when absent. */
  get code(): string {
    return typeof this.data.error === "string" ? this.data.error : "";
  }
  constructor(status: number, data: Record<string, unknown>, message?: string) {
    // Prefer the backend's Indonesian message; keep the machine
    // code on .data.error / .code for programmatic handling.
    super(
      message ??
        (typeof data.message === "string" && data.message
          ? data.message
          : typeof data.error === "string"
            ? data.error
            : `HTTP ${status}`),
    );
    this.status = status;
    this.data = data;
  }
}

// ---------------------------------------------------------------------------
// Raw API shapes (snake_case, per contract)
// ---------------------------------------------------------------------------

interface ApiAuthor {
  id: string;
  display_name: string;
  achievements?: unknown;
}

interface ApiNovel {
  id: string;
  slug: string;
  title: string;
  author: ApiAuthor;
  genre: string;
  language: string;
  country?: string;
  tags?: { slug: string; facet: string; label_id: string; label_en: string }[];
  synopsis?: string | null;
  cover_url?: string | null;
  status?: string;
  is_public?: boolean;
  /** 18+ story (age_rating tag "age-18"); absent on older backends. */
  is_adult?: boolean;
  reads_count?: number;
  rating_avg?: number;
  likes_count?: number | null;
  liked_by_me?: boolean | null;
  rating_percent?: number | null;
  like_rating?: number | null;
  total_chapters?: number;
  latest_chapter_number?: number | null;
  latest_chapter_title?: string | null;
  latest_chapter_label?: string | null;
  latest_chapter_published_at?: string | null;
  fanfic_license_enabled?: boolean;
  fanfic_author_share_percent?: number | null;
  fanfic_license_terms?: string;
  fanfic_eligible?: boolean;
  fanfic_of?: {
    id: string;
    slug: string;
    title: string;
    author_name: string;
  } | null;
  fanfic_status?: string;
  fanfic_agreed_author_share_percent?: number | null;
  /** Author-customized share card; absent on older backends. */
  share_card?: {
    headline?: string | null;
    quote?: string | null;
    theme?: string | null;
    layout?: string | null;
  } | null;
  created_at?: string;
  updated_at?: string;
}

interface ApiChapter {
  id: string;
  novel_id: string;
  number: number;
  chapter_label?: string | null;
  title: string;
  is_locked: boolean;
  unlock_cost_coins: number;
  is_published: boolean;
  published_at?: string | null;
  word_count?: number;
}

interface ApiUser {
  id: string;
  display_name: string;
  full_name?: string | null;
  account_type?: string | null;
  classification?: string | null;
  username?: string | null;
  pen_name?: string;
  bio?: string;
  avatar_url?: string | null;
  banner_url?: string | null;
  phone_number?: string | null;
  social_links?: Record<string, string>;
  stats?: ProfileStats;
  email: string;
  role: string;
  roles?: string[];
  preferred_language: string;
  email_verified?: boolean;
  show_adult_content?: boolean;
  achievements?: unknown;
}

interface ApiAuth {
  user: ApiUser;
  // Tokens are httpOnly cookies now; the body carries only the
  // CSRF token. (access_token/refresh_token are never sent.)
  csrf_token?: string;
  token_type: string;
  expires_in: number;
  email_verified?: boolean;
  verification_token?: string;
}

// Flat placeholder tone per canonical genre — literal classes for Tailwind.
const TONE_BY_GENRE: Record<Genre, string> = {
  historical: "bg-[#0A2A5E]",
  romance: "bg-[#1D6FA5]",
  mystery: "bg-[#06203F]",
  contemporary: "bg-[#2A5A84]",
  fantasy: "bg-[#155E75]",
  "science-fiction": "bg-[#0C4A6E]",
  thriller: "bg-[#082F49]",
  horror: "bg-[#111827]",
  comedy: "bg-[#0369A1]",
  drama: "bg-[#164E63]",
};

function toGenre(raw: string | undefined): Genre {
  // Genres are admin-managed (taxonomy facet "genre"), so accept any
  // slug the API sends; only map legacy Indonesian slugs defensively
  // and fall back when the value is missing/malformed.
  switch (raw) {
    case "romansa":
      return "romance";
    case "misteri":
      return "mystery";
    case "sejarah":
      return "historical";
    case "kontemporer":
      return "contemporary";
    default:
      return raw && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(raw)
        ? raw
        : "contemporary";
  }
}

// Seed novels ship local cover art, served by app/seed-covers/
// (the base64 art itself never enters the client bundle — see
// lib/seedCovers.ts). Use it whenever the API has no cover_url yet
// (older DBs seeded before covers existed).

/** Uploaded covers are served by the API origin, not the frontend. */
export function resolveCoverUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  return url.startsWith("/uploads/") ? `${API_URL}${url}` : url;
}

function toNovel(api: ApiNovel): Novel {
  const genre = toGenre(api.genre);
  const now = new Date().toISOString();
  return {
    id: api.id,
    slug: api.slug,
    title: api.title,
    author: {
      id: api.author?.id ?? "",
      displayName: api.author?.display_name ?? "Novelovia",
      achievements: toAchievementSummary(api.author?.achievements),
    },
    genre,
    language: api.language === "en" ? "en" : "id",
    country: api.country ?? "ID",
    tags: (api.tags ?? []).map((t) => ({
      slug: t.slug,
      facet: t.facet,
      labelId: t.label_id,
      labelEn: t.label_en,
    })),
    synopsis: api.synopsis ?? "",
    coverUrl:
      api.cover_url && !api.cover_url.startsWith("/covers/")
        ? resolveCoverUrl(api.cover_url)
        : (seedCoverUrl(api.slug) ?? api.cover_url ?? null),
    coverTone: TONE_BY_GENRE[genre] ?? "bg-[#2A5A84]",
    status:
      api.status === "completed" || api.status === "hiatus"
        ? api.status
        : "ongoing",
    readsCount: api.reads_count ?? 0,
    ratingAvg: api.rating_avg ?? 0,
    likesCount: api.likes_count ?? 0,
    likedByMe: Boolean(api.liked_by_me),
    ratingPercent: api.rating_percent ?? null,
    likeRating:
      api.like_rating ??
      (api.rating_percent != null ? api.rating_percent / 20 : null),
    isPublic: api.is_public ?? true,
    // Backend flag wins; tag fallback for payloads without is_adult.
    isAdult:
      api.is_adult ??
      (api.tags ?? []).some(
        (t) => t.facet === "age_rating" && t.slug === "age-18",
      ),
    totalChapters: api.total_chapters ?? 0,
    // Real latest-chapter fields from the API — never derived from
    // total_chapters (that was the old seed limitation).
    latestChapterNumber: api.latest_chapter_number ?? null,
    latestChapterTitle: api.latest_chapter_title ?? null,
    latestChapterLabel: api.latest_chapter_label ?? null,
    latestChapterPublishedAt: api.latest_chapter_published_at ?? null,
    fanficLicenseEnabled: Boolean(api.fanfic_license_enabled),
    fanficAuthorSharePercent: api.fanfic_author_share_percent ?? null,
    fanficLicenseTerms: api.fanfic_license_terms ?? "",
    fanficEligible: Boolean(api.fanfic_eligible),
    fanficOf: api.fanfic_of
      ? {
          id: api.fanfic_of.id,
          slug: api.fanfic_of.slug,
          title: api.fanfic_of.title,
          authorName: api.fanfic_of.author_name,
        }
      : null,
    fanficStatus: api.fanfic_status ?? "none",
    fanficAgreedSharePercent: api.fanfic_agreed_author_share_percent ?? null,
    shareCard: normalizeShareCard(api.share_card),
    createdAt: api.created_at ?? now,
    updatedAt: api.updated_at ?? api.latest_chapter_published_at ?? now,
  };
}

function toChapter(api: ApiChapter): ChapterSummary {
  return {
    id: api.id,
    novelId: api.novel_id,
    number: api.number,
    chapterLabel: api.chapter_label ?? undefined,
    title: api.title,
    // Fail-closed: priced = locked, even if is_locked was lost.
    isLocked: Boolean(api.is_locked) || (api.unlock_cost_coins ?? 0) > 0,
    unlockCostCoins: api.unlock_cost_coins ?? 0,
    isPublished: Boolean(api.is_published),
    publishedAt: api.published_at ?? null,
    wordCount: api.word_count ?? 0,
  };
}

function toUser(api: ApiUser, emailVerifiedFallback?: boolean): User {
  return {
    id: api.id,
    displayName: api.display_name,
    fullName: api.full_name ?? undefined,
    accountType:
      api.account_type === "creator"
        ? "creator"
        : api.account_type === "reader"
          ? "reader"
          : null,
    classification:
      api.classification === "reader" ||
      api.classification === "creator" ||
      api.classification === "admin" ||
      api.classification === "super_admin"
        ? api.classification
        : null,
    username: api.username ?? null,
    penName: api.pen_name ?? "",
    bio: api.bio ?? "",
    avatarUrl: api.avatar_url ?? null,
    bannerUrl: api.banner_url ?? null,
    phoneNumber: api.phone_number ?? null,
    socialLinks: api.social_links ?? {},
    stats: api.stats,
    email: api.email,
    role: toRole(api.role),
    roles: api.roles,
    preferredLanguage: api.preferred_language === "en" ? "en" : "id",
    emailVerified: api.email_verified ?? emailVerifiedFallback,
    showAdultContent: api.show_adult_content ?? false,
    achievements: toAchievementSummary(api.achievements),
  };
}

function toAuth(api: ApiAuth): AuthResponse {
  return {
    user: toUser(api.user, api.email_verified ?? false),
    csrfToken: api.csrf_token ?? "",
    tokenType: api.token_type,
    expiresIn: api.expires_in,
    emailVerified: api.email_verified ?? api.user.email_verified ?? false,
    verificationToken: api.verification_token,
  };
}

// ---------------------------------------------------------------------------
// Low-level fetch helpers
// ---------------------------------------------------------------------------

// CSRF double-submit token, held in memory (the cookie is also
// JS-readable on the root/studio domains, but not on
// studio.localhost, so auth/me responses hand it to us too).
let csrfTokenMemory: string | null = null;

export function readCsrfCookie(): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(/(?:^|;\s*)novelovia_csrf=([^;]*)/);
  return match ? decodeURIComponent(match[1]) : null;
}

export function currentCsrfToken(): string | null {
  return csrfTokenMemory ?? readCsrfCookie();
}

function rememberCsrfToken(token: string | null | undefined): void {
  if (token) csrfTokenMemory = token;
}

/** Headers for direct (non-fetchJson) API fetches. */
export function csrfHeaders(method = "GET"): Record<string, string> {
  if (!/^(POST|PUT|PATCH|DELETE)$/i.test(method)) return {};
  const token = currentCsrfToken();
  return token ? { "X-CSRF-Token": token } : {};
}

async function fetchJsonOnce<T>(
  path: string,
  init: RequestInit = {},
  timeoutMs = 5000,
): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    const signalHeaders = await getDeviceSignalHeaders();
    const res = await fetch(`${API_URL}${path}`, {
      ...init,
      // SSO cookies are cross-origin (root/studio -> api).
      credentials: "include",
      signal: controller.signal,
      // FormData sets its own multipart Content-Type with boundary.
      headers: {
        ...(init.body instanceof FormData
          ? {}
          : { "Content-Type": "application/json" }),
        ...csrfHeaders(init.method ?? "GET"),
        ...signalHeaders,
        ...(init.headers ?? {}),
      },
    });
    if (res.status === 204) return undefined as T;
    const data: unknown = await res.json().catch((err: unknown) => {
      // A body read killed by our deadline is a timeout, not an
      // empty-but-successful response.
      if (timedOut) throw err;
      return {};
    });
    if (!res.ok) {
      const err = new ApiError(
        res.status,
        (data ?? {}) as Record<string, unknown>,
      );
      const retryAfter = Number(res.headers.get("Retry-After"));
      if (Number.isFinite(retryAfter) && retryAfter > 0) {
        err.retryAfterSeconds = retryAfter;
      }
      throw err;
    }
    return data as T;
  } catch (err) {
    // Our own deadline, not a caller abort: surface it as a
    // retryable 503/"timeout" so callers show an honest error
    // instead of treating a raw AbortError as an unknown failure.
    // (503 keeps the network/5xx mock-fallback semantics intact.)
    if (timedOut) {
      throw new ApiError(503, {
        error: "timeout",
        message: "Koneksi ke server terlalu lama. Coba lagi.",
      });
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * fetchJsonOnce + bounded retry for idempotent reads. A slow or
 * briefly unreachable API used to fall straight through to the mock
 * banner (public reads) or an error state (authed reads) on the
 * first timeout / connection reset; now a GET retries with backoff
 * AND an escalating per-attempt deadline (6s, then 12s — see
 * apiRetry.ts) before any caller decides the API is really down,
 * so the mock banner only appears after retries are exhausted.
 * Mutations are never replayed here, but their single attempt gets
 * a 10s deadline instead of the old flat 5s. An explicit timeoutMs
 * (token refresh) is honored exactly on every attempt.
 */
async function fetchJson<T>(
  path: string,
  init: RequestInit = {},
  timeoutMs?: number,
): Promise<T> {
  const verb = (init.method ?? "GET").toUpperCase();
  const isRead = verb === "GET" || verb === "HEAD";
  for (let attempt = 0; ; attempt++) {
    const deadline =
      timeoutMs ??
      (isRead
        ? readAttemptTimeoutMs(attempt)
        : // Multipart uploads (voice takes up to 50MB) must not die
          // on the 10s JSON-mutation deadline over a phone uplink.
          mutationTimeoutMs(init.body instanceof FormData));
    try {
      return await fetchJsonOnce<T>(path, init, deadline);
    } catch (err) {
      if (!shouldRetryRead(init.method, err, attempt)) throw err;
      await sleep(retryDelayMs(attempt));
    }
  }
}

// ---------------------------------------------------------------------------
// Session storage (browser only)
//
// The session itself is the domain-wide httpOnly cookie pair the
// API sets (see header). localStorage keeps only a non-sensitive
// user-profile cache (instant header render, balance cache key)
// plus, until first refresh migrates it, a pre-SSO legacy token
// pair. The profile cache is never trusted as proof of login:
// AuthProvider validates it against GET /me on mount, and a
// logout on another subdomain (cookies cleared domain-wide)
// makes that validation fail and clears the cache here too.
// ---------------------------------------------------------------------------

const USER_KEY = "novelovia_user";
const LOGGED_OUT_KEY = "novelovia_logged_out";
// Pre-SSO token keys: read once for migration, then deleted.
const LEGACY_ACCESS_KEYS = ["novelovia_access_token", "aksara_access_token"];
const LEGACY_REFRESH_KEYS = ["novelovia_refresh_token", "aksara_refresh_token"];
const LEGACY_USER_KEY = "aksara_user";

function readLegacy(keys: string[]): string | null {
  if (typeof window === "undefined") return null;
  for (const key of keys) {
    const value = window.localStorage.getItem(key);
    if (value) return value;
  }
  return null;
}

/** Pre-SSO access token still in localStorage (migration only). */
export function getLegacyAccessToken(): string | null {
  return readLegacy(LEGACY_ACCESS_KEYS);
}

function getLegacyRefreshToken(): string | null {
  return readLegacy(LEGACY_REFRESH_KEYS);
}

/** A pre-SSO session exists on this origin and can be migrated. */
export function hasLegacySession(): boolean {
  return Boolean(getLegacyRefreshToken() || getLegacyAccessToken());
}

function deleteLegacyTokens(): void {
  for (const key of [...LEGACY_ACCESS_KEYS, ...LEGACY_REFRESH_KEYS]) {
    window.localStorage.removeItem(key);
  }
}

/**
 * Session-presence hint: the readable domain-wide cookies the API
 * sets beside the httpOnly pair. Present on root and studio in
 * production; on studio.localhost the API's host-only cookies are
 * not JS-readable, so absence there proves nothing (AuthProvider
 * bootstraps via /me on the studio host regardless).
 */
export function sessionHintPresent(): boolean {
  if (typeof document === "undefined") return false;
  return /(?:^|;\s*)novelovia_(?:has_session|csrf)=/.test(document.cookie);
}

/** Fired whenever the session changes (login/refresh/logout/
 * session-expired) so AuthProvider/header/pages never disagree
 * about whether the user is logged in (P0-7). */
export const AUTH_CHANGED_EVENT = "novelovia:auth-changed";

function emitAuthChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
}

/** Record a fresh/rotated cookie session: cache the profile,
 * hold the CSRF token in memory, drop any legacy tokens. */
export function saveSession(auth: AuthResponse): void {
  if (typeof window === "undefined") return;
  rememberCsrfToken(auth.csrfToken);
  deleteLegacyTokens();
  window.localStorage.removeItem(LOGGED_OUT_KEY);
  window.localStorage.setItem(USER_KEY, JSON.stringify(auth.user));
  emitAuthChanged();
}

/**
 * Forget the session locally (profile cache, legacy tokens, CSRF
 * memory, presence-hint cookie). The httpOnly cookies themselves
 * are cleared by the API on logout; when the session died
 * server-side (revoked family) they are already worthless.
 */
export function clearSession(): void {
  if (typeof window === "undefined") return;
  csrfTokenMemory = null;
  deleteLegacyTokens();
  window.localStorage.removeItem(USER_KEY);
  window.localStorage.removeItem(LEGACY_USER_KEY);
  // Delete the readable hint/csrf cookies host-only and
  // domain-wide (parent of studio./www.), so a dead session does
  // not keep triggering bootstrap attempts on every load. The
  // API's own logout clearing is authoritative; this is cleanup
  // for sessions that died server-side.
  try {
    const host = window.location.hostname;
    const parent = host.replace(/^(studio|www)\./, "");
    for (const name of ["novelovia_has_session", "novelovia_csrf"]) {
      document.cookie = `${name}=; path=/; max-age=0; SameSite=Lax`;
      if (parent !== host || parent.includes(".")) {
        document.cookie =
          `${name}=; path=/; max-age=0; SameSite=Lax; Domain=${parent}`;
      }
    }
  } catch {
    // Cookie blocked: bootstrap validation still decides.
  }
  emitAuthChanged();
}

/** Persist a refreshed user (e.g. after become-author). */
export function updateStoredUser(user: User): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(USER_KEY, JSON.stringify(user));
  emitAuthChanged();
}

export function getStoredUser(): User | null {
  if (typeof window === "undefined") return null;
  try {
    const raw =
      window.localStorage.getItem(USER_KEY) ??
      window.localStorage.getItem(LEGACY_USER_KEY);
    if (!raw) return null;
    const user = JSON.parse(raw) as User;
    // Sessions stored before the 18+ opt-in existed lack the flag.
    user.showAdultContent = user.showAdultContent ?? false;
    return user;
  } catch {
    return null;
  }
}

/**
 * A logout whose API call failed (network down) leaves the
 * httpOnly cookies alive; this marker stops the next bootstrap
 * from resurrecting the session and makes it retry the logout
 * (which revokes the family domain-wide) instead.
 */
export function hasPendingLogout(): boolean {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(LOGGED_OUT_KEY) !== null;
}

/** Current user with activity-derived roles (GET /me). */
export async function fetchMe(): Promise<User> {
  const data = await authFetch<{ user: ApiUser; csrf_token?: string }>(
    "/api/v1/me",
  );
  rememberCsrfToken(data.csrf_token);
  return toUser(data.user);
}

// ---------------------------------------------------------------------------
// Auth endpoints
// ---------------------------------------------------------------------------

/** Creator payout destination collected at registration. The
 *  account holder name must equal the full name (server:
 *  payment_name_mismatch) and stays locked afterwards. */
export interface RegisterPayment {
  method: string;
  destination: string;
  accountName: string;
}

export interface RegisterInput {
  accountType: AccountType;
  fullName: string;
  username: string;
  email: string;
  password: string;
  passwordConfirmation: string;
  preferredLanguage: Language;
  /** Invite code from /register?ref=CODE, forwarded when present. */
  referralCode?: string;
  /** Required for creators (server: payment_required). */
  payment?: RegisterPayment;
}

function paymentBody(payment: RegisterPayment) {
  return {
    method: payment.method.trim(),
    destination: payment.destination.trim(),
    account_name: payment.accountName.trim(),
  };
}

export async function register(input: RegisterInput): Promise<AuthResponse> {
  const data = await fetchJson<ApiAuth>("/api/v1/auth/register", {
    method: "POST",
    body: JSON.stringify({
      account_type: input.accountType,
      full_name: input.fullName.trim(),
      username: normalizeUsername(input.username),
      email: input.email,
      password: input.password,
      password_confirmation: input.passwordConfirmation,
      preferred_language: input.preferredLanguage,
      ...(input.referralCode
        ? { referral_code: input.referralCode }
        : {}),
      ...(input.payment ? { payment: paymentBody(input.payment) } : {}),
    }),
  });
  const auth = toAuth(data);
  saveSession(auth);
  return auth;
}

/** Public availability check for the register form (debounced by
 *  the caller). Throws on network/server failure so the UI can
 *  stay neutral instead of claiming the name is taken. */
export async function checkUsernameAvailable(
  username: string,
): Promise<boolean> {
  const data = await fetchJson<{ available: boolean }>(
    `/api/v1/auth/username-available?username=${encodeURIComponent(normalizeUsername(username))}`,
  );
  return Boolean(data.available);
}

/** Whether Google sign-in is configured on this server. Any
 *  failure (older backend, network) reads as disabled so the
 *  button can say so honestly instead of bouncing to a dead end. */
export async function getGoogleAuthConfig(): Promise<{ enabled: boolean }> {
  try {
    const data = await fetchJson<{ enabled: boolean }>(
      "/api/v1/auth/google/config",
    );
    return { enabled: Boolean(data.enabled) };
  } catch {
    return { enabled: false };
  }
}

/** Full-page redirect target that starts Google OAuth on the API
 *  origin. Omit accountType on the login page: the backend
 *  defaults a brand-new Google user to reader. */
export function googleStartUrl(input: {
  accountType?: AccountType | null;
  next?: string | null;
  referralCode?: string | null;
} = {}): string {
  return buildGoogleStartUrl(API_URL, input);
}

/** Pending Google registration (callback -> /register?google_token=):
 *  identity fields are locked to the Google account. */
export interface GooglePending {
  fullName: string;
  email: string;
  accountType: AccountType;
  next: string;
}

export async function fetchGooglePending(
  token: string,
): Promise<GooglePending> {
  const data = await fetchJson<{
    full_name: string;
    email: string;
    account_type: string;
    next?: string;
  }>(`/api/v1/auth/google/pending?token=${encodeURIComponent(token)}`);
  return {
    fullName: data.full_name ?? "",
    email: data.email ?? "",
    accountType: data.account_type === "creator" ? "creator" : "reader",
    next: data.next ?? "/",
  };
}

export async function completeGoogleRegistration(input: {
  token: string;
  username: string;
  preferredLanguage: Language;
  referralCode?: string;
  payment?: RegisterPayment;
}): Promise<AuthResponse> {
  const data = await fetchJson<ApiAuth>("/api/v1/auth/google/complete", {
    method: "POST",
    body: JSON.stringify({
      token: input.token,
      username: normalizeUsername(input.username),
      preferred_language: input.preferredLanguage,
      ...(input.referralCode
        ? { referral_code: input.referralCode }
        : {}),
      ...(input.payment ? { payment: paymentBody(input.payment) } : {}),
    }),
  });
  const auth = toAuth(data);
  saveSession(auth);
  return auth;
}

/** Existing-account Google callback (/auth/google?code=): trade
 *  the one-time code for a session. */
export async function exchangeGoogleCode(
  code: string,
): Promise<AuthResponse> {
  const data = await fetchJson<ApiAuth>("/api/v1/auth/google/exchange", {
    method: "POST",
    body: JSON.stringify({ code }),
  });
  const auth = toAuth(data);
  saveSession(auth);
  return auth;
}

export async function submitSuspensionAppeal(
  email: string,
  password: string,
  message: string,
): Promise<void> {
  await fetchJson("/api/v1/auth/suspension-appeal", {
    method: "POST",
    body: JSON.stringify({ email, password, message }),
  });
}

export async function login(email: string, password: string): Promise<AuthResponse> {
  const data = await fetchJson<ApiAuth>("/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  const auth = toAuth(data);
  saveSession(auth);
  return auth;
}

let refreshInFlight: Promise<AuthResponse> | null = null;

async function refreshTokensOnce(): Promise<AuthResponse> {
  const userIdAtStart = getStoredUser()?.id ?? null;
  const sessionChangedError = () =>
    new ApiError(401, {
      error: "session_changed",
      message: "Sesi berubah. Muat ulang untuk melanjutkan.",
    });
  // One refresh presentation with transient retry. Replaying is
  // safe: the backend redeems a just-rotated token once inside
  // its grace window instead of treating it as reuse. A
  // definitive answer (401/4xx) never retries. If every attempt
  // fails transiently the session is KEPT (callers surface a
  // retryable error, never a forced logout).
  const present = async (body: Record<string, string>): Promise<ApiAuth> => {
    let lastErr: unknown = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt > 0) await sleep(attempt === 1 ? 600 : 1500);
      try {
        return await fetchJson<ApiAuth>(
          "/api/v1/auth/refresh",
          { method: "POST", body: JSON.stringify(body) },
          3000,
        );
      } catch (err) {
        lastErr = err;
        if (!isTransientApiError(err)) throw err;
      }
    }
    throw lastErr;
  };
  let data: ApiAuth;
  try {
    // Cookie session first: it is the current SSO session and
    // always wins over a stale legacy token on this origin (the
    // two could belong to different accounts after a subdomain
    // login; presenting the legacy one would clobber the cookie
    // session with the old account).
    data = await present({});
  } catch (err) {
    const legacy = getLegacyRefreshToken();
    if (!(err instanceof ApiError && err.status === 401 && legacy)) {
      throw err;
    }
    // No cookie session: migrate the pre-SSO localStorage session.
    // The API answers with domain-wide cookies; saveSession then
    // deletes the legacy tokens. No forced mass logout.
    data = await present({ refresh_token: legacy });
  }
  const auth = toAuth(data);
  // Account switch while this refresh was in flight: saving would
  // resurrect the previous account over the current one. Refuse;
  // callers must not clear the (newer) session for this error.
  const currentUserId = getStoredUser()?.id ?? null;
  if (
    currentUserId !== null &&
    currentUserId !== userIdAtStart &&
    currentUserId !== auth.user.id
  ) {
    throw sessionChangedError();
  }
  saveSession(auth);
  return auth;
}

/**
 * Rotate the session, single-flight: parallel 401s (autosave +
 * panels loading at once) share ONE refresh. A Web Lock extends
 * the same protection across tabs when available (the cookie jar
 * is shared, so a second tab presenting the just-rotated cookie
 * would rely on the backend grace redemption; the lock avoids
 * needing it).
 */
export function refreshTokens(): Promise<AuthResponse> {
  if (refreshInFlight) return refreshInFlight;
  const run = async (): Promise<AuthResponse> => {
    const locks =
      typeof navigator !== "undefined"
        ? (navigator as Navigator & { locks?: LockManager }).locks
        : undefined;
    if (locks?.request) {
      // Bounded lock wait: a frozen/throttled tab can hold this
      // lock far past its own fetch deadline (background timers
      // are throttled to ~1/min), and an unbounded wait left every
      // authenticated load in this tab stuck on "Memuat…" until a
      // reload. On timeout fail honestly as retryable; the cookie
      // jar may already hold the other tab's rotated session, so
      // the caller's retry succeeds without a new login.
      const lockAbort = new AbortController();
      const lockTimer = setTimeout(
        () => lockAbort.abort(),
        REFRESH_LOCK_WAIT_MS,
      );
      let lockGranted = false;
      try {
        return await locks.request(
          "novelovia-refresh",
          { signal: lockAbort.signal },
          async () => {
            lockGranted = true;
            return refreshTokensOnce();
          },
        );
      } catch (err) {
        // Aborting only cancels the WAIT; once granted, the
        // callback's own result/error stands.
        if (lockAbort.signal.aborted && !lockGranted) {
          throw new ApiError(503, {
            error: "timeout",
            message: "Sesi sedang diperbarui di tab lain. Coba lagi.",
          });
        }
        throw err;
      } finally {
        clearTimeout(lockTimer);
      }
    }
    return refreshTokensOnce();
  };
  // Hard ceiling: whatever wedges underneath (lock, socket), the
  // single-flight slot must free so a retry can start fresh instead
  // of joining a promise that never settles.
  refreshInFlight = withTimeout(run(), REFRESH_TIMEOUT_MS).catch((err) => {
    if (err instanceof TimeoutError) {
      throw new ApiError(503, {
        error: "timeout",
        message: "Pembaruan sesi terlalu lama. Coba lagi.",
      });
    }
    throw err;
  }).finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

/** True when a refresh failure means the session is really gone
 * (401) vs a transient network/5xx/429 failure worth keeping. */
function isSessionGone(err: unknown): boolean {
  // session_changed means a NEWER session exists — it is very
  // much not gone and must never be cleared by the stale call.
  return (
    err instanceof ApiError && err.status === 401 && err.code !== "session_changed"
  );
}

/**
 * Log out everywhere: the API revokes the refresh family and
 * clears the domain-wide cookies, so root and studio both end
 * the session. Local state is cleared even if the request fails;
 * a failed request leaves a pending-logout marker so the next
 * bootstrap retries instead of resurrecting the session from the
 * still-alive cookies.
 */
export async function logout(): Promise<void> {
  const userId = getStoredUser()?.id ?? null;
  const legacy = getLegacyRefreshToken();
  let failed = false;
  try {
    await fetchJson<void>("/api/v1/auth/logout", {
      method: "POST",
      body: JSON.stringify({
        ...(userId ? { user_id: userId } : {}),
        ...(legacy && !sessionHintPresent()
          ? { refresh_token: legacy }
          : {}),
      }),
    });
  } catch {
    failed = true;
  } finally {
    // A login as another account may have landed while the
    // logout request was in flight; only clear local state if it
    // still holds the session we just logged out (or nothing).
    const currentId = getStoredUser()?.id ?? null;
    if (currentId === userId || currentId === null) {
      clearSession();
      if (!failed && typeof window !== "undefined") {
        window.localStorage.removeItem(LOGGED_OUT_KEY);
      }
      if (failed && typeof window !== "undefined") {
        window.localStorage.setItem(LOGGED_OUT_KEY, String(Date.now()));
      }
    }
  }
  if (failed) {
    throw new ApiError(503, {
      error: "logout_failed",
      message: "Keluar belum terkonfirmasi server. Coba lagi.",
    });
  }
}

export interface VerifyEmailResult {
  emailVerified: boolean;
  alreadyVerified: boolean;
  /** Dev-only raw token from resend (non-production backend). */
  verificationToken?: string;
}

/** Consume an email-verification token (POST /auth/verify-email). */
export async function verifyEmail(token: string): Promise<VerifyEmailResult> {
  const data = await fetchJson<{
    ok?: boolean;
    email_verified?: boolean;
    already_verified?: boolean;
  }>("/api/v1/auth/verify-email", {
    method: "POST",
    body: JSON.stringify({ token }),
  });
  return {
    emailVerified: Boolean(data.email_verified),
    alreadyVerified: Boolean(data.already_verified),
  };
}

/** Ask the backend for a fresh verification email (session required). */
export async function resendVerification(): Promise<VerifyEmailResult> {
  const data = await authFetch<{
    ok?: boolean;
    email_verified?: boolean;
    already_verified?: boolean;
    verification_token?: string;
  }>("/api/v1/auth/resend-verification", { method: "POST", body: "{}" });
  return {
    emailVerified: Boolean(data.email_verified),
    alreadyVerified: Boolean(data.already_verified),
    verificationToken: data.verification_token,
  };
}

/**
 * Novel detail WITH the session attached. Public SSR reads are
 * anonymous, and the backend redacts fanfic-license deal metadata
 * (share/terms) for anon — a logged-in reader re-fetches so the
 * create-fanfic dialog shows the real listed rate.
 */
export async function fetchNovelAuthed(slug: string): Promise<Novel> {
  const data = await authFetch<{ novel: ApiNovel }>(
    `/api/v1/novels/${encodeURIComponent(slug)}`,
  );
  return toNovel(data.novel);
}

/**
 * Simpan Kartu Bagikan (Studio, pemilik novel saja — server yang
 * menegakkan kepemilikan): PATCH partial {headline, quote, theme,
 * layout}, headline maks 80 / quote maks 200. Balasan server
 * dibaca toleran ({share_card}, {novel:{share_card}}, atau objek
 * kartu langsung); bila server tidak mengembalikan kartu, nilai
 * yang dikirim dipakai sebagai hasil agar UI tidak mengarang.
 */
export async function updateShareCard(
  slug: string,
  input: ShareCardInput,
): Promise<ShareCard> {
  const body: Record<string, string> = {};
  if (input.headline !== undefined) body.headline = input.headline.trim();
  if (input.quote !== undefined) body.quote = input.quote.trim();
  if (input.theme !== undefined) body.theme = input.theme;
  if (input.layout !== undefined) body.layout = input.layout;
  const data = await authFetch<unknown>(
    `/api/v1/author/novels/${encodeURIComponent(slug)}/share-card`,
    { method: "PATCH", body: JSON.stringify(body) },
  );
  if (data !== null && typeof data === "object") {
    const obj = data as Record<string, unknown>;
    if (obj.share_card !== undefined) return normalizeShareCard(obj.share_card);
    const novel = obj.novel as Record<string, unknown> | undefined;
    if (novel && novel.share_card !== undefined) {
      return normalizeShareCard(novel.share_card);
    }
    if (
      obj.headline !== undefined ||
      obj.quote !== undefined ||
      obj.theme !== undefined ||
      obj.layout !== undefined
    ) {
      return normalizeShareCard(obj);
    }
  }
  return normalizeShareCard(input);
}

/**
 * Authenticated fetch with refresh-on-401: the SSO cookie rides
 * along (credentials:"include" in fetchJson); on a 401 the
 * session rotates once (single-flight, incl. legacy-token
 * migration) and the original request retries exactly once. The
 * local session is cleared ONLY when refresh itself returns 401
 * (session truly gone) — a network blip, 429, or 5xx during
 * refresh keeps it so header and page stay consistent and the
 * next attempt can recover (P0-7). A 403 csrf_failed (token
 * rotated in another tab) re-reads the CSRF token and retries
 * the mutation once; the server refused it before the handler,
 * so replaying cannot double-apply.
 */
export async function authFetch<T>(
  path: string,
  init: RequestInit = {},
  timeoutMs?: number,
): Promise<T> {
  const attempt = async () => {
    // Anti-abuse device signals (fingerprint hash + adblock flag);
    // best-effort, only the hash is sent. See lib/deviceSignals.ts.
    const signalHeaders = await getDeviceSignalHeaders();
    // Migration window only: a pre-SSO access token with no
    // cookie session yet is presented explicitly; once cookies
    // exist they are the session and legacy tokens are deleted.
    const legacy = sessionHintPresent() ? null : getLegacyAccessToken();
    return fetchJson<T>(
      path,
      {
        ...init,
        headers: {
          ...(init.headers ?? {}),
          ...signalHeaders,
          ...(legacy ? { Authorization: `Bearer ${legacy}` } : {}),
        },
      },
      timeoutMs,
    );
  };
  const userAtStart = getStoredUser()?.id ?? null;
  const sessionChanged = () =>
    (getStoredUser()?.id ?? null) !== userAtStart;
  try {
    return await attempt();
  } catch (err) {
    if (
      err instanceof ApiError &&
      err.status === 403 &&
      err.code === "csrf_failed" &&
      !sessionChanged()
    ) {
      const fromCookie = readCsrfCookie();
      if (fromCookie && fromCookie !== csrfTokenMemory) {
        csrfTokenMemory = fromCookie;
      } else {
        // studio.localhost: cookie unreadable, ask /me for the
        // current token (GET, no CSRF needed).
        await fetchMe().catch(() => undefined);
      }
      return attempt();
    }
    if (!(err instanceof ApiError) || err.status !== 401) throw err;
    if (sessionChanged()) {
      // The 401 belongs to the previous account; refreshing or
      // clearing now would act on the new account's session.
      throw err;
    }
    try {
      await refreshTokens();
    } catch (refreshErr) {
      if (isSessionGone(refreshErr)) {
        if (!sessionChanged()) clearSession();
        throw err;
      }
      // A transient refresh failure (timeout, network, gateway
      // 5xx) is not a dead session: surface THAT retryable
      // error, not the original 401 — otherwise pages misread
      // it as "logged out" and show a login prompt for a session
      // that is probably still valid, while the header still
      // shows the user.
      if (isTransientApiError(refreshErr)) throw refreshErr;
      throw err;
    }
    if (sessionChanged()) throw err;
    return attempt();
  }
}

// ---------------------------------------------------------------------------
// Public novel reads (server components; mock fallback when API is down)
// ---------------------------------------------------------------------------

export type NovelSort = "popular" | "updated" | "latest" | "rating" | "chapters";

export interface NovelFilters {
  genre?: Genre;
  language?: Language;
  status?: "ongoing" | "completed" | "hiatus";
  /** Country of origin, ISO alpha-2 (e.g. "ID"). */
  country?: string;
  /** Facet tag slugs; backend AND semantics (must carry every tag). */
  tags?: string[];
  /** Free-text search over title/author (backend `q` param). */
  q?: string;
  /** Manual picks by slug (backend `slugs` param). */
  slugs?: string[];
  /** Minimum live published chapters (backend `min_chapters`). */
  minChapters?: number;
  /** A chapter went live within N days (backend `updated_within_days`). */
  updatedWithinDays?: number;
  /** Only novels whose author enabled fanfic licensing (backend `fanfic=licensed`). */
  fanficLicensed?: boolean;
}

/** True for the backend's 403 when an 18+ story is hidden from this
 *  viewer (guest, or signed in without the adult-content opt-in). */
export function isAdultHiddenError(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    err.status === 403 &&
    err.code === "adult_content_hidden"
  );
}

/**
 * True for the backend's 403 when a staff (admin/super_admin)
 * account hits the ordinary-user surface: staff accounts are
 * console-only (Maulana, 2026-12-15), so chapter content — free
 * chapters included — is closed to them on the server. Callers
 * must surface that (console link / use a reader account), never
 * a generic load error with a retry that can never succeed.
 */
export function isStaffConsoleOnlyError(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    err.status === 403 &&
    err.code === "staff_console_only"
  );
}

/**
 * Public read with the session attached when one exists in the
 * browser (null on the server, so SSR stays anonymous): the backend
 * only reveals 18+ stories to viewers who opted in (or the author),
 * and it can only tell when the token rides along. An expired token
 * must not break public reads, so a 401 retries once anonymously —
 * 18+ simply stays hidden on that retry, exactly like a guest.
 */
async function fetchJsonOptionalAuth<T>(path: string): Promise<T> {
  // Cookie session rides along automatically; a legacy token is
  // presented only until migration creates the cookie session.
  const legacy = sessionHintPresent() ? null : getLegacyAccessToken();
  try {
    return await fetchJson<T>(path, {
      cache: "no-store",
      headers: legacy ? { Authorization: `Bearer ${legacy}` } : {},
    });
  } catch (err) {
    if (err instanceof ApiError && err.status === 401 && legacy) {
      return fetchJson<T>(path, { cache: "no-store" });
    }
    throw err;
  }
}

export async function fetchNovels(
  filters: NovelFilters & { sort?: NovelSort; limit?: number } = {},
): Promise<Novel[]> {
  const params = new URLSearchParams();
  if (filters.language) params.set("language", filters.language);
  if (filters.genre) params.set("genre", filters.genre);
  if (filters.status) params.set("status", filters.status);
  if (filters.country) params.set("country", filters.country);
  if (filters.tags?.length) params.set("tags", filters.tags.join(","));
  if (filters.q?.trim()) params.set("q", filters.q.trim());
  if (filters.slugs?.length) params.set("slugs", filters.slugs.join(","));
  if (filters.minChapters) params.set("min_chapters", String(filters.minChapters));
  if (filters.updatedWithinDays)
    params.set("updated_within_days", String(filters.updatedWithinDays));
  if (filters.fanficLicensed) params.set("fanfic", "licensed");
  if (filters.sort) params.set("sort", filters.sort);
  if (filters.limit) params.set("limit", String(filters.limit));
  const qs = params.toString();
  const data = await fetchJsonOptionalAuth<{ novels: ApiNovel[] }>(
    `/api/v1/novels${qs ? `?${qs}` : ""}`,
  );
  return (data.novels ?? []).map(toNovel);
}

/**
 * Top-bar search: backend `q` filter over title/author. Only network/5xx
 * failure falls back to filtering the mock seed novels client-side, so
 * search still works with the API down; a live empty result stays empty.
 */
export async function searchNovels(
  query: string,
): Promise<{ novels: Novel[]; mock: boolean }> {
  const q = query.trim();
  if (!q) return { novels: [], mock: false };
  try {
    return { novels: (await fetchNovels({ q })).slice(0, 8), mock: false };
  } catch (err) {
    if (err instanceof ApiError && err.status < 500) throw err;
    const needle = q.toLowerCase();
    return {
      novels: mockNovels
        .filter(
          (n) =>
            n.title.toLowerCase().includes(needle) ||
            n.author.displayName.toLowerCase().includes(needle),
        )
        .slice(0, 8),
      mock: true,
    };
  }
}

/**
 * Search card sections (Maulana, 2026-12-13): most-searched terms from
 * the backend aggregation, recommendations from the popular catalogue.
 * When the API is unreachable or has no data yet, both sections hide —
 * never fabricate "most searched" terms or recommendations.
 */
export interface PopularSearch {
  query: string;
  count: number;
}

export interface SearchAuthor {
  id: string;
  displayName: string;
  username: string | null;
  avatarUrl: string | null;
}

/** PENULIS group in the search panel (GET /search/authors). */
export async function searchAuthors(query: string): Promise<SearchAuthor[]> {
  const q = query.trim();
  if (!q) return [];
  try {
    const data = await fetchJson<{
      authors: { id: string; display_name: string; username: string | null; avatar_url: string | null }[];
    }>(`/api/v1/search/authors?q=${encodeURIComponent(q)}`, { cache: "no-store" });
    return (data.authors ?? []).map((a) => ({
      id: a.id,
      displayName: a.display_name,
      username: a.username,
      avatarUrl: a.avatar_url,
    }));
  } catch {
    return [];
  }
}

export async function fetchPopularSearches(limit = 8): Promise<PopularSearch[]> {
  try {
    const data = await fetchJson<{ queries: PopularSearch[] }>(
      `/api/v1/search/popular?limit=${limit}`,
      { cache: "no-store" },
    );
    return data.queries ?? [];
  } catch {
    return [];
  }
}

/**
 * Fire-and-forget search logging for the popular aggregation. The
 * session cookie attributes the row when logged in; anonymous is
 * fine. Never throws — logging must not break searching.
 */
export function logSearch(query: string): void {
  const q = query.trim();
  if (!q) return;
  const legacy = sessionHintPresent() ? null : getLegacyAccessToken();
  void getDeviceSignalHeaders()
    .then((signalHeaders) =>
      fetch(`${API_URL}/api/v1/search/log`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          ...signalHeaders,
          ...csrfHeaders("POST"),
          ...(legacy ? { Authorization: `Bearer ${legacy}` } : {}),
        },
        body: JSON.stringify({ query: q }),
        keepalive: true,
      }),
    )
    .catch(() => undefined);
}

/** Recommended novels for the empty search card (popular catalogue). */
export async function fetchRecommendedNovels(limit = 5): Promise<Novel[]> {
  try {
    return await fetchNovels({ sort: "popular", limit });
  } catch {
    return [];
  }
}

/**
 * Homepage feed. Live API data never fabricates continue-reading (null).
 * Only network/5xx failure falls back to mock; a successful-but-empty API
 * response (e.g. a filter with no matches) is shown as genuinely empty.
 */
export async function fetchHomeFeed(filters: NovelFilters = {}): Promise<HomeFeed> {
  try {
    const [popular, updated] = await Promise.all([
      fetchNovels({ ...filters, sort: "popular" }),
      fetchNovels({ ...filters, sort: "updated" }),
    ]);
    return {
      featured: popular[0] ?? null,
      popular: popular.slice(0, 5),
      recentlyUpdated: updated.slice(0, 4),
      continueReading: null,
      source: "api",
    };
  } catch (err) {
    if (err instanceof ApiError && err.status < 500) throw err;
    console.warn("[novelovia] fetchHomeFeed fallback to mock (API unreachable)");
    return mockHomeFeed(filters);
  }
}

/**
 * Classification taxonomy grouped by facet (GET /api/v1/tags).
 * Falls back to the built-in catalog when the API is unreachable.
 */
export async function fetchTagsWithSource(): Promise<{
  facets: TagFacet[];
  source: "api" | "mock";
}> {
  try {
    const data = await fetchJson<{
      facets: {
        facet: string;
        label_id?: string;
        label_en?: string;
        tags: { slug: string; facet: string; label_id: string; label_en: string }[];
      }[];
    }>("/api/v1/tags", { cache: "no-store" });
    const facets = (data.facets ?? []).map((f) => ({
      facet: f.facet,
      labelId: f.label_id,
      labelEn: f.label_en,
      tags: (f.tags ?? []).map((t) => ({
        slug: t.slug,
        facet: t.facet,
        labelId: t.label_id,
        labelEn: t.label_en,
      })),
    }));
    // An empty taxonomy from a live API is not real data either:
    // the built-in catalog is sample data and must be labeled.
    return facets.length > 0
      ? { facets, source: "api" }
      : { facets: MOCK_TAG_FACETS, source: "mock" };
  } catch {
    return { facets: MOCK_TAG_FACETS, source: "mock" };
  }
}

export async function fetchTags(): Promise<TagFacet[]> {
  return (await fetchTagsWithSource()).facets;
}

/**
 * Browse grid with classification filters. Live empty stays empty;
 * only network/5xx failure falls back to filtered mock seed novels.
 */
export async function fetchBrowseNovels(
  filters: NovelFilters & { sort?: NovelSort } = {},
): Promise<{ novels: Novel[]; source: "api" | "mock" }> {
  try {
    const novels = await fetchNovels({ ...filters, limit: 60 });
    return { novels, source: "api" };
  } catch (err) {
    if (err instanceof ApiError && err.status < 500) throw err;
    console.warn("[novelovia] fetchBrowseNovels fallback to mock (API unreachable)");
    return { novels: mockFilterNovels(filters), source: "mock" };
  }
}

// ---------------------------------------------------------------------------
// Reader features (000065): reading lists, personal recommendations,
// own-data export. No mock fallback — these are the caller's own data,
// so a failure must surface honestly instead of inventing shelves.
// ---------------------------------------------------------------------------

export interface ReadingListPreview {
  slug: string;
  title: string;
  genre: string;
  coverUrl: string | null;
}

export interface ReadingList {
  id: string;
  ownerId: string;
  ownerName: string;
  title: string;
  description: string;
  isPublic: boolean;
  isMine: boolean;
  novelCount: number;
  preview: ReadingListPreview[];
  createdAt: string;
  updatedAt: string;
}

interface ApiReadingList {
  id: string;
  owner_id: string;
  owner_name: string;
  title: string;
  description: string;
  is_public: boolean;
  is_mine: boolean;
  novel_count: number;
  preview?: { slug: string; title: string; genre: string; cover_url: string | null }[];
  created_at: string;
  updated_at: string;
}

function toReadingList(api: ApiReadingList): ReadingList {
  return {
    id: api.id,
    ownerId: api.owner_id,
    ownerName: api.owner_name,
    title: api.title,
    description: api.description,
    isPublic: api.is_public,
    isMine: api.is_mine,
    novelCount: api.novel_count,
    preview: (api.preview ?? []).map((p) => ({
      slug: p.slug,
      title: p.title,
      genre: p.genre,
      coverUrl: p.cover_url,
    })),
    createdAt: api.created_at,
    updatedAt: api.updated_at,
  };
}

export async function fetchMyReadingLists(): Promise<ReadingList[]> {
  const data = await authFetch<{ lists: ApiReadingList[] }>(
    "/api/v1/me/reading-lists",
  );
  return (data.lists ?? []).map(toReadingList);
}

/** A user's public shelves (profile page); works signed-out too. */
export async function fetchUserReadingLists(
  userId: string,
): Promise<ReadingList[]> {
  const data = await fetchJsonOptionalAuth<{ lists: ApiReadingList[] }>(
    `/api/v1/users/${encodeURIComponent(userId)}/reading-lists`,
  );
  return (data.lists ?? []).map(toReadingList);
}

export async function fetchReadingList(
  id: string,
): Promise<{ list: ReadingList; novels: Novel[] }> {
  const data = await fetchJsonOptionalAuth<{
    list: ApiReadingList;
    novels: ApiNovel[];
  }>(`/api/v1/reading-lists/${encodeURIComponent(id)}`);
  return {
    list: toReadingList(data.list),
    novels: (data.novels ?? []).map(toNovel),
  };
}

export async function createReadingList(input: {
  title: string;
  description?: string;
  isPublic?: boolean;
}): Promise<ReadingList> {
  const data = await authFetch<{ list: ApiReadingList }>(
    "/api/v1/me/reading-lists",
    {
      method: "POST",
      body: JSON.stringify({
        title: input.title,
        description: input.description ?? "",
        is_public: input.isPublic ?? false,
      }),
    },
  );
  return toReadingList(data.list);
}

export async function updateReadingList(
  id: string,
  patch: { title?: string; description?: string; isPublic?: boolean },
): Promise<ReadingList> {
  const body: Record<string, unknown> = {};
  if (patch.title !== undefined) body.title = patch.title;
  if (patch.description !== undefined) body.description = patch.description;
  if (patch.isPublic !== undefined) body.is_public = patch.isPublic;
  const data = await authFetch<{ list: ApiReadingList }>(
    `/api/v1/me/reading-lists/${encodeURIComponent(id)}`,
    { method: "PATCH", body: JSON.stringify(body) },
  );
  return toReadingList(data.list);
}

export async function deleteReadingList(id: string): Promise<void> {
  await authFetch(`/api/v1/me/reading-lists/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function addNovelToReadingList(
  listId: string,
  slug: string,
): Promise<void> {
  await authFetch(
    `/api/v1/me/reading-lists/${encodeURIComponent(listId)}/novels/${encodeURIComponent(slug)}`,
    { method: "POST", body: "{}" },
  );
}

export async function removeNovelFromReadingList(
  listId: string,
  slug: string,
): Promise<void> {
  await authFetch(
    `/api/v1/me/reading-lists/${encodeURIComponent(listId)}/novels/${encodeURIComponent(slug)}`,
    { method: "DELETE" },
  );
}

export interface Recommendations {
  novels: Novel[];
  /** "personal" = scored from the caller's taste; "popular" = no
   *  signal yet (the UI hides the row rather than duplicating
   *  the Populer section under a personal label). */
  basis: "personal" | "popular";
  basedOnGenres: string[];
}

export async function fetchRecommendations(
  limit = 10,
): Promise<Recommendations> {
  const data = await authFetch<{
    novels: ApiNovel[];
    basis: string;
    based_on_genres?: string[];
  }>(`/api/v1/me/recommendations?limit=${limit}`);
  return {
    novels: (data.novels ?? []).map(toNovel),
    basis: data.basis === "personal" ? "personal" : "popular",
    basedOnGenres: data.based_on_genres ?? [],
  };
}

export interface NovelDetail {
  novel: Novel;
  chapters: ChapterSummary[];
  source: "api" | "mock";
  /** True when the novel loaded but its chapter list failed: an
   *  empty `chapters` then means "unknown", not "no chapters". */
  chaptersError: boolean;
}

/**
 * Detail result: the novel, `{ adultHidden: true }` when the story
 * exists but is 18+ and hidden from this viewer (the page shows a
 * gate instead of title/cover/synopsis — never a fake 404), or null
 * only for a genuine API 404 (or unknown mock slug).
 */
export type NovelDetailResult = NovelDetail | { adultHidden: true };

export async function fetchNovelDetail(
  slug: string,
): Promise<NovelDetailResult | null> {
  try {
    const [novelData, chaptersResult] = await Promise.all([
      fetchJsonOptionalAuth<{ novel: ApiNovel }>(
        `/api/v1/novels/${encodeURIComponent(slug)}`,
      ),
      fetchJsonOptionalAuth<{ chapters: ApiChapter[] }>(
        `/api/v1/novels/${encodeURIComponent(slug)}/chapters`,
      ).then(
        (data) => ({ data, failed: false }),
        () => ({ data: { chapters: [] as ApiChapter[] }, failed: true }),
      ),
    ]);
    return {
      novel: toNovel(novelData.novel),
      chapters: (chaptersResult.data.chapters ?? [])
        .map(toChapter)
        .sort((a, b) => a.number - b.number),
      source: "api",
      chaptersError: chaptersResult.failed,
    };
  } catch (err) {
    if (isAdultHiddenError(err)) return { adultHidden: true };
    if (err instanceof ApiError && err.status === 404) return null;
    if (err instanceof ApiError && err.status < 500) throw err;
    console.warn("[novelovia] fetchNovelDetail fallback to mock (API unreachable)");
    const novel = mockNovelBySlug(slug);
    if (!novel) return null;
    return { novel, chapters: mockChapters(slug), source: "mock", chaptersError: false };
  }
}

/**
 * Chapter list for reader prev/next. Only network/5xx failure falls
 * back to mock chapters (source: "mock", must be labeled in the UI);
 * a 4xx (unknown novel etc.) throws instead of inventing chapters.
 */
export async function fetchChapterList(
  slug: string,
): Promise<{ chapters: ChapterSummary[]; source: "api" | "mock" }> {
  try {
    const data = await fetchJsonOptionalAuth<{ chapters: ApiChapter[] }>(
      `/api/v1/novels/${encodeURIComponent(slug)}/chapters`,
    );
    return {
      chapters: (data.chapters ?? []).map(toChapter).sort((a, b) => a.number - b.number),
      source: "api",
    };
  } catch (err) {
    if (err instanceof ApiError && err.status < 500) throw err;
    return { chapters: mockChapters(slug), source: "mock" };
  }
}

// ---------------------------------------------------------------------------
// Coins / reading / unlock (authenticated, browser)
// ---------------------------------------------------------------------------

export interface CoinBalance {
  balance: number;
  /** Purchased vs free split, only when the API reports both. */
  split: CoinBalanceSplit | null;
  ledger: unknown[];
}

export async function getCoins(): Promise<CoinBalance> {
  const data = await authFetch<{ balance: number; ledger?: unknown[] }>(
    "/api/v1/me/coins",
  );
  return {
    balance: data.balance,
    split: parseCoinBalanceSplit(data),
    ledger: data.ledger ?? [],
  };
}

export async function checkIn(): Promise<{ balance: number; granted: number }> {
  // Backend: granted is a boolean, amount is the coin count. Normalize
  // defensively so the toast can never render "+true coins" again.
  const data = await authFetch<{
    balance: number;
    granted: boolean | number;
    amount?: number;
  }>("/api/v1/coins/check-in", { method: "POST", body: JSON.stringify({}) });
  return { balance: data.balance, granted: normalizeCheckInGranted(data) };
}

export interface ChapterContent {
  novel: {
    id: string;
    slug: string;
    title: string;
    language: Language;
    authorId?: string;
    authorName?: string;
    likesCount: number;
    likedByMe: boolean;
    ratingPercent: number | null;
    likeRating: number | null;
  };
  chapter: {
    id: string;
    number: number;
    chapterLabel?: string;
    title: string;
    authorNote?: string;
    isLocked: boolean;
    unlockCostCoins: number;
    /** Backend's explicit grant (entitled/author/staff, or free).
     *  Paywalled content without it must never render. */
    accessGranted?: boolean;
    /** Per-reader watermark token (lib/watermark.ts), empty for
     *  author/staff preview. */
    watermark?: string;
    wordCount: number;
    publishedAt: string | null;
  };
  chunks: string[];
  chunkCount: number;
}

/** Reading requires an account (final rule, Maulana 2026-12-16):
 * chapter content is an authed read. Throws ApiError 403
 * {error:"chapter_locked", chapter_id, unlock_cost_coins} when locked. */
export async function fetchChapterContent(
  slug: string,
  number: number,
): Promise<ChapterContent> {
  const data = await authFetch<{
    novel: {
      id?: string;
      slug: string;
      title: string;
      language: string;
      author_id?: string | null;
      author_name?: string | null;
      likes_count?: number | null;
      liked_by_me?: boolean | null;
      rating_percent?: number | null;
      like_rating?: number | null;
    };
    chapter: {
      id: string;
      number: number;
      chapter_label?: string | null;
      title: string;
      author_note?: string | null;
      is_locked: boolean;
      unlock_cost_coins: number;
      access_granted?: boolean;
      watermark?: string | null;
      word_count?: number;
      published_at?: string | null;
    };
    chunks: string[];
    chunk_count: number;
  }>(`/api/v1/novels/${encodeURIComponent(slug)}/chapters/${number}`);
  return {
    novel: {
      id: data.novel.id ?? "",
      slug: data.novel.slug,
      title: data.novel.title,
      authorId: data.novel.author_id ?? undefined,
      authorName: data.novel.author_name ?? undefined,
      language: data.novel.language === "en" ? "en" : "id",
      likesCount: data.novel.likes_count ?? 0,
      likedByMe: Boolean(data.novel.liked_by_me),
      ratingPercent: data.novel.rating_percent ?? null,
      likeRating:
        data.novel.like_rating ??
        (data.novel.rating_percent != null ? data.novel.rating_percent / 20 : null),
    },
    chapter: {
      id: data.chapter.id,
      number: data.chapter.number,
      chapterLabel: data.chapter.chapter_label ?? undefined,
      title: data.chapter.title,
      authorNote: data.chapter.author_note ?? undefined,
      isLocked:
        Boolean(data.chapter.is_locked) ||
        (data.chapter.unlock_cost_coins ?? 0) > 0,
      unlockCostCoins: data.chapter.unlock_cost_coins ?? 0,
      accessGranted: data.chapter.access_granted === true,
      watermark: data.chapter.watermark ?? undefined,
      wordCount: data.chapter.word_count ?? 0,
      publishedAt: data.chapter.published_at ?? null,
    },
    chunks: data.chunks ?? [],
    chunkCount: data.chunk_count ?? (data.chunks ?? []).length,
  };
}

/**
 * Deterrent behavior signal (repeated copy/context-menu attempts
 * in the reader). Own account only server-side, rate-limited;
 * evidence for anti-abuse review, never an automatic ban.
 * Fire-and-forget: failures are swallowed by the caller.
 */
export async function reportBehaviorSignal(
  kind: "copy_attempt" | "context_menu" | "devtools",
  chapterId?: string,
): Promise<void> {
  await authFetch("/api/v1/me/behavior-signal", {
    method: "POST",
    body: JSON.stringify({ kind, chapter_id: chapterId ?? "" }),
  });
}

export interface HeartbeatResult {
  sessionId: string;
  heartbeatCount: number;
  maxScrollPercent: number;
}

/** Throws ApiError 429 when heartbeats arrive too fast — caller must back off. */
export async function sendHeartbeat(input: {
  sessionId?: string;
  chapterId: string;
  scrollPercent: number;
}): Promise<HeartbeatResult> {
  const data = await authFetch<{
    session_id: string;
    heartbeat_count: number;
    max_scroll_percent: number;
  }>("/api/v1/reading/heartbeat", {
    method: "POST",
    body: JSON.stringify({
      ...(input.sessionId ? { session_id: input.sessionId } : {}),
      chapter_id: input.chapterId,
      scroll_percent: Math.round(input.scrollPercent),
    }),
  });
  return {
    sessionId: data.session_id,
    heartbeatCount: data.heartbeat_count,
    maxScrollPercent: data.max_scroll_percent,
  };
}

export interface CompleteResult {
  rewarded: boolean;
  amount?: number;
  balance?: number;
  reason?: string;
}

export async function completeReading(sessionId: string): Promise<CompleteResult> {
  return authFetch<CompleteResult>("/api/v1/reading/complete", {
    method: "POST",
    body: JSON.stringify({ session_id: sessionId }),
  });
}

export interface UnlockResult {
  balance: number;
  unlocked: boolean;
  alreadyUnlocked: boolean;
}

/**
 * Throws ApiError 402 {error:"insufficient_balance", cost} when the
 * balance is short, and 409 {error:"price_changed", ...current price}
 * when the author changed the price after the reader saw
 * `expectedPrice` — the reader must confirm the new price before any
 * coins move, never silently pay a different amount.
 */
export async function unlockChapter(
  chapterId: string,
  expectedPrice?: number,
): Promise<UnlockResult> {
  const data = await authFetch<{
    balance: number;
    unlocked: boolean;
    already_unlocked: boolean;
  }>(`/api/v1/chapters/${encodeURIComponent(chapterId)}/unlock`, {
    method: "POST",
    body: JSON.stringify(
      expectedPrice !== undefined ? { expected_price: expectedPrice } : {},
    ),
  });
  return {
    balance: data.balance,
    unlocked: Boolean(data.unlocked),
    alreadyUnlocked: Boolean(data.already_unlocked),
  };
}

// ---------------------------------------------------------------------------
// Novel likes (2026-12-13): POST likes, DELETE unlikes. Rating shown in
// the UI is (likes/readers)*5, supplied as rating_percent/like_rating
// on novel objects.
// ---------------------------------------------------------------------------

export interface LikeResult {
  likesCount: number;
  likedByMe: boolean;
}

export async function setNovelLike(slug: string, like: boolean): Promise<LikeResult> {
  const data = await authFetch<{ likes_count?: number; liked_by_me?: boolean }>(
    `/api/v1/novels/${encodeURIComponent(slug)}/like`,
    { method: like ? "POST" : "DELETE", ...(like ? { body: JSON.stringify({}) } : {}) },
  );
  return {
    likesCount: data.likes_count ?? 0,
    likedByMe: Boolean(data.liked_by_me),
  };
}

// ---------------------------------------------------------------------------
// Chapter + paragraph comments (authenticated; locked chapters 403)
// ---------------------------------------------------------------------------

export interface ChapterComment {
  id: string;
  chapterId: string;
  parentId: string | null;
  /** null = chapter-level; otherwise 0-based rendered paragraph index. */
  paragraphIndex: number | null;
  body: string;
  author: { id: string; displayName: string; achievements?: AchievementSummary | null };
  createdAt: string;
}

interface ApiComment {
  id: string;
  chapter_id: string;
  parent_id?: string | null;
  paragraph_index: number | null;
  body: string;
  author: { id: string; display_name: string; achievements?: unknown };
  created_at: string;
}

function toComment(c: ApiComment): ChapterComment {
  return {
    id: c.id,
    chapterId: c.chapter_id,
    parentId: c.parent_id ?? null,
    paragraphIndex: c.paragraph_index ?? null,
    body: c.body,
    author: {
      id: c.author.id,
      displayName: c.author.display_name,
      achievements: toAchievementSummary(c.author.achievements),
    },
    createdAt: c.created_at,
  };
}

/**
 * Follow the backend comment cursor until exhausted (bounded at
 * 10 pages x 200). The old single fetch stopped at the backend's
 * default page of 100 oldest comments, so every comment after
 * the 100th — including the reader's own just-posted one after a
 * reload — was invisible.
 */
async function fetchAllCommentPages(
  basePath: string,
): Promise<{ comments: ApiComment[]; paragraphCounts?: Record<string, number> }> {
  const comments: ApiComment[] = [];
  let paragraphCounts: Record<string, number> | undefined;
  let cursor: string | null = null;
  for (let page = 0; page < 10; page += 1) {
    const sep = basePath.includes("?") ? "&" : "?";
    const data: {
      comments: ApiComment[];
      paragraph_counts?: Record<string, number>;
      next_cursor?: string | null;
    } = await authFetch(
      `${basePath}${sep}limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
    );
    comments.push(...(data.comments ?? []));
    paragraphCounts ??= data.paragraph_counts;
    cursor = data.next_cursor ?? null;
    if (!cursor) break;
  }
  return { comments, paragraphCounts };
}

/** Chapter-level comments + per-paragraph counts for icon badges. */
export async function fetchChapterComments(chapterId: string): Promise<{
  comments: ChapterComment[];
  paragraphCounts: Record<number, number>;
}> {
  const data = await fetchAllCommentPages(
    `/api/v1/chapters/${encodeURIComponent(chapterId)}/comments`,
  );
  const paragraphCounts: Record<number, number> = {};
  for (const [k, v] of Object.entries(data.paragraphCounts ?? {})) {
    paragraphCounts[Number(k)] = v;
  }
  return { comments: data.comments.map(toComment), paragraphCounts };
}

export async function fetchParagraphComments(
  chapterId: string,
  paragraphIndex: number,
): Promise<ChapterComment[]> {
  const data = await fetchAllCommentPages(
    `/api/v1/chapters/${encodeURIComponent(chapterId)}/comments?paragraph=${paragraphIndex}`,
  );
  return data.comments.map(toComment);
}

export async function postComment(input: {
  chapterId: string;
  body: string;
  paragraphIndex?: number | null;
  parentId?: string;
}): Promise<ChapterComment> {
  const data = await authFetch<{ comment: ApiComment }>(
    `/api/v1/chapters/${encodeURIComponent(input.chapterId)}/comments`,
    {
      method: "POST",
      body: JSON.stringify({
        body: input.body,
        ...(input.paragraphIndex != null
          ? { paragraph_index: input.paragraphIndex }
          : {}),
        ...(input.parentId ? { parent_id: input.parentId } : {}),
      }),
    },
  );
  return toComment(data.comment);
}

export async function deleteComment(
  chapterId: string,
  commentId: string,
): Promise<void> {
  await authFetch(
    `/api/v1/chapters/${encodeURIComponent(chapterId)}/comments/${encodeURIComponent(commentId)}`,
    { method: "DELETE" },
  );
}

// ---------------------------------------------------------------------------
// Hero slides (public read with PROMO_SLIDES fallback; admin CRUD below)
// ---------------------------------------------------------------------------

export type HeroSlideKind = "event" | "marketplace" | "custom" | "novel" | "banner";

export interface HeroSlideNovel {
  id?: string;
  slug: string;
  title: string;
  author: string;
  genre: string;
  synopsis: string;
  coverUrl: string | null;
  isAdult?: boolean;
}

export interface AdminHeroSlide {
  id: string;
  kind: HeroSlideKind;
  kickerId: string;
  kickerEn: string;
  titleId: string;
  titleEn: string;
  bodyId: string;
  bodyEn: string;
  ctaLabelId: string;
  ctaLabelEn: string;
  ctaHref: string;
  secondaryLabelId: string;
  secondaryLabelEn: string;
  secondaryHref: string;
  novelSlug: string | null;
  imageUrl: string | null;
  novel: HeroSlideNovel | null;
  glyph: string;
  sortOrder: number;
  isActive: boolean;
  startsAt: string | null;
  endsAt: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Create payload; PATCH accepts Partial<HeroSlideInput>. */
export interface HeroSlideInput {
  kind: HeroSlideKind;
  titleId: string;
  titleEn: string;
  kickerId?: string;
  kickerEn?: string;
  bodyId?: string;
  bodyEn?: string;
  ctaLabelId?: string;
  ctaLabelEn?: string;
  ctaHref?: string;
  secondaryLabelId?: string;
  secondaryLabelEn?: string;
  secondaryHref?: string;
  novelSlug?: string | null;
  imageUrl?: string | null;
  glyph?: string;
  sortOrder?: number;
  isActive?: boolean;
  startsAt?: string | null;
  endsAt?: string | null;
}

interface ApiHeroSlide {
  id: string;
  kind: string;
  kicker_id?: string | null;
  kicker_en?: string | null;
  title_id?: string | null;
  title_en?: string | null;
  body_id?: string | null;
  body_en?: string | null;
  cta_label_id?: string | null;
  cta_label_en?: string | null;
  cta_href?: string | null;
  secondary_label_id?: string | null;
  secondary_label_en?: string | null;
  secondary_href?: string | null;
  novel_slug?: string | null;
  image_url?: string | null;
  novel?: {
    id?: string;
    slug: string;
    title: string;
    author?: string | null;
    genre?: string | null;
    synopsis?: string | null;
    cover_url?: string | null;
    is_adult?: boolean | null;
  } | null;
  glyph?: string | null;
  sort_order?: number | null;
  is_active?: boolean | null;
  starts_at?: string | null;
  ends_at?: string | null;
  created_by?: string | null;
  updated_by?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

function toHeroSlideKind(raw: string | undefined): HeroSlideKind {
  switch (raw) {
    case "event":
    case "marketplace":
    case "novel":
    case "banner":
      return raw;
    default:
      return "custom";
  }
}

function toAdminHeroSlide(api: ApiHeroSlide): AdminHeroSlide {
  return {
    id: api.id,
    kind: toHeroSlideKind(api.kind),
    kickerId: api.kicker_id ?? "",
    kickerEn: api.kicker_en ?? "",
    titleId: api.title_id ?? "",
    titleEn: api.title_en ?? "",
    bodyId: api.body_id ?? "",
    bodyEn: api.body_en ?? "",
    ctaLabelId: api.cta_label_id ?? "",
    ctaLabelEn: api.cta_label_en ?? "",
    ctaHref: api.cta_href ?? "",
    secondaryLabelId: api.secondary_label_id ?? "",
    secondaryLabelEn: api.secondary_label_en ?? "",
    secondaryHref: api.secondary_href ?? "",
    novelSlug: api.novel_slug ?? null,
    imageUrl: resolveCoverUrl(api.image_url ?? null),
    novel: api.novel
      ? {
          id: api.novel.id,
          slug: api.novel.slug,
          title: api.novel.title,
          author: api.novel.author ?? "",
          genre: api.novel.genre ?? "",
          synopsis: api.novel.synopsis ?? "",
          coverUrl: resolveCoverUrl(api.novel.cover_url ?? null),
          isAdult: Boolean(api.novel.is_adult),
        }
      : null,
    glyph: api.glyph ?? "",
    sortOrder: api.sort_order ?? 0,
    isActive: Boolean(api.is_active),
    startsAt: api.starts_at ?? null,
    endsAt: api.ends_at ?? null,
    createdBy: api.created_by ?? null,
    updatedBy: api.updated_by ?? null,
    createdAt: api.created_at ?? "",
    updatedAt: api.updated_at ?? "",
  };
}

const KICKER_FALLBACK: Record<HeroSlideKind, { id: string; en: string }> = {
  event: { id: "Event", en: "Event" },
  marketplace: { id: "Pekerjaan", en: "Jobs" },
  custom: { id: "Novelovia", en: "Novelovia" },
  novel: { id: "Pilihan Editor", en: "Editor's Pick" },
  banner: { id: "Novelovia", en: "Novelovia" },
};

/** Bilingual pair with cross-language fallback when one side is blank. */
function bilingual(id: string, en: string): { id: string; en: string } {
  return { id: id || en, en: en || id };
}

/**
 * Map an API slide to the carousel's PromoSlide. Novel slides carry
 * the joined novel (cover/title/author/synopsis); a novel slide whose
 * novel vanished or went private is skipped. Banner slides need an
 * image. Everything else renders as a promo panel.
 */
/** Stored hero hrefs from before ID URLs may still carry the novel
 * slug (/novel/<slug>); rewrite to the joined novel's ID so the CTA
 * never lands on the now-404 slug URL. Migration 000073 cleans the
 * DB; this covers cached/legacy rows. */
function novelIdHref(
  href: string,
  novel: { id?: string; slug: string } | null | undefined,
): string {
  if (!novel?.id || !novel.slug) return href;
  const prefix = `/novel/${novel.slug}`;
  if (href === prefix) return `/novel/${novel.id}`;
  if (
    href.startsWith(`${prefix}/`) ||
    href.startsWith(`${prefix}?`) ||
    href.startsWith(`${prefix}#`)
  ) {
    return `/novel/${novel.id}${href.slice(prefix.length)}`;
  }
  return href;
}

function toPromoSlide(api: ApiHeroSlide): PromoSlide | null {
  const kind = toHeroSlideKind(api.kind);
  const slide = toAdminHeroSlide(api);
  const kicker = bilingual(slide.kickerId, slide.kickerEn);
  const secondaryLabel = bilingual(slide.secondaryLabelId, slide.secondaryLabelEn);
  const hasSecondary = Boolean(
    (slide.secondaryLabelId || slide.secondaryLabelEn) && slide.secondaryHref,
  );
  const promo: PromoSlide = {
    kind: "promo",
    id: slide.id,
    kicker: kicker.id ? kicker : KICKER_FALLBACK[kind],
    title: bilingual(slide.titleId, slide.titleEn),
    body: bilingual(slide.bodyId, slide.bodyEn),
    ctaLabel:
      slide.ctaLabelId || slide.ctaLabelEn
        ? bilingual(slide.ctaLabelId, slide.ctaLabelEn)
        : { id: "Lihat", en: "View" },
    ctaHref: novelIdHref(slide.ctaHref || "/", slide.novel),
    ...(hasSecondary
      ? {
          secondaryLabel,
          secondaryHref: novelIdHref(slide.secondaryHref, slide.novel),
        }
      : {}),
    glyph: slide.glyph.trim() || "✦",
    slideKind: kind,
    imageUrl: slide.imageUrl,
    novel: slide.novel,
  };
  // Incomplete rows (novel vanished/private, banner without a real
  // image, blank title/destination) never reach the carousel —
  // they rendered as an empty black hero frame.
  return isUsableHeroPromoSlide(promo) ? promo : null;
}

/**
 * Homepage hero promo slides from the API (admin-managed). Any failure —
 * API down, endpoint missing, empty/invalid list — falls back to the
 * built-in PROMO_SLIDES so the homepage always renders a full hero.
 */
export async function fetchHeroSlidesWithSource(): Promise<{
  slides: PromoSlide[];
  source: "api" | "fallback";
}> {
  try {
    const data = await fetchJson<{ slides: ApiHeroSlide[] }>(
      "/api/v1/hero-slides",
      { cache: "no-store" },
    );
    const slides = (data.slides ?? [])
      .map(toPromoSlide)
      .filter((s): s is PromoSlide => s !== null);
    return slides.length > 0
      ? { slides, source: "api" }
      : { slides: PROMO_SLIDES, source: "fallback" };
  } catch {
    console.warn("[novelovia] fetchHeroSlides fallback to PROMO_SLIDES (API unreachable)");
    return { slides: PROMO_SLIDES, source: "fallback" };
  }
}

export async function fetchHeroSlides(): Promise<PromoSlide[]> {
  return (await fetchHeroSlidesWithSource()).slides;
}

function serializeHeroSlideInput(input: Partial<HeroSlideInput>): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (input.kind !== undefined) body.kind = input.kind;
  if (input.kickerId !== undefined) body.kicker_id = input.kickerId;
  if (input.kickerEn !== undefined) body.kicker_en = input.kickerEn;
  if (input.titleId !== undefined) body.title_id = input.titleId;
  if (input.titleEn !== undefined) body.title_en = input.titleEn;
  if (input.bodyId !== undefined) body.body_id = input.bodyId;
  if (input.bodyEn !== undefined) body.body_en = input.bodyEn;
  if (input.ctaLabelId !== undefined) body.cta_label_id = input.ctaLabelId;
  if (input.ctaLabelEn !== undefined) body.cta_label_en = input.ctaLabelEn;
  if (input.ctaHref !== undefined) body.cta_href = input.ctaHref;
  if (input.secondaryLabelId !== undefined) body.secondary_label_id = input.secondaryLabelId;
  if (input.secondaryLabelEn !== undefined) body.secondary_label_en = input.secondaryLabelEn;
  if (input.secondaryHref !== undefined) body.secondary_href = input.secondaryHref;
  if (input.novelSlug !== undefined) body.novel_slug = input.novelSlug;
  if (input.imageUrl !== undefined) {
    // Stored paths stay relative; strip the API origin resolveCoverUrl added.
    body.image_url =
      input.imageUrl && input.imageUrl.startsWith(`${API_URL}/uploads/`)
        ? input.imageUrl.slice(API_URL.length)
        : input.imageUrl;
  }
  if (input.glyph !== undefined) body.glyph = input.glyph;
  if (input.sortOrder !== undefined) body.sort_order = input.sortOrder;
  if (input.isActive !== undefined) body.is_active = input.isActive;
  if (input.startsAt !== undefined) body.starts_at = input.startsAt;
  if (input.endsAt !== undefined) body.ends_at = input.endsAt;
  return body;
}

// ---------------------------------------------------------------------------
// Admin (authenticated; API enforces admin|super_admin, users super only)
// ---------------------------------------------------------------------------

export async function adminListHeroSlides(): Promise<AdminHeroSlide[]> {
  const data = await authFetch<{ slides: ApiHeroSlide[] }>("/api/v1/admin/hero-slides");
  return (data.slides ?? []).map(toAdminHeroSlide);
}

export async function adminCreateHeroSlide(input: HeroSlideInput): Promise<AdminHeroSlide> {
  const data = await authFetch<{ slide: ApiHeroSlide }>("/api/v1/admin/hero-slides", {
    method: "POST",
    body: JSON.stringify(serializeHeroSlideInput(input)),
  });
  return toAdminHeroSlide(data.slide);
}

export async function adminUpdateHeroSlide(
  id: string,
  input: Partial<HeroSlideInput>,
): Promise<AdminHeroSlide> {
  const data = await authFetch<{ slide: ApiHeroSlide }>(
    `/api/v1/admin/hero-slides/${encodeURIComponent(id)}`,
    { method: "PATCH", body: JSON.stringify(serializeHeroSlideInput(input)) },
  );
  return toAdminHeroSlide(data.slide);
}

/** Upload a banner image; returns its absolute display URL. */
export async function adminUploadHeroBanner(file: File): Promise<string> {
  const form = new FormData();
  form.append("banner", file);
  const data = await authFetch<{ image_url: string }>(
    "/api/v1/admin/hero-slides/banner-upload",
    { method: "POST", body: form },
  );
  return resolveCoverUrl(data.image_url) ?? data.image_url;
}

export async function adminDeleteHeroSlide(id: string): Promise<void> {
  await authFetch<void>(`/api/v1/admin/hero-slides/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

/** Move one step in sort order; returns the full re-ordered list. */
export async function adminMoveHeroSlide(
  id: string,
  direction: "up" | "down",
): Promise<AdminHeroSlide[]> {
  const data = await authFetch<{ slides: ApiHeroSlide[] }>(
    `/api/v1/admin/hero-slides/${encodeURIComponent(id)}/move`,
    { method: "POST", body: JSON.stringify({ direction }) },
  );
  return (data.slides ?? []).map(toAdminHeroSlide);
}

export type AdminClassification = "reader" | "creator" | "admin" | "super_admin";

export interface AdminUser {
  id: string;
  displayName: string;
  /** Locked legal name (Creator payout holder); admin-editable. */
  fullName?: string;
  email: string;
  /** Activity-derived primary role (creator/editor/...), like /me. */
  role: Role;
  roles: string[];
  /** Stored users.role — only the role-change select edits this. */
  storedRole: Role;
  /** Simple grouping: Pembaca vs Creator; staff stay Admin/Super Admin. */
  classification: AdminClassification;
  capabilities: string[];
  createdAt: string;
  /** True when the API reports the account as suspended/banned. */
  suspended: boolean;
}

interface ApiAdminUser {
  id: string;
  display_name: string;
  full_name?: string | null;
  email: string;
  role: string;
  roles?: string[] | null;
  stored_role?: string | null;
  classification?: string | null;
  capabilities?: string[] | null;
  created_at?: string | null;
  suspended?: boolean | null;
  is_suspended?: boolean | null;
  suspended_at?: string | null;
}

function toAdminUser(api: ApiAdminUser): AdminUser {
  const role = toRole(api.role);
  const caps = api.capabilities ?? [];
  const classification: AdminClassification =
    api.classification === "creator" ||
    api.classification === "reader" ||
    api.classification === "admin" ||
    api.classification === "super_admin"
      ? api.classification
      : role === "super_admin"
        ? "super_admin"
        : role === "admin"
          ? "admin"
          : role === "author" || role === "creator" || caps.length > 0
            ? "creator"
            : "reader";
  return {
    id: api.id,
    displayName: api.display_name,
    fullName: api.full_name ?? undefined,
    email: api.email,
    role,
    roles: api.roles ?? [role],
    storedRole: toRole(api.stored_role ?? api.role),
    classification,
    capabilities: api.capabilities ?? [],
    createdAt: api.created_at ?? "",
    suspended: Boolean(api.suspended ?? api.is_suspended ?? api.suspended_at),
  };
}

/** Admin + super admin. `q` matches name/email server-side. */
export async function adminListUsers(q = "", limit = 50): Promise<AdminUser[]> {
  const params = new URLSearchParams();
  if (q.trim()) params.set("q", q.trim());
  params.set("limit", String(limit));
  const data = await authFetch<{ users: ApiAdminUser[] }>(
    `/api/v1/admin/users?${params.toString()}`,
  );
  return (data.users ?? []).map(toAdminUser);
}

/** Super admin only. Throws ApiError cannot_change_own_role / invalid_role. */
export async function adminSetUserRole(
  id: string,
  role: Extract<Role, "reader" | "author" | "admin">,
): Promise<AdminUser> {
  const data = await authFetch<{ user: ApiAdminUser }>(
    `/api/v1/admin/users/${encodeURIComponent(id)}/role`,
    { method: "PATCH", body: JSON.stringify({ role }) },
  );
  return toAdminUser(data.user);
}

/** Staff only: change a user's locked full name (the Creator
 *  payout holder name users cannot edit themselves). */
export async function adminSetUserFullName(
  id: string,
  fullName: string,
): Promise<AdminUser> {
  const data = await authFetch<{ user: ApiAdminUser }>(
    `/api/v1/admin/users/${encodeURIComponent(id)}/full-name`,
    { method: "PATCH", body: JSON.stringify({ full_name: fullName.trim() }) },
  );
  return toAdminUser(data.user);
}

/** Staff only: grant/revoke the staff-verified partner capability. */
export async function adminSetUserPartner(
  id: string,
  granted: boolean,
): Promise<AdminUser> {
  const data = await authFetch<{ user: ApiAdminUser }>(
    `/api/v1/admin/users/${encodeURIComponent(id)}/partner`,
    { method: "PATCH", body: JSON.stringify({ granted }) },
  );
  return toAdminUser(data.user);
}

/** Anti-abuse signal; raw IP/UA/device encrypted at rest, staff-only. */
export interface AdminUserSignal {
  type: string;
  hashPrefix: string;
  rawValue: string;
  device: string;
  browser: string;
  os: string;
  country: string;
  vpnSuspected: boolean;
  adblockSuspected: boolean;
  seenCount: number;
  firstSeenAt: string;
  lastSeenAt: string;
  sharedUsers: number;
}

export interface AdminRelatedAccount {
  classification: AdminClassification;
  id: string;
  displayName: string;
  email: string;
  role: Role;
  suspended: boolean;
  createdAt: string;
  sharedVia: string[];
  lastSharedAt: string;
}

export interface AdminUserSession {
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  revokedReason: string;
  active: boolean;
}

export interface AdminUserFlag {
  id: string;
  reason: string;
  riskScore: number;
  status: string;
  createdAt: string;
  resolvedAt: string | null;
}

export interface AdminUserDetail extends AdminUser {
  suspendReason: string;
  emailVerified: boolean;
  deletedAt: string | null;
  coinBalance: number;
  paidBalance: number;
  freeBalance: number;
  novelsCount: number;
  chaptersCount: number;
  publishedChaptersCount: number;
  signals: AdminUserSignal[];
  deviceDetail: DeviceDetail | null;
  relatedAccounts: AdminRelatedAccount[];
  sessions: AdminUserSession[];
  activeSessions: number;
  lastSessionAt: string | null;
  flags: AdminUserFlag[];
}

/** Staff detail panel: signals + device detail, related accounts, sessions. */
export async function adminGetUserDetail(id: string): Promise<AdminUserDetail> {
  const data = await authFetch<{ user: Record<string, unknown> }>(
    `/api/v1/admin/users/${encodeURIComponent(id)}`,
  );
  const u = data.user as Record<string, any>;
  return {
    ...toAdminUser(u as ApiAdminUser),
    suspendReason: u.suspend_reason ?? "",
    emailVerified: Boolean(u.email_verified),
    deletedAt: u.deleted_at ?? null,
    coinBalance: u.coin_balance ?? 0,
    paidBalance: u.paid_balance ?? 0,
    freeBalance: u.free_balance ?? 0,
    novelsCount: u.novels_count ?? 0,
    chaptersCount: u.chapters_count ?? 0,
    publishedChaptersCount: u.published_chapters_count ?? 0,
    signals: (u.signals ?? []).map((sig: Record<string, any>) => ({
      type: sig.type ?? "",
      hashPrefix: sig.hash_prefix ?? "",
      rawValue: sig.raw_value ?? "",
      device: sig.device ?? "",
      browser: sig.browser ?? "",
      os: sig.os ?? "",
      country: sig.country ?? "",
      vpnSuspected: Boolean(sig.vpn_suspected),
      adblockSuspected: Boolean(sig.adblock_suspected),
      seenCount: sig.seen_count ?? 0,
      firstSeenAt: sig.first_seen_at ?? "",
      lastSeenAt: sig.last_seen_at ?? "",
      sharedUsers: sig.shared_users ?? 0,
    })),
    deviceDetail: toDeviceDetail(u.device_detail),
    relatedAccounts: (u.related_accounts ?? []).map(
      (rel: Record<string, any>) => ({
        id: rel.id,
        displayName: rel.display_name ?? "",
        email: rel.email ?? "",
        role: toRole(rel.role ?? "reader"),
        classification:
          rel.classification === "creator" ||
          rel.classification === "admin" ||
          rel.classification === "super_admin"
            ? rel.classification
            : "reader",
        suspended: Boolean(rel.suspended),
        createdAt: rel.created_at ?? "",
        sharedVia: rel.shared_via ?? [],
        lastSharedAt: rel.last_shared_at ?? "",
      }),
    ),
    sessions: (u.sessions ?? []).map((ses: Record<string, any>) => ({
      createdAt: ses.created_at ?? "",
      expiresAt: ses.expires_at ?? "",
      revokedAt: ses.revoked_at ?? null,
      revokedReason: ses.revoked_reason ?? "",
      active: Boolean(ses.active),
    })),
    activeSessions: u.active_sessions ?? 0,
    lastSessionAt: u.last_session_at ?? null,
    flags: (u.flags ?? []).map((f: Record<string, any>) => ({
      id: f.id,
      reason: f.reason ?? "",
      riskScore: f.risk_score ?? 0,
      status: f.status ?? "",
      createdAt: f.created_at ?? "",
      resolvedAt: f.resolved_at ?? null,
    })),
  };
}

// ---------------------------------------------------------------------------
// Library + reading progress (authenticated, browser)
// Contract (Maulana, 2026-12-13):
//   POST   /api/v1/library/{slug}        -> {saved:true, novel_slug}
//   DELETE /api/v1/library/{slug}        -> {saved:false, novel_slug}
//   GET    /api/v1/library               -> {entries:[{novel, saved_at, last_read}]}
//   POST   /api/v1/reading/progress      -> {progress:{...}}
// ---------------------------------------------------------------------------

export interface LastRead {
  chapterNumber: number;
  chapterLabel?: string | null;
  chapterTitle: string | null;
  /** 0-100 within the chapter (furthest scroll point reached). */
  percent: number;
  /**
   * 0-100 through the whole novel — what library cards display.
   * Falls back to the within-chapter percent on older backends.
   */
  overallPercent: number;
  updatedAt: string | null;
}

export interface LibraryEntry {
  novel: Novel;
  savedAt: string | null;
  lastRead: LastRead | null;
}

interface ApiLastRead {
  chapter_number?: number | null;
  chapter_label?: string | null;
  chapter_title?: string | null;
  percent?: number | null;
  overall_percent?: number | null;
  updated_at?: string | null;
}

function toLastRead(api: ApiLastRead | null | undefined): LastRead | null {
  if (!api || typeof api.chapter_number !== "number") return null;
  const percent = Math.min(100, Math.max(0, api.percent ?? 0));
  return {
    chapterNumber: api.chapter_number,
    chapterLabel: api.chapter_label ?? null,
    chapterTitle: api.chapter_title ?? null,
    percent,
    overallPercent:
      typeof api.overall_percent === "number"
        ? Math.min(100, Math.max(0, api.overall_percent))
        : percent,
    updatedAt: api.updated_at ?? null,
  };
}

export async function fetchLibrary(): Promise<LibraryEntry[]> {
  const data = await authFetch<{
    entries: { novel: ApiNovel; saved_at?: string | null; last_read?: ApiLastRead | null }[];
  }>("/api/v1/library");
  return (data.entries ?? [])
    .filter((e) => e.novel?.slug)
    .map((e) => ({
      novel: toNovel(e.novel),
      savedAt: e.saved_at ?? null,
      lastRead: toLastRead(e.last_read),
    }));
}

export async function addToLibrary(slug: string): Promise<boolean> {
  const data = await authFetch<{ saved: boolean; novel_slug: string }>(
    `/api/v1/library/${encodeURIComponent(slug)}`,
    { method: "POST", body: JSON.stringify({}) },
  );
  return Boolean(data.saved);
}

export async function removeFromLibrary(slug: string): Promise<boolean> {
  const data = await authFetch<{ saved: boolean; novel_slug: string }>(
    `/api/v1/library/${encodeURIComponent(slug)}`,
    { method: "DELETE" },
  );
  return Boolean(data.saved);
}

/**
 * Record reading progress. Omitting percent means "opened this
 * chapter" — the backend keeps the furthest percent already stored
 * instead of resetting it to 0, and auto-saves readable novels to
 * the library (savedToLibrary). Caller swallows failures.
 */
export async function postReadingProgress(input: {
  novelSlug: string;
  chapterNumber: number;
  percent?: number;
}): Promise<{ percent: number; savedToLibrary: boolean }> {
  const data = await authFetch<{
    progress?: { percent?: number; saved_to_library?: boolean };
  }>("/api/v1/reading/progress", {
    method: "POST",
    body: JSON.stringify({
      novel_slug: input.novelSlug,
      chapter_number: input.chapterNumber,
      ...(input.percent !== undefined
        ? { percent: Math.min(100, Math.max(0, Math.round(input.percent))) }
        : {}),
    }),
  });
  return {
    percent: data.progress?.percent ?? input.percent ?? 0,
    savedToLibrary: Boolean(data.progress?.saved_to_library),
  };
}

// ---------------------------------------------------------------------------
// Studio author tools (2026-12-13): chapter version history, manuscript
// export, find & replace, chapter reorder/bulk, writing stats, comments
// inbox. Contract paths (all under /api/v1, JWT via authFetch):
//   GET  /author/novels/{slug}/chapters/{id}/versions
//   GET  /author/novels/{slug}/chapters/{id}/versions/{vid}
//   POST /author/novels/{slug}/chapters/{id}/versions/{vid}/restore
//   GET  /author/novels/{slug}/export?format=
//   POST /author/novels/{slug}/find-replace        {find, replace, dry_run}
//   POST /author/novels/{slug}/chapters/reorder    {ids}
//   POST /author/novels/{slug}/chapters/bulk       {ids, action, scheduled_at}
//   GET  /author/stats
//   GET  /author/comments
//   POST /author/comments/{id}/reply               {body}
//   POST /author/comments/{id}/read
// Response mapping is defensive (alternate field names tolerated) because
// these endpoints landed in parallel with this client.
// ---------------------------------------------------------------------------

/**
 * Distinct 409 for optimistic-concurrency chapter saves: the chapter
 * changed on the server since `base_updated_at`. Callers must surface a
 * conflict choice, never retry blindly (that would clobber the other
 * edit). Other 409s (renumber clash, chapter_has_unlocks) stay ApiError.
 */
export class ChapterConflictError extends ApiError {
  /** Server's current updated_at, when the API reports it. */
  serverUpdatedAt: string | null;
  constructor(data: Record<string, unknown>) {
    super(409, data, "chapter_conflict");
    this.name = "ChapterConflictError";
    const raw =
      data.server_updated_at ?? data.current_updated_at ?? data.updated_at;
    this.serverUpdatedAt = typeof raw === "string" ? raw : null;
  }
}

const CHAPTER_CONFLICT_CODES = new Set([
  "chapter_conflict",
  "version_conflict",
  "stale_chapter",
  "stale_version",
  "conflict",
]);

/**
 * Convert a 409 ApiError to ChapterConflictError when it is a
 * base_updated_at conflict; null for any other error. `baseWasSent`
 * covers backends that return a bare 409 for stale saves: a 409 that is
 * not a known non-conflict code counts as a conflict only then.
 */
export function toChapterConflictError(
  err: unknown,
  baseWasSent = false,
): ChapterConflictError | null {
  if (err instanceof ChapterConflictError) return err;
  if (!(err instanceof ApiError) || err.status !== 409) return null;
  const code = typeof err.data.error === "string" ? err.data.error : "";
  if (CHAPTER_CONFLICT_CODES.has(code)) return new ChapterConflictError(err.data);
  const knownOther = code === "chapter_has_unlocks" || code.includes("number");
  if (baseWasSent && !knownOther) return new ChapterConflictError(err.data);
  return null;
}

export function isChapterConflictError(err: unknown): err is ChapterConflictError {
  return err instanceof ChapterConflictError;
}

// --- Chapter version history ------------------------------------------------

export interface ChapterVersion {
  id: string;
  chapterId: string;
  /** 1-based version number when the API numbers versions, else null. */
  versionNumber: number | null;
  title: string;
  /** Present on the detail endpoint; list rows may omit it (null). */
  body: string | null;
  wordCount: number;
  /** How the version came to be ("save" | "restore" | …), "" if unknown. */
  source: string;
  createdBy: string | null;
  createdAt: string;
}

interface ApiChapterVersion {
  id: string;
  chapter_id?: string;
  version_number?: number | null;
  version?: number | null;
  title?: string | null;
  body?: string | null;
  word_count?: number | null;
  source?: string | null;
  reason?: string | null;
  created_by?: string | { id?: string; display_name?: string } | null;
  created_at?: string | null;
}

function toChapterVersion(api: ApiChapterVersion, chapterId: string): ChapterVersion {
  return {
    id: api.id,
    chapterId: api.chapter_id ?? chapterId,
    versionNumber: api.version_number ?? api.version ?? null,
    title: api.title ?? "",
    body: api.body ?? null,
    wordCount: api.word_count ?? 0,
    source: api.source ?? api.reason ?? "",
    createdBy:
      typeof api.created_by === "string"
        ? api.created_by
        : (api.created_by?.display_name ?? api.created_by?.id ?? null),
    createdAt: api.created_at ?? "",
  };
}

function chapterVersionsPath(slug: string, chapterId: string): string {
  return `/api/v1/author/novels/${encodeURIComponent(slug)}/chapters/${encodeURIComponent(chapterId)}/versions`;
}

/** Version list, newest first as returned by the API. */
export async function fetchChapterVersions(
  slug: string,
  chapterId: string,
): Promise<ChapterVersion[]> {
  const data = await authFetch<{ versions?: ApiChapterVersion[] } | ApiChapterVersion[]>(
    chapterVersionsPath(slug, chapterId),
  );
  const rows = Array.isArray(data) ? data : (data.versions ?? []);
  return rows.map((v) => toChapterVersion(v, chapterId));
}

export async function fetchChapterVersion(
  slug: string,
  chapterId: string,
  versionId: string,
): Promise<ChapterVersion> {
  const data = await authFetch<{ version?: ApiChapterVersion } | ApiChapterVersion>(
    `${chapterVersionsPath(slug, chapterId)}/${encodeURIComponent(versionId)}`,
  );
  const row =
    "version" in data && data.version && typeof data.version === "object"
      ? data.version
      : (data as ApiChapterVersion);
  return toChapterVersion(row, chapterId);
}

export interface RestoreChapterVersionResult {
  /** Chapter updated_at after the restore (new base for later saves). */
  updatedAt: string | null;
  version: ChapterVersion | null;
}

/** Restore a version as the chapter's current content. */
export async function restoreChapterVersion(
  slug: string,
  chapterId: string,
  versionId: string,
): Promise<RestoreChapterVersionResult> {
  const data = await authFetch<{
    chapter?: { updated_at?: string | null };
    version?: ApiChapterVersion;
    updated_at?: string | null;
  }>(
    `${chapterVersionsPath(slug, chapterId)}/${encodeURIComponent(versionId)}/restore`,
    { method: "POST", body: JSON.stringify({}) },
  );
  return {
    updatedAt: data.chapter?.updated_at ?? data.updated_at ?? null,
    version: data.version ? toChapterVersion(data.version, chapterId) : null,
  };
}

// --- Manuscript export --------------------------------------------------------

/** Only txt/md are generated server-side; other formats fail with a
 * clear Indonesian message instead of a confusing server error. */
export type NovelExportFormat = "txt" | "md";

/**
 * Absolute export URL. NOTE: the endpoint needs the session, so this
 * URL alone is not a download link — use downloadNovelExport() for the
 * actual download; the helper exists for display/copy purposes.
 */
export function novelExportUrl(slug: string, format: NovelExportFormat = "txt"): string {
  return `${API_URL}/api/v1/author/novels/${encodeURIComponent(slug)}/export?format=${encodeURIComponent(format)}`;
}

/**
 * Fetch an API URL with the session cookie attached (refresh-once
 * on 401), for blob endpoints (audio, cover preview, exports)
 * where a bare <audio>/<img>/<a> cannot carry credentials
 * cross-origin. Callers own the response body.
 */
export async function fetchSessionResponse(url: string): Promise<Response> {
  const attempt = async () => {
    const legacy = sessionHintPresent() ? null : getLegacyAccessToken();
    return fetch(url, {
      credentials: "include",
      cache: "no-store",
      headers: {
        ...(await getDeviceSignalHeaders()),
        ...(legacy ? { Authorization: `Bearer ${legacy}` } : {}),
      },
    });
  };
  let res = await attempt();
  if (res.status === 401) {
    try {
      await refreshTokens();
      res = await attempt();
    } catch (err) {
      if (isSessionGone(err)) clearSession();
      throw err;
    }
  }
  return res;
}

/**
 * Authenticated file download (refresh-on-401 once, like authFetch):
 * fetch an attachment endpoint with the session cookie and hand back
 * the blob plus the server's Content-Disposition filename (null when
 * the server did not name the file). Used for manuscript export and
 * the official contract document.
 */
export async function authFetchBlob(
  path: string,
): Promise<{ blob: Blob; filename: string | null }> {
  const res = await fetchSessionResponse(`${API_URL}${path}`);
  if (!res.ok) {
    const data: unknown = await res.json().catch(() => ({}));
    throw new ApiError(res.status, (data ?? {}) as Record<string, unknown>);
  }
  const disposition = res.headers.get("Content-Disposition") ?? "";
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition);
  const filename = match ? decodeURIComponent(match[1]) : null;
  return { blob: await res.blob(), filename };
}

/** Authenticated export download (refresh-on-401 once, like authFetch). */
export async function downloadNovelExport(
  slug: string,
  format: NovelExportFormat = "txt",
): Promise<{ blob: Blob; filename: string }> {
  if (format !== "txt" && format !== "md") {
    throw new ApiError(400, {
      error: "invalid_format",
      message: "Format ekspor belum didukung. Gunakan txt atau md.",
    });
  }
  const { blob, filename } = await authFetchBlob(
    `/api/v1/author/novels/${encodeURIComponent(slug)}/export?format=${encodeURIComponent(format)}`,
  );
  return { blob, filename: filename ?? `${slug}.${format}` };
}

/** Own-data export (Pengaturan → Unduh data saya): one JSON file
 *  with profile, library, lists, progress, likes, comments, coin
 *  ledger, and own-novel metadata. Secrets never leave the server. */
export async function downloadMyDataExport(): Promise<{
  blob: Blob;
  filename: string;
}> {
  const { blob, filename } = await authFetchBlob("/api/v1/me/export");
  return { blob, filename: filename ?? "novelovia-data.json" };
}

// --- Find & replace across a novel -------------------------------------------

export interface FindReplaceChapterResult {
  chapterId: string;
  number: number | null;
  title: string;
  /** Matches found (dry run) / replacements made (applied). */
  matches: number;
}

export interface FindReplaceResult {
  dryRun: boolean;
  totalMatches: number;
  chapters: FindReplaceChapterResult[];
  /** Matches in the currently-open chapter (when supplied). */
  currentMatches: number;
  /** Open chapter body after replacement; adopt it in the editor. */
  currentBodyReplaced: string | null;
  /** True when the open chapter has no server row yet (new draft). */
  currentIsNew: boolean;
}

/**
 * dryRun=true previews match counts without changing any chapter.
 * Pass `current` (the open chapter's latest, possibly unsaved text)
 * so the sweep includes that page instead of the stale DB row.
 */
export async function findReplaceInNovel(
  slug: string,
  input: {
    find: string;
    replace: string;
    dryRun: boolean;
    current?: { number: number; title?: string; body: string };
  },
): Promise<FindReplaceResult> {
  const data = await authFetch<{
    dry_run?: boolean;
    total_matches?: number;
    total_replacements?: number;
    total_occurrences?: number;
    total?: number;
    chapters?: {
      chapter_id?: string;
      id?: string;
      number?: number | null;
      title?: string | null;
      matches?: number;
      count?: number;
      match_count?: number;
      occurrences?: number;
      replacements?: number;
      replaced?: number;
    }[];
    current_matches?: number;
    current_body_replaced?: string;
    current_is_new?: boolean;
  }>(`/api/v1/author/novels/${encodeURIComponent(slug)}/find-replace`, {
    method: "POST",
    body: JSON.stringify({
      find: input.find,
      replace: input.replace,
      dry_run: input.dryRun,
      ...(input.current
        ? {
            current_chapter_number: input.current.number,
            current_title: input.current.title ?? "",
            current_body: input.current.body,
          }
        : {}),
    }),
  });
  const chapters = (data.chapters ?? []).map((c) => ({
    chapterId: c.chapter_id ?? c.id ?? "",
    number: c.number ?? null,
    title: c.title ?? "",
    matches: c.matches ?? c.count ?? c.match_count ?? c.occurrences ?? c.replacements ?? c.replaced ?? 0,
  }));
  return {
    dryRun: data.dry_run ?? input.dryRun,
    totalMatches:
      data.total_matches ??
      data.total_replacements ??
      data.total_occurrences ??
      data.total ??
      chapters.reduce((sum, c) => sum + c.matches, 0),
    chapters,
    currentMatches: data.current_matches ?? 0,
    currentBodyReplaced: data.current_body_replaced ?? null,
    currentIsNew: Boolean(data.current_is_new),
  };
}

// --- Chapter reorder + bulk actions -------------------------------------------

/** Persist a new chapter order; `ids` is the full ordered id list. */
export async function reorderChapters(
  slug: string,
  ids: string[],
): Promise<{ ids: string[] }> {
  const data = await authFetch<{ ids?: string[]; chapters?: { id: string }[] }>(
    `/api/v1/author/novels/${encodeURIComponent(slug)}/chapters/reorder`,
    { method: "POST", body: JSON.stringify({ ids }) },
  );
  return { ids: data.ids ?? data.chapters?.map((c) => c.id) ?? ids };
}

/** Backend accepts exactly publish | draft | schedule. */
export type ChapterBulkAction = "publish" | "draft" | "schedule";

/** Apply one action to many chapters; scheduledAt only for "schedule". */
export async function bulkChapterAction(
  slug: string,
  input: { ids: string[]; action: ChapterBulkAction; scheduledAt?: string | null },
): Promise<{ updated: number; ids: string[] }> {
  const data = await authFetch<{ updated?: number; count?: number; ids?: string[] }>(
    `/api/v1/author/novels/${encodeURIComponent(slug)}/chapters/bulk`,
    {
      method: "POST",
      body: JSON.stringify({
        ids: input.ids,
        action: input.action,
        ...(input.scheduledAt !== undefined
          ? { scheduled_at: input.scheduledAt }
          : {}),
      }),
    },
  );
  return {
    updated: data.updated ?? data.count ?? input.ids.length,
    ids: data.ids ?? input.ids,
  };
}

// --- Writing stats --------------------------------------------------------------

export interface AuthorStats {
  totalNovels: number;
  totalChapters: number;
  publishedChapters: number;
  draftChapters: number;
  totalWords: number;
  wordsToday: number;
  dailyTarget: number;
  currentStreak: number;
  longestStreak: number;
  totalReads: number;
  earningsCoins: number;
  /** Per-day words for streak/chart helpers (lib/studioStats). */
  daily: { date: string; words: number }[];
}

export async function fetchAuthorStats(): Promise<AuthorStats> {
  const data = await authFetch<{
    stats?: Record<string, unknown>;
    [key: string]: unknown;
  }>("/api/v1/author/stats");
  const s = (data.stats ?? data) as Record<string, unknown>;
  const num = (...keys: string[]): number => {
    for (const key of keys) {
      if (typeof s[key] === "number") return s[key] as number;
    }
    return 0;
  };
  const rawDaily = (s.daily ?? s.daily_words ?? s.days ?? []) as {
    date?: string;
    day?: string;
    words?: number;
    word_count?: number;
  }[];
  return {
    totalNovels: num("total_novels", "novels"),
    totalChapters: num("total_chapters", "chapters"),
    publishedChapters: num("published_chapters"),
    draftChapters: num("draft_chapters"),
    totalWords: num("total_words", "words"),
    wordsToday: num("words_today", "today_words"),
    dailyTarget: num("daily_target", "daily_word_target", "target_words"),
    currentStreak: num("current_streak", "streak_days", "streak"),
    longestStreak: num("longest_streak"),
    totalReads: num("total_reads", "reads"),
    earningsCoins: num("earnings_coins", "earnings"),
    daily: (Array.isArray(rawDaily) ? rawDaily : [])
      .map((d) => ({
        date: d.date ?? d.day ?? "",
        words: d.words ?? d.word_count ?? 0,
      }))
      .filter((d) => d.date),
  };
}

// --- Studio analytics -----------------------------------------------------------

export interface AuthorAnalyticsDay {
  date: string;
  newReaders: number;
  unlocks: number;
  earningsCoins: number;
  comments: number;
  likes: number;
  saves: number;
  /** Daily chapter views; 0 until the backend sends daily views. */
  views: number;
  /** Daily paywall hits; 0 until the backend sends them daily. */
  paywallHits: number;
}

export interface AuthorAnalyticsNovel {
  slug: string;
  title: string;
  readers: number;
  unlocks: number;
  earningsCoins: number;
  comments: number;
  likes: number;
  saves: number;
  publishedChapters: number;
  lastChapterNumber: number;
}

export interface AuthorAnalyticsChapter {
  number: number;
  title: string;
  isLocked: boolean;
  unlockCostCoins: number;
  readersReached: number;
  readersFinished: number;
  unlocks: number;
  earningsCoins: number;
  comments: number;
}

export interface AuthorAnalytics {
  days: number;
  window: {
    newReaders: number;
    unlocks: number;
    earningsCoins: number;
    comments: number;
    likes: number;
    saves: number;
    views: number;
    paywallHits: number;
  };
  allTime: {
    readers: number;
    unlocks: number;
    earningsCoins: number;
    heldCoins: number;
  };
  daily: AuthorAnalyticsDay[];
  novels: AuthorAnalyticsNovel[];
  chapters: AuthorAnalyticsChapter[];
}

export async function fetchAuthorAnalytics(
  days: 7 | 30 | 90,
  slug?: string,
): Promise<AuthorAnalytics> {
  const params = new URLSearchParams({ days: String(days) });
  if (slug) params.set("slug", slug);
  const data = await authFetch<{
    days: number;
    window: {
      new_readers: number;
      unlocks: number;
      earnings_coins: number;
      comments: number;
      likes: number;
      saves: number;
      views?: number;
      paywall_hits?: number;
    };
    all_time: {
      readers: number;
      unlocks: number;
      earnings_coins: number;
      held_coins: number;
    };
    daily: {
      date: string;
      new_readers: number;
      unlocks: number;
      earnings_coins: number;
      comments: number;
      likes: number;
      saves: number;
      views?: number;
      paywall_hits?: number;
    }[];
    novels: {
      slug: string;
      title: string;
      readers: number;
      unlocks: number;
      earnings_coins: number;
      comments: number;
      likes: number;
      saves: number;
      published_chapters: number;
      last_chapter_number: number;
    }[];
    chapters: {
      number: number;
      title: string;
      is_locked: boolean;
      unlock_cost_coins: number;
      readers_reached: number;
      readers_finished: number;
      unlocks: number;
      earnings_coins: number;
      comments: number;
    }[];
  }>(`/api/v1/author/analytics?${params.toString()}`);
  return {
    days: data.days,
    window: {
      newReaders: data.window.new_readers,
      unlocks: data.window.unlocks,
      earningsCoins: data.window.earnings_coins,
      comments: data.window.comments,
      likes: data.window.likes,
      saves: data.window.saves,
      views: data.window.views ?? 0,
      paywallHits: data.window.paywall_hits ?? 0,
    },
    allTime: {
      readers: data.all_time.readers,
      unlocks: data.all_time.unlocks,
      earningsCoins: data.all_time.earnings_coins,
      heldCoins: data.all_time.held_coins,
    },
    daily: (data.daily ?? []).map((d) => ({
      date: d.date,
      newReaders: d.new_readers,
      unlocks: d.unlocks,
      earningsCoins: d.earnings_coins,
      comments: d.comments,
      likes: d.likes,
      saves: d.saves,
      views: d.views ?? 0,
      paywallHits: d.paywall_hits ?? 0,
    })),
    novels: (data.novels ?? []).map((n) => ({
      slug: n.slug,
      title: n.title,
      readers: n.readers,
      unlocks: n.unlocks,
      earningsCoins: n.earnings_coins,
      comments: n.comments,
      likes: n.likes,
      saves: n.saves,
      publishedChapters: n.published_chapters,
      lastChapterNumber: n.last_chapter_number,
    })),
    chapters: (data.chapters ?? []).map((c) => ({
      number: c.number,
      title: c.title,
      isLocked: c.is_locked,
      unlockCostCoins: c.unlock_cost_coins,
      readersReached: c.readers_reached,
      readersFinished: c.readers_finished,
      unlocks: c.unlocks,
      earningsCoins: c.earnings_coins,
      comments: c.comments,
    })),
  };
}

// --- Release calendar -----------------------------------------------------------

export interface ReleaseCalendarEntry {
  novelSlug: string;
  novelTitle: string;
  chapterNumber: number;
  chapterTitle: string;
  status: "scheduled" | "published";
  releaseAt: string;
  isLocked: boolean;
  unlockCostCoins: number;
  wordCount: number;
}

export interface ReleaseStockpile {
  novelSlug: string;
  novelTitle: string;
  scheduledCount: number;
  lastScheduledAt: string | null;
  draftCount: number;
}

export async function fetchReleaseCalendar(): Promise<{
  entries: ReleaseCalendarEntry[];
  stockpile: ReleaseStockpile[];
}> {
  const data = await authFetch<{
    entries: {
      novel_slug: string;
      novel_title: string;
      chapter_number: number;
      chapter_title: string;
      status: "scheduled" | "published";
      release_at: string;
      is_locked: boolean;
      unlock_cost_coins: number;
      word_count: number;
    }[];
    stockpile: {
      novel_slug: string;
      novel_title: string;
      scheduled_count: number;
      last_scheduled_at: string | null;
      draft_count: number;
    }[];
  }>("/api/v1/author/release-calendar?past=14&future=60");
  return {
    entries: (data.entries ?? []).map((e) => ({
      novelSlug: e.novel_slug,
      novelTitle: e.novel_title,
      chapterNumber: e.chapter_number,
      chapterTitle: e.chapter_title,
      status: e.status,
      releaseAt: e.release_at,
      isLocked: e.is_locked,
      unlockCostCoins: e.unlock_cost_coins,
      wordCount: e.word_count,
    })),
    stockpile: (data.stockpile ?? []).map((row) => ({
      novelSlug: row.novel_slug,
      novelTitle: row.novel_title,
      scheduledCount: row.scheduled_count,
      lastScheduledAt: row.last_scheduled_at,
      draftCount: row.draft_count,
    })),
  };
}

// --- Notifications --------------------------------------------------------------

export type NotificationCategory =
  | "comments"
  | "contracts"
  | "marketplace"
  | "fanfic"
  | "suggestions"
  | "cover"
  | "audiobook"
  | "chapters"
  | "community"
  | "system";

export interface AppNotification {
  id: string;
  kind: string;
  category: NotificationCategory;
  href: string;
  payload: {
    actor_name?: string;
    novel_title?: string;
    novel_slug?: string;
    chapter_number?: number;
    // Staff-action notifications (abuse/plagiarism decisions).
    message?: string;
    reason?: string;
    amount?: number;
    balance_after?: number;
    suspended_until?: string;
    target_type?: string;
    target_id?: string;
    flag_reason?: string;
    redirected_coins?: number;
    redirect_debt_coins?: number;
    takedown?: boolean;
  };
  read: boolean;
  createdAt: string;
}

export async function fetchNotifications(): Promise<{
  notifications: AppNotification[];
  unreadCount: number;
}> {
  const data = await authFetch<{
    notifications: {
      id: string;
      kind: string;
      category: NotificationCategory;
      href: string;
      payload: AppNotification["payload"];
      read: boolean;
      created_at: string;
    }[];
    unread_count: number;
  }>("/api/v1/me/notifications?limit=30");
  return {
    notifications: (data.notifications ?? []).map((n) => ({
      id: n.id,
      kind: n.kind,
      category: n.category,
      href: n.href,
      payload: n.payload ?? {},
      read: n.read,
      createdAt: n.created_at,
    })),
    unreadCount: data.unread_count ?? 0,
  };
}

export async function markNotificationsRead(
  target: "all" | string[],
): Promise<number> {
  // The backend rejects an invalid/empty body (400), so the body is
  // always explicit: {all:true} or {ids:[...]}.
  const data = await authFetch<{ unread_count: number }>(
    "/api/v1/me/notifications/read",
    {
      method: "POST",
      body: JSON.stringify(target === "all" ? { all: true } : { ids: target }),
    },
  );
  return data.unread_count ?? 0;
}

export async function fetchNotificationPreferences(): Promise<
  Record<NotificationCategory, boolean>
> {
  const data = await authFetch<{
    preferences: Record<NotificationCategory, boolean>;
  }>("/api/v1/me/notification-preferences");
  return data.preferences;
}

export async function updateNotificationPreference(
  category: NotificationCategory,
  enabled: boolean,
): Promise<void> {
  await authFetch(`/api/v1/me/notification-preferences/${category}`, {
    method: "PUT",
    body: JSON.stringify({ enabled }),
  });
}

// --- Comments inbox -------------------------------------------------------------

export interface AuthorInboxComment extends ChapterComment {
  replies: ChapterComment[];
  novelId: string;
  novelSlug: string;
  novelTitle: string;
  chapterNumber: number | null;
  chapterTitle: string;
  chapterLabel: string;
  isRead: boolean;
  replyCount: number;
}

interface ApiInboxComment extends ApiComment {
  novel_id?: string | null;
  novel_slug?: string | null;
  novel_title?: string | null;
  novel?: { id?: string; slug?: string; title?: string } | null;
  chapter?: {
    id?: string;
    number?: number | null;
    title?: string | null;
    chapter_label?: string | null;
  } | null;
  chapter_number?: number | null;
  chapter_title?: string | null;
  chapter_label?: string | null;
  unread?: boolean | null;
  is_read?: boolean | null;
  read_at?: string | null;
  reply_count?: number | null;
  replies?: ApiComment[];
}

function toInboxComment(c: ApiInboxComment): AuthorInboxComment {
  return {
    ...toComment(c),
    novelId: c.novel_id ?? c.novel?.id ?? "",
    novelSlug: c.novel_slug ?? c.novel?.slug ?? "",
    novelTitle: c.novel_title ?? c.novel?.title ?? "",
    chapterNumber: c.chapter_number ?? c.chapter?.number ?? null,
    chapterTitle: c.chapter_title ?? c.chapter?.title ?? "",
    chapterLabel: c.chapter_label ?? c.chapter?.chapter_label ?? "Bab",
    isRead:
      c.unread !== null && c.unread !== undefined
        ? !c.unread
        : Boolean(c.is_read ?? c.read_at),
    replies: (c.replies ?? []).map(toComment),
    replyCount: c.reply_count ?? (c.replies ?? []).length,
  };
}

/** Comments on the author's chapters, newest first as returned. */
export async function fetchAuthorComments(
  options: { unreadOnly?: boolean; limit?: number } = {},
): Promise<{ comments: AuthorInboxComment[]; unreadCount: number }> {
  const params = new URLSearchParams();
  if (options.unreadOnly) params.set("unread", "1");
  if (options.limit) params.set("limit", String(options.limit));
  const qs = params.toString();
  const data = await authFetch<{
    comments?: ApiInboxComment[];
    unread_count?: number;
  }>(`/api/v1/author/comments${qs ? `?${qs}` : ""}`);
  const comments = (data.comments ?? []).map(toInboxComment);
  return {
    comments,
    unreadCount: data.unread_count ?? comments.filter((c) => !c.isRead).length,
  };
}

/** Reader -> author coin gift (server ledger). */
export async function sendGift(input: {
  novelSlug?: string;
  authorId?: string;
  amount: number;
  message?: string;
  idempotencyKey: string;
}): Promise<{ balance: number; granted: boolean; authorName: string }> {
  const data = await authFetch<{ balance: number; granted: boolean; author_name: string }>(
    "/api/v1/coins/gift",
    {
      method: "POST",
      body: JSON.stringify({
        ...(input.novelSlug ? { novel_slug: input.novelSlug } : { author_id: input.authorId }),
        amount: input.amount,
        message: input.message ?? "",
        idempotency_key: input.idempotencyKey,
      }),
    },
  );
  return { balance: data.balance, granted: data.granted, authorName: data.author_name };
}

/** Reply as the author; returns the created reply comment. */
export async function replyToAuthorComment(
  commentId: string,
  body: string,
): Promise<ChapterComment> {
  const data = await authFetch<{ comment?: ApiComment; reply?: ApiComment }>(
    `/api/v1/author/comments/${encodeURIComponent(commentId)}/reply`,
    { method: "POST", body: JSON.stringify({ body }) },
  );
  const row = data.comment ?? data.reply;
  if (!row) throw new ApiError(502, { error: "empty_reply_response" });
  return toComment(row);
}

export async function markAuthorCommentRead(commentId: string): Promise<void> {
  await authFetch(
    `/api/v1/author/comments/${encodeURIComponent(commentId)}/read`,
    { method: "POST", body: JSON.stringify({}) },
  );
}

// ---------------------------------------------------------------------------
// Editor suggestions + editor dashboard (2026-12-13, migration 000018).
// Contract (all under /api/v1, JWT via authFetch):
//   POST /author/novels/{slug}/chapters/{chapterId}/suggestions
//   GET  /author/novels/{slug}/chapters/{chapterId}/suggestions?status=&kind=
//   POST /author/suggestions/{id}/decide        {action: accept|reject}
//   POST /author/suggestions/{id}/reply         {body}
//   DELETE /author/suggestions/{id}             (proposer, pending only)
//   POST /author/novels/{slug}/suggestions/accept-all
//   GET  /author/editor-dashboard
// The {chapterId} segment carries the chapter UUID (not its number).
// Anchor contract: paragraphIndex counts the body's non-empty lines
// (0-based, blank lines skipped); start/endOffset are RUNE offsets
// [start, end) inside that paragraph's trimmed text. Create/decide are
// validated server-side against the live body; a vanished span on
// accept returns 409 {error:"suggestion_orphaned", suggestion}.
// Authz: create/list = novel author or active contracted editor (on
// the novel) / translator (on the translated novel); decide/accept-all
// = novel author only; reply = novel author or proposer; cancel =
// proposer only while pending (the author cannot delete an editor's
// comment/suggestion).
// ---------------------------------------------------------------------------

export type SuggestionKind = "suggestion" | "comment";
/** Editor error type (2026-12-21): typo yellow, inaccurate blue, delete red. */
export type SuggestionErrorType = "typo" | "inaccurate" | "delete";
export type SuggestionStatus = "pending" | "accepted" | "rejected" | "orphaned";

export interface SuggestionReply {
  id: string;
  suggestionId: string;
  userId: string;
  authorName: string;
  body: string;
  createdAt: string;
}

export interface ChapterSuggestion {
  id: string;
  chapterId: string;
  novelId: string;
  /** The proposer (editor/translator/author). */
  authorId: string;
  authorName: string;
  kind: SuggestionKind;
  /** Null on legacy rows created before error types existed. */
  errorType: SuggestionErrorType | null;
  paragraphIndex: number;
  /** Rune offsets [start, end) inside the trimmed paragraph. */
  startOffset: number;
  endOffset: number;
  quotedText: string;
  originalText: string;
  replacementText: string;
  comment: string;
  status: SuggestionStatus;
  decidedBy: string | null;
  decidedAt: string | null;
  createdAt: string;
  replies: SuggestionReply[];
}

export interface SuggestionCounts {
  pending: number;
  accepted: number;
  rejected: number;
  orphaned: number;
}

interface ApiSuggestionReply {
  id: string;
  suggestion_id: string;
  user_id: string;
  author?: { id?: string; display_name?: string } | null;
  body: string;
  created_at?: string | null;
}

interface ApiChapterSuggestion {
  id: string;
  chapter_id: string;
  novel_id: string;
  author_id: string;
  author?: { id?: string; display_name?: string } | null;
  kind: string;
  error_type?: string | null;
  paragraph_index: number;
  start_offset: number;
  end_offset: number;
  quoted_text: string;
  original_text: string;
  replacement_text: string;
  comment: string;
  status: string;
  decided_by?: string | null;
  decided_at?: string | null;
  created_at?: string | null;
  replies?: ApiSuggestionReply[] | null;
}

function toSuggestionReply(api: ApiSuggestionReply): SuggestionReply {
  return {
    id: api.id,
    suggestionId: api.suggestion_id,
    userId: api.user_id,
    authorName: api.author?.display_name ?? "",
    body: api.body ?? "",
    createdAt: api.created_at ?? "",
  };
}

function toChapterSuggestion(api: ApiChapterSuggestion): ChapterSuggestion {
  const status: SuggestionStatus =
    api.status === "accepted" ||
    api.status === "rejected" ||
    api.status === "orphaned"
      ? api.status
      : "pending";
  return {
    id: api.id,
    chapterId: api.chapter_id,
    novelId: api.novel_id,
    authorId: api.author_id,
    authorName: api.author?.display_name ?? "",
    kind: api.kind === "comment" ? "comment" : "suggestion",
    errorType:
      api.error_type === "typo" ||
      api.error_type === "inaccurate" ||
      api.error_type === "delete"
        ? api.error_type
        : null,
    paragraphIndex: api.paragraph_index ?? 0,
    startOffset: api.start_offset ?? 0,
    endOffset: api.end_offset ?? 0,
    quotedText: api.quoted_text ?? "",
    originalText: api.original_text ?? "",
    replacementText: api.replacement_text ?? "",
    comment: api.comment ?? "",
    status,
    decidedBy: api.decided_by ?? null,
    decidedAt: api.decided_at ?? null,
    createdAt: api.created_at ?? "",
    replies: (api.replies ?? []).map(toSuggestionReply),
  };
}

function suggestionsPath(slug: string, chapterId: string): string {
  return `/api/v1/author/novels/${encodeURIComponent(slug)}/chapters/${encodeURIComponent(chapterId)}/suggestions`;
}

export interface CreateSuggestionInput {
  kind: SuggestionKind;
  errorType?: SuggestionErrorType;
  paragraphIndex: number;
  startOffset: number;
  endOffset: number;
  quotedText: string;
  /** Exact span an accept replaces; defaults server-side to quotedText. */
  originalText?: string;
  /** Replacement for originalText ("" deletes the span). Suggestion kind only. */
  replacementText?: string;
  comment?: string;
}

/** Propose a replacement or anchored comment on one chapter span. */
export async function createSuggestion(
  slug: string,
  chapterId: string,
  input: CreateSuggestionInput,
): Promise<ChapterSuggestion> {
  const data = await authFetch<{ suggestion: ApiChapterSuggestion }>(
    suggestionsPath(slug, chapterId),
    {
      method: "POST",
      body: JSON.stringify({
        kind: input.kind,
        ...(input.errorType ? { error_type: input.errorType } : {}),
        paragraph_index: input.paragraphIndex,
        start_offset: input.startOffset,
        end_offset: input.endOffset,
        quoted_text: input.quotedText,
        ...(input.originalText !== undefined
          ? { original_text: input.originalText }
          : {}),
        ...(input.kind === "suggestion"
          ? { replacement_text: input.replacementText ?? "" }
          : {}),
        ...(input.comment ? { comment: input.comment } : {}),
      }),
    },
  );
  return toChapterSuggestion(data.suggestion);
}

/** Suggestions on one chapter (replies embedded) + per-status counts. */
export async function fetchSuggestions(
  slug: string,
  chapterId: string,
  filter: { status?: SuggestionStatus; kind?: SuggestionKind } = {},
): Promise<{ suggestions: ChapterSuggestion[]; counts: SuggestionCounts }> {
  const params = new URLSearchParams();
  if (filter.status) params.set("status", filter.status);
  if (filter.kind) params.set("kind", filter.kind);
  const qs = params.toString();
  const data = await authFetch<{
    suggestions?: ApiChapterSuggestion[];
    counts?: Partial<Record<SuggestionStatus, number>>;
  }>(`${suggestionsPath(slug, chapterId)}${qs ? `?${qs}` : ""}`);
  return {
    suggestions: (data.suggestions ?? []).map(toChapterSuggestion),
    counts: {
      pending: data.counts?.pending ?? 0,
      accepted: data.counts?.accepted ?? 0,
      rejected: data.counts?.rejected ?? 0,
      orphaned: data.counts?.orphaned ?? 0,
    },
  };
}

export interface DecideSuggestionResult {
  suggestion: ChapterSuggestion;
  /** New chapter body when a text suggestion was accepted, else null. */
  chapterBody: string | null;
  /** Live chapter: accepted into the pending-edit draft. */
  hasPendingEdit: boolean;
}

/**
 * Novel author only. Accepting a comment resolves/acknowledges it (no
 * body change); accepting a suggestion on a live chapter lands in
 * the pending-edit draft (readers keep the live version). Throws
 * ApiError 409 suggestion_orphaned (data.suggestion carries the row)
 * when the anchored span no longer exists.
 */
export async function decideSuggestion(
  suggestionId: string,
  action: "accept" | "reject",
): Promise<DecideSuggestionResult> {
  const data = await authFetch<{
    suggestion: ApiChapterSuggestion;
    chapter?: { body?: string | null; has_pending_edit?: boolean | null } | null;
  }>(`/api/v1/author/suggestions/${encodeURIComponent(suggestionId)}/decide`, {
    method: "POST",
    body: JSON.stringify({ action }),
  });
  return {
    suggestion: toChapterSuggestion(data.suggestion),
    chapterBody: data.chapter?.body ?? null,
    hasPendingEdit: Boolean(data.chapter?.has_pending_edit),
  };
}

/**
 * Withdraw your own pending comment/suggestion (proposer only,
 * server-enforced; decided rows return 409 suggestion_not_pending).
 */
export async function cancelSuggestion(suggestionId: string): Promise<void> {
  await authFetch<void>(
    `/api/v1/author/suggestions/${encodeURIComponent(suggestionId)}`,
    { method: "DELETE" },
  );
}

/** Reply in a suggestion thread (novel author or proposer). */
export async function replyToSuggestion(
  suggestionId: string,
  body: string,
): Promise<SuggestionReply> {
  const data = await authFetch<{ reply: ApiSuggestionReply }>(
    `/api/v1/author/suggestions/${encodeURIComponent(suggestionId)}/reply`,
    { method: "POST", body: JSON.stringify({ body }) },
  );
  return toSuggestionReply(data.reply);
}

/**
 * Editor comments per novel target (2026-12-21, migrations 000083 +
 * 000086): cover / synopsis / title / tag / structure / outline /
 * detail / notes / character. Clicking a target (or an outline/structure node) in the
 * guest room opens the comment modal; the clicked node/tag context
 * rides along server-side. Author or active editor contract only,
 * server-enforced; the editor can comment + reply but never edit
 * the target directly.
 */
export type NovelCommentTarget =
  | "cover"
  | "synopsis"
  | "title"
  | "tag"
  | "structure"
  | "outline"
  | "detail"
  | "notes"
  | "character";

export interface NovelTargetCommentReply {
  id: string;
  authorId: string;
  authorName: string;
  isNovelAuthor: boolean;
  body: string;
  createdAt: string;
}

export interface NovelTargetComment extends NovelTargetCommentReply {
  novelId: string;
  target: NovelCommentTarget;
  /** Clicked node/tag identity ("" = whole target). */
  contextKey: string;
  /** Human-readable clicked node/tag name for the author. */
  contextLabel: string;
  replies: NovelTargetCommentReply[];
}

interface ApiNovelTargetCommentReply {
  id: string;
  author_id: string;
  author?: { id?: string; display_name?: string } | null;
  is_novel_author?: boolean;
  body: string;
  created_at?: string | null;
}

interface ApiNovelTargetComment extends ApiNovelTargetCommentReply {
  novel_id: string;
  target: string;
  context_key?: string | null;
  context_label?: string | null;
  replies?: ApiNovelTargetCommentReply[] | null;
}

function toTargetCommentReply(
  api: ApiNovelTargetCommentReply,
): NovelTargetCommentReply {
  return {
    id: api.id,
    authorId: api.author_id,
    authorName: api.author?.display_name ?? "",
    isNovelAuthor: Boolean(api.is_novel_author),
    body: api.body ?? "",
    createdAt: api.created_at ?? "",
  };
}

function toTargetComment(api: ApiNovelTargetComment): NovelTargetComment {
  return {
    ...toTargetCommentReply(api),
    novelId: api.novel_id,
    target: api.target as NovelCommentTarget,
    contextKey: api.context_key ?? "",
    contextLabel: api.context_label ?? "",
    replies: (api.replies ?? []).map(toTargetCommentReply),
  };
}

export async function fetchTargetComments(
  slug: string,
  target?: NovelCommentTarget,
): Promise<NovelTargetComment[]> {
  const qs = target ? `?target=${encodeURIComponent(target)}` : "";
  const data = await authFetch<{ comments?: ApiNovelTargetComment[] }>(
    `/api/v1/author/novels/${encodeURIComponent(slug)}/target-comments${qs}`,
  );
  return (data.comments ?? []).map(toTargetComment);
}

export async function createTargetComment(
  slug: string,
  target: NovelCommentTarget,
  body: string,
  context?: { key: string; label: string },
): Promise<NovelTargetComment> {
  const data = await authFetch<{ comment: ApiNovelTargetComment }>(
    `/api/v1/author/novels/${encodeURIComponent(slug)}/target-comments`,
    {
      method: "POST",
      body: JSON.stringify({
        target,
        body,
        ...(context
          ? { context_key: context.key, context_label: context.label }
          : {}),
      }),
    },
  );
  return toTargetComment(data.comment);
}

export async function replyToTargetComment(
  commentId: string,
  body: string,
): Promise<NovelTargetCommentReply> {
  const data = await authFetch<{ reply: ApiNovelTargetCommentReply }>(
    `/api/v1/author/target-comments/${encodeURIComponent(commentId)}/reply`,
    { method: "POST", body: JSON.stringify({ body }) },
  );
  return toTargetCommentReply(data.reply);
}

export interface AcceptAllSuggestionsResult {
  applied: number;
  orphaned: number;
  /** Pending comments are left pending by accept-all. */
  skippedComments: number;
  /** Suggestions whose decide call failed (still pending). */
  failed: number;
  /** Suggestions skipped because accepting would drop a published
   * chapter under the 700-word floor (still pending). */
  tooShort: number;
  /** "(696/700, -4)" for the first too-short skip, when known. */
  tooShortDetail: string | null;
  /** True when an accepted suggestion landed in a live chapter's
   * pending-edit draft instead of the published body. */
  hasPendingEdit: boolean;
  results: { id: string; chapterId: string; status: SuggestionStatus }[];
}

/**
 * Novel author only. With `chapterId`, applies only that chapter's
 * pending text suggestions (the suggestion panel is per-chapter, so
 * its "Terima Semua" must never rewrite other chapters unseen) by
 * deciding them one by one; partial failures are counted in
 * `failed`, never reported as all-or-nothing. Without `chapterId`,
 * the novel-wide endpoint applies every pending suggestion.
 */
export async function acceptAllSuggestions(
  slug: string,
  chapterId?: string,
): Promise<AcceptAllSuggestionsResult> {
  if (chapterId) {
    const { suggestions } = await fetchSuggestions(slug, chapterId, {
      status: "pending",
    });
    const textRows = suggestions.filter((s) => s.kind === "suggestion");
    const skippedComments = suggestions.length - textRows.length;
    let applied = 0;
    let hasPendingEdit = false;
    let orphaned = 0;
    let failed = 0;
    let tooShort = 0;
    let tooShortDetail: string | null = null;
    const results: AcceptAllSuggestionsResult["results"] = [];
    for (const row of textRows) {
      try {
        const decided = await decideSuggestion(row.id, "accept");
        if (decided.hasPendingEdit) hasPendingEdit = true;
        applied += 1;
        results.push({ id: row.id, chapterId, status: decided.suggestion.status });
      } catch (err) {
        if (err instanceof ApiError && err.code === "suggestion_orphaned") {
          orphaned += 1;
          results.push({ id: row.id, chapterId, status: "orphaned" });
        } else if (err instanceof ApiError && err.code === "chapter_too_short") {
          // Accepting would shrink a published chapter under
          // 700 words: skipped, still pending, counts kept.
          tooShort += 1;
          tooShortDetail ??= chapterTooShortDetail(err);
          results.push({ id: row.id, chapterId, status: "pending" });
        } else {
          failed += 1;
          results.push({ id: row.id, chapterId, status: "pending" });
          // Auth/permission failure will hit every remaining row too.
          if (err instanceof ApiError && (err.status === 401 || err.status === 403)) break;
        }
      }
    }
    return {
      applied, orphaned, skippedComments, failed,
      tooShort, tooShortDetail, hasPendingEdit, results,
    };
  }
  const data = await authFetch<{
    applied?: number;
    orphaned?: number;
    skipped_comments?: number;
    has_pending_edit?: boolean;
    results?: {
      id: string;
      chapter_id: string;
      status: string;
      reason?: string;
      word_count?: number;
      min_words?: number;
      missing_words?: number;
    }[];
  }>(
    `/api/v1/author/novels/${encodeURIComponent(slug)}/suggestions/accept-all`,
    { method: "POST", body: JSON.stringify({}) },
  );
  const tooShortRows = (data.results ?? []).filter(
    (r) => r.status === "skipped" && r.reason === "chapter_too_short",
  );
  return {
    applied: data.applied ?? 0,
    orphaned: data.orphaned ?? 0,
    skippedComments: data.skipped_comments ?? 0,
    failed: 0,
    tooShort: tooShortRows.length,
    tooShortDetail:
      tooShortRows.length > 0
        ? chapterTooShortDetail(tooShortRows[0])
        : null,
    hasPendingEdit: Boolean(data.has_pending_edit),
    results: (data.results ?? []).map((r) => ({
      id: r.id,
      chapterId: r.chapter_id,
      status:
        r.status === "accepted" || r.status === "orphaned"
          ? r.status
          : "pending",
    })),
  };
}

// --- Editor dashboard ---------------------------------------------------------

export interface EditorDashboardStats {
  proposed: number;
  accepted: number;
  rejected: number;
  pending: number;
  orphaned: number;
}

export interface EditorDashboardChapter {
  id: string;
  number: number;
  title: string;
  isPublished: boolean;
  isLocked: boolean;
  wordCount: number;
  pendingSuggestions: number;
  myPendingSuggestions: number;
  updatedAt: string;
}

export interface EditorDashboardTerms {
  scheme: string;
  pricePer1000Words: number | null;
  revenueSharePercent: number | null;
  retainerCoinsPerMonth: number;
  chaptersCount: number;
  sourceLanguage: string;
  targetLanguage: string | null;
  platformFeePercent: number;
  escrow: { total: number; released: number; refunded: number; held: number };
  startedAt: string;
  endedAt: string | null;
}

export interface EditorDashboardBook {
  contractId: string;
  role: "editor" | "translator";
  contractType: string;
  status: string;
  novel: { id: string; slug: string; title: string; language: string };
  /** For translator books: the source novel (novel = translated novel). */
  sourceNovel: { id: string; slug: string; title: string; language: string } | null;
  writer: { id: string; displayName: string };
  terms: EditorDashboardTerms;
  chapters: EditorDashboardChapter[];
  pendingSuggestions: number;
  stats: EditorDashboardStats;
  earningsCoins: number;
}

export interface EditorDashboard {
  books: EditorDashboardBook[];
  stats: EditorDashboardStats;
  earnings: {
    totalEarned: number;
    byKind: { escrowRelease: number; revenueShare: number; retainer: number };
  };
}

interface ApiDashboardStats {
  proposed?: number;
  accepted?: number;
  rejected?: number;
  pending?: number;
  orphaned?: number;
}

function toDashboardStats(api: ApiDashboardStats | undefined): EditorDashboardStats {
  return {
    proposed: api?.proposed ?? 0,
    accepted: api?.accepted ?? 0,
    rejected: api?.rejected ?? 0,
    pending: api?.pending ?? 0,
    orphaned: api?.orphaned ?? 0,
  };
}

const EMPTY_EDITOR_DASHBOARD: EditorDashboard = {
  books: [],
  stats: { proposed: 0, accepted: 0, rejected: 0, pending: 0, orphaned: 0 },
  earnings: {
    totalEarned: 0,
    byKind: { escrowRelease: 0, revenueShare: 0, retainer: 0 },
  },
};

/**
 * Contracted books (editor + translator) with pending counts/terms/
 * earnings. No contracts is a normal empty dashboard (200 []), and
 * even a 404 from an older backend degrades to the empty state
 * instead of "Data tidak ditemukan" (P0-6).
 */
export async function fetchEditorDashboard(): Promise<EditorDashboard> {
  let data: {
    dashboard: {
      books?: {
        contract_id: string;
        role: string;
        contract_type: string;
        status: string;
        novel: { id: string; slug: string; title: string; language: string };
        source_novel?: {
          id: string;
          slug: string;
          title: string;
          language: string;
        } | null;
        writer: { id: string; display_name: string };
        terms: {
          scheme: string;
          price_per_1000_words?: number | null;
          revenue_share_percent?: number | null;
          retainer_coins_per_month?: number;
          chapters_count?: number;
          source_language: string;
          target_language?: string | null;
          platform_fee_percent?: number;
          escrow?: {
            total?: number;
            released?: number;
            refunded?: number;
            held?: number;
          };
          started_at?: string | null;
          ended_at?: string | null;
        };
        chapters?: {
          id: string;
          number: number;
          title: string;
          is_published: boolean;
          is_locked: boolean;
          word_count: number;
          pending_suggestions: number;
          my_pending_suggestions: number;
          updated_at?: string | null;
        }[];
        pending_suggestions?: number;
        stats?: ApiDashboardStats;
        earnings_coins?: number;
      }[];
      stats?: ApiDashboardStats;
      earnings?: {
        total_earned?: number;
        by_kind?: Record<string, number>;
      };
    } | null;
  };
  try {
    data = await authFetch<typeof data>("/api/v1/author/editor-dashboard");
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      console.warn(
        "[novelovia] editor-dashboard 404 (backend lama/belum migrasi?) — tampilkan kosong",
      );
      return EMPTY_EDITOR_DASHBOARD;
    }
    throw err;
  }
  const dash = data?.dashboard ?? { books: [] };
  return {
    books: (dash.books ?? []).map((b) => ({
      contractId: b.contract_id,
      role: b.role === "translator" ? "translator" : "editor",
      contractType: b.contract_type,
      status: b.status,
      novel: b.novel ?? { id: "", slug: "", title: "", language: "id" },
      sourceNovel: b.source_novel ?? null,
      writer: {
        id: b.writer?.id ?? "",
        displayName: b.writer?.display_name ?? "",
      },
      terms: {
        scheme: b.terms?.scheme ?? "",
        pricePer1000Words: b.terms?.price_per_1000_words ?? null,
        revenueSharePercent: b.terms?.revenue_share_percent ?? null,
        retainerCoinsPerMonth: b.terms?.retainer_coins_per_month ?? 0,
        chaptersCount: b.terms?.chapters_count ?? 0,
        sourceLanguage: b.terms?.source_language ?? "id",
        targetLanguage: b.terms?.target_language ?? null,
        platformFeePercent: b.terms?.platform_fee_percent ?? 0,
        escrow: {
          total: b.terms?.escrow?.total ?? 0,
          released: b.terms?.escrow?.released ?? 0,
          refunded: b.terms?.escrow?.refunded ?? 0,
          held: b.terms?.escrow?.held ?? 0,
        },
        startedAt: b.terms?.started_at ?? "",
        endedAt: b.terms?.ended_at ?? null,
      },
      chapters: (b.chapters ?? []).map((c) => ({
        id: c.id,
        number: c.number,
        title: c.title,
        isPublished: Boolean(c.is_published),
        isLocked: Boolean(c.is_locked),
        wordCount: c.word_count ?? 0,
        pendingSuggestions: c.pending_suggestions ?? 0,
        myPendingSuggestions: c.my_pending_suggestions ?? 0,
        updatedAt: c.updated_at ?? "",
      })),
      pendingSuggestions: b.pending_suggestions ?? 0,
      stats: toDashboardStats(b.stats),
      earningsCoins: b.earnings_coins ?? 0,
    })),
    stats: toDashboardStats(dash.stats),
    earnings: {
      totalEarned: dash.earnings?.total_earned ?? 0,
      byKind: {
        escrowRelease: dash.earnings?.by_kind?.escrow_release ?? 0,
        revenueShare: dash.earnings?.by_kind?.revenue_share ?? 0,
        retainer: dash.earnings?.by_kind?.retainer ?? 0,
      },
    },
  };
}

// ---------------------------------------------------------------------------
// Chat: support (user<->admin), creator<->creator, reader<->creator
// ---------------------------------------------------------------------------

export interface ChatPeer {
  id: string;
  displayName: string;
  username: string | null;
  avatarUrl: string | null;
  classification: string;
}

export interface ChatConversation {
  id: string;
  kind: "support" | "direct";
  status: "open" | "closed";
  peer: ChatPeer | null;
  lastBody: string;
  lastMessageAt: string;
  lastFromMe: boolean;
  unreadCount: number;
  blockedByMe: boolean;
  blockedMe: boolean;
  /** When the peer last read this thread; null = never/unknown. */
  peerLastReadAt: string | null;
}

export interface ChatConversationPage {
  conversations: ChatConversation[];
  hasMore: boolean;
  total: number;
}

/** A person findable by username for starting a direct chat. */
export interface ChatPerson {
  id: string;
  displayName: string;
  username: string | null;
  avatarUrl: string | null;
  classification: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  senderIsStaff: boolean;
  body: string;
  createdAt: string;
}

interface ApiChatConversation {
  id: string;
  kind: string;
  status: string;
  peer?: {
    id: string;
    display_name: string;
    username?: string | null;
    avatar_url?: string | null;
    classification: string;
  } | null;
  last_body?: string;
  last_message_at: string;
  last_from_me?: boolean;
  unread_count?: number;
  blocked_by_me?: boolean;
  blocked_me?: boolean;
  peer_last_read_at?: string | null;
}

function toChatConversation(api: ApiChatConversation): ChatConversation {
  return {
    id: api.id,
    kind: api.kind === "support" ? "support" : "direct",
    status: api.status === "closed" ? "closed" : "open",
    peer: api.peer
      ? {
          id: api.peer.id,
          displayName: api.peer.display_name,
          username: api.peer.username ?? null,
          avatarUrl: resolveCoverUrl(api.peer.avatar_url ?? null),
          classification: api.peer.classification,
        }
      : null,
    lastBody: api.last_body ?? "",
    lastMessageAt: api.last_message_at,
    lastFromMe: Boolean(api.last_from_me),
    unreadCount: api.unread_count ?? 0,
    blockedByMe: Boolean(api.blocked_by_me),
    blockedMe: Boolean(api.blocked_me),
    peerLastReadAt: api.peer_last_read_at ?? null,
  };
}

interface ApiChatMessage {
  id: string;
  conversation_id: string;
  sender_id: string;
  sender_name: string;
  sender_is_staff: boolean;
  body: string;
  created_at: string;
}

function toChatMessage(api: ApiChatMessage): ChatMessage {
  return {
    id: api.id,
    conversationId: api.conversation_id,
    senderId: api.sender_id,
    senderName: api.sender_name,
    senderIsStaff: api.sender_is_staff,
    body: api.body,
    createdAt: api.created_at,
  };
}

export async function fetchChatConversations(
  admin = false,
  opts: { q?: string; limit?: number; offset?: number } = {},
): Promise<ChatConversationPage> {
  const params = new URLSearchParams();
  if (opts.q) params.set("q", opts.q);
  params.set("limit", String(opts.limit ?? 30));
  params.set("offset", String(opts.offset ?? 0));
  const base = admin
    ? "/api/v1/admin/chat/conversations"
    : "/api/v1/chat/conversations";
  const data = await authFetch<{
    conversations: ApiChatConversation[];
    has_more?: boolean;
    total?: number;
  }>(`${base}?${params.toString()}`);
  const conversations = (data.conversations ?? []).map(toChatConversation);
  return {
    conversations,
    hasMore: data.has_more === true,
    total: data.total ?? conversations.length,
  };
}

/** Username search for starting a direct chat (IG-style).
 * The server only returns people this user may actually chat
 * with (role rules / blocks already applied). */
export async function fetchChatPeople(q: string): Promise<ChatPerson[]> {
  const data = await authFetch<{
    people: {
      id: string;
      display_name: string;
      username?: string | null;
      avatar_url?: string | null;
      classification: string;
    }[];
  }>(`/api/v1/chat/people?q=${encodeURIComponent(q)}`);
  return (data.people ?? []).map((p) => ({
    id: p.id,
    displayName: p.display_name,
    username: p.username ?? null,
    avatarUrl: resolveCoverUrl(p.avatar_url ?? null),
    classification: p.classification,
  }));
}

export async function fetchChatUnreadCount(admin = false): Promise<number> {
  const data = await authFetch<{ unread_count: number }>(
    admin ? "/api/v1/admin/chat/unread-count" : "/api/v1/chat/unread-count",
  );
  return data.unread_count ?? 0;
}

export async function startSupportChat(
  body?: string,
): Promise<ChatConversation> {
  const data = await authFetch<{ conversation: ApiChatConversation }>(
    "/api/v1/chat/support",
    { method: "POST", body: JSON.stringify(body ? { body } : {}) },
  );
  return toChatConversation(data.conversation);
}

export async function startDirectChat(
  userId: string,
  body?: string,
): Promise<ChatConversation> {
  const data = await authFetch<{ conversation: ApiChatConversation }>(
    "/api/v1/chat/direct",
    {
      method: "POST",
      body: JSON.stringify({ user_id: userId, ...(body ? { body } : {}) }),
    },
  );
  return toChatConversation(data.conversation);
}

export async function fetchChatMessages(
  conversationId: string,
  admin = false,
  before?: string,
): Promise<{
  conversation: ChatConversation;
  messages: ChatMessage[];
  hasMore: boolean;
}> {
  const base = admin ? "/api/v1/admin/chat" : "/api/v1/chat";
  const data = await authFetch<{
    conversation: ApiChatConversation;
    messages: ApiChatMessage[];
    has_more?: boolean;
  }>(
    `${base}/conversations/${encodeURIComponent(conversationId)}/messages${
      before ? `?before=${encodeURIComponent(before)}` : ""
    }`,
  );
  return {
    conversation: toChatConversation(data.conversation),
    messages: (data.messages ?? []).map(toChatMessage),
    hasMore: data.has_more === true,
  };
}

export async function sendChatMessage(
  conversationId: string,
  body: string,
  admin = false,
): Promise<ChatMessage> {
  const base = admin ? "/api/v1/admin/chat" : "/api/v1/chat";
  const data = await authFetch<{ message: ApiChatMessage }>(
    `${base}/conversations/${encodeURIComponent(conversationId)}/messages`,
    { method: "POST", body: JSON.stringify({ body }) },
  );
  return toChatMessage(data.message);
}

export async function blockChatUser(userId: string): Promise<void> {
  await authFetch(`/api/v1/chat/users/${encodeURIComponent(userId)}/block`, {
    method: "POST",
  });
}

export async function unblockChatUser(userId: string): Promise<void> {
  await authFetch(`/api/v1/chat/users/${encodeURIComponent(userId)}/block`, {
    method: "DELETE",
  });
}

export async function reportChatConversation(
  conversationId: string,
  reason: string,
  admin = false,
): Promise<void> {
  // Staff are console-only: their report goes through the admin
  // alias, the ordinary route rejects staff.
  const base = admin ? "/api/v1/admin/chat" : "/api/v1/chat";
  await authFetch(
    `${base}/conversations/${encodeURIComponent(conversationId)}/report`,
    { method: "POST", body: JSON.stringify({ reason }) },
  );
}

export interface ChatReport {
  id: string;
  reporterName: string;
  reportedId: string;
  reportedName: string;
  conversationId: string | null;
  reason: string;
  status: string;
  createdAt: string;
}

export async function adminFetchChatReports(): Promise<ChatReport[]> {
  const data = await authFetch<{
    reports: {
      id: string;
      reporter_name: string;
      reported_id: string;
      reported_name: string;
      conversation_id: string | null;
      reason: string;
      status: string;
      created_at: string;
    }[];
  }>("/api/v1/admin/chat/reports");
  return (data.reports ?? []).map((r) => ({
    id: r.id,
    reporterName: r.reporter_name,
    reportedId: r.reported_id,
    reportedName: r.reported_name,
    conversationId: r.conversation_id,
    reason: r.reason,
    status: r.status,
    createdAt: r.created_at,
  }));
}

export async function adminResolveChatReport(
  id: string,
  status: "actioned" | "dismissed",
): Promise<void> {
  await authFetch(`/api/v1/admin/chat/reports/${encodeURIComponent(id)}/resolve`, {
    method: "POST",
    body: JSON.stringify({ status }),
  });
}

export async function adminSetChatStatus(
  conversationId: string,
  status: "open" | "closed",
): Promise<void> {
  await authFetch(
    `/api/v1/admin/chat/conversations/${encodeURIComponent(conversationId)}/status`,
    { method: "POST", body: JSON.stringify({ status }) },
  );
}

// ---------------------------------------------------------------------------
// Homepage sections (admin-customisable from the console)
// ---------------------------------------------------------------------------

export type HomeSectionKind = "ranking" | "grid" | "editor" | "genre" | "cta";
export type HomeSectionSource =
  | "popular" | "rating" | "updated" | "completed" | "editor"
  | "genre" | "tag" | "facet" | "status" | "manual" | "contest" | "none";
export type HomeSectionDisplayStyle = "auto" | "rows" | "podium" | "grid";
export type HomeSectionRankMetric = "readers" | "likes" | "rating";

export interface HomeSectionConfig {
  id: string;
  kind: HomeSectionKind;
  titleId: string;
  titleEn: string;
  sourceType: HomeSectionSource;
  sourceValue: string;
  novelSlugs: string[];
  itemLimit: number;
  sortOrder: number;
  isVisible: boolean;
  displayStyle: HomeSectionDisplayStyle;
  rankMetric: HomeSectionRankMetric;
  showRankBadge: boolean;
}

interface ApiHomeSection {
  id: string;
  kind: string;
  title_id?: string;
  title_en?: string;
  source_type: string;
  source_value?: string;
  novel_slugs?: string[];
  item_limit?: number;
  sort_order?: number;
  is_visible?: boolean;
  display_style?: string;
  rank_metric?: string;
  show_rank_badge?: boolean;
}

function toHomeSection(api: ApiHomeSection): HomeSectionConfig {
  return {
    id: api.id,
    kind: (["ranking", "grid", "editor", "genre", "cta"].includes(api.kind)
      ? api.kind
      : "grid") as HomeSectionKind,
    titleId: api.title_id ?? "",
    titleEn: api.title_en ?? "",
    sourceType: api.source_type as HomeSectionSource,
    sourceValue: api.source_value ?? "",
    novelSlugs: api.novel_slugs ?? [],
    itemLimit: api.item_limit ?? 10,
    sortOrder: api.sort_order ?? 0,
    isVisible: api.is_visible !== false,
    displayStyle: (["auto", "rows", "podium", "grid"].includes(
      api.display_style ?? "",
    )
      ? api.display_style
      : "auto") as HomeSectionDisplayStyle,
    rankMetric: (["readers", "likes", "rating"].includes(api.rank_metric ?? "")
      ? api.rank_metric
      : "readers") as HomeSectionRankMetric,
    showRankBadge: api.show_rank_badge !== false,
  };
}

/** Visible homepage sections in admin order; [] on failure (the
 * homepage then renders its built-in default layout). */
export async function fetchHomeSections(): Promise<HomeSectionConfig[]> {
  try {
    const data = await fetchJson<{ sections: ApiHomeSection[] }>(
      "/api/v1/home-sections",
      { cache: "no-store" },
    );
    return (data.sections ?? []).map(toHomeSection);
  } catch {
    return [];
  }
}

export async function adminListHomeSections(): Promise<HomeSectionConfig[]> {
  const data = await authFetch<{ sections: ApiHomeSection[] }>(
    "/api/v1/admin/home-sections",
  );
  return (data.sections ?? []).map(toHomeSection);
}

function serializeHomeSection(
  input: Partial<HomeSectionConfig>,
): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (input.kind !== undefined) body.kind = input.kind;
  if (input.titleId !== undefined) body.title_id = input.titleId;
  if (input.titleEn !== undefined) body.title_en = input.titleEn;
  if (input.sourceType !== undefined) body.source_type = input.sourceType;
  if (input.sourceValue !== undefined) body.source_value = input.sourceValue;
  if (input.novelSlugs !== undefined) body.novel_slugs = input.novelSlugs;
  if (input.itemLimit !== undefined) body.item_limit = input.itemLimit;
  if (input.sortOrder !== undefined) body.sort_order = input.sortOrder;
  if (input.isVisible !== undefined) body.is_visible = input.isVisible;
  if (input.displayStyle !== undefined) body.display_style = input.displayStyle;
  if (input.rankMetric !== undefined) body.rank_metric = input.rankMetric;
  if (input.showRankBadge !== undefined)
    body.show_rank_badge = input.showRankBadge;
  return body;
}

export async function adminCreateHomeSection(
  input: Partial<HomeSectionConfig>,
): Promise<HomeSectionConfig> {
  const data = await authFetch<{ section: ApiHomeSection }>(
    "/api/v1/admin/home-sections",
    { method: "POST", body: JSON.stringify(serializeHomeSection(input)) },
  );
  return toHomeSection(data.section);
}

export async function adminUpdateHomeSection(
  id: string,
  input: Partial<HomeSectionConfig>,
): Promise<HomeSectionConfig> {
  const data = await authFetch<{ section: ApiHomeSection }>(
    `/api/v1/admin/home-sections/${encodeURIComponent(id)}`,
    { method: "PATCH", body: JSON.stringify(serializeHomeSection(input)) },
  );
  return toHomeSection(data.section);
}

export async function adminDeleteHomeSection(id: string): Promise<void> {
  await authFetch(`/api/v1/admin/home-sections/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function adminMoveHomeSection(
  id: string,
  direction: "up" | "down",
): Promise<HomeSectionConfig[]> {
  const data = await authFetch<{ sections: ApiHomeSection[] }>(
    `/api/v1/admin/home-sections/${encodeURIComponent(id)}/move`,
    { method: "POST", body: JSON.stringify({ direction }) },
  );
  return (data.sections ?? []).map(toHomeSection);
}

export async function fetchMyAchievements(): Promise<MyAchievements> {
  const data = await authFetch<unknown>("/api/v1/me/achievements");
  return toMyAchievements(data);
}
