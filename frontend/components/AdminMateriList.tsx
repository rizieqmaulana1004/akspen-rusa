"use client";

// Daftar materi panel admin: tabel scroll di kotaknya,
// baris cuma label nama + tombol Edit/Isi/Hapus (Rizieq,
// 2026-12-26). Search + filter tipe + sort seragam, tanpa
// pagination: baris dimuat bertahap saat scroll. Tanpa
// status: materi admin langsung terbit.

import { useEffect, useMemo, useState } from "react";
import { useConfirm } from "@/components/ConfirmDialog";
import {
  adminDeleteAkspenMaterial,
  adminListAkspenMaterialsPage,
  adminListAkspenMaterialTypes,
  adminPatchAkspenMaterial,
  adminUploadAkspenMaterialImage,
  materiScheduledLabel,
  scheduledFromLocalInput,
  scheduledToLocalInput,
  type AkspenMaterial,
  type AkspenMaterialType,
} from "@/lib/akspen";
import { AdminSelect, AdminSheet } from "@/components/AdminUi";
import { akspenImageUrl } from "@/lib/akspen";
import { imageStorageErrorMessage } from "@/lib/chapterImage";

const PAGE = 30;

export function AdminMateriList({ coverOnly = false }: { coverOnly?: boolean }) {
  const confirm = useConfirm();
  const [materials, setMaterials] = useState<AkspenMaterial[]>([]);
  const [types, setTypes] = useState<AkspenMaterialType[]>([]);
  const [query, setQuery] = useState("");
  const [typeId, setTypeId] = useState("all");
  const [sort, setSort] = useState("az");
  const [visible, setVisible] = useState(PAGE);
  const [editing, setEditing] = useState<AkspenMaterial | null>(null);
  const [detail, setDetail] = useState<AkspenMaterial | null>(null);
  const [keywords, setKeywords] = useState("");
  const [msg, setMsg] = useState("");
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  // Gagal muat bukan daftar kosong: bedakan loading/error/ready
  // supaya tidak tampil "tidak ada materi" + 0 materi palsu.
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [totalMateri, setTotalMateri] = useState<number | null>(null);
  const [lastLoadedAt, setLastLoadedAt] = useState<Date | null>(null);
  const [editingAwal, setEditingAwal] = useState<string | null>(null);
  const [masihAda, setMasihAda] = useState(false);

  const load = async () => {
    setLoadState((s) => (s === "ready" ? s : "loading"));
    const [m, t] = await Promise.allSettled([
      adminListAkspenMaterialsPage(),
      adminListAkspenMaterialTypes(),
    ]);
    if (t.status === "fulfilled") setTypes(t.value);
    if (m.status === "fulfilled") {
      setMaterials(m.value.materials);
      setTotalMateri(m.value.total);
      setMasihAda(m.value.hasMore);
      setLoadState("ready");
      setLastLoadedAt(new Date());
      if (t.status === "rejected")
        setMsg("Daftar tipe materi belum bisa dimuat; filter tipe terbatas.");
    } else {
      setLoadState("error");
      setMsg("Daftar materi belum bisa dimuat.");
    }
  };
  useEffect(() => { void load(); }, []);
  useEffect(() => { setVisible(PAGE); }, [query, typeId, sort]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out = materials.filter((m) =>
      (typeId === "all" || (m.type_id ?? "") === typeId) &&
      (!q || `${m.title} ${m.theme} ${m.type_name ?? ""} ${m.keywords.join(" ")}`
        .toLowerCase().includes(q)),
    );
    if (sort === "az") out.sort((a, b) => a.title.localeCompare(b.title, "id"));
    else if (sort === "za") out.sort((a, b) => b.title.localeCompare(a.title, "id"));
    else out.sort((a, b) => a.sort_order - b.sort_order || a.title.localeCompare(b.title, "id"));
    return out;
  }, [materials, query, typeId, sort]);
  const rows = filtered.slice(0, visible);

  const openEdit = (m: AkspenMaterial) => {
    setEditing({ ...m });
    setKeywords(m.keywords.join(", "));
    setEditingAwal(JSON.stringify({ ...m, keywordsText: m.keywords.join(", ") }));
    setMsg("");
    setFormError("");
  };

  const save = async () => {
    if (!editing || busy) return;
    if (!editing.title.trim()) {
      setFormError("Judul materi wajib diisi.");
      return;
    }
    setBusy(true);
    setFormError("");
    try {
      await adminPatchAkspenMaterial(editing.id, coverOnly
        ? { image_url: editing.image_url }
        : {
        title: editing.title, slug: editing.slug, theme: editing.theme,
        type_id: editing.type_id ?? "", summary: editing.summary,
        image_url: editing.image_url, level: editing.level,
        duration: editing.duration,
        sort_order: editing.sort_order,
        scheduled_at: editing.scheduled_at ?? null,
        keywords: keywords.split(",").map((x) => x.trim()).filter(Boolean),
      });
      setEditing(null);
      setMsg("Materi tersimpan.");
      await load();
    } catch {
      // Error di dalam modal: pesan di luar sheet tidak terlihat.
      setFormError("Gagal menyimpan materi. Coba lagi.");
    } finally { setBusy(false); }
  };

  const set = (patch: Partial<AkspenMaterial>) =>
    setEditing((e) => (e ? { ...e, ...patch } : e));

  return (
    <section className="aks-admin-glass aks-admin-card mt-5 rounded-[24px] p-4 sm:p-6">
      <h2 className="font-reader text-[22px] font-bold leading-tight text-ink dark:text-white">
        Daftar Materi
      </h2>
      <span aria-hidden="true" className="mt-2 block h-[3px] w-12 rounded-full bg-ice" />
      {msg ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p role={loadState === "error" ? "alert" : "status"} className="text-sm font-semibold">{msg}</p>
          {loadState === "error" ? (
            <button type="button" className="aks-btn-secondary aks-btn-sm" onClick={() => void load()}>Muat Ulang</button>
          ) : null}
        </div>
      ) : null}

      <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari materi…" aria-label="Cari materi"
          className="aks-input col-span-2 min-w-0 flex-1 rounded-full sm:col-span-1 sm:min-w-[180px]" />
        <AdminSelect ariaLabel="Filter tipe" value={typeId} onChange={setTypeId}
          className="min-w-0 sm:w-44"
          options={[
            { value: "all", label: "Semua tipe" },
            ...types.map((t) => ({ value: t.id, label: t.name })),
          ]} />
        <AdminSelect ariaLabel="Urutkan materi" value={sort} onChange={setSort}
          className="min-w-0 sm:w-40"
          options={[
            { value: "az", label: "A–Z" },
            { value: "za", label: "Z–A" },
            { value: "urutan", label: "Urutan tampil" },
          ]} />
      </div>

      <div className="mt-4 max-h-[420px] max-w-full overflow-auto overscroll-contain rounded-[20px] border border-ink/10 bg-white/70 backdrop-blur-xl dark:border-white/10 dark:bg-graphite-surface/70"
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.scrollHeight - el.scrollTop - el.clientHeight < 240)
            setVisible((v) => Math.min(v + PAGE, filtered.length));
        }}>
        <table className="aks-table aks-admin-table w-full border-collapse text-left text-sm">
          <thead className="sticky top-0 bg-ice-soft/70 backdrop-blur-xl dark:bg-graphite-raised/70">
            <tr>
              <th scope="col" className="px-3.5 py-2.5 text-[12px] font-bold uppercase tracking-[0.05em] text-ink/60 dark:text-white/60">Nama Materi</th>
              <th scope="col" className="px-3.5 py-2.5 text-right text-[12px] font-bold uppercase tracking-[0.05em] text-ink/60 dark:text-white/60">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={2} className="px-4 py-8 text-center text-ink/55 dark:text-white/55">
                {loadState === "loading"
                  ? "Memuat daftar materi…"
                  : loadState === "error"
                    ? "Daftar materi belum termuat. Coba Muat Ulang di atas."
                    : "Tidak ada materi yang cocok."}</td></tr>
            ) : rows.map((m) => (
              <tr key={m.id} onClick={(e) => { if (!(e.target as HTMLElement).closest("button, a")) setDetail(m); }}
                className="cursor-pointer border-t border-ink/[0.07] hover:bg-ice-soft/50 dark:border-white/[0.07] dark:hover:bg-white/[0.05]">
                <td className="px-3.5 py-2 font-semibold"><button type="button" onClick={() => setDetail(m)} className="block max-w-full text-left"><span className="line-clamp-2 break-words" title={m.title}>{m.title}</span>
                        {materiScheduledLabel(m) ? (
                          <span className="mt-0.5 block text-[12px] font-bold text-ice-deep dark:text-ice-bright">{materiScheduledLabel(m)}</span>
                        ) : null}
                      </button></td>
                <td data-label="Aksi" className="px-3.5 py-2 text-right sm:whitespace-nowrap">
                  <button type="button" className="aks-btn-ghost aks-btn-sm" onClick={() => openEdit(m)}>{coverOnly ? "Edit Cover" : "Edit"}</button>
                  <a href={`/studio/materi?materi=${encodeURIComponent(m.id)}`} className="aks-btn-ghost aks-btn-sm">Isi</a>
{coverOnly ? null : (
                  <button type="button" className="aks-btn-ghost aks-btn-sm text-danger" onClick={async () => {
                    if (!await confirm(`Hapus materi "${m.title}"?`, { title: "Hapus Materi?", destructive: true, confirmLabel: "Hapus" })) return;
                    try {
                      await adminDeleteAkspenMaterial(m.id);
                      setMsg(`Materi "${m.title}" dihapus.`);
                      await load();
                    } catch {
                      setMsg(`Materi "${m.title}" gagal dihapus. Coba lagi.`);
                    }
                  }}>Hapus</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        {lastLoadedAt ? (
          <span className="text-[12px] text-ink/50 dark:text-white/50" role="status">
            {`Terakhir dimuat ${lastLoadedAt.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`}
          </span>
        ) : null}
        <button type="button" className="aks-btn-secondary aks-btn-sm" onClick={() => void load()}>Muat Ulang</button>
      </div>
      <p className="mt-3 text-sm text-ink/60 dark:text-white/60">
        {loadState === "ready"
          ? masihAda
            ? `${filtered.length} materi tampil dari ${totalMateri ?? "lebih dari 500"} materi — daftar dibatasi 500 pertama, pencarian hanya di yang termuat.`
            : `${filtered.length} materi`
          : loadState === "loading"
            ? "Memuat materi…"
            : "Jumlah materi belum diketahui."}
      </p>

      <AdminSheet open={detail !== null} title={detail?.title ?? "Detail Materi"} onClose={() => setDetail(null)}>
        {detail ? (
          <dl className="space-y-3">
            {([
              ["Judul", detail.title], ["Alamat halaman", `/materi/${detail.slug}`],
              ["Klasifikasi / tema", detail.theme],
              ["Tipe materi", detail.type_name ?? ""],
              ["Level", detail.level], ["Durasi", detail.duration],
              ["Ringkasan", detail.summary],
              ["Kata kunci", detail.keywords.join(", ")],
              ["Urutan", String(detail.sort_order)],
              ["Jadwal publish", materiScheduledLabel(detail) ?? "Langsung terbit"],
            ] as [string, string][]).map(([k, v]) => (
              <div key={k}><dt className="aks-label">{k}</dt>
                <dd className="mt-0.5 whitespace-pre-wrap break-words text-sm leading-6">{v || "—"}</dd></div>
            ))}
            {detail.image_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={akspenImageUrl(detail.image_url)} alt="Cover materi" className="aspect-[2/3] w-28 rounded-xl object-cover" />
            ) : null}
          </dl>
        ) : null}
      </AdminSheet>

      {editing ? (
        <AdminSheet open title="Edit materi"
          dirty={editingAwal !== null && JSON.stringify({ ...editing, keywordsText: keywords }) !== editingAwal}
          closeDisabled={busy}
          onClose={() => setEditing(null)}>
        <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="block sm:col-span-2"><span className="aks-label">Judul</span>
              <input className="aks-input" value={editing.title} onChange={(e) => set({ title: e.target.value })} /></label>
            <label className="block"><span className="aks-label">Alamat halaman (/materi/…)</span>
              <input className="aks-input" value={editing.slug} onChange={(e) => set({ slug: e.target.value })} /></label>
            <label className="block"><span className="aks-label">Klasifikasi / tema</span>
              <input className="aks-input" value={editing.theme} onChange={(e) => set({ theme: e.target.value })} /></label>
            <div><span className="aks-label">Tipe materi</span>
              <AdminSelect ariaLabel="Tipe materi" className="mt-1.5" value={editing.type_id ?? ""}
                onChange={(v) => set({ type_id: v })}
                options={[
                  { value: "", label: "Tanpa tipe" },
                  ...(editing.type_id && !types.some((t) => t.id === editing.type_id)
                    ? [{ value: editing.type_id, label: "Tipe saat ini" }]
                    : []),
                  ...types.map((t) => ({ value: t.id, label: t.name })),
                ]} /></div>
            <label className="block"><span className="aks-label">Level</span>
              <input className="aks-input" value={editing.level} onChange={(e) => set({ level: e.target.value })} /></label>
            <label className="block"><span className="aks-label">Durasi</span>
              <input className="aks-input" placeholder="10 menit" value={editing.duration}
                onChange={(e) => set({ duration: e.target.value })} /></label>
            <label className="block sm:col-span-2"><span className="aks-label">Ringkasan</span>
              <textarea className="aks-input" rows={2} value={editing.summary}
                onChange={(e) => set({ summary: e.target.value })} /></label>
            <label className="block sm:col-span-2"><span className="aks-label">Kata kunci (pisah koma)</span>
              <input className="aks-input" value={keywords} onChange={(e) => setKeywords(e.target.value)} /></label>
            <label className="block"><span className="aks-label">Cover (URL gambar)</span>
              <input className="aks-input" value={editing.image_url}
                onChange={(e) => set({ image_url: e.target.value })} /></label>
            <label className="block"><span className="aks-label">Upload cover</span>
              <input type="file" accept="image/*" className="aks-input" onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                try { set({ image_url: await adminUploadAkspenMaterialImage(f) }); }
                catch (err) { setFormError(imageStorageErrorMessage(err) ?? "Upload cover gagal."); }
              }} /></label>
            <label className="block"><span className="aks-label">Urutan</span>
              <input type="number" className="aks-input" value={editing.sort_order}
                onChange={(e) => set({ sort_order: Number(e.target.value) })} /></label>
            <div className="sm:col-span-2">
              <label className="block"><span className="aks-label">Jadwal publish</span>
                <input type="datetime-local" className="aks-input"
                  value={scheduledToLocalInput(editing.scheduled_at)}
                  onChange={(e) => set({ scheduled_at: scheduledFromLocalInput(e.target.value) })} /></label>
              <p className="mt-1 text-[12px] leading-5 text-ink/55 dark:text-white/55">
                Kosongkan untuk langsung terbit. Sebelum jadwalnya, materi belum tampil publik.
                {editing.scheduled_at ? (
                  <button type="button" className="ml-2 font-bold text-ice-deep dark:text-ice-bright"
                    onClick={() => set({ scheduled_at: null })}>Terbit langsung</button>
                ) : null}
              </p>
            </div>
          </div>
          {editing.image_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={akspenImageUrl(editing.image_url)} alt="Pratinjau cover"
              className="mt-3 aspect-[2/3] w-24 rounded-xl object-cover" />
          ) : null}
          {formError ? <p role="alert" className="mt-3 text-sm font-semibold text-danger dark:text-danger-bright">{formError}</p> : null}
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="submit" disabled={busy} className="aks-btn-primary shadow-lift">
              {busy
                ? "Menyimpan…"
                : editing.scheduled_at && new Date(editing.scheduled_at).getTime() > Date.now()
                  ? "Simpan & Jadwalkan"
                  : "Simpan & Terbitkan"}</button>
            <button type="button" className="aks-btn-ghost" onClick={() => setEditing(null)}>Batal</button>
          </div>
        </form>
        </AdminSheet>
      ) : null}
    </section>
  );
}
