"use client";

// Studio Materi AKSPEN RUSA: studio khusus materi seperti
// editor novel, bukan form admin. Daftar materi kayak Karya,
// klik masuk editor full-screen satu artikel utuh (Rizieq,
// 2026-12-25: materi kayak artikel, bukan bagian-bagian kayak
// bab): header pill ringkas yang tidak kepotong di HP (kembali,
// judul truncate, menu ..., satu aksi utama Terbitkan),
// toolbar bawah sisip gambar + hitungan kata, pratinjau artikel.
// Akses hanya Super User, Admin Utama, dan Admin berizin
// can_write_materials; guard server tetap di API.

import { useEffect, useMemo, useRef, useState } from "react";
import { useConfirm } from "@/components/ConfirmDialog";
import Link from "@/components/LocaleLink";
import {
  adminCreateAkspenMaterial,
  adminCreateAkspenMaterialType,
  adminDeleteAkspenMaterial,
  adminDeleteAkspenMaterialType,
  adminListAkspenMaterialTypes,
  adminListAkspenMaterials,
  adminPatchAkspenMaterial,
  adminUploadAkspenMaterialImage,
  fetchMateriAccess,
  materiTypeId,
  materiTypeLabel,
  type AkspenMaterial,
  type AkspenMaterialStatus,
  type AkspenMaterialType,
} from "@/lib/akspen";
import { StudioMateriUjian } from "@/components/StudioMateriUjian";
import { parseMateriArticle } from "@/lib/akspenMateri";
import { ApiError } from "@/lib/api";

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
  /** Tipe dinamis terpilih ("" = tanpa tipe). */
  type_id: string;
  /** Materi lama sudah bertipe: mengosongkan harus terkirim. */
  hadType: boolean;
  summary: string;
  image_url: string;
  level: string;
  duration: string;
  keywords: string;
  status: AkspenMaterialStatus;
  sort_order: number;
  body: string;
};

