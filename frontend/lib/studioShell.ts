// One config for every role studio (UI consistency audit,
// 2026-12-16): five roles, one shell, one section taxonomy in one
// order — Antrean · Ruang Kerja · Lowongan · Penghasilan.
// Profil kreator tinggal di Pengaturan Profil (2026-12-24). Role-specific features live as sub-tabs/blocks inside
// these sections, never as extra top-level sections. Legacy
// ?section= values from the old per-role taxonomies resolve onto the
// canonical section so old links/bookmarks keep landing somewhere
// sensible.

import { stripLocalePrefix } from "./locale.ts";

export type StudioRole =
  | "writer"
  | "editor"
  | "translator"
  | "illustrator"
  | "voice";

export type StudioSectionKey =
  | "queue"
  | "workspace"
  | "jobs"
  | "earnings";

export interface StudioSectionConfig {
  key: StudioSectionKey;
  labelId: string;
  labelEn: string;
}

/** The canonical taxonomy — same keys, same order, every role. */
export const STUDIO_SECTIONS: StudioSectionConfig[] = [
  { key: "queue", labelId: "Antrean", labelEn: "Queue" },
  { key: "workspace", labelId: "Ruang Kerja", labelEn: "Workspace" },
  { key: "jobs", labelId: "Lowongan", labelEn: "Jobs" },
  { key: "earnings", labelId: "Penghasilan", labelEn: "Earnings" },
];

/**
 * The dedicated writing editor (/studio/write/[slug]/[chapter])
 * renders full-screen outside the AppShell. Segment-exact on
 * purpose: a bare startsWith("/studio/write") also matches the
 * Writer Studio (/studio/writer), which then lost the top header,
 * nav, and page container padding entirely (Maulana, 2026-12-17).
 */
export function isWritingEditorPath(
  rawPathname: string | null | undefined,
): boolean {
  if (!rawPathname) return false;
  const pathname = stripLocalePrefix(rawPathname);
  return (
    pathname === "/studio/write" ||
    pathname.startsWith("/studio/write/") ||
    // Studio-host short spelling (/{locale}/write/...).
    pathname === "/write" ||
    pathname.startsWith("/write/")
  );
}

export const STUDIO_ROLE_HREFS: Record<StudioRole, string> = {
  writer: "/studio/writer",
  editor: "/studio/editor",
  translator: "/studio/translator",
  illustrator: "/studio/illustrator",
  voice: "/studio/voice",
};

/** Old per-role ?section= values → canonical section. */
const LEGACY_SECTIONS: Record<StudioRole, Record<string, StudioSectionKey>> = {
  writer: {
    summary: "queue",
    writer: "workspace",
    dashboard: "workspace",
    comments: "queue",
  },
  editor: {
    tools: "workspace",
    panel: "workspace",
    portfolio: "workspace",
    profile: "workspace",
  },
  translator: {
    tools: "workspace",
    panel: "workspace",
    portfolio: "workspace",
    profile: "workspace",
  },
  illustrator: {
    portfolio: "workspace",
    profile: "workspace",
    myjobs: "jobs",
    panel: "workspace",
  },
  voice: {
    profile: "workspace",
    portfolio: "workspace",
    room: "workspace",
    projects: "queue",
    post: "jobs",
    myjobs: "jobs",
    panel: "workspace",
  },
};

/**
 * Resolve a ?section= param for a role studio. Canonical keys pass
 * through, legacy keys map onto their canonical home, anything else
 * (including null) falls back to Antrean — the first section.
 */
export function resolveStudioSection(
  role: StudioRole,
  param: string | null | undefined,
): StudioSectionKey {
  if (!param) return "queue";
  if (STUDIO_SECTIONS.some((section) => section.key === param)) {
    return param as StudioSectionKey;
  }
  return LEGACY_SECTIONS[role][param] ?? "queue";
}

/**
 * The Hub (/studio) is Ringkasan murni now: old hub section links
 * (?section=writer|editor|…) redirect to that role's own studio.
 * Returns null when the hub itself should render (summary/earnings).
 */
export function hubLegacyRedirect(
  section: string | null | undefined,
  view: string | null | undefined,
): string | null {
  if (view === "comments") return "/studio/writer?section=queue&view=comments";
  if (view === "dashboard") return "/studio/writer?section=workspace";
  if (!section || section === "summary" || section === "earnings") return null;
  // AKSPEN keeps only Studio Penulis: legacy editor/translator/
  // illustrator/voice sections stay on the gateway instead of
  // redirecting into a removed (404) studio.
  if (section === "writer") return STUDIO_ROLE_HREFS.writer;
  return null;
}
