// Client-side Studio role gate (audit 2026-12-24).
//
// The API is the real authorization (ownership/contract checks on
// every handler); this gate keeps the UI honest: a reader (or a
// creator without that role) used to get every /studio/* dashboard
// rendered as if the role were theirs — empty queues, earnings
// cards, dead actions. Now each role studio requires its role,
// taken as-is from /me `roles` (author only when the API says
// author — a creator with another role and no works is NOT a
// writer), and everyone else lands on the gateway (/studio),
// which explains how the role activates. Multi-role accounts pass
// every studio whose role they hold; nothing locks them to one.
//
// AKSPEN RUSA (2026-12-25) keeps only the writer studio: the
// inherited editor/translator/illustrator/voice routes answer
// 404 (their page files call notFound()), so the gate must not
// redirect them to the gateway or explain an activation path
// that no longer exists. Writer activation stays reachable
// without the role: creating the first novel
// (/studio/novels/new).

import { stripLocalePrefix } from "./locale.ts";

export type StudioGateRole =
  | "writer"
  | "editor"
  | "translator"
  | "illustrator"
  | "voice";

/** /me role string that proves each studio role. */
export const STUDIO_ROLE_NAME: Record<StudioGateRole, string> = {
  writer: "author",
  editor: "editor",
  translator: "translator",
  illustrator: "illustrator",
  voice: "voice_over",
};

export const STUDIO_GATE_ROLES: StudioGateRole[] = [
  "writer",
  "editor",
  "translator",
  "illustrator",
  "voice",
];

/** Studio roles present in a /me roles list. AKSPEN keeps only
 *  the writer studio, so inherited worker roles in the payload
 *  never count as a studio role here. */
export function studioRolesOf(
  roles: readonly string[] | null | undefined,
): StudioGateRole[] {
  if (!roles) return [];
  return roles.includes(STUDIO_ROLE_NAME.writer) ? ["writer"] : [];
}

export function hasAnyStudioRole(
  roles: readonly string[] | null | undefined,
): boolean {
  return studioRolesOf(roles).length > 0;
}

/**
 * Role a /studio/* route requires, "hub" for the gateway itself
 * (any signed-in ordinary account; the hub renders the
 * explanation variant when no creator role is active), or null
 * outside Studio / on an activation route.
 */
export function studioRouteRequirement(
  rawPathname: string,
): StudioGateRole | "hub" | "write" | null {
  const pathname = stripLocalePrefix(rawPathname);
  if (pathname === "/studio" || pathname === "/studio/") return "hub";
  if (!pathname.startsWith("/studio/")) return null;
  const rest = pathname.slice("/studio/".length);
  const head = rest.split("/")[0];
  switch (head) {
    case "writer":
      return "writer";
    case "editor":
    case "translator":
    case "illustrator":
    case "voice":
      // Removed creator studios: the route itself 404s; the
      // gate stays out of the way instead of redirecting.
      return null;
    case "novels":
      // Creating the first novel is how the writer role activates;
      // the list/manager are the writer's own shelf.
      return rest === "novels/new" || rest === "novels/new/"
        ? null
        : "writer";
    case "write":
      // The writing editor opens an existing novel for its
      // author only; there is no contracted-editor guest room
      // in AKSPEN.
      return "write";
    default:
      // Unknown /studio/* subroute: treat as gateway territory,
      // never render a role dashboard by accident.
      return "hub";
  }
}

export type StudioGateDecision =
  | { kind: "allow" }
  | { kind: "redirect-gateway"; role: StudioGateRole };

/**
 * Decide the gate for a signed-in ordinary user. Guests and staff
 * are decided earlier by lib/staffGuard.ts. `roles` is the /me
 * list as-is; when it is absent (stale stored session) the caller
 * refreshes /me first and only then decides — passing undefined
 * here fails closed to the gateway rather than assuming a role
 * from the stored primary role (an editor whose stored role still
 * says "author" is not a writer without the API saying so).
 */
export function studioGateDecision(
  roles: readonly string[] | null | undefined,
  pathname: string,
): StudioGateDecision {
  const requirement = studioRouteRequirement(pathname);
  if (requirement === null || requirement === "hub") return { kind: "allow" };
  const held = studioRolesOf(roles);
  if (requirement === "write") {
    return held.includes("writer")
      ? { kind: "allow" }
      : { kind: "redirect-gateway", role: "writer" };
  }
  if (held.includes(requirement)) return { kind: "allow" };
  return { kind: "redirect-gateway", role: requirement };
}

/** Where the writer role activates (hub card). Removed worker
 *  roles have no activation path; they land on the gateway. */
export function studioActivationHref(role: StudioGateRole): string {
  if (role === "writer") return "/studio/novels/new";
  return "/studio";
}

/** ?activate= belonged to the removed creator-profile forms;
 *  it activates nothing in AKSPEN. */
export function studioRoleFromActivateParam(
  _raw: string | null | undefined,
): StudioGateRole | null {
  return null;
}

/** Cached /me roles for the gate: moving between Studio
 * sub-routes used to refetch /me every time. A short TTL cache
 * is safe here because the server stays the authority on every
 * API call; a deny from cache still refetches fresh before
 * bouncing anyone (see AppShell), so a just-activated role is
 * never locked out by a stale negative. */
export const STUDIO_GATE_CACHE_TTL_MS = 15_000;

export interface StudioGateCacheEntry {
  userId: string;
  roles: string[];
  fetchedAt: number;
}

export function studioGateCacheFresh(
  entry: StudioGateCacheEntry | null | undefined,
  userId: string,
  now: number,
  ttlMs: number = STUDIO_GATE_CACHE_TTL_MS,
): boolean {
  return (
    !!entry && entry.userId === userId && now - entry.fetchedAt < ttlMs
  );
}
