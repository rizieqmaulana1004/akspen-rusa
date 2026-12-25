"use client";

// Daftar materi panel admin: tabel ringkas satu baris,
// cari/filter status+tipe/pagination (materi ribuan tetap
// ringan), Edit tiap materi (cover, klasifikasi/tema, tipe,
// level, durasi, ringkasan, kata kunci, status, urutan) dan
// Hapus. Isi artikel tetap di Studio Materi.

import { useEffect, useMemo, useState } from "react";
import { useConfirm } from "@/components/ConfirmDialog";
import {
  adminDeleteAkspenMaterial,
  adminListAkspenMaterials,
  adminListAkspenMaterialTypes,
  adminPatchAkspenMaterial,
  adminUploadAkspenMaterialImage,
  type AkspenMaterial,
  type AkspenMaterialType,
} from "@/lib/akspen";
import { AdminSelect, AdminSheet } from "@/components/AdminUi";

const PAGE = 20;

export function AdminMateriList() {
  const confirm = useConfirm();
  const [materials, setMaterials] = useState<AkspenMaterial[]>([]);
  const [types, setTypes] = useState<AkspenMaterialType[]>([]);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [typeId, setTypeId] = useState("all");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<AkspenMaterial | null>(null);
  const [keywords, setKeywords] = useState("");
  const [msg, setMsg] = useState("");
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const [m, t] = await Promise.all([
        adminListAkspenMaterials(),
        adminListAkspenMaterialTypes().catch(() => []),
      ]);
      setMaterials(m);
      setTypes(t);
    } catch {
      setMsg("Daftar materi belum bisa dimuat.");
    }
  };
  useEffect(() => { void load(); }, []);
  useEffect(() => { setPage(1); }, [query, status, typeId]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return materials.filter((m) =>
      (status === "all" || m.status === status) &&
      (typeId === "all" || (m.type_id ?? "") === typeId) &&
      (!q || `${m.title} ${m.theme} ${m.type_name ?? ""} ${m.keywords.join(" ")}`
        .toLowerCase().includes(q)),
    );
  }, [materials, query, status, typeId]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const halaman = Math.min(page, pages);
  const rows = filtered.slice((halaman - 1) * PAGE, halaman * PAGE);

  const openEdit = (m: AkspenMaterial) => {
    setEditing({ ...m });
    setKeywords(m.keywords.join(", "));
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
      await adminPatchAkspenMaterial(editing.id, {
        title: editing.title, slug: editing.slug, theme: editing.theme,
        type_id: editing.type_id ?? "", summary: editing.summary,
        image_url: editing.image_url, level: editing.level,
        duration: editing.duration, status: editing.status,
        sort_order: editing.sort_order,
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
      {msg ? <p role="status" className="mt-3 text-sm font-semibold">{msg}</p> : null}

      <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari materi…" aria-label="Cari materi"
          className="aks-input col-span-2 min-w-0 flex-1 rounded-full sm:col-span-1 sm:min-w-[180px]" />
        <AdminSelect ariaLabel="Filter status" value={status} onChange={setStatus}
          className="min-w-0 sm:w-44"
          options={[
            { value: "all", label: "Semua status" },
            { value: "published", label: "Terbit" },
            { value: "draft", label: "Draf" },
            { value: "hold", label: "Segera" },
          ]} />
        <AdminSelect ariaLabel="Filter tipe" value={typeId} onChange={setTypeId}
          className="min-w-0 sm:w-44"
          options={[
            { value: "all", label: "Semua tipe" },
            ...types.map((t) => ({ value: t.id, label: t.name })),
          ]} />
      </div>

      <div className="mt-4 max-h-[420px] max-w-full overflow-auto rounded-[20px] border border-ink/10 bg-white/45 dark:border-white/10 dark:bg-black/20">
        <table className="aks-admin-stack w-full border-collapse text-left text-sm sm:min-w-[680px]">
          <thead className="sticky top-0 bg-ice-soft/85 backdrop-blur-xl dark:bg-graphite-raised/90">
            <tr>
              {["Judul", "Tipe", "Tema", "Level", "Status", "Aksi"].map((h) => (
                <th key={h} scope="col" className={`whitespace-nowrap px-3.5 py-2.5 text-[12px] font-bold uppercase tracking-[0.05em] text-ink/60 dark:text-white/60 ${h === "Tema" || h === "Level" ? "hidden lg:table-cell" : ""}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-ink/55 dark:text-white/55">
                Tidak ada materi yang cocok.</td></tr>
            ) : rows.map((m) => (
              <tr key={m.id} className="border-t border-ink/[0.07] hover:bg-ice-soft/50 dark:border-white/[0.07] dark:hover:bg-white/[0.05]">
                <td className="max-w-[260px] px-3.5 py-2 font-semibold"><span className="line-clamp-2 break-words" title={m.title}>{m.title}</span></td>
                <td data-label="Tipe" className="px-3.5 py-2">{m.type_name ?? "—"}</td>
                <td data-label="Tema" className="max-w-[160px] px-3.5 py-2 sm:hidden lg:table-cell"><span className="line-clamp-2 break-words" title={m.theme}>{m.theme || "—"}</span></td>
                <td data-label="Level" className="px-3.5 py-2 sm:hidden lg:table-cell">{m.level || "—"}</td>
                <td data-label="Status" className="whitespace-nowrap px-3.5 py-2">
                  {m.status === "published" ? "Terbit" : m.status === "hold" ? "Segera" : "Draf"}
                </td>
                <td data-label="Aksi" className="whitespace-nowrap px-3.5 py-2">
                  <button type="button" className="aks-btn-ghost aks-btn-sm" onClick={() => openEdit(m)}>Edit</button>
                  <a href="/studio/materi" className="aks-btn-ghost aks-btn-sm">Isi</a>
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
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-ink/60 dark:text-white/60">
          {filtered.length} materi · halaman {halaman}/{pages}
        </span>
        <span className="ml-auto flex gap-1">
          <button type="button" className="aks-btn-ghost aks-btn-sm" disabled={halaman <= 1}
            onClick={() => setPage(halaman - 1)}>Sebelumnya</button>
          <button type="button" className="aks-btn-ghost aks-btn-sm" disabled={halaman >= pages}
            onClick={() => setPage(halaman + 1)}>Berikutnya</button>
        </span>
      </div>

      {editing ? (
        <AdminSheet open title="Edit materi" onClose={() => setEditing(null)}>
        <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="block sm:col-span-2"><span className="aks-label">Judul</span>
              <input className="aks-input" value={editing.title} onChange={(e) => set({ title: e.target.value })} /></label>
            <label className="block"><span className="aks-label">Slug</span>
              <input className="aks-input" value={editing.slug} onChange={(e) => set({ slug: e.target.value })} /></label>
            <label className="block"><span className="aks-label">Klasifikasi / tema</span>
              <input className="aks-input" value={editing.theme} onChange={(e) => set({ theme: e.target.value })} /></label>
            <div><span className="aks-label">Tipe materi</span>
              <AdminSelect ariaLabel="Tipe materi" className="mt-1.5" value={editing.type_id ?? ""}
                onChange={(v) => set({ type_id: v })}
                options={[
                  { value: "", label: "Tanpa tipe" },
                  ...types.map((t) => ({ value: t.id, label: t.name })),
                ]} /></div>
            <div><span className="aks-label">Status</span>
              <AdminSelect ariaLabel="Status" className="mt-1.5" value={editing.status}
                onChange={(v) => set({ status: v as AkspenMaterial["status"] })}
                options={[
                  { value: "draft", label: "Draf" },
                  { value: "published", label: "Terbit" },
                  { value: "hold", label: "Segera" },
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
                catch { setFormError("Upload cover gagal."); }
              }} /></label>
            <label className="block"><span className="aks-label">Urutan</span>
              <input type="number" className="aks-input" value={editing.sort_order}
                onChange={(e) => set({ sort_order: Number(e.target.value) })} /></label>
          </div>
          {editing.image_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={editing.image_url} alt="Pratinjau cover"
              className="mt-3 aspect-[2/3] w-24 rounded-xl object-cover" />
          ) : null}
          {formError ? <p role="alert" className="mt-3 text-sm font-semibold text-danger dark:text-danger-bright">{formError}</p> : null}
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="submit" disabled={busy} className="aks-btn-primary shadow-lift">
              {busy ? "Menyimpan…" : "Simpan materi"}</button>
            <button type="button" className="aks-btn-ghost" onClick={() => setEditing(null)}>Batal</button>
          </div>
        </form>
        </AdminSheet>
      ) : null}
    </section>
  );
}