export function StudioMateriClient() {
  const confirm = useConfirm();
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [materials, setMaterials] = useState<AkspenMaterial[]>([]);
  const [types, setTypes] = useState<AkspenMaterialType[]>([]);
  const [newTypeName, setNewTypeName] = useState("");
  const [typeBusy, setTypeBusy] = useState(false);
  const [typeError, setTypeError] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [menu, setMenu] = useState(false);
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

  const reloadTypes = async () => {
    try {
      setTypes(await adminListAkspenMaterialTypes());
      setTypeError("");
    } catch {
      setTypeError("Daftar tipe materi belum bisa dimuat.");
    }
  };

  useEffect(() => {
    fetchMateriAccess()
      .then((a) => {
        setAllowed(a.can_write_materials);
        if (a.can_write_materials) {
          void reload();
          void reloadTypes();
        }
      })
      .catch(() => setAllowed(false));
  }, []);

  const addType = async () => {
    const name = newTypeName.trim();
    if (!name) { setTypeError("Nama tipe wajib diisi."); return; }
    if (types.some((t) => t.name.toLowerCase() === name.toLowerCase())) {
      setTypeError(`Tipe "${name}" sudah ada.`);
      return;
    }
    setTypeBusy(true); setTypeError("");
    try {
      await adminCreateAkspenMaterialType(name);
      setNewTypeName("");
      await reloadTypes();
    } catch (err) {
      setTypeError(
        err instanceof ApiError &&
          (err.code === "material_type_name_taken" ||
            err.code === "material_type_slug_taken")
          ? `Tipe "${name}" sudah ada.`
          : "Gagal menambah tipe. Coba lagi sebentar.",
      );
    } finally { setTypeBusy(false); }
  };

  const removeType = async (type: AkspenMaterialType) => {
    // Backend menolak hapus tipe yang masih dipakai (409):
    // materi tidak diam-diam jadi tanpa tipe.
    if ((type.material_count ?? 0) > 0) {
      setTypeError(
        `Tipe "${type.name}" masih dipakai ${type.material_count} materi. Pindahkan dulu materinya ke tipe lain, baru tipe ini bisa dihapus.`,
      );
      return;
    }
    if (!await confirm(`Hapus tipe "${type.name}"? Filter halaman Materi ikut berubah.`)) return;
    setTypeBusy(true); setTypeError("");
    try {
      await adminDeleteAkspenMaterialType(type.id);
      await Promise.all([reloadTypes(), reload()]);
    } catch (err) {
      const used =
        err instanceof ApiError && err.code === "material_type_in_use"
          ? Number(err.data.material_count ?? 0)
          : 0;
      setTypeError(
        used > 0
          ? `Tipe "${type.name}" masih dipakai ${used} materi. Pindahkan dulu materinya ke tipe lain, baru tipe ini bisa dihapus.`
          : "Gagal menghapus tipe. Coba lagi sebentar.",
      );
      if (used > 0) void reloadTypes();
    } finally { setTypeBusy(false); }
  };

  const open = (m?: AkspenMaterial) => {
    setDraft(
      m
        ? {
            id: m.id, title: m.title, slug: m.slug, theme: m.theme,
            type_id: materiTypeId(m), hadType: Boolean(materiTypeId(m)),
            summary: m.summary, image_url: m.image_url, level: m.level,
            duration: m.duration, keywords: m.keywords.join(", "),
            status: m.status, sort_order: m.sort_order,
            body: m.body ?? "",
          }
        : {
            title: "", slug: "", theme: "Fondasi",
            type_id: types[0]?.id ?? "", hadType: false,
            summary: "", image_url: "",
            level: "Dasar", duration: "", keywords: "", status: "draft",
            sort_order: 0, body: "",
          },
    );
    setPreview(false); setMeta(false); setMenu(false);
    setNotice(""); setError("");
  };

  const words = useMemo(
    () => (draft ? draft.body.split(/\s+/).filter(Boolean).length : 0),
    [draft],
  );

  const save = async (status?: AkspenMaterialStatus) => {
    if (!draft) return;
    if (!draft.title.trim()) { setMeta(true); setError("Judul materi wajib diisi."); return; }
    setBusy(true); setError("");
    const input = {
      title: draft.title.trim(), slug: draft.slug.trim(), theme: draft.theme.trim(),
      // type_id hanya dikirim bila dipilih atau sedang
      // dikosongkan dari materi yang tadinya bertipe.
      ...(draft.type_id || draft.hadType ? { type_id: draft.type_id } : {}),
      summary: draft.summary.trim(), body: draft.body.trim(),
      image_url: draft.image_url.trim(), level: draft.level.trim(),
      duration: draft.duration.trim(),
      keywords: draft.keywords.split(",").map((k) => k.trim()).filter(Boolean),
      status: status ?? draft.status, sort_order: draft.sort_order,
    };
    try {
      const saved = draft.id
        ? await adminPatchAkspenMaterial(draft.id, input)
        : await adminCreateAkspenMaterial(input);
      setDraft({
        ...draft, id: saved.id, slug: saved.slug, status: saved.status,
        type_id: materiTypeId(saved) || draft.type_id,
        hadType: Boolean(materiTypeId(saved) || draft.type_id),
      });
      setNotice(status === "published" ? "Materi terbit." : "Tersimpan.");
      await reload();
    } catch {
      setError("Gagal menyimpan. Cek judul, isi untuk Terbit, dan slug.");
    } finally { setBusy(false); }
  };

  const insertImage = async (file: File | undefined) => {
    if (!file || !draft) return;
    setBusy(true);
    try {
      const url = await adminUploadAkspenMaterialImage(file);
      const el = bodyRef.current;
      const at = el?.selectionStart ?? draft.body.length;
      const body = `${draft.body.slice(0, at)}\n\n![Gambar materi](${url})\n\n${draft.body.slice(at)}`;
      setDraft({ ...draft, body });
    } catch { setError("Gambar gagal diunggah."); } finally { setBusy(false); }
  };

  // Editor materi kayak editor nulis novel (Rizieq, 2026-12-25):
  // full-screen, header pill, drawer detail, toolbar format
  // bawah, dan SATU scroll rapi di kolom tulis. Scroll halaman
  // di belakang dikunci, textarea tumbuh mengikuti isi (tidak
  // scroll sendiri), jadi scrollbar cuma satu di tepi kanan.
  const editorOpen = draft !== null;
  useEffect(() => {
    if (!editorOpen) return;
    const html = document.documentElement;
    const prevOverflow = html.style.overflow;
    const prevGutter = html.style.scrollbarGutter;
    html.style.overflow = "hidden";
    html.style.scrollbarGutter = "auto";
    return () => {
      html.style.overflow = prevOverflow;
      html.style.scrollbarGutter = prevGutter;
    };
  }, [editorOpen]);

  useEffect(() => {
    const grow = () => {
      const el = bodyRef.current;
      if (!el) return;
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    };
    grow();
    window.addEventListener("resize", grow);
    return () => window.removeEventListener("resize", grow);
  }, [draft?.body, preview, editorOpen]);

  /** Bungkus teks terpilih format inline editor novel (** * __ ~~). */
  const wrapFormat = (before: string, after: string, placeholder: string) => {
    if (!draft || preview) return;
    const el = bodyRef.current;
    const start = el?.selectionStart ?? draft.body.length;
    const end = el?.selectionEnd ?? start;
    const selected = draft.body.slice(start, end) || placeholder;
    const body = `${draft.body.slice(0, start)}${before}${selected}${after}${draft.body.slice(end)}`;
    setDraft({ ...draft, body });
    requestAnimationFrame(() => {
      const ta = bodyRef.current;
      if (!ta) return;
      ta.focus();
      ta.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  };

  /** Sisip blok sendiri (subjudul ## / pemisah ***) di kursor. */
  const insertBlock = (text: string, selectLength = 0) => {
    if (!draft || preview) return;
    const el = bodyRef.current;
    const at = el?.selectionStart ?? draft.body.length;
    const before = draft.body.slice(0, at);
    const after = draft.body.slice(at);
    const lead = before && !before.endsWith("\n\n") ? "\n\n" : "";
    const tail = after && !after.startsWith("\n\n") ? "\n\n" : "";
    setDraft({ ...draft, body: `${before}${lead}${text}${tail}${after}` });
    requestAnimationFrame(() => {
      const ta = bodyRef.current;
      if (!ta) return;
      ta.focus();
      const pos = before.length + lead.length;
      ta.setSelectionRange(pos + text.length - selectLength, pos + text.length);
    });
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

      {/* Kelola tipe materi dinamis (Kepenulisan, Bahasa, …):
          filter halaman Materi dan pilihan tipe di editor
          mengikuti daftar ini. */}
      <section aria-labelledby="tipe-materi-title" className="aks-card aks-card-pad mt-7">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="tipe-materi-title" className="font-reader text-[20px] font-bold text-ink dark:text-white">Tipe Materi</h2>
            <p className="mt-1 max-w-xl text-sm leading-6 text-ink/65 dark:text-white/65">
              Tipe jadi filter di halaman Materi dan statistik di kartu materi. Tambah atau hapus di sini, langsung ikut berubah.
            </p>
          </div>
          <p aria-live="polite" className="text-[13px] font-semibold tabular-nums text-ink/55 dark:text-white/55">
            {`${types.length} tipe`}
          </p>
        </div>
        {types.length === 0 ? (
          <p className="mt-4 text-sm font-medium text-ink/60 dark:text-white/60">
            Belum ada tipe. Tambah tipe pertama, misalnya Kepenulisan atau Bahasa.
          </p>
        ) : (
          <ul className="mt-4 flex flex-wrap gap-2">
            {types.map((type) => (
              <li key={type.id}>
                <span className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-ink/10 bg-white/70 py-1 pl-4 pr-1.5 text-[13px] font-semibold text-ink/80 backdrop-blur dark:border-white/10 dark:bg-graphite-surface/70 dark:text-white/85">
                  {type.name}
                  {(type.material_count ?? 0) > 0 ? (
                    <span className="tabular-nums text-ink/50 dark:text-white/50">
                      {`· ${type.material_count} materi`}
                    </span>
                  ) : null}
                  <button
                    type="button"
                    disabled={typeBusy}
                    onClick={() => void removeType(type)}
                    aria-label={`Hapus tipe ${type.name}`}
                    className="flex h-9 w-9 items-center justify-center rounded-full text-base leading-none text-ink/50 transition hover:bg-danger-soft hover:text-danger disabled:opacity-50 dark:text-white/50"
                  >
                    ×
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
        <form
          className="mt-4 flex max-w-xl flex-wrap items-end gap-2"
          onSubmit={(e) => { e.preventDefault(); void addType(); }}
        >
          <label className="min-w-[220px] flex-1">
            <span className="aks-label">Tipe baru</span>
            <input
              className="aks-input"
              value={newTypeName}
              onChange={(e) => setNewTypeName(e.target.value)}
              placeholder="Contoh: Kepenulisan, Bahasa…"
              maxLength={60}
            />
          </label>
          <button type="submit" disabled={typeBusy || !newTypeName.trim()} className="aks-btn-primary disabled:opacity-60">
            + Tambah Tipe
          </button>
        </form>
        {typeError ? <p role="alert" className="mt-3 text-sm font-semibold text-danger">{typeError}</p> : null}
      </section>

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
                <span className="text-[12px] font-semibold text-ink/55 dark:text-white/55">{[m.theme, materiTypeLabel(m), STATUS_LABEL[m.status]].filter(Boolean).join(" · ")}</span>
              </button>
              <button type="button" className="mt-1 text-[12px] font-semibold text-danger" onClick={async () => { if (await confirm(`Hapus materi "${m.title}"?`)) { await adminDeleteAkspenMaterial(m.id); await reload(); } }}>Hapus</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-[#f7f9fc] text-ink dark:bg-graphite dark:text-white">
      {/* Header pill ringkas: kembali, judul truncate, menu ...,
          satu aksi utama Terbitkan. Semua muat di HP 320px,
          tidak ada label kepotong di kanan. */}
      <header className="relative z-30 mx-auto shrink-0 mt-3 flex w-[calc(100vw-1.5rem)] max-w-[980px] items-center gap-1 rounded-full border border-ink/10 bg-white/75 py-1.5 pl-1.5 pr-1.5 shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite-raised/80 sm:gap-2 sm:pl-2 sm:pr-2">
        <button
          type="button"
          aria-label="Kembali ke daftar materi"
          onClick={() => { setDraft(null); void reload(); }}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-lg font-bold text-ink/70 transition hover:bg-ink/5 hover:text-ice-deep dark:text-white/70 dark:hover:bg-white/5 dark:hover:text-ice-bright"
        >
          ←
        </button>
        <span className="min-w-0 flex-1 truncate text-sm font-bold">
          {draft.title || "Materi baru"}
        </span>
        <span className="hidden shrink-0 text-[12px] font-semibold tabular-nums text-ink/50 dark:text-white/50 sm:inline">
          {`${words} kata · ${STATUS_LABEL[draft.status]}`}
        </span>
        <button
          type="button"
          aria-label="Menu materi"
          aria-haspopup="menu"
          aria-expanded={menu}
          onClick={() => setMenu(!menu)}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-lg font-bold text-ink/70 transition hover:bg-ink/5 hover:text-ice-deep dark:text-white/70 dark:hover:bg-white/5 dark:hover:text-ice-bright"
        >
          ⋯
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void save("published")}
          className="shrink-0 rounded-full bg-ice-calm px-4 py-2.5 text-sm font-bold text-white shadow-lift transition hover:brightness-110 disabled:opacity-60"
        >
          Terbitkan
        </button>
        {menu ? (
          <>
            <button
              type="button"
              aria-label="Tutup menu"
              className="fixed inset-0 z-10 cursor-default"
              onClick={() => setMenu(false)}
            />
            <div
              role="menu"
              className="aks-panel-in absolute right-2 top-[calc(100%+0.5rem)] z-30 w-52 overflow-hidden rounded-[20px] border border-ink/10 bg-white p-1.5 shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite-raised/95"
            >
              {[
                { label: "Detail materi", run: () => setMeta(!meta) },
                { label: preview ? "Kembali menulis" : "Pratinjau artikel", run: () => setPreview(!preview) },
                { label: "Simpan draf", run: () => void save("draft") },
              ].map((item) => (
                <button
                  key={item.label}
                  type="button"
                  role="menuitem"
                  disabled={busy}
                  onClick={() => { setMenu(false); item.run(); }}
                  className="block w-full rounded-full px-3.5 py-2.5 text-left text-sm font-semibold transition hover:bg-ice-soft hover:text-ice-deep dark:hover:bg-ice/15 dark:hover:text-ice-bright"
                >
                  {item.label}
                </button>
              ))}
              <p className="px-3.5 pb-2 pt-1 text-[12px] font-semibold tabular-nums text-ink/50 dark:text-white/50 sm:hidden">
                {`${words} kata · ${STATUS_LABEL[draft.status]}`}
              </p>
            </div>
          </>
        ) : null}
      </header>
      <p className="mx-auto mt-2 shrink-0 rounded-full bg-white/80 px-3 py-1 text-[12px] font-semibold tabular-nums text-ink/60 shadow-sm backdrop-blur dark:bg-graphite-raised/90 dark:text-white/60 sm:hidden">{`${words} kata · ${STATUS_LABEL[draft.status]}`}</p>
      {notice ? <p role="status" className="mx-auto mt-2 rounded-full bg-success-soft px-3 py-1 text-[12px] font-bold text-success">{notice}</p> : null}
      {error ? <p role="alert" className="mx-auto mt-2 rounded-full bg-danger-soft px-3 py-1 text-[12px] font-bold text-danger">{error}</p> : null}

      <div className="relative flex min-h-0 w-full flex-1 overflow-hidden">
        {meta ? (
          <aside className="aks-panel-in absolute right-[max(0.75rem,calc(50vw_-_490px))] top-3 z-10 max-h-[calc(100%-1.5rem)] w-[min(86vw,340px)] space-y-3 overflow-y-auto overscroll-contain rounded-[24px] border border-ink/10 bg-white/90 p-4 shadow-lift backdrop-blur-xl dark:border-white/10 dark:bg-graphite-raised/95">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-reader text-[18px] font-bold">Detail Materi</h2>
              <button
                type="button"
                aria-label="Tutup detail materi"
                onClick={() => setMeta(false)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink/60 transition hover:bg-ink/5 hover:text-ink dark:text-white/60 dark:hover:bg-white/5 dark:hover:text-white"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-5 w-5">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
            {([
              ["Judul", "title"], ["Tema", "theme"], ["Level", "level"], ["Durasi baca", "duration"], ["Kata kunci (pisah koma)", "keywords"],
            ] as const).map(([label, key]) => (
              <label key={key} className="block"><span className="aks-label">{label}</span>
                <input className="aks-input" value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} /></label>
            ))}
            <label className="block"><span className="aks-label">Tipe Materi</span>
              <select className="aks-input" value={draft.type_id} onChange={(e) => setDraft({ ...draft, type_id: e.target.value })}>
                <option value="">Tanpa Tipe</option>
                {draft.type_id && !types.some((t) => t.id === draft.type_id) ? (
                  <option value={draft.type_id}>Tipe saat ini</option>
                ) : null}
                {types.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
              <span className="mt-1 block text-[12px] leading-5 text-ink/55 dark:text-white/55">
                Pilihan mengikuti daftar Tipe Materi di halaman daftar Studio Materi.
              </span></label>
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

        {/* Satu-satunya scroll editor: selebar layar, scrollbar
            di tepi kanan; kolom tulisnya yang dibatasi 720. */}
        <main className="min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain">
         <div className="mx-auto w-full max-w-[720px] px-5 pb-32 pt-5 sm:pt-8">
          <input
            aria-label="Judul materi"
            value={draft.title}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            className="w-full bg-transparent text-center font-reader text-[26px] font-bold leading-tight outline-none sm:text-[30px]"
            placeholder="Judul materi"
          />
          {preview ? (
            <article className="mt-6 font-reader text-[18px] leading-8">
              {parseMateriArticle(draft.body).map((block, i) =>
                block.type === "heading" ? (
                  <h2 key={i} className="mb-4 mt-10 text-[24px] font-bold leading-snug first:mt-0">{block.text}</h2>
                ) : block.type === "image" ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img key={i} src={block.url} alt={block.alt} className="mx-auto my-6 w-full rounded-[18px]" />
                ) : block.type === "list" ? (
                  block.ordered ? (
                    <ol key={i} className="mb-5 list-decimal space-y-2 pl-6">{block.items.map((item, j) => <li key={j}>{item}</li>)}</ol>
                  ) : (
                    <ul key={i} className="mb-5 list-disc space-y-2 pl-6">{block.items.map((item, j) => <li key={j}>{item}</li>)}</ul>
                  )
                ) : block.type === "quote" ? (
                  <blockquote key={i} className="mb-5 border-l-4 border-ice-calm/50 pl-4 italic">{block.text}</blockquote>
                ) : (
                  <p key={i} className="mb-5 text-justify indent-8">{block.text}</p>
                ),
              )}
            </article>
          ) : (
            <textarea
              ref={bodyRef}
              aria-label="Isi artikel materi"
              value={draft.body}
              onChange={(e) => setDraft({ ...draft, body: e.target.value })}
              placeholder={"Tulis artikel materi di sini…\n\nPakai toolbar bawah buat tebal, miring, subjudul, dan sisip gambar."}
              className="mt-6 min-h-[55vh] w-full resize-none overflow-hidden bg-transparent font-reader text-[18px] leading-8 outline-none"
            />
          )}

          {/* Ujian per materi: Tes Pemahaman + Praktik, nempel
              di bawah artikel seperti tampilnya ke member. */}
          {draft.id ? (
            <StudioMateriUjian materialId={draft.id} />
          ) : (
            <p className="mt-12 rounded-[24px] border border-dashed border-ink/15 bg-white/50 p-5 text-center text-sm font-semibold leading-6 text-ink/60 backdrop-blur dark:border-white/15 dark:bg-white/[0.04] dark:text-white/60">
              Simpan materi ini dulu, baru Tes Pemahaman dan Praktiknya bisa diatur di sini.
            </p>
          )}
         </div>
        </main>
      </div>

      {/* Toolbar bawah melayang kayak editor novel: format
          inline, subjudul, pemisah, sisip gambar, drawer detail,
          pratinjau, hitungan kata. Ikon saja di HP biar muat. */}
      <footer className="mx-auto mb-[max(1rem,env(safe-area-inset-bottom))] flex w-auto max-w-[calc(100vw-1.5rem)] items-center gap-0.5 overflow-x-auto rounded-full border border-ink/10 bg-white/80 p-1.5 shadow-lift backdrop-blur-xl [scrollbar-width:none] dark:border-white/10 dark:bg-graphite-raised/85 [&::-webkit-scrollbar]:hidden">
        {!preview ? (
          <>
            {([
              { label: "Tebal", glyph: "B", cls: "font-black", run: () => wrapFormat("**", "**", "teks tebal") },
              { label: "Miring", glyph: "I", cls: "font-reader italic font-bold", run: () => wrapFormat("*", "*", "teks miring") },
              { label: "Garis bawah", glyph: "U", cls: "font-bold underline underline-offset-4", run: () => wrapFormat("__", "__", "teks bergaris bawah") },
              { label: "Coret", glyph: "S", cls: "font-bold line-through", run: () => wrapFormat("~~", "~~", "teks dicoret") },
            ] as const).map((b) => (
              <button
                key={b.label}
                type="button"
                aria-label={b.label}
                title={b.label}
                onMouseDown={(e) => e.preventDefault()}
                onClick={b.run}
                className={`flex h-11 w-10 shrink-0 items-center justify-center rounded-full text-[15px] text-ink/75 transition hover:bg-ice-soft hover:text-ice-deep dark:text-white/75 dark:hover:bg-ice/15 dark:hover:text-ice-bright ${b.cls}`}
              >
                {b.glyph}
              </button>
            ))}
            <span aria-hidden="true" className="h-5 w-px shrink-0 bg-ink/10 dark:bg-white/10" />
            <button
              type="button"
              aria-label="Sisip subjudul"
              title="Sisip subjudul"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertBlock("## Subjudul", "Subjudul".length)}
              className="flex h-11 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-bold text-ink/75 transition hover:bg-ice-soft hover:text-ice-deep dark:text-white/75 dark:hover:bg-ice/15 dark:hover:text-ice-bright"
            >
              <span aria-hidden="true" className="font-reader text-[16px] font-black leading-none">H</span>
              <span className="hidden sm:inline">Subjudul</span>
            </button>
            <button
              type="button"
              aria-label="Sisip pemisah"
              title="Sisip pemisah"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertBlock("***")}
              className="flex h-11 w-10 shrink-0 items-center justify-center rounded-full text-[15px] font-bold tracking-[0.2em] text-ink/75 transition hover:bg-ice-soft hover:text-ice-deep dark:text-white/75 dark:hover:bg-ice/15 dark:hover:text-ice-bright"
            >
              <span aria-hidden="true">•••</span>
            </button>
            <button type="button" aria-label="Daftar poin" title="Daftar poin" onMouseDown={(e) => e.preventDefault()} onClick={() => insertBlock("- Poin pertama\n- Poin kedua", "Poin pertama".length)} className="flex h-11 w-10 shrink-0 items-center justify-center rounded-full text-[15px] font-bold text-ink/75 transition hover:bg-ice-soft hover:text-ice-deep dark:text-white/75 dark:hover:bg-ice/15 dark:hover:text-ice-bright">☰</button>
            <button type="button" aria-label="Daftar nomor" title="Daftar nomor" onMouseDown={(e) => e.preventDefault()} onClick={() => insertBlock("1. Langkah pertama\n2. Langkah kedua", "Langkah pertama".length)} className="flex h-11 w-10 shrink-0 items-center justify-center rounded-full text-[13px] font-bold text-ink/75 transition hover:bg-ice-soft hover:text-ice-deep dark:text-white/75 dark:hover:bg-ice/15 dark:hover:text-ice-bright">1.</button>
            <button type="button" aria-label="Kutipan" title="Kutipan" onMouseDown={(e) => e.preventDefault()} onClick={() => insertBlock("> Kutipan", "Kutipan".length)} className="flex h-11 w-10 shrink-0 items-center justify-center rounded-full font-reader text-[18px] font-bold text-ink/75 transition hover:bg-ice-soft hover:text-ice-deep dark:text-white/75 dark:hover:bg-ice/15 dark:hover:text-ice-bright">”</button>
            <label
              title="Sisip gambar"
              className="flex h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-[13px] font-bold text-ink/75 transition hover:bg-ice-soft hover:text-ice-deep dark:text-white/75 dark:hover:bg-ice/15 dark:hover:text-ice-bright"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
                <rect x="3" y="5" width="18" height="14" rx="2" />
                <circle cx="9" cy="10" r="1.6" />
                <path d="m4 18 5-5 3 3 3-3 5 5" />
              </svg>
              <span className="hidden sm:inline">Sisip Gambar</span>
              <input type="file" accept="image/*" className="hidden" onChange={(e) => void insertImage(e.target.files?.[0])} />
            </label>
            <span aria-hidden="true" className="h-5 w-px shrink-0 bg-ink/10 dark:bg-white/10" />
          </>
        ) : null}
        <button
          type="button"
          aria-label="Detail materi"
          aria-pressed={meta}
          title="Detail materi"
          onClick={() => setMeta(!meta)}
          className={`flex h-11 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-bold transition ${
            meta
              ? "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
              : "text-ink/75 hover:bg-ice-soft hover:text-ice-deep dark:text-white/75 dark:hover:bg-ice/15 dark:hover:text-ice-bright"
          }`}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-5 w-5">
            <path d="M5 7h9M18 7h1M5 12h3M12 12h7M5 17h11M20 17h-1" />
            <circle cx="16" cy="7" r="2" />
            <circle cx="10" cy="12" r="2" />
            <circle cx="18" cy="17" r="2" />
          </svg>
          <span className="hidden md:inline">Detail</span>
        </button>
        <button
          type="button"
          aria-label={preview ? "Kembali menulis" : "Pratinjau artikel"}
          aria-pressed={preview}
          title={preview ? "Kembali menulis" : "Pratinjau artikel"}
          onClick={() => setPreview(!preview)}
          className={`flex h-11 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-bold transition ${
            preview
              ? "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
              : "text-ink/75 hover:bg-ice-soft hover:text-ice-deep dark:text-white/75 dark:hover:bg-ice/15 dark:hover:text-ice-bright"
          }`}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
            <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
          <span className="hidden md:inline">{preview ? "Menulis" : "Pratinjau"}</span>
        </button>
        <span aria-hidden="true" className="hidden h-5 w-px shrink-0 bg-ink/10 dark:bg-white/10 min-[480px]:block" />
        <span className="hidden whitespace-nowrap px-2 text-[12px] font-semibold tabular-nums text-ink/55 dark:text-white/55 min-[480px]:inline">
          {`${words} kata`}
        </span>
      </footer>
    </div>
  );
}
