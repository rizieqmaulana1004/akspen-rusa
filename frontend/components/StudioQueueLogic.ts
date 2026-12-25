// Shared Studio hub status + queue logic (pure, unit-tested in
// lib/hubQueue.test.ts). One rule for "is this role active": the
// union of /me roles and /me/capabilities (both derived server-side
// from profiles/contracts/activity), plus novels for writer. The
// hub fetches capabilities itself instead of trusting the stored
// user object — right after login that object carries no roles yet,
// which used to mark active translator/editor/illustrator/voice
// profiles "Belum aktif" until a full reload.

export type HubRoleSection =
  | "writer"
  | "editor"
  | "translator"
  | "illustrator"
  | "voice";

export const CAPABILITY_BY_SECTION: Record<HubRoleSection, string> = {
  writer: "author",
  editor: "editor",
  translator: "translator",
  illustrator: "illustrator",
  voice: "voice_over",
};

export function activeHubSections(input: {
  roles: readonly string[];
  capabilities: readonly string[];
  hasNovels: boolean;
}): Record<HubRoleSection, boolean> {
  const known = new Set([...input.roles, ...input.capabilities]);
  return {
    writer: known.has("author") || input.hasNovels,
    editor: known.has("editor"),
    translator: known.has("translator"),
    illustrator: known.has("illustrator"),
    voice: known.has("voice_over"),
  };
}

export interface QueueCount {
  /** Contracts/projects still needing the worker (active/disputed,
   *  cover also delivered-awaiting-acceptance). */
  open: number;
  disputed: number;
}

export type HubQueues = Record<
  Exclude<HubRoleSection, "writer">,
  QueueCount
>;

const OPEN_STATUSES = new Set(["active", "disputed", "delivered"]);

/** Queue counts per worker role, counting only work where the user
 *  is the WORKER side (not contracts they hired others for). */
export function hubQueueCounts(input: {
  userId: string;
  contracts: readonly {
    type: string;
    status: string;
    worker: { id: string };
  }[];
  coverContracts: readonly {
    status: string;
    illustrator: { id: string };
  }[];
  audiobookProjects: readonly {
    status: string;
    voiceActor: { id: string };
  }[];
}): HubQueues {
  const queues: HubQueues = {
    editor: { open: 0, disputed: 0 },
    translator: { open: 0, disputed: 0 },
    illustrator: { open: 0, disputed: 0 },
    voice: { open: 0, disputed: 0 },
  };
  const add = (count: QueueCount, status: string) => {
    if (!OPEN_STATUSES.has(status)) return;
    count.open += 1;
    if (status === "disputed") count.disputed += 1;
  };
  for (const contract of input.contracts) {
    if (contract.worker.id !== input.userId) continue;
    if (contract.type === "editor") add(queues.editor, contract.status);
    else if (contract.type === "translation")
      add(queues.translator, contract.status);
  }
  for (const contract of input.coverContracts) {
    if (contract.illustrator.id === input.userId)
      add(queues.illustrator, contract.status);
  }
  for (const project of input.audiobookProjects) {
    if (project.voiceActor.id === input.userId)
      add(queues.voice, project.status);
  }
  return queues;
}

/** hub2.* / prof2.* dictionary fallback, same pattern as studio2:
 *  flat `hub2OpenStudio` or nested `hub2.openStudio` when the keys
 *  land in lib/dictionaries.ts, inline ID/EN until then. */
export function prefixedText(
  t: unknown,
  lang: string,
  prefix: "hub2" | "prof2",
  key: string,
  fallbackId: string,
  fallbackEn: string,
  vars?: Record<string, string | number>,
): string {
  const dict = (t ?? {}) as Record<string, unknown>;
  const flatKey = `${prefix}${key.charAt(0).toUpperCase()}${key.slice(1)}`;
  const nested = dict[prefix];
  const nestedValue =
    nested && typeof nested === "object"
      ? (nested as Record<string, unknown>)[key]
      : undefined;
  const raw =
    typeof dict[flatKey] === "string"
      ? (dict[flatKey] as string)
      : typeof nestedValue === "string"
        ? nestedValue
        : lang === "id"
          ? fallbackId
          : fallbackEn;
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}
