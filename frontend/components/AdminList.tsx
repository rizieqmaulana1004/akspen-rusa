"use client";

// Tabel daftar panel admin seragam (Rizieq, 2026-12-26):
// baris cuma label nama + tombol action, klik baris muncul
// popup detail. Scroll di kotaknya sendiri, search + filter
// + sort seragam, tanpa pagination (muat bertahap saat scroll).

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AdminSelect, AdminSheet } from "@/components/AdminUi";

export type AdminListItem = {
  id: string;
  /** Label nama satu-satunya teks di baris. */
  label: string;
  /** Baris kedua ringkas di bawah label (pengirim/tanggal/status). */
  sublabel?: string;
  /** Teks yang ikut dicari (tidak tampil di baris). */
  search?: string;
  /** Nilai filter; opsi filter diturunkan dari nilai unik. */
  filter?: string;
  /** Kunci sort "Urutan" (angka urutan tampil/tanggal). */
  order?: number;
  /** Isi popup detail: pasangan label-nilai. */
  detail?: [string, string][];
  /** Isi popup detail kustom (menggantikan detail); bentuk
   *  fungsi menerima penutup popup (mis. sesudah simpan). */
  detailNode?: ReactNode | ((closeDetail: () => void) => ReactNode);
  /** Judul popup detail (default label). */
  detailTitle?: string;
  /** Tombol action di kanan baris. */
  actions?:
    | ReactNode
    | ((openDetail: () => void, closeDetail: () => void) => ReactNode);
};

const PAGE = 30;

