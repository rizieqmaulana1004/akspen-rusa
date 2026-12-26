// Kamus Istilah Kepenulisan AKSPEN RUSA: dinamis dari server
// (backend akspen_glossary.go, tabel akspen_glossary_terms).
// Publik membaca + mencari; admin berizin materi mengelola.

import { authFetch } from "./api.ts";
import { API_URL } from "./apiUrl.ts";

export interface GlossaryTerm {
  id: string;
  term: string;
  slug: string;
  category: string;
  definition: string;
  example: string;
  sort_order: number;
  kind?: string;
  source_id?: string;
  source?: string;
  license?: string;
  created_at: string;
  updated_at: string;
}

export interface GlossaryTermInput {
  term: string;
  category: string;
  definition: string;
  example: string;
  sort_order?: number;
  kind?: string;
  source_id?: string;
  source?: string;
  license?: string;
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

export function normalizeGlossaryTerm(raw: unknown): GlossaryTerm | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const term = typeof rec.term === "string" ? rec.term.trim() : "";
  const definition =
    typeof rec.definition === "string" ? rec.definition.trim() : "";
  if (!term || !definition) return null;
  return {
    id: typeof rec.id === "string" ? rec.id : "",
    term,
    slug: typeof rec.slug === "string" ? rec.slug : "",
    category: typeof rec.category === "string" && rec.category.trim()
      ? rec.category.trim()
      : "Umum",
    definition,
    example: typeof rec.example === "string" ? rec.example.trim() : "",
    sort_order: typeof rec.sort_order === "number" ? rec.sort_order : 0,
    kind: typeof rec.kind === "string" ? rec.kind : undefined,
    source_id: typeof rec.source_id === "string" ? rec.source_id : "",
    source: typeof rec.source === "string" ? rec.source : "",
    license: typeof rec.license === "string" ? rec.license : "", 
    created_at: typeof rec.created_at === "string" ? rec.created_at : "",
    updated_at: typeof rec.updated_at === "string" ? rec.updated_at : "",
  };
}

export function normalizeGlossaryList(data: unknown): GlossaryTerm[] {
  const root = asRecord(data);
  const list = Array.isArray(data)
    ? data
    : Array.isArray(root?.terms)
      ? root.terms
      : [];
  return list
    .map(normalizeGlossaryTerm)
    .filter((t): t is GlossaryTerm => t !== null);
}

/** Saring istilah di client (cari + kategori) buat respons kilat. */
export function filterGlossaryTerms(
  terms: readonly GlossaryTerm[],
  query: string,
  category: string,
): GlossaryTerm[] {
  const q = query.trim().toLowerCase();
  return terms.filter((t) => {
    if (category && t.category !== category) return false;
    if (!q) return true;
    return [t.term, t.category, t.definition, t.example]
      .join(" ")
      .toLowerCase()
      .includes(q);
  });
}

export async function fetchGlossaryTerms(q = "", kind = "istilah"): Promise<GlossaryTerm[]> {
  const params = new URLSearchParams({ kind });
  if (q.trim()) params.set("q", q.trim());
  const suffix = `?${params.toString()}`;
  const res = await fetch(`${API_URL}/api/v1/akspen-glossary${suffix}`, {
    cache: "no-store",
    credentials: "include",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return normalizeGlossaryList((await res.json()) as unknown);
}

export async function fetchAdminGlossaryTerms(kind = "istilah"): Promise<GlossaryTerm[]> {
  return normalizeGlossaryList(
    await authFetch<unknown>(`/api/v1/admin/akspen-glossary?kind=${kind}`),
  );
}

export async function createGlossaryTerm(
  input: GlossaryTermInput,
): Promise<GlossaryTerm | null> {
  const data = await authFetch<unknown>("/api/v1/admin/akspen-glossary", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return normalizeGlossaryTerm(asRecord(data)?.term);
}

export async function patchGlossaryTerm(
  id: string,
  input: GlossaryTermInput,
): Promise<GlossaryTerm | null> {
  const data = await authFetch<unknown>(
    `/api/v1/admin/akspen-glossary/${encodeURIComponent(id)}`,
    { method: "PATCH", body: JSON.stringify(input) },
  );
  return normalizeGlossaryTerm(asRecord(data)?.term);
}

export async function deleteGlossaryTerm(id: string): Promise<void> {
  await authFetch<unknown>(
    `/api/v1/admin/akspen-glossary/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
}


export interface DatasetSnapshot {
  id: string;
  kind: string;
  label: string;
  terms: number;
  created_at: string;
}

/** Impor dataset admin: dry_run memvalidasi tanpa menulis;
 *  apply all-or-nothing + snapshot rollback di server.
 *  Lisensi NC ditolak server. */
export async function importGlossaryDataset(
  kind: string, terms: unknown[], dryRun: boolean,
): Promise<{ valid?: number; imported?: number; errors: unknown[] }> {
  const data = await authFetch<unknown>("/api/v1/admin/akspen-glossary/import", {
    method: "POST",
    body: JSON.stringify({ kind, dry_run: dryRun, terms }),
  });
  const root = asRecord(data);
  return {
    valid: typeof root?.valid === "number" ? root.valid : undefined,
    imported: typeof root?.imported === "number" ? root.imported : undefined,
    errors: Array.isArray(root?.errors) ? root.errors : [],
  };
}

export async function fetchDatasetSnapshots(
  kind: string,
): Promise<DatasetSnapshot[]> {
  const data = await authFetch<unknown>(
    `/api/v1/admin/akspen-dataset-snapshots?kind=${encodeURIComponent(kind)}`);
  const list = asRecord(data)?.snapshots;
  if (!Array.isArray(list)) return [];
  return list.flatMap((item) => {
    const r = asRecord(item);
    if (!r || typeof r.id !== "string") return [];
    return [{
      id: r.id,
      kind: typeof r.kind === "string" ? r.kind : kind,
      label: typeof r.label === "string" ? r.label : "",
      terms: typeof r.terms === "number" ? r.terms : 0,
      created_at: typeof r.created_at === "string" ? r.created_at : "",
    }];
  });
}

export async function rollbackDatasetSnapshot(id: string): Promise<void> {
  await authFetch<unknown>(
    `/api/v1/admin/akspen-dataset-snapshots/${encodeURIComponent(id)}/rollback`,
    { method: "POST" });
}
