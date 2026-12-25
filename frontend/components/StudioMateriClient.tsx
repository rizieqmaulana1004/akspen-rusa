"use client";

// Studio Materi AKSPEN RUSA: studio khusus materi seperti
// editor novel, bukan form admin. Daftar materi kayak Karya,
// klik masuk editor full-screen (drawer daftar bagian, header
// pill, Terbitkan teks, toolbar bawah, sisip gambar, tambah
// bagian, pratinjau). Akses hanya Super User, Admin Utama, dan
// Admin berizin can_write_materials; guard server tetap di API.

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  adminCreateAkspenMaterial,
  adminDeleteAkspenMaterial,
  adminListAkspenMaterials,
  adminPatchAkspenMaterial,
  adminUploadAkspenMaterialImage,
  fetchMateriAccess,
  type AkspenMaterial,
  type AkspenMaterialStatus,
} from "@/lib/akspen";
import { parseMateriImageLine } from "@/lib/akspenMateri";

type Section = { title: string; body: string };

function parseSections(body: string): Section[] {
  const sections: Section[] = [];
  let current: Section | null = null;
  for (const line of body.split("\n")) {
    const heading = /^##\s+(.+)$/.exec(line.trim());
    if (heading) {
      if (current) sections.push(current);
      current = { title: heading[1].trim(), body: "" };
    } else {
      if (!current) current = { title: "Pengantar", body: "" };
      current.body += (current.body ? "\n" : "") + line;
    }
  }
  if (current && (current.body.trim() || sections.length === 0)) sections.push(current);
  if (sections.length === 0) sections.push({ title: "Bagian 1", body: "" });
  return sections.map((s) => ({ title: s.title, body: s.body.trim() }));
}

function serializeSections(sections: Section[]): string {
  return sections
    .map((s) => `## ${s.title.trim() || "Tanpa judul"}\n\n${s.body.trim()}`)
    .join("\n\n");
}

const STATUS_LABEL: Record<AkspenMaterialStatus, string> = {
  draft: "Draf",
  published: "Terbit",
  hold: "Segera",
};

type Draft = {
  id?: string;
  title: string;
  slug: string;
  theme: string;
  summary: string;
  image_url: string;
  level: string;
  duration: string;
  keywords: string;
  status: AkspenMaterialStatus;
  sort_order: number;
  sections: Section[];
};