export function AdminList({
  items,
  labelHeader,
  searchPlaceholder,
  filterLabel = "Semua",
  emptyText = "Belum ada data.",
  loading = false,
  loadingText = "Memuat data…",
  countLabel = "data",
  countText,
  defaultSort = "az",
  onOpenDetail,
  detailDirty = false,
  detailCloseDisabled = false,
  onSearchChange,
  onViewChange,
  belowList,
}: {
  items: AdminListItem[];
  labelHeader: string;
  searchPlaceholder: string;
  filterLabel?: string;
  emptyText?: string;
  loading?: boolean;
  loadingText?: string;
  countLabel?: string;
  /** Teks hitungan jujur dari parent (mis. "200 dari 350 member
   *  termuat"); menggantikan hitungan baris lokal. */
  countText?: string;
  defaultSort?: "az" | "za" | "urutan";
  /** Dipanggil saat popup detail dibuka (mis. tandai email dibaca). */
  onOpenDetail?: (id: string) => void;
  /** Form di popup detail berubah: tutup minta konfirmasi
   *  buang perubahan (AdminSheet dirty). */
  detailDirty?: boolean;
  /** Sedang menyimpan dari popup detail: tidak bisa ditutup. */
  detailCloseDisabled?: boolean;
  /** Pencarian server: parent yang memuat ulang items per query,
   *  filter query lokal dimatikan (items sudah hasil server). */
  onSearchChange?: (query: string) => void;
  /** Lapor tampilan lagi disaring/diurutkan bukan "urutan":
   *  parent mematikan tombol reorder supaya naik/turun tidak
   *  memindah baris yang tidak terlihat bersebelahan. */
  onViewChange?: (view: { filtered: boolean; sort: string }) => void;
  /** Konten di bawah tabel (mis. tombol Muat Berikutnya). */
  belowList?: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState<string>(defaultSort);
  const [visible, setVisible] = useState(PAGE);
  const [detailId, setDetailId] = useState<string | null>(null);

  useEffect(() => { setVisible(PAGE); }, [query, filter, sort]);
  useEffect(() => {
    onViewChange?.({ filtered: query.trim() !== "" || filter !== "all", sort });
    // onViewChange dari parent (stabil via useCallback di pemakai).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, filter, sort]);

  const filterOptions = useMemo(() => {
    const seen = [...new Set(items.map((i) => i.filter).filter(Boolean))] as string[];
    return seen.sort((a, b) => a.localeCompare(b, "id"));
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out = items.filter((i) =>
      (filter === "all" || i.filter === filter) &&
      // Pencarian server: items sudah disaring server, jangan
      // saring ulang lokal (hasil server bisa cocok lewat field
      // yang tidak ikut teks search lokal).
      (onSearchChange || !q || `${i.label} ${i.search ?? ""}`.toLowerCase().includes(q)),
    );
    if (sort === "az") out.sort((a, b) => a.label.localeCompare(b.label, "id"));
    else if (sort === "za") out.sort((a, b) => b.label.localeCompare(a.label, "id"));
    else out.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.label.localeCompare(b.label, "id"));
    return out;
  }, [items, query, filter, sort, onSearchChange]);

  const rows = filtered.slice(0, visible);
  const detail = items.find((i) => i.id === detailId) ?? null;
  const bukaDetail = (id: string) => {
    setDetailId(id);
    onOpenDetail?.(id);
  };
  const tutupDetail = () => setDetailId(null);

  return (
    <div>
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <input type="search" value={query} onChange={(e) => { setQuery(e.target.value); onSearchChange?.(e.target.value); }}
          placeholder={searchPlaceholder} aria-label={searchPlaceholder}
          className="aks-input col-span-2 min-w-0 flex-1 rounded-full sm:col-span-1 sm:min-w-[180px]" />
        {filterOptions.length > 0 ? (
          <AdminSelect ariaLabel="Filter" value={filter} onChange={setFilter}
            className="min-w-0 sm:w-44"
            options={[
              { value: "all", label: filterLabel },
              ...filterOptions.map((f) => ({ value: f, label: f })),
            ]} />
        ) : null}
        <AdminSelect ariaLabel="Urutkan" value={sort} onChange={setSort}
          className="min-w-0 sm:w-40"
          options={[
            { value: "az", label: "A–Z" },
            { value: "za", label: "Z–A" },
            { value: "urutan", label: "Urutan" },
          ]} />
      </div>

      <div className="mt-4 max-h-[420px] max-w-full overflow-auto overscroll-contain rounded-[20px] border border-ink/10 bg-white/45 dark:border-white/10 dark:bg-black/20"
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.scrollHeight - el.scrollTop - el.clientHeight < 240)
            setVisible((v) => Math.min(v + PAGE, filtered.length));
        }}>
        <table className="aks-table aks-admin-table w-full border-collapse text-left text-sm">
          <thead className="sticky top-0 z-10 bg-ice-soft/85 backdrop-blur-xl dark:bg-graphite-raised">
            <tr>
              <th scope="col" className="px-3.5 py-2.5 text-[12px] font-bold uppercase tracking-[0.05em] text-ink/60 dark:text-white/60">{labelHeader}</th>
              <th scope="col" className="px-3.5 py-2.5 text-right text-[12px] font-bold uppercase tracking-[0.05em] text-ink/60 dark:text-white/60">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={2} className="px-4 py-8 text-center text-ink/55 dark:text-white/55">{loadingText}</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={2} className="px-4 py-8 text-center text-ink/55 dark:text-white/55">
                {query || filter !== "all" ? "Tidak ada data yang cocok." : emptyText}</td></tr>
            ) : rows.map((i) => (
              <tr key={i.id}
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest("button, a, input, select, textarea, label")) return;
                  bukaDetail(i.id);
                }}
                className="aks-admin-row cursor-pointer border-t border-ink/[0.07] hover:bg-ice-soft/50 dark:border-white/[0.07] dark:hover:bg-white/[0.05]">
                <td className="px-3.5 py-2 font-semibold text-ink dark:text-white">
                  <button type="button" onClick={() => bukaDetail(i.id)}
                    className="block max-w-full text-left">
                    <span className="line-clamp-2 break-words" title={i.label}>{i.label}</span>
                    {i.sublabel ? (
                      <span className="mt-0.5 block truncate text-[12px] font-medium text-ink/50 dark:text-white/50">{i.sublabel}</span>
                    ) : null}
                  </button>
                </td>
                <td data-label="Aksi" className="px-3.5 py-2 text-right sm:whitespace-nowrap">
                  <span className="inline-flex flex-wrap items-center justify-end gap-1">
                    {typeof i.actions === "function" ? i.actions(() => bukaDetail(i.id), tutupDetail) : i.actions}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="mt-3 text-sm text-ink/60 dark:text-white/60" role="status">
        {countText ?? (loading
          ? `Jumlah ${countLabel} belum diketahui`
          : query || filter !== "all"
            ? `${filtered.length} dari ${items.length} ${countLabel}`
            : `${filtered.length} ${countLabel}`)}
      </p>
      {belowList}

      <AdminSheet open={detail !== null} title={detail?.detailTitle ?? detail?.label ?? "Detail"}
        dirty={detailDirty} closeDisabled={detailCloseDisabled}
        onClose={tutupDetail}>
        {detail ? (
          (typeof detail.detailNode === "function"
            ? detail.detailNode(tutupDetail)
            : detail.detailNode) ?? (
            <dl className="space-y-3">
              {(detail.detail ?? []).map(([k, v]) => (
                <div key={k}>
                  <dt className="aks-label">{k}</dt>
                  <dd className="mt-0.5 whitespace-pre-wrap break-words text-sm leading-6 text-ink/85 dark:text-white/85">
                    {v || "—"}
                  </dd>
                </div>
              ))}
            </dl>
          )
        ) : null}
      </AdminSheet>
    </div>
  );
}
