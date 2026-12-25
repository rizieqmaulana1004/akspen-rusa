"use client";

// Editor dinamis AKSPEN di /admin: materi layaknya artikel
// (tambah/edit/hapus/draf/terbit/hold + upload infografis) dan
// konfigurasi Beranda (pengumuman, event yang ditonjolkan,
// novel pilihan member, tampil/urutan section). Tanpa sambutan
// hero dan tanpa materi pilihan: Beranda tidak lagi menampilkan
// welcome/materi, materi hanya di halaman Materi. Semua
// tersimpan server-side lewat API.

import { useEffect, useState } from "react";
import {
  adminGetAkspenHome,
  adminPutAkspenHome,
  type AkspenHomeConfig,
} from "@/lib/akspen";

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
  return (
    <section aria-labelledby="bank-materi" className="aks-admin-glass aks-admin-card rounded-[24px] p-4 sm:p-6">
      <h2 id="bank-materi" className="font-reader text-[22px] font-bold text-ink dark:text-white">Studio Materi</h2>
      <span aria-hidden="true" className="mt-2 block h-[3px] w-12 rounded-full bg-ice" />
      <p className="mt-2.5 text-sm leading-6 text-ink/65 dark:text-white/65">
        Materi ditulis di Studio Materi khusus, seperti editor novel:
        daftar bagian, sisip gambar, pratinjau, lalu terbitkan.
      </p>
      <a href="/studio/materi" className="aks-btn-primary aks-btn-sm mt-4 inline-flex shadow-lift">Buka Studio Materi</a>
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
