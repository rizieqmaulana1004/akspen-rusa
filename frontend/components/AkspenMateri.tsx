"use client";

// Halaman Materi AKSPEN RUSA, layout sama persis Jelajahi Novel
// (BrowseClient + FilterBar): judul saja tanpa deskripsi, bar
// pill melayang berisi tombol Filter (badge jumlah aktif) +
// jumlah materi + dropdown urutan, pill filter aktif yang bisa
// dicabut, panel filter modal (draft, Terapkan/Reset), lalu
// grid kartu cover 2:3 dua kolom di HP. Bedanya cuma isi:
// facet-nya Tipe Materi (dinamis dari admin: Kepenulisan,
// Bahasa, …), Tema, Level, Status, dan kartu materi tanpa
// like/view — statistiknya durasi + tipe (MateriCard).
// Filter/sort jalan di klien atas daftar publik (maks 200),
// state tercermin di URL (?q=&tipe=&tema=&level=&status=&sort=)
// supaya chip tema/kata kunci di detail materi tetap mendarat
// terfilter dan tautan hasil filter bisa dibagikan.

import { useEffect, useMemo, useState } from "react";
import { Section } from "@/components/FilterBar";
import { MateriCard } from "@/components/MateriCard";
import { ModalShell } from "@/components/ModalShell";
import {
  fetchAkspenMaterialTypes,
  fetchAkspenMaterials,
  materiTypeLabel,
  type AkspenMaterial,
  type AkspenMaterialType,
} from "@/lib/akspen";

type MateriSort = "urutan" | "terbaru" | "judul" | "durasi-pendek" | "durasi-panjang";

interface MateriFilters {
  q: string;
  tipe: string;
  tema: string;
  level: string;
  status: "" | "published" | "hold";
}

const EMPTY_FILTERS: MateriFilters = { q: "", tipe: "", tema: "", level: "", status: "" };

const SORT_OPTIONS: { value: MateriSort; label: string }[] = [
  { value: "urutan", label: "Urutan Materi" },
  { value: "terbaru", label: "Terbaru" },
  { value: "judul", label: "Judul A–Z" },
  { value: "durasi-pendek", label: "Durasi Terpendek" },
  { value: "durasi-panjang", label: "Durasi Terpanjang" },
];

function activeCount(f: MateriFilters): number {
  return [f.q, f.tipe, f.tema, f.level, f.status].filter(Boolean).length;
}

/** Tipe efektif kartu/filter: tipe dinamis, jatuh ke tema. */
function effectiveType(m: AkspenMaterial): string {
  return materiTypeLabel(m) || m.theme;
}

/** "±8 menit" -> 8, "1 jam" -> 60, "Segera"/"" -> null. */
function durationMinutes(duration: string): number | null {
  const match = /(\d+(?:[.,]\d+)?)\s*(jam|menit|detik)?/i.exec(duration);
  if (!match) return null;
  const value = Number(match[1].replace(",", "."));
  if (!Number.isFinite(value)) return null;
  const unit = (match[2] ?? "menit").toLowerCase();
  return unit === "jam" ? value * 60 : unit === "detik" ? value / 60 : value;
}

function sortMaterials(list: AkspenMaterial[], sort: MateriSort): AkspenMaterial[] {
  const byOrder = (a: AkspenMaterial, b: AkspenMaterial) =>
    a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at);
  const sorted = [...list];
  switch (sort) {
    case "terbaru":
      sorted.sort(
        (a, b) =>
          (b.published_at ?? b.created_at).localeCompare(a.published_at ?? a.created_at) ||
          byOrder(a, b),
      );
      break;
    case "judul":
      sorted.sort((a, b) => a.title.localeCompare(b.title, "id") || byOrder(a, b));
      break;
    case "durasi-pendek":
    case "durasi-panjang": {
      const dir = sort === "durasi-pendek" ? 1 : -1;
      sorted.sort((a, b) => {
        const da = durationMinutes(a.duration);
        const db = durationMinutes(b.duration);
        // Durasi belum diketahui ("Segera") selalu di belakang,
        // dua arah urutan.
        if (da === null && db === null) return byOrder(a, b);
        if (da === null) return 1;
        if (db === null) return -1;
        return dir * (da - db) || byOrder(a, b);
      });
      break;
    }
    default:
      sorted.sort(byOrder);
  }
  return sorted;
}

