"use client";

// Editor dinamis AKSPEN di /admin: materi layaknya artikel
// (tambah/edit/hapus/draf/terbit/hold + upload infografis) dan
// konfigurasi Beranda (hero, pengumuman, event, pilihan, urutan
// section). Semua tersimpan server-side lewat API.

import { useEffect, useState } from "react";
import { adminUploadHeroBanner } from "@/lib/api";
import {
  adminCreateAkspenMaterial,
  adminDeleteAkspenMaterial,
  adminGetAkspenHome,
  adminListAkspenMaterials,
  adminPatchAkspenMaterial,
  adminPutAkspenHome,
  type AkspenHomeConfig,
  type AkspenMaterial,
  type AkspenMaterialStatus,
} from "@/lib/akspen";

const STATUS_LABEL: Record<AkspenMaterialStatus, string> = {
  draft: "Draf",
  published: "Terbit",
  hold: "Segera",
};

type Form = {
  id?: string;
  title: string;
  slug: string;
  theme: string;
  summary: string;
  body: string;
  image_url: string;
  level: string;
  duration: string;
  keywords: string;
  status: AkspenMaterialStatus;
  sort_order: number;
};

const EMPTY: Form = {
  title: "",
  slug: "",
  theme: "Fondasi",
  summary: "",
  body: "",
  image_url: "",
  level: "Dasar",
  duration: "",
  keywords: "",
  status: "draft",
  sort_order: 0,
};

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="aks-label">{label}</span>
      {children}
    </label>
  );
}