export function StudioMateriClient() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [materials, setMaterials] = useState<AkspenMaterial[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [active, setActive] = useState(0);
  const [drawer, setDrawer] = useState(false);
  const [meta, setMeta] = useState(false);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  const reload = async () => {
    try {
      setMaterials(await adminListAkspenMaterials());
    } catch {
      setError("Daftar materi belum bisa dimuat.");
    }
  };

  useEffect(() => {
    fetchMateriAccess()
      .then((a) => {
        setAllowed(a.can_write_materials);
        if (a.can_write_materials) void reload();
      })
      .catch(() => setAllowed(false));
  }, []);

  const open = (m?: AkspenMaterial) => {
    setDraft(
      m
        ? {
            id: m.id, title: m.title, slug: m.slug, theme: m.theme,
            summary: m.summary, image_url: m.image_url, level: m.level,
            duration: m.duration, keywords: m.keywords.join(", "),
            status: m.status, sort_order: m.sort_order,
            sections: parseSections(m.body ?? ""),
          }
        : {
            title: "", slug: "", theme: "Fondasi", summary: "", image_url: "",
            level: "Dasar", duration: "", keywords: "", status: "draft",
            sort_order: 0, sections: [{ title: "Pengantar", body: "" }],
          },
    );
    setActive(0); setPreview(false); setMeta(false); setDrawer(false);
    setNotice(""); setError("");
  };

  const section = draft?.sections[Math.min(active, draft.sections.length - 1)];
  const words = useMemo(
    () => (draft ? serializeSections(draft.sections).split(/\s+/).filter(Boolean).length : 0),
    [draft],
  );

  const save = async (status?: AkspenMaterialStatus) => {
    if (!draft) return;
    if (!draft.title.trim()) { setMeta(true); setError("Judul materi wajib diisi."); return; }
    setBusy(true); setError("");
    const input = {
      title: draft.title.trim(), slug: draft.slug.trim(), theme: draft.theme.trim(),
      summary: draft.summary.trim(), body: serializeSections(draft.sections),
      image_url: draft.image_url.trim(), level: draft.level.trim(),
      duration: draft.duration.trim(),
      keywords: draft.keywords.split(",").map((k) => k.trim()).filter(Boolean),
      status: status ?? draft.status, sort_order: draft.sort_order,
    };
    try {
      const saved = draft.id
        ? await adminPatchAkspenMaterial(draft.id, input)
        : await adminCreateAkspenMaterial(input);
      setDraft({ ...draft, id: saved.id, slug: saved.slug, status: saved.status });
      setNotice(status === "published" ? "Materi terbit." : "Tersimpan.");
      await reload();
    } catch {
      setError("Gagal menyimpan. Cek judul, isi untuk Terbit, dan slug.");
    } finally { setBusy(false); }
  };

  const insertImage = async (file: File | undefined) => {
    if (!file || !draft || !section) return;
    setBusy(true);
    try {
      const url = await adminUploadAkspenMaterialImage(file);
      const el = bodyRef.current;
      const at = el?.selectionStart ?? section.body.length;
      const body = `${section.body.slice(0, at)}\n\n![Gambar materi](${url})\n\n${section.body.slice(at)}`;
      setDraft({ ...draft, sections: draft.sections.map((s, i) => (i === active ? { ...s, body } : s)) });
    } catch { setError("Gambar gagal diunggah."); } finally { setBusy(false); }
  };

  if (allowed === null) return <p className="py-16 text-center text-sm font-semibold text-ink/60 dark:text-white/60">Memuat Studio Materi…</p>;
  if (!allowed) return (
    <div className="aks-card aks-card-pad mx-auto my-16 max-w-md text-center">
      <h1 className="font-reader text-[24px] font-bold text-ink dark:text-white">Studio Materi</h1>
      <p className="mt-2 text-sm leading-6 text-ink/65 dark:text-white/65">Studio ini hanya untuk Super User, Admin Utama, dan Admin yang diberi akses nulis materi.</p>
      <Link href="/" className="aks-btn-secondary aks-btn-sm mt-4 inline-flex">Kembali ke Beranda</Link>
    </div>
  );

  if (!draft) return (
    <div className="w-full py-6 sm:py-10">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="aks-kicker">AKSPEN RUSA · Studio Materi</p>
          <h1 className="aks-section-title mt-1.5 text-[32px] sm:text-[38px]">Materi Saya</h1>
          <span aria-hidden="true" className="mt-2.5 block h-[2px] w-14 rounded-full bg-ice" />
        </div>
        <button type="button" className="aks-btn-primary shadow-lift" onClick={() => open()}>+ Materi Baru</button>
      </header>
      {error ? <p role="alert" className="mt-4 text-sm font-semibold text-danger">{error}</p> : null}
      {materials.length === 0 ? (
        <div className="aks-card aks-card-pad mt-8 text-center text-sm text-ink/65 dark:text-white/65">Belum ada materi. Klik Materi Baru untuk menulis.</div>
      ) : (
        <ul className="aks-stagger mt-7 grid grid-cols-2 gap-x-4 gap-y-6 min-[480px]:grid-cols-3 sm:grid-cols-4 lg:grid-cols-5">
          {materials.map((m) => (
            <li key={m.id} className="min-w-0">
              <button type="button" onClick={() => open(m)} className="group block w-full text-left">
                <span className="block overflow-hidden rounded-[18px] border border-ink/10 bg-navy shadow-lift dark:border-white/10">
                  {m.image_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={m.image_url} alt="" className="aspect-[2/3] w-full object-cover transition duration-300 group-hover:scale-[1.03]" />
                  ) : (
                    <span className="flex aspect-[2/3] w-full items-center justify-center p-4 text-center font-reader text-[18px] font-bold text-white">{m.title}</span>
                  )}
                </span>
                <span className="mt-2 block truncate text-sm font-bold text-ink dark:text-white">{m.title}</span>
                <span className="text-[12px] font-semibold text-ink/55 dark:text-white/55">{m.theme} · {STATUS_LABEL[m.status]}</span>
              </button>
              <button type="button" className="mt-1 text-[12px] font-semibold text-danger" onClick={async () => { if (window.confirm(`Hapus materi "${m.title}"?`)) { await adminDeleteAkspenMaterial(m.id); await reload(); } }}>Hapus</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-[#f7f9fc] text-ink dark:bg-graphite dark:text-white">
      <header className="mx-auto mt-3 flex w-[min(96vw,980px)] items-center gap-2 rounded-full border border-ink/10 bg-white/75 py-2 pl-2 pr-3 shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite-raised/80">
        <button type="button" aria-label="Daftar bagian" onClick={() => setDrawer(!drawer)} className="aks-btn-ghost aks-btn-sm">☰</button>
        <button type="button" onClick={() => { setDraft(null); void reload(); }} className="truncate text-sm font-bold">{draft.title || "Materi baru"}</button>
        <span className="hidden text-[12px] font-semibold text-ink/50 dark:text-white/50 sm:inline">{words} kata · {STATUS_LABEL[draft.status]}</span>
        <span className="ml-auto flex items-center gap-1">
          <button type="button" className="aks-btn-ghost aks-btn-sm" onClick={() => setMeta(!meta)}>Detail</button>
          <button type="button" className="aks-btn-ghost aks-btn-sm" onClick={() => setPreview(!preview)}>{preview ? "Tulis" : "Pratinjau"}</button>
          <button type="button" disabled={busy} className="aks-btn-ghost aks-btn-sm" onClick={() => void save("draft")}>Simpan Draf</button>
          <button type="button" disabled={busy} className="px-2 text-sm font-bold text-ice-deep dark:text-ice-bright" onClick={() => void save("published")}>Terbitkan</button>
        </span>
      </header>
      {notice ? <p role="status" className="mx-auto mt-2 rounded-full bg-success-soft px-3 py-1 text-[12px] font-bold text-success">{notice}</p> : null}
      {error ? <p role="alert" className="mx-auto mt-2 rounded-full bg-danger-soft px-3 py-1 text-[12px] font-bold text-danger">{error}</p> : null}

      <div className="relative mx-auto flex w-full max-w-[980px] flex-1 overflow-hidden">
        {drawer ? (
          <aside className="aks-panel-in absolute inset-y-3 left-3 z-10 w-[min(78vw,300px)] overflow-auto rounded-[24px] border border-ink/10 bg-white/85 p-3 shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite-raised/90">
            <p className="px-2 pb-2 text-[12px] font-bold uppercase tracking-[0.06em] text-ink/50 dark:text-white/50">Bagian Materi</p>
            {draft.sections.map((s, i) => (
              <button key={i} type="button" onClick={() => { setActive(i); setDrawer(false); }} className={`block w-full truncate rounded-full px-3 py-2.5 text-left text-sm font-semibold transition ${i === active ? "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright" : "hover:bg-ink/5 dark:hover:bg-white/5"}`}>
                {i + 1}. {s.title || "Tanpa judul"}
              </button>
            ))}
            <button type="button" className="aks-btn-secondary aks-btn-sm mt-3 w-full" onClick={() => { setDraft({ ...draft, sections: [...draft.sections, { title: `Bagian ${draft.sections.length + 1}`, body: "" }] }); setActive(draft.sections.length); setDrawer(false); }}>+ Tambah Bagian</button>
          </aside>
        ) : null}

        {meta ? (
          <aside className="aks-panel-in absolute inset-y-3 right-3 z-10 w-[min(86vw,340px)] space-y-3 overflow-auto rounded-[24px] border border-ink/10 bg-white/90 p-4 shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite-raised/95">
            <h2 className="font-reader text-[18px] font-bold">Detail Materi</h2>
            {([
              ["Judul", "title"], ["Tema", "theme"], ["Level", "level"], ["Durasi baca", "duration"], ["Kata kunci (pisah koma)", "keywords"],
            ] as const).map(([label, key]) => (
              <label key={key} className="block"><span className="aks-label">{label}</span>
                <input className="aks-input" value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} /></label>
            ))}
            <label className="block"><span className="aks-label">Ringkasan</span>
              <textarea className="aks-input" rows={3} value={draft.summary} onChange={(e) => setDraft({ ...draft, summary: e.target.value })} /></label>
            <label className="block"><span className="aks-label">Status</span>
              <select className="aks-input" value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value as AkspenMaterialStatus })}>
                <option value="draft">Draf</option><option value="published">Terbit</option><option value="hold">Segera</option>
              </select></label>
            {draft.image_url ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={draft.image_url} alt="" className="aspect-[2/3] w-28 rounded-[14px] object-cover" /> : null}
            <label className="block"><span className="aks-label">Cover / infografis</span>
              <input className="aks-input" type="file" accept="image/*" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setDraft({ ...draft, image_url: await adminUploadAkspenMaterialImage(f) }); }} /></label>
          </aside>
        ) : null}

        <main className="mx-auto w-full max-w-[720px] overflow-auto px-5 pb-32 pt-8">
          <input aria-label="Judul bagian" value={section?.title ?? ""} onChange={(e) => setDraft({ ...draft, sections: draft.sections.map((s, i) => i === active ? { ...s, title: e.target.value } : s) })} className="w-full bg-transparent text-center font-reader text-[28px] font-bold outline-none" placeholder="Judul bagian" />
          {preview ? (
            <article className="mt-6 space-y-5 font-reader text-[18px] leading-8">
              {(section?.body ?? "").split(/\n\s*\n/).filter(Boolean).map((p, i) => {
                const img = parseMateriImageLine(p.trim());
                return img && img.type === "image"
                  ? /* eslint-disable-next-line @next/next/no-img-element */ <img key={i} src={img.url} alt={img.alt} className="mx-auto rounded-[18px]" />
                  : <p key={i} className="text-justify indent-8">{p}</p>;
              })}
            </article>
          ) : (
            <textarea ref={bodyRef} aria-label="Isi bagian" value={section?.body ?? ""} onChange={(e) => setDraft({ ...draft, sections: draft.sections.map((s, i) => i === active ? { ...s, body: e.target.value } : s) })} placeholder="Tulis materi di sini…" className="mt-6 min-h-[55vh] w-full resize-none bg-transparent font-reader text-[18px] leading-8 outline-none" />
          )}
        </main>
      </div>

      <footer className="mx-auto mb-4 flex items-center gap-1 rounded-full border border-ink/10 bg-white/80 p-1.5 shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite-raised/85">
        <button type="button" className="aks-btn-ghost aks-btn-sm" disabled={active === 0} onClick={() => setActive(active - 1)}>← Bagian</button>
        <label className="aks-btn-ghost aks-btn-sm cursor-pointer">Sisip Gambar<input type="file" accept="image/*" className="hidden" onChange={(e) => void insertImage(e.target.files?.[0])} /></label>
        <button type="button" className="aks-btn-ghost aks-btn-sm" onClick={() => { setDraft({ ...draft, sections: [...draft.sections, { title: `Bagian ${draft.sections.length + 1}`, body: "" }] }); setActive(draft.sections.length); }}>+ Bagian</button>
        <button type="button" className="aks-btn-ghost aks-btn-sm" disabled={active >= draft.sections.length - 1} onClick={() => setActive(active + 1)}>Bagian →</button>
      </footer>
    </div>
  );
}