export function AkspenMateri() {
  const [filters, setFilters] = useState<MateriFilters>(EMPTY_FILTERS);
  const [sort, setSort] = useState<MateriSort>("urutan");
  const [initialized, setInitialized] = useState(false);
  const [materials, setMaterials] = useState<AkspenMaterial[]>([]);
  const [types, setTypes] = useState<AkspenMaterialType[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [panelOpen, setPanelOpen] = useState(false);
  const [draft, setDraft] = useState<MateriFilters>(EMPTY_FILTERS);
  const [openSection, setOpenSection] = useState<string | null>("filter-tipe");

  // Chip tema/kata kunci di detail materi mendarat di sini
  // dengan ?tema= / ?q= terisi; ?tipe= dst ikut dibaca.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const status = params.get("status");
    const sortParam = params.get("sort");
    setFilters({
      q: params.get("q")?.trim() ?? "",
      // ?tipe=Nama (URL halaman ini) atau ?type=slug (kontrak
      // API backend); slug diselesaikan ke nama setelah daftar
      // tipe termuat.
      tipe: params.get("tipe")?.trim() || params.get("type")?.trim() || "",
      tema: params.get("tema")?.trim() ?? "",
      level: params.get("level")?.trim() ?? "",
      status: status === "published" || status === "hold" ? status : "",
    });
    if (SORT_OPTIONS.some((o) => o.value === sortParam)) {
      setSort(sortParam as MateriSort);
    }
    setInitialized(true);
  }, []);

  // Cerminkan filter ke URL tanpa navigasi (replaceState),
  // sama seperti Jelajahi yang state-nya hidup di query.
  useEffect(() => {
    if (!initialized) return;
    const params = new URLSearchParams();
    if (filters.q) params.set("q", filters.q);
    if (filters.tipe) params.set("tipe", filters.tipe);
    if (filters.tema) params.set("tema", filters.tema);
    if (filters.level) params.set("level", filters.level);
    if (filters.status) params.set("status", filters.status);
    if (sort !== "urutan") params.set("sort", sort);
    const qs = params.toString();
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${qs ? `?${qs}` : ""}`,
    );
  }, [filters, sort, initialized]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    // Tipe publik gagal dimuat (mis. backend belum mendarat)
    // tidak boleh mengosongkan halaman: facet tipe jatuh ke
    // tipe/tema yang ada di materi itu sendiri.
    Promise.all([
      fetchAkspenMaterials(),
      fetchAkspenMaterialTypes().catch(() => [] as AkspenMaterialType[]),
    ])
      .then(([data, typeList]) => {
        if (!alive) return;
        setMaterials(data.materials);
        // Daftar tipe utama ikut di respons daftar materi;
        // endpoint publik tipe jadi cadangan.
        setTypes(data.types.length > 0 ? data.types : typeList);
        setError("");
      })
      .catch(() => {
        if (alive) setError("Materi belum bisa dimuat. Coba lagi sebentar.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [reloadKey]);

  // ?type=kepenulisan -> nama tipe, supaya pill/radio filter
  // menampilkan nama yang sama dengan daftar tipe admin.
  useEffect(() => {
    if (!filters.tipe || types.length === 0) return;
    const bySlug = types.find((t) => t.slug === filters.tipe);
    if (bySlug && bySlug.name !== filters.tipe) {
      setFilters((f) => ({ ...f, tipe: bySlug.name }));
    }
  }, [types, filters.tipe]);

  const themes = useMemo(
    () => [...new Set(materials.map((m) => m.theme).filter(Boolean))],
    [materials],
  );
  const levels = useMemo(
    () => [...new Set(materials.map((m) => m.level).filter(Boolean))],
    [materials],
  );
  // Pilihan tipe: daftar dinamis admin dulu, ditambah tipe yang
  // masih nempel di materi (mis. tipe baru dihapus admin) supaya
  // tidak ada materi yang tak terjangkau filter. Tanpa daftar
  // admin sama sekali, pakai tipe efektif materi (tema).
  const typeOptions = useMemo(() => {
    const names = types.map((t) => t.name);
    for (const m of materials) {
      const label = effectiveType(m);
      if (label && !names.includes(label)) names.push(label);
    }
    return names;
  }, [types, materials]);

  const visible = useMemo(() => {
    const q = filters.q.trim().toLowerCase();
    const filtered = materials.filter((m) => {
      if (
        filters.tipe &&
        effectiveType(m) !== filters.tipe &&
        m.type_slug !== filters.tipe
      )
        return false;
      if (filters.tema && m.theme !== filters.tema) return false;
      if (filters.level && m.level !== filters.level) return false;
      if (filters.status && m.status !== filters.status) return false;
      if (q) {
        const haystack = [
          m.title,
          m.theme,
          effectiveType(m),
          m.level,
          m.summary,
          ...m.keywords,
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
    return sortMaterials(filtered, sort);
  }, [materials, filters, sort]);

  const count = activeCount(filters);
  const draftCount = activeCount(draft);
  const sectionProps = (name: string) => ({
    open: openSection === name,
    onToggle: () => setOpenSection((cur) => (cur === name ? null : name)),
  });

  const statusLabel = (s: MateriFilters["status"]) =>
    s === "published" ? "Terbit" : s === "hold" ? "Segera" : "";
  const activePills: { key: string; label: string; clear: () => void }[] = [];
  if (filters.q)
    activePills.push({
      key: "q",
      label: `“${filters.q}”`,
      clear: () => setFilters({ ...filters, q: "" }),
    });
  if (filters.tipe)
    activePills.push({
      key: "tipe",
      label: filters.tipe,
      clear: () => setFilters({ ...filters, tipe: "" }),
    });
  if (filters.tema)
    activePills.push({
      key: "tema",
      label: filters.tema,
      clear: () => setFilters({ ...filters, tema: "" }),
    });
  if (filters.level)
    activePills.push({
      key: "level",
      label: filters.level,
      clear: () => setFilters({ ...filters, level: "" }),
    });
  if (filters.status)
    activePills.push({
      key: "status",
      label: statusLabel(filters.status),
      clear: () => setFilters({ ...filters, status: "" }),
    });

  const draftSummary = [
    draft.q ? `“${draft.q}”` : "",
    draft.tipe,
    draft.tema,
    draft.level,
    statusLabel(draft.status),
  ].filter(Boolean);

  const radioSection = (
    name: string,
    title: string,
    allLabel: string,
    options: { value: string; label: string }[],
    value: string,
    pick: (value: string) => void,
  ) => (
    <Section
      title={title}
      type="radio"
      name={name}
      {...sectionProps(name)}
      searchPlaceholder="Cari pilihan"
      noMatchLabel="Tidak ada pilihan yang cocok."
      options={[
        {
          key: "__all",
          label: allLabel,
          checked: value === "",
          onChange: () => pick(""),
        },
        ...options.map((o) => ({
          key: o.value,
          label: o.label,
          checked: value === o.value,
          onChange: () => pick(o.value),
        })),
      ]}
    />
  );

  const panel = (
    <div>
      <div className="sticky -top-5 z-10 -mx-5 -mt-5 flex items-center justify-between gap-3 bg-white/70 px-5 pb-3 pt-5 backdrop-blur-xl dark:bg-graphite-surface/70 sm:-top-6 sm:-mx-6 sm:-mt-6 sm:px-6 sm:pt-6 [@media(max-height:600px)]:-top-4 [@media(max-height:600px)]:-mx-4 [@media(max-height:600px)]:-mt-4 [@media(max-height:600px)]:px-4 [@media(max-height:600px)]:pt-4">
        <h3 className="aks-h2">Filter Materi</h3>
        <button
          type="button"
          onClick={() => setPanelOpen(false)}
          aria-label="Tutup filter"
          className="aks-icon-btn"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="h-5 w-5">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>

      <div className="mt-3 sm:mt-5">
        <label htmlFor="cari-materi" className="aks-label">
          Cari materi
        </label>
        <input
          id="cari-materi"
          type="search"
          value={draft.q}
          onChange={(e) => setDraft({ ...draft, q: e.target.value })}
          placeholder="Coba: dialog, ruangan, deskripsi…"
          className="aks-input max-w-xl"
        />
      </div>

      <div className="mt-3 gap-x-8 sm:mt-5 sm:columns-2 lg:columns-3">
        {radioSection(
          "filter-tipe",
          "Tipe Materi",
          "Semua Tipe",
          typeOptions.map((name) => ({ value: name, label: name })),
          draft.tipe,
          (tipe) => setDraft({ ...draft, tipe }),
        )}
        {radioSection(
          "filter-tema",
          "Tema",
          "Semua Tema",
          themes.map((name) => ({ value: name, label: name })),
          draft.tema,
          (tema) => setDraft({ ...draft, tema }),
        )}
        {radioSection(
          "filter-level",
          "Level",
          "Semua Level",
          levels.map((name) => ({ value: name, label: name })),
          draft.level,
          (level) => setDraft({ ...draft, level }),
        )}
        {radioSection(
          "filter-status",
          "Status",
          "Semua Status",
          [
            { value: "published", label: "Terbit" },
            { value: "hold", label: "Segera" },
          ],
          draft.status,
          (status) => setDraft({ ...draft, status: status as MateriFilters["status"] }),
        )}
      </div>

      <div className="sticky -bottom-5 -mx-5 mt-2 border-t border-ink/10 bg-white/70 px-5 pb-5 pt-4 backdrop-blur-xl dark:border-white/10 dark:bg-graphite-surface/70 sm:-bottom-6 sm:-mx-6 sm:px-6 sm:pb-6 [@media(max-height:600px)]:-bottom-4 [@media(max-height:600px)]:-mx-4 [@media(max-height:600px)]:px-4 [@media(max-height:600px)]:pb-4">
        <p className="aks-meta" aria-live="polite">
          {draftCount > 0
            ? `${draftCount} filter aktif: ${draftSummary.join(", ")}`
            : "Belum ada filter aktif."}
        </p>
        <div className="mt-3 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setDraft(EMPTY_FILTERS)}
            className="aks-btn-secondary"
          >
            Reset
          </button>
          <button
            type="button"
            onClick={() => {
              setFilters({ ...draft, q: draft.q.trim() });
              setPanelOpen(false);
            }}
            className="aks-btn-primary"
          >
            Terapkan
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="pb-4">
      <div className="mt-10">
        <h1 className="aks-page-title flex items-center gap-2.5">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-7 w-7 shrink-0 text-ice-calm dark:text-ice sm:h-8 sm:w-8"
          >
            <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V4a1 1 0 0 0-1-1H6.5A2.5 2.5 0 0 0 4 5.5v14Z" />
            <path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" />
          </svg>
          Materi
        </h1>
      </div>

      <div className="mt-4">
        <div className="relative">
          {/* Baris atas katalog, sama Jelajahi Novel: tombol
              Filter (corong) + jumlah materi + dropdown urutan,
              pill melayang blur nempel di bawah navbar. */}
          <div className="sticky top-[4.75rem] z-30 flex items-center gap-2 rounded-full border border-ink/10 bg-white/70 p-1.5 shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite/70 sm:gap-3 sm:p-2">
            <button
              type="button"
              onClick={() => {
                setDraft(filters);
                setPanelOpen((v) => !v);
              }}
              aria-expanded={panelOpen}
              aria-haspopup="dialog"
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition active:scale-[0.97] sm:gap-2 sm:px-4 ${
                count > 0
                  ? "bg-ice-calm text-white shadow-card hover:bg-ice-calmHover dark:bg-ice-calmDark"
                  : "bg-ice-soft text-ice-deep hover:bg-ice/20 dark:bg-ice/15 dark:text-ice-bright dark:hover:bg-ice/25"
              }`}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]">
                <path d="M4 5h16l-6.2 7.2V19l-3.6-2v-4.8L4 5Z" />
              </svg>
              Filter
              {count > 0 && " "}
              {count > 0 && (
                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-white/25 px-1 text-[11px] font-bold tabular-nums text-white">
                  {count}
                </span>
              )}
            </button>

            <p aria-live="polite" className="aks-meta hidden shrink-0 whitespace-nowrap tabular-nums min-[430px]:block">
              {`${visible.length} materi`}
            </p>

            <label className="ml-auto flex min-w-0 items-center justify-end gap-2 text-sm font-medium text-ink/60 dark:text-white/60">
              <span className="hidden sm:inline">Urutkan</span>
              <span className="relative inline-flex min-w-0 max-w-[190px] flex-1 sm:flex-none">
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as MateriSort)}
                  aria-label="Urutkan materi"
                  className="min-h-[44px] w-full min-w-0 cursor-pointer appearance-none truncate rounded-full border border-transparent bg-ink/[0.05] py-2 pl-3.5 pr-9 text-sm font-semibold text-ink outline-none transition hover:bg-ink/[0.08] focus:border-ice-deep focus:ring-2 focus:ring-ice/25 active:scale-[0.98] dark:bg-white/[0.08] dark:text-white dark:hover:bg-white/[0.12] [&>option]:bg-white [&>option]:text-ink dark:[&>option]:bg-graphite-surface dark:[&>option]:text-white"
                >
                  {SORT_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="pointer-events-none absolute right-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-ink/45 dark:text-white/45"
                >
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </span>
            </label>
          </div>

          {activePills.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              {activePills.map((pill) => (
                <button
                  key={pill.key}
                  type="button"
                  onClick={pill.clear}
                  aria-label={`Hapus filter: ${pill.label}`}
                  className="aks-fade-in aks-pill max-w-full !bg-ice-soft text-ice-deep hover:!bg-ice/25 dark:!bg-ice/15 dark:text-ice-bright dark:hover:!bg-ice/25"
                >
                  <span className="min-w-0 truncate">{pill.label}</span>
                  <span aria-hidden="true" className="shrink-0 text-base leading-none">×</span>
                </button>
              ))}
              <button
                type="button"
                onClick={() => setFilters(EMPTY_FILTERS)}
                className="inline-flex min-h-[44px] items-center rounded-md px-2.5 text-[13px] font-semibold text-ink/60 underline-offset-4 transition hover:text-ice-deep hover:underline dark:text-white/60 dark:hover:text-ice-bright"
              >
                Hapus Filter
              </button>
            </div>
          )}
        </div>
      </div>

      {error ? (
        <div className="aks-empty mt-6">
          <p role="alert" className="aks-empty-title">{error}</p>
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="aks-btn-secondary mt-4"
          >
            Coba Lagi
          </button>
        </div>
      ) : loading ? (
        <div
          aria-busy="true"
          className="mt-6 grid grid-cols-2 gap-x-3.5 gap-y-6 sm:grid-cols-3 sm:gap-x-5 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6"
        >
          <span className="sr-only" role="status">Memuat materi…</span>
          {Array.from({ length: 10 }, (_, i) => (
            <div
              key={i}
              aria-hidden="true"
              className="overflow-hidden rounded-2xl border border-ink/10 bg-white shadow-card dark:border-white/10 dark:bg-graphite-surface"
            >
              <div className="aspect-[2/3] w-full animate-pulse bg-ink/[0.06] dark:bg-white/[0.06]" />
              <div className="space-y-2 px-3 pb-3 pt-2.5">
                <div className="h-4 animate-pulse rounded bg-ink/[0.06] dark:bg-white/[0.06]" />
                <div className="h-3 w-2/3 animate-pulse rounded bg-ink/[0.06] dark:bg-white/[0.06]" />
                <div className="h-3 w-1/2 animate-pulse rounded bg-ink/[0.06] dark:bg-white/[0.06]" />
              </div>
            </div>
          ))}
        </div>
      ) : visible.length === 0 ? (
        <div className="aks-empty mt-6">
          <p className="aks-empty-title">
            {count > 0 ? "Materi tidak ditemukan." : "Belum ada materi."}
          </p>
          {count > 0 && (
            <>
              <p className="aks-empty-sub">
                Coba kata kunci lain atau longgarkan filternya.
              </p>
              <button
                type="button"
                onClick={() => setFilters(EMPTY_FILTERS)}
                className="aks-btn-secondary mt-4"
              >
                Hapus Filter
              </button>
            </>
          )}
        </div>
      ) : (
        <div
          key={`${JSON.stringify(filters)}|${sort}`}
          className="aks-stagger mt-6 grid grid-cols-2 gap-x-3.5 gap-y-6 sm:grid-cols-3 sm:gap-x-5 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6"
        >
          {visible.map((m) => (
            <MateriCard key={m.id} materi={m} />
          ))}
        </div>
      )}

      {panelOpen && (
        <ModalShell
          label="Filter Materi"
          onClose={() => setPanelOpen(false)}
          closeOnBack
          frosted
          panelClassName="max-w-4xl"
        >
          {panel}
        </ModalShell>
      )}
    </div>
  );
}
