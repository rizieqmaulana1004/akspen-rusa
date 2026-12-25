// Server sync for Studio working tools (dictionary, portfolio,
// checklist, style guide). localStorage stays as the
// instant cache; the server copy makes tools survive device/browser
// changes. Merge rule: server wins when present; a local-only value
// is uploaded once (import), never silently overwritten.

import { authFetch } from "./api";
import { createSerializedMirror } from "./serializedMirror";

export type StudioToolKind =
  | "dictionary"
  | "portfolio"
  | "checklist"
  | "style_guide"
  | "saved_search"
  | "bid_template";

export async function fetchStudioTool<T>(
  kind: StudioToolKind,
  scope = "",
): Promise<T | null> {
  const params = scope ? `?scope=${encodeURIComponent(scope)}` : "";
  const data = await authFetch<{ payload: T | null }>(
    `/api/v1/me/studio-tools/${kind}${params}`,
  );
  return data.payload ?? null;
}

export async function saveStudioTool(
  kind: StudioToolKind,
  payload: unknown,
  scope = "",
): Promise<void> {
  const params = scope ? `?scope=${encodeURIComponent(scope)}` : "";
  await authFetch(`/api/v1/me/studio-tools/${kind}${params}`, {
    method: "PUT",
    body: JSON.stringify({ payload }),
  });
}

/**
 * Resolve a tool value: prefer the server copy; if the server has
 * none but local does, upload local (one-time import) and keep it.
 * Returns the value to use, or null when neither exists.
 */
export async function syncStudioTool<T>(
  kind: StudioToolKind,
  local: T | null,
  scope = "",
): Promise<T | null> {
  try {
    const server = await fetchStudioTool<T>(kind, scope);
    if (server !== null && server !== undefined) return server;
    if (local !== null && local !== undefined) {
      mirrorStudioTool(kind, local, scope);
      return local;
    }
    return null;
  } catch {
    return local;
  }
}

const mirror = createSerializedMirror(async (key, payload) => {
  const [kind, scope] = key.split("\n") as [StudioToolKind, string];
  await saveStudioTool(kind, payload, scope);
});

/** Fire-and-forget server mirror for a local write (serialized
 * per kind+scope so an older slow PUT can never overwrite a
 * newer value on the server). */
export function mirrorStudioTool(
  kind: StudioToolKind,
  payload: unknown,
  scope = "",
): void {
  mirror(`${kind}\n${scope}`, payload);
}
