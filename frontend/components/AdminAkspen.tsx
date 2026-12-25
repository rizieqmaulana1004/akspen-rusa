"use client";

// Editor dinamis AKSPEN di /admin: materi layaknya artikel
// (tambah/edit/hapus/draf/terbit/hold + upload infografis) dan
// konfigurasi Beranda (pengumuman, event yang ditonjolkan,
// novel pilihan member, tampil/urutan section). Tanpa sambutan
// hero dan tanpa materi pilihan: Beranda tidak lagi menampilkan
// welcome/materi, materi hanya di halaman Materi. Semua
// tersimpan server-side lewat API.

import { useEffect, useRef, useState } from "react";
import {
  adminCreateAkspenMaterial,
  adminDeleteAkspenMaterial,
  adminGetAkspenHome,
  adminListAkspenMaterials,
  adminPatchAkspenMaterial,
  adminPutAkspenHome,
  adminUploadAkspenMaterialImage,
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
  const [inlineImageUrl, setInlineImageUrl] = useState("");
  const bodyRef = useRef<HTMLTextAreaElement>(null);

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
      set({ image_url: await adminUploadAkspenMaterialImage(file) });
    } catch {
      setError("Gambar gagal diunggah.");
    } finally {
      setBusy(false);
    }
  };

  // Sisipkan gambar ke isi materi sebagai markdown
  // ![keterangan](url) pada barisnya sendiri, di posisi kursor
  // textarea isi; reader merendernya di antara paragraf.
  const insertInlineImage = (url: string) => {
    const clean = url.trim();
    if (!clean || !form) return;
    const markdown = `![Gambar materi](${clean})`;
    const el = bodyRef.current;
    const start = el?.selectionStart ?? form.body.length;
    const end = el?.selectionEnd ?? form.body.length;
    const before = form.body.slice(0, start);
    const after = form.body.slice(end);
    const prefix = before && !before.endsWith("\n\n") ? "\n\n" : "";
    const suffix = after && !after.startsWith("\n\n") ? "\n\n" : "";
    set({ body: `${before}${prefix}${markdown}${suffix}${after}` });
    setInlineImageUrl("");
  };

  const uploadInline = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      insertInlineImage(await adminUploadAkspenMaterialImage(file));
    } catch {
      setError("Gambar sisipan gagal diunggah.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-labelledby="bank-materi"
      className="aks-admin-glass aks-admin-card rounded-[24px] p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="bank-materi" className="font-reader text-[22px] font-bold leading-tight text-ink dark:text-white">
            Materi
          </h2>
          <span aria-hidden="true" className="mt-2 block h-[3px] w-12 rounded-full bg-ice" />
          <p className="mt-2.5 text-sm leading-6 text-ink/65 dark:text-white/65">
            Artikel materi dinamis dari server. Tambah, edit, draf,
            terbitkan, atau tahan sebagai Segera.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <span className="inline-flex min-h-[32px] items-center gap-1.5 rounded-full bg-ice-soft/80 px-3 text-[12px] font-bold text-ice-deep ring-1 ring-inset ring-ice-calm/20 backdrop-blur dark:bg-ice/15 dark:text-ice-bright dark:ring-ice/30">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
            {`${materials.length} materi · Dinamis`}
          </span>
          <button
            type="button"
            className="aks-btn-primary aks-btn-sm shadow-lift"
            onClick={() => setForm({ ...EMPTY })}
          >
            + Materi baru
          </button>
        </div>
      </div>

      {error ? (
        <p role="alert" className="aks-alert mt-4 inline-flex rounded-full bg-danger-soft px-3.5 py-2 text-sm font-semibold text-danger ring-1 ring-inset ring-danger/25 dark:bg-danger/15 dark:text-danger-bright dark:ring-danger/30">{error}</p>
      ) : null}
      {notice ? (
        <p role="status" className="aks-alert mt-4 inline-flex rounded-full bg-success-soft px-3.5 py-2 text-sm font-semibold text-success ring-1 ring-inset ring-success/25 dark:bg-success/15 dark:text-success-bright dark:ring-success/30">{notice}</p>
      ) : null}

      <div className="mt-5 max-h-[340px] overflow-auto rounded-[20px] border border-ink/10 bg-white/45 backdrop-blur dark:border-white/10 dark:bg-black/20">
        <table className="w-full min-w-[640px] border-collapse text-left text-sm">
          <thead className="sticky top-0 z-10">
            <tr className="bg-ice-soft/85 backdrop-blur-xl dark:bg-graphite-raised/90">
              {["Judul", "Tema", "Terakhir diubah", "Status", "Aksi"].map((k) => (
                <th key={k} scope="col" className="whitespace-nowrap px-4 py-3 pr-5 text-[12px] font-bold uppercase tracking-[0.05em] text-ink/60 dark:text-white/60">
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
              materials.map((m, i) => (
                <tr
                  key={m.id}
                  style={{ animationDelay: `${Math.min(i, 8) * 35}ms` }}
                  className="aks-admin-row border-t border-ink/[0.07] transition-colors duration-200 hover:bg-ice-soft/50 dark:border-white/[0.07] dark:hover:bg-white/[0.05]"
                >
                  <td className="max-w-[280px] truncate whitespace-nowrap px-4 py-3 font-semibold text-ink dark:text-white" title={m.title}>{m.title}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-ink/70 dark:text-white/70">{m.theme}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-ink/70 dark:text-white/70">
                    {new Date(m.updated_at).toLocaleDateString("id-ID")}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-ice-soft px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.06em] text-ice-deep ring-1 ring-inset ring-ice-calm/20 dark:bg-ice/15 dark:text-ice-bright dark:ring-ice/30">
                      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
                      {STATUS_LABEL[m.status]}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 pr-5">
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
          className="aks-panel-in mt-5 space-y-4 rounded-[20px] border border-ink/10 bg-white/50 p-4 shadow-lift backdrop-blur dark:border-white/10 dark:bg-black/20 sm:p-5"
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
          <div>
            <Field label="Isi artikel (paragraf dipisah baris kosong; ## Judul = bagian baru)">
              <textarea ref={bodyRef} className="aks-input font-reader" rows={12} value={form.body} onChange={(e) => set({ body: e.target.value })} />
            </Field>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label="Sisipkan gambar ke isi (unggah)">
                <input className="aks-input" type="file" accept="image/*" onChange={(e) => void uploadInline(e.target.files?.[0])} />
              </Field>
              <div>
                <Field label="Sisipkan gambar ke isi (URL)">
                  <input className="aks-input" value={inlineImageUrl} onChange={(e) => setInlineImageUrl(e.target.value)} placeholder="https://…" />
                </Field>
                <button
                  type="button"
                  className="aks-btn-secondary aks-btn-sm mt-2"
                  disabled={!inlineImageUrl.trim()}
                  onClick={() => insertInlineImage(inlineImageUrl)}
                >
                  Sisipkan gambar
                </button>
              </div>
            </div>
            <p className="mt-2 text-[12px] leading-5 text-ink/55 dark:text-white/55">
              Gambar sisipan tampil di reader materi di antara paragraf.
              Keterangan gambar bisa diubah di teks isi: ![keterangan](url).
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Gambar infografis (URL)">
              <input className="aks-input" value={form.image_url} onChange={(e) => set({ image_url: e.target.value })} placeholder="https://… atau unggah di samping" />
            </Field>
            <Field label="Unggah infografis">
              <input className="aks-input" type="file" accept="image/*" onChange={(e) => void upload(e.target.files?.[0])} />
            </Field>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy} className="aks-btn-primary shadow-lift">
              {busy ? "Menyimpan…" : "Simpan materi"}
            </button>
            <button type="button" className="aks-btn-secondary" onClick={() => setForm(null)}>
              Batal
            </button>
          </div>
        </form>
      ) : null}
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
      <section className="aks-admin-glass aks-admin-card rounded-[24px] p-4 sm:p-6">
        <h2 className="font-reader text-[22px] font-bold text-ink dark:text-white">Konfigurasi Beranda</h2>
        <span aria-hidden="true" className="mt-2 block h-[3px] w-12 rounded-full bg-ice" />
        <p className="mt-2.5 text-sm text-ink/65 dark:text-white/65">
          {error || "Memuat konfigurasi…"}
        </p>
        {error ? null : (
          <div aria-hidden="true" className="mt-5 space-y-3">
            <span className="aks-skeleton block h-11 rounded-full" />
            <span className="aks-skeleton block h-11 w-2/3 rounded-full" />
            <span className="aks-skeleton block h-11 w-1/2 rounded-full" />
          </div>
        )}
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
      setError("Konfigurasi gagal disimpan. Cek slug novel pilihannya.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-labelledby="bank-beranda"
      className="aks-admin-glass aks-admin-card rounded-[24px] p-4 sm:p-6"
    >
      <h2 id="bank-beranda" className="font-reader text-[22px] font-bold leading-tight text-ink dark:text-white">
        Konfigurasi Beranda
      </h2>
      <span aria-hidden="true" className="mt-2 block h-[3px] w-12 rounded-full bg-ice" />
      <p className="mt-2.5 text-sm leading-6 text-ink/65 dark:text-white/65">
        Pengumuman, event yang ditonjolkan, novel pilihan member,
        serta section yang tampil dan urutannya. Materi tampil di
        halaman Materi, bukan di Beranda.
      </p>
      {error ? <p role="alert" className="aks-alert mt-4 inline-flex rounded-full bg-danger-soft px-3.5 py-2 text-sm font-semibold text-danger ring-1 ring-inset ring-danger/25 dark:bg-danger/15 dark:text-danger-bright dark:ring-danger/30">{error}</p> : null}
      {notice ? <p role="status" className="aks-alert mt-4 inline-flex rounded-full bg-success-soft px-3.5 py-2 text-sm font-semibold text-success ring-1 ring-inset ring-success/25 dark:bg-success/15 dark:text-success-bright dark:ring-success/30">{notice}</p> : null}

      <form
        className="mt-5 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="Novel pilihan member (slug, pisah koma)">
          <input
            className="aks-input"
            value={config.featured_novel_slugs.join(", ")}
            onChange={(e) => set({ featured_novel_slugs: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Pengumuman">
            <textarea className="aks-input" rows={2} value={config.announcement} onChange={(e) => set({ announcement: e.target.value })} />
          </Field>
          <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 self-end rounded-full border border-ink/10 bg-white/55 px-4 text-sm font-semibold text-ink/80 backdrop-blur transition-colors hover:bg-white/80 dark:border-white/10 dark:bg-white/[0.06] dark:text-white/80 dark:hover:bg-white/[0.1]">
            <input type="checkbox" checked={config.announcement_visible} onChange={(e) => set({ announcement_visible: e.target.checked })} />
            Tampilkan pengumuman
          </label>
          <Field label="Judul event berjalan">
            <input className="aks-input" value={config.event_title} onChange={(e) => set({ event_title: e.target.value })} />
          </Field>
          <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 self-end rounded-full border border-ink/10 bg-white/55 px-4 text-sm font-semibold text-ink/80 backdrop-blur transition-colors hover:bg-white/80 dark:border-white/10 dark:bg-white/[0.06] dark:text-white/80 dark:hover:bg-white/[0.1]">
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
              <div
                key={sec.id}
                style={{ animationDelay: `${Math.min(i, 8) * 35}ms` }}
                className="aks-admin-row flex flex-wrap items-center gap-2 rounded-[18px] border border-ink/10 bg-white/50 px-3 py-2 backdrop-blur transition-colors duration-200 hover:bg-white/75 dark:border-white/10 dark:bg-black/20 dark:hover:bg-white/[0.06]"
              >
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
                <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full bg-ice-soft/60 px-3.5 text-sm font-semibold text-ink/80 ring-1 ring-inset ring-ice-calm/15 transition-colors hover:bg-ice-soft dark:bg-white/[0.06] dark:text-white/80 dark:ring-white/10 dark:hover:bg-white/[0.1]">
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
                  <button type="button" className="aks-btn-ghost aks-btn-sm bg-white/60 ring-1 ring-inset ring-ink/10 backdrop-blur dark:bg-white/[0.06] dark:ring-white/10" onClick={() => move(i, -1)} aria-label="Naikkan section">{"↑"}</button>
                  <button type="button" className="aks-btn-ghost aks-btn-sm bg-white/60 ring-1 ring-inset ring-ink/10 backdrop-blur dark:bg-white/[0.06] dark:ring-white/10" onClick={() => move(i, 1)} aria-label="Turunkan section">{"↓"}</button>
                </span>
              </div>
            ))}
          </div>
        </div>

        <button type="submit" disabled={busy} className="aks-btn-primary shadow-lift">
          {busy ? "Menyimpan…" : "Simpan konfigurasi Beranda"}
        </button>
      </form>
    </section>
  );
}