export function AdminAkspenMateri() {
  const [materials, setMaterials] = useState<AkspenMaterial[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const reload = async () => {
    try {
      setMaterials(await adminListAkspenMaterials());
      setError("");
    } catch {
      setError("Daftar materi belum bisa dimuat dari server.");
    }
  };
  useEffect(() => {
    void reload();
  }, []);

  const set = (patch: Partial<Form>) =>
    setForm((f) => (f ? { ...f, ...patch } : f));

  const save = async () => {
    if (!form) return;
    setBusy(true);
    setError("");
    const input = {
      title: form.title.trim(),
      slug: form.slug.trim(),
      theme: form.theme.trim(),
      summary: form.summary.trim(),
      body: form.body,
      image_url: form.image_url.trim(),
      level: form.level.trim(),
      duration: form.duration.trim(),
      keywords: form.keywords
        .split(",")
        .map((k) => k.trim())
        .filter(Boolean),
      status: form.status,
      sort_order: form.sort_order,
    };
    try {
      if (form.id) await adminPatchAkspenMaterial(form.id, input);
      else await adminCreateAkspenMaterial(input);
      setForm(null);
      setNotice("Materi tersimpan.");
      await reload();
    } catch {
      setError(
        "Materi gagal disimpan. Cek judul, isi untuk status Terbit, dan slug yang belum dipakai.",
      );
    } finally {
      setBusy(false);
    }
  };

  const remove = async (m: AkspenMaterial) => {
    if (!window.confirm(`Hapus materi "${m.title}"?`)) return;
    try {
      await adminDeleteAkspenMaterial(m.id);
      setNotice("Materi dihapus.");
      await reload();
    } catch {
      setError("Materi gagal dihapus.");
    }
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      set({ image_url: await adminUploadHeroBanner(file) });
    } catch {
      setError("Gambar gagal diunggah.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="bank-materi" className="aks-card p-2">
      <div className="rounded-md border border-ink/10 p-4 dark:border-white/10 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="bank-materi" className="font-reader text-[22px] font-bold leading-tight text-ink dark:text-white">
              Materi
            </h2>
            <span aria-hidden="true" className="mt-2 block h-[2px] w-14 rounded-full bg-ice" />
            <p className="mt-2 text-sm leading-6 text-ink/65 dark:text-white/65">
              Artikel materi dinamis dari server. Tambah, edit, draf,
              terbitkan, atau tahan sebagai Segera.
            </p>
          </div>
          <button
            type="button"
            className="aks-btn-primary aks-btn-sm"
            onClick={() => setForm({ ...EMPTY })}
          >
            + Materi baru
          </button>
        </div>

        {error ? (
          <p role="alert" className="mt-4 text-sm font-semibold text-danger dark:text-danger-bright">{error}</p>
        ) : null}
        {notice ? (
          <p role="status" className="mt-4 text-sm font-semibold text-success dark:text-success-bright">{notice}</p>
        ) : null}

        <div className="mt-4 max-h-[320px] overflow-auto rounded-lg border border-ink/10 dark:border-white/10">
          <table className="w-full min-w-[640px] border-collapse text-left text-sm">
            <thead className="sticky top-0 z-10">
              <tr className="bg-ice-soft/70 backdrop-blur dark:bg-graphite-raised/90">
                {["Judul", "Tema", "Terakhir diubah", "Status", "Aksi"].map((k) => (
                  <th key={k} scope="col" className="whitespace-nowrap px-3.5 py-2.5 pr-5 text-[12px] font-bold uppercase tracking-[0.05em] text-ink/60 dark:text-white/60">
                    {k}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {materials.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3.5 py-6 text-center text-ink/55 dark:text-white/55">
                    Belum ada materi. Klik Materi baru untuk menulis artikel pertama.
                  </td>
                </tr>
              ) : (
                materials.map((m) => (
                  <tr key={m.id} className="border-t border-ink/[0.07] dark:border-white/[0.07]">
                    <td className="max-w-[280px] truncate whitespace-nowrap px-3.5 py-2.5 font-semibold text-ink dark:text-white" title={m.title}>{m.title}</td>
                    <td className="whitespace-nowrap px-3.5 py-2.5 text-ink/70 dark:text-white/70">{m.theme}</td>
                    <td className="whitespace-nowrap px-3.5 py-2.5 text-ink/70 dark:text-white/70">
                      {new Date(m.updated_at).toLocaleDateString("id-ID")}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-2.5">
                      <span className="inline-flex items-center rounded-full bg-ice-soft px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.06em] text-ice-deep dark:bg-white/10 dark:text-ice-bright">
                        {STATUS_LABEL[m.status]}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-2.5 pr-5">
                      <button
                        type="button"
                        className="aks-btn-ghost aks-btn-sm"
                        onClick={() =>
                          setForm({
                            id: m.id,
                            title: m.title,
                            slug: m.slug,
                            theme: m.theme,
                            summary: m.summary,
                            body: m.body ?? "",
                            image_url: m.image_url,
                            level: m.level,
                            duration: m.duration,
                            keywords: m.keywords.join(", "),
                            status: m.status,
                            sort_order: m.sort_order,
                          })
                        }
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="aks-btn-ghost aks-btn-sm text-danger dark:text-danger-bright"
                        onClick={() => void remove(m)}
                      >
                        Hapus
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {form ? (
          <form
            className="mt-5 space-y-4 rounded-lg border border-ink/10 p-4 dark:border-white/10 sm:p-5"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <h3 className="font-reader text-[19px] font-bold text-ink dark:text-white">
              {form.id ? "Edit materi" : "Materi baru"}
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Judul">
                <input className="aks-input" required value={form.title} onChange={(e) => set({ title: e.target.value })} />
              </Field>
              <Field label="Slug (kosong = otomatis dari judul)">
                <input className="aks-input" value={form.slug} onChange={(e) => set({ slug: e.target.value })} placeholder="pov-ruangan" />
              </Field>
              <Field label="Tema / kategori">
                <input className="aks-input" required value={form.theme} onChange={(e) => set({ theme: e.target.value })} />
              </Field>
              <Field label="Status">
                <select className="aks-input" value={form.status} onChange={(e) => set({ status: e.target.value as AkspenMaterialStatus })}>
                  <option value="draft">Draf</option>
                  <option value="published">Terbit</option>
                  <option value="hold">Segera (hold)</option>
                </select>
              </Field>
              <Field label="Level">
                <input className="aks-input" value={form.level} onChange={(e) => set({ level: e.target.value })} />
              </Field>
              <Field label="Durasi baca">
                <input className="aks-input" value={form.duration} onChange={(e) => set({ duration: e.target.value })} placeholder="±8 menit" />
              </Field>
              <Field label="Urutan tampil">
                <input className="aks-input" type="number" value={form.sort_order} onChange={(e) => set({ sort_order: Number(e.target.value) || 0 })} />
              </Field>
              <Field label="Kata kunci (pisah koma)">
                <input className="aks-input" value={form.keywords} onChange={(e) => set({ keywords: e.target.value })} />
              </Field>
            </div>
            <Field label="Ringkasan">
              <textarea className="aks-input" rows={2} value={form.summary} onChange={(e) => set({ summary: e.target.value })} />
            </Field>
            <Field label="Isi artikel (pisahkan paragraf dengan baris kosong)">
              <textarea className="aks-input font-reader" rows={12} value={form.body} onChange={(e) => set({ body: e.target.value })} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Gambar infografis (URL)">
                <input className="aks-input" value={form.image_url} onChange={(e) => set({ image_url: e.target.value })} placeholder="https://… atau unggah di samping" />
              </Field>
              <Field label="Unggah infografis">
                <input className="aks-input" type="file" accept="image/*" onChange={(e) => void upload(e.target.files?.[0])} />
              </Field>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={busy} className="aks-btn-primary">
                {busy ? "Menyimpan…" : "Simpan materi"}
              </button>
              <button type="button" className="aks-btn-secondary" onClick={() => setForm(null)}>
                Batal
              </button>
            </div>
          </form>
        ) : null}
      </div>
    </section>
  );
}

export function AdminAkspenHome() {
  const [config, setConfig] = useState<AkspenHomeConfig | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    adminGetAkspenHome()
      .then(setConfig)
      .catch(() => setError("Konfigurasi Beranda belum bisa dimuat."));
  }, []);

  if (!config) {
    return (
      <section className="aks-card aks-card-pad">
        <h2 className="font-reader text-[22px] font-bold text-ink dark:text-white">Konfigurasi Beranda</h2>
        <p className="mt-2 text-sm text-ink/65 dark:text-white/65">
          {error || "Memuat konfigurasi…"}
        </p>
      </section>
    );
  }

  const set = (patch: Partial<AkspenHomeConfig>) =>
    setConfig((c) => (c ? { ...c, ...patch } : c));
  const sections = [...config.sections].sort((a, b) => a.sort - b.sort);
  const move = (index: number, dir: -1 | 1) => {
    const next = [...sections];
    const target = index + dir;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    set({ sections: next.map((s, i) => ({ ...s, sort: (i + 1) * 10 })) });
  };

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      setConfig(await adminPutAkspenHome(config));
      setNotice("Konfigurasi Beranda tersimpan.");
    } catch {
      setError("Konfigurasi gagal disimpan. Cek slug novel/materi pilihannya.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="bank-beranda" className="aks-card p-2">
      <div className="rounded-md border border-ink/10 p-4 dark:border-white/10 sm:p-5">
        <h2 id="bank-beranda" className="font-reader text-[22px] font-bold leading-tight text-ink dark:text-white">
          Konfigurasi Beranda
        </h2>
        <span aria-hidden="true" className="mt-2 block h-[2px] w-14 rounded-full bg-ice" />
        <p className="mt-2 text-sm leading-6 text-ink/65 dark:text-white/65">
          Hero sambutan, pengumuman, event yang ditonjolkan, materi dan
          novel pilihan, serta section yang tampil dan urutannya.
        </p>
        {error ? <p role="alert" className="mt-4 text-sm font-semibold text-danger dark:text-danger-bright">{error}</p> : null}
        {notice ? <p role="status" className="mt-4 text-sm font-semibold text-success dark:text-success-bright">{notice}</p> : null}

        <form
          className="mt-5 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Judul hero / sambutan">
              <input className="aks-input" value={config.hero_title} onChange={(e) => set({ hero_title: e.target.value })} />
            </Field>
            <Field label="Slug materi hero">
              <input className="aks-input" value={config.hero_material_slug} onChange={(e) => set({ hero_material_slug: e.target.value })} placeholder="pov-ruangan" />
            </Field>
            <Field label="Slug novel hero (opsional)">
              <input className="aks-input" value={config.hero_novel_slug} onChange={(e) => set({ hero_novel_slug: e.target.value })} />
            </Field>
            <Field label="Materi pilihan (slug, pisah koma)">
              <input
                className="aks-input"
                value={config.featured_material_slugs.join(", ")}
                onChange={(e) => set({ featured_material_slugs: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })}
              />
            </Field>
            <Field label="Novel pilihan member (slug, pisah koma)">
              <input
                className="aks-input"
                value={config.featured_novel_slugs.join(", ")}
                onChange={(e) => set({ featured_novel_slugs: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })}
              />
            </Field>
          </div>
          <Field label="Teks sambutan hero">
            <textarea className="aks-input" rows={2} value={config.hero_text} onChange={(e) => set({ hero_text: e.target.value })} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Pengumuman">
              <textarea className="aks-input" rows={2} value={config.announcement} onChange={(e) => set({ announcement: e.target.value })} />
            </Field>
            <label className="flex items-center gap-2.5 self-end pb-2 text-sm font-semibold text-ink/80 dark:text-white/80">
              <input type="checkbox" checked={config.announcement_visible} onChange={(e) => set({ announcement_visible: e.target.checked })} />
              Tampilkan pengumuman
            </label>
            <Field label="Judul event berjalan">
              <input className="aks-input" value={config.event_title} onChange={(e) => set({ event_title: e.target.value })} />
            </Field>
            <label className="flex items-center gap-2.5 self-end pb-2 text-sm font-semibold text-ink/80 dark:text-white/80">
              <input type="checkbox" checked={config.event_visible} onChange={(e) => set({ event_visible: e.target.checked })} />
              Tonjolkan event ini
            </label>
          </div>
          <Field label="Teks event berjalan">
            <textarea className="aks-input" rows={2} value={config.event_text} onChange={(e) => set({ event_text: e.target.value })} />
          </Field>

          <div>
            <p className="aks-label">Section Beranda (tampil + urutan)</p>
            <div className="space-y-2">
              {sections.map((sec, i) => (
                <div key={sec.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-ink/10 px-3 py-2 dark:border-white/10">
                  <input
                    className="aks-input max-w-[260px]"
                    aria-label={`Judul section ${sec.id}`}
                    value={sec.title}
                    onChange={(e) =>
                      set({
                        sections: config.sections.map((s) =>
                          s.id === sec.id ? { ...s, title: e.target.value } : s,
                        ),
                      })
                    }
                  />
                  <label className="flex items-center gap-2 text-sm font-semibold text-ink/80 dark:text-white/80">
                    <input
                      type="checkbox"
                      checked={sec.visible}
                      onChange={(e) =>
                        set({
                          sections: config.sections.map((s) =>
                            s.id === sec.id ? { ...s, visible: e.target.checked } : s,
                          ),
                        })
                      }
                    />
                    Tampil
                  </label>
                  <span className="ml-auto flex gap-1">
                    <button type="button" className="aks-btn-ghost aks-btn-sm" onClick={() => move(i, -1)} aria-label="Naikkan section">↑</button>
                    <button type="button" className="aks-btn-ghost aks-btn-sm" onClick={() => move(i, 1)} aria-label="Turunkan section">↓</button>
                  </span>
                </div>
              ))}
            </div>
          </div>

          <button type="submit" disabled={busy} className="aks-btn-primary">
            {busy ? "Menyimpan…" : "Simpan konfigurasi Beranda"}
          </button>
        </form>
      </div>
    </section>
  );
}
