"use client";

// Registry sumber data terbuka untuk ADMIN (Area E).
// URL sumber hanya tampil di sini untuk audit internal; UI
// member tidak boleh menampilkan link/embed sumber asli,
// cukup teks atribusi. Parent memasang komponen ini ke panel
// admin (jangan edit AdminToolsAi dari area ini).

import { useEffect, useMemo, useState } from "react";
import { API_URL, authFetch } from "@/lib/api";
import { CategoryFilter } from "@/components/CategoryFilter";
import { DictionaryPopup } from "@/components/DictionaryPopup";
import {
  SOURCE_CATEGORIES,
  filterSources,
  type OpenSource,
} from "@/lib/sourceRegistry";

const STATUS_LABEL: Record<OpenSource["status"], string> = {
  "subset-aktif": "Subset aktif",
  "cache-panel": "Cache panel",
  "siap-ingest": "Siap ingest",
  "referensi-admin": "Referensi admin",
  "izin-perlu": "Izin perlu",
  "jangan-pakai": "Jangan pakai",
};

export function SourceRegistryAdmin({ tanpaJudul = false }: { tanpaJudul?: boolean }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const [selected, setSelected] = useState<OpenSource | null>(null);
  const [killed, setKilled] = useState<string[]>([]);
  const [killNotice, setKillNotice] = useState("");
  useEffect(() => {
    fetch(`${API_URL}/api/v1/akspen-killed-sources`,
      { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setKilled(Array.isArray(d?.killed) ? d.killed : []))
      .catch(() => {});
  }, []);
  async function toggleKill(source: OpenSource) {
    const next = !killed.includes(source.id);
    try {
      await authFetch(
        `/api/v1/admin/akspen-source-kill-switch/${source.id}`,
        { method: "PUT", body: JSON.stringify({ killed: next }) });
      setKilled((prev) => next
        ? [...prev, source.id]
        : prev.filter((id) => id !== source.id));
      setKillNotice(next
        ? `Kill switch ${source.name} menyala: backend berhenti menyajikan dataset sumber ini.`
        : `Kill switch ${source.name} mati: dataset disajikan lagi.`);
    } catch {
      setKillNotice("Kill switch gagal diubah. Coba lagi.");
    }
  }

  const statuses = useMemo(
    () => [...new Set(Object.values(STATUS_LABEL))],
    [],
  );
  const visible = useMemo(() => {
    const statusId =
      (Object.entries(STATUS_LABEL).find(([, label]) => label === status)?.[0] as
        | OpenSource["status"]
        | undefined) ?? "";
    return filterSources(query, category, statusId);
  }, [query, category, status]);

  return (
    <section aria-labelledby={tanpaJudul ? undefined : "source-registry-title"} aria-label={tanpaJudul ? "Sumber data dan kill switch" : undefined}>
      {tanpaJudul ? null : (
        <h2 id="source-registry-title" className="aks-section-title">
          Sumber Data &amp; Kill Switch
        </h2>
      )}
      <p className="mt-2 max-w-2xl text-sm leading-6 text-ink/65 dark:text-white/65">
        Lisensi dan atribusi semua dataset bahasa dan kepenulisan/sastra.
        URL hanya untuk audit admin; member hanya melihat teks atribusi,
        tanpa link keluar. Kill switch per sumber menghentikan
        penyajian dataset sumber itu di backend seketika.
      </p>
      {killNotice ? (
        <p role="status" className="mt-2 text-sm font-semibold">
          {killNotice}
        </p>
      ) : null}
      <div className="aks-card aks-card-pad mt-4">
        <label htmlFor="source-registry-input" className="sr-only">
          Cari sumber data
        </label>
        <input
          id="source-registry-input"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Coba: CC0, aksara, Tatoeba…"
          autoComplete="off"
          className="aks-input mt-0 w-full"
        />
        <CategoryFilter
          title="Filter Registry Sumber"
          categories={[...SOURCE_CATEGORIES]}
          value={category}
          onChange={setCategory}
          countLabel={`${visible.length} sumber`}
        />
        <CategoryFilter
          title="Filter Status Sumber"
          categories={statuses}
          value={status}
          onChange={setStatus}
          filterLabel="Status"
          allLabel="Semua Status"
        />
        {visible.length === 0 ? (
          <p role="status" className="py-8 text-center text-sm text-ink/65 dark:text-white/65">
            Tidak ada sumber yang cocok.
          </p>
        ) : (
          <div
            data-scroll-box
            className="mt-2 max-h-[480px] overflow-y-auto overscroll-contain rounded-2xl border border-ink/10 px-2 dark:border-white/10"
          >
            <ul className="divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
              {visible.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(s)}
                    aria-label={`Lihat detail sumber ${s.name}`}
                    className="flex min-h-[48px] w-full items-center gap-3 px-1 py-2.5 text-left transition hover:bg-ice-soft/50 dark:hover:bg-white/[0.04]"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-bold text-ink dark:text-white">
                        {s.name}
                      </span>
                      <span className="block truncate text-[13px] text-ink/55 dark:text-white/55">
                        {`${s.category} · ${s.license} · ${STATUS_LABEL[s.status]}${killed.includes(s.id) ? " · KILL SWITCH" : ""}`}
                      </span>
                    </span>
                    <span aria-hidden="true" className="shrink-0 text-ink/35 dark:text-white/35">
                      ›
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {selected ? (
        <DictionaryPopup
          eyebrow={`Sumber · ${selected.category}`}
          title={selected.name}
          onClose={() => setSelected(null)}
        >
          <dl className="space-y-3 text-[14px] leading-6 text-ink/80 dark:text-white/80">
            <div>
              <dt className="font-bold">Lisensi</dt>
              <dd>{selected.license}</dd>
            </div>
            <div>
              <dt className="font-bold">Status</dt>
              <dd>{STATUS_LABEL[selected.status]} · diverifikasi {selected.verifiedAt}</dd>
            </div>
            <div>
              <dt className="font-bold">Atribusi teks (member)</dt>
              <dd>{selected.attribution}</dd>
            </div>
            <div>
              <dt className="font-bold">Akses</dt>
              <dd>
                {selected.access} — {selected.accessNote}
              </dd>
            </div>
            <div>
              <dt className="font-bold">Cakupan</dt>
              <dd>{selected.coverage}</dd>
            </div>
            <div>
              <dt className="font-bold">Risiko</dt>
              <dd>{selected.risk}</dd>
            </div>
            <div>
              <dt className="font-bold">Kill switch dataset</dt>
              <dd>
                <button type="button"
                  onClick={() => void toggleKill(selected)}
                  aria-pressed={killed.includes(selected.id)}
                  className={killed.includes(selected.id)
                    ? "aks-btn-danger aks-btn-sm"
                    : "aks-btn-secondary aks-btn-sm"}>
                  {killed.includes(selected.id)
                    ? "Matikan Kill Switch (sajikan lagi)"
                    : "Nyalakan Kill Switch (copot dataset)"}
                </button>
              </dd>
            </div>
            <div>
              <dt className="font-bold">URL audit internal (admin saja)</dt>
              <dd className="break-all text-ink/60 dark:text-white/60">{selected.url}</dd>
            </div>
          </dl>
        </DictionaryPopup>
      ) : null}
    </section>
  );
}

// Feature flag dinamis admin (000123): nyala/mati tanpa deploy.
const FLAG_LABEL: Record<string, string> = {
  tools_fuzzy_search: "Pencarian lentur tools & kamus",
  srs_cloze: "Kartu isian rumpang Flashcard",
  dataset_import: "Impor data kamus",
  tool_saves: "Simpan hasil & favorit tools",
};

function flagLabel(key: string): string {
  return FLAG_LABEL[key] ??
    key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

export function FeatureFlagsAdmin({ tanpaJudul = false }: { tanpaJudul?: boolean }) {
  const [flags, setFlags] = useState<
    { key: string; enabled: boolean; description: string }[]>([]);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    authFetch<{ flags: typeof flags }>("/api/v1/admin/akspen-feature-flags")
      .then((d) => setFlags(d.flags ?? []))
      .catch(() => { setFlags([]); setNotice("Sakelar fitur belum bisa dimuat. Tutup lalu buka lagi."); });
  }, []);
  async function toggle(flag: { key: string; enabled: boolean }) {
    try {
      await authFetch(`/api/v1/admin/akspen-feature-flags/${flag.key}`, {
        method: "PUT",
        body: JSON.stringify({ enabled: !flag.enabled }),
      });
      setFlags((prev) => prev.map((f) =>
        f.key === flag.key ? { ...f, enabled: !f.enabled } : f));
      setNotice(`${flagLabel(flag.key)} ${flag.enabled ? "dimatikan" : "dinyalakan"}.`);
    } catch {
      setNotice("Sakelar gagal diubah.");
    }
  }
  return (
    <section aria-labelledby={tanpaJudul ? undefined : "feature-flags-title"} aria-label={tanpaJudul ? "Sakelar fitur" : undefined} className={tanpaJudul ? undefined : "mt-8"}>
      {tanpaJudul ? null : (
        <h2 id="feature-flags-title" className="aks-section-title">
          Sakelar Fitur
        </h2>
      )}
      {notice ? (
        <p role="status" className="mt-2 text-sm font-semibold">{notice}</p>
      ) : null}
      {flags.length === 0 ? (
        <p className="mt-3 text-sm text-ink/55 dark:text-white/55">
          {notice || "Memuat sakelar fitur…"}
        </p>
      ) : null}
      <ul className="mt-3 grid gap-2">
        {flags.filter((f) => !f.key.startsWith("kill_")).map((flag) => (
          <li key={flag.key}
            className="aks-card flex flex-wrap items-center gap-3 p-3">
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-bold">
                {flagLabel(flag.key)}
              </span>
              <span className="block text-[13px] text-ink/55 dark:text-white/55">
                {flag.description}
              </span>
            </span>
            <button type="button" aria-pressed={flag.enabled}
              onClick={() => void toggle(flag)}
              className={flag.enabled
                ? "aks-btn-primary aks-btn-sm"
                : "aks-btn-secondary aks-btn-sm"}>
              {flag.enabled ? "Nyala" : "Mati"}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
