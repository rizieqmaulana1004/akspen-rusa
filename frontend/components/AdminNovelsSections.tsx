"use client";

// Panel Admin AKSPEN RUSA: pengelolaan Novel + Section Beranda
// (Rizieq, 2026-12-25: novel seed Peringkat 10 Teratas "gak bisa
// di hapus dari panel admin", "pengelolaan section juga harusnya").
// Novel: daftar semua, sembunyikan/tampilkan (takedown/restore),
// hapus permanen dengan konfirmasi. Beranda satu panel
// (Rizieq, 2026-12-26: Konfigurasi Beranda + Section Beranda
// digabung, jangan dobel): teks pengumuman + section (pilih
// isi materi/tools/praktik/dll, urutan, tampil/sembunyi).
// Guard server admin.

import { useCallback, useEffect, useState } from "react";
import { ApiError, authFetch } from "@/lib/api";
import {
  adminCreateHomeSection,
  adminDeleteHomeSection,
  adminListHomeSections,
  adminMoveHomeSection,
  adminUpdateHomeSection,
  type HomeSectionConfig,
} from "@/lib/api";
import { useConfirm } from "@/components/ConfirmDialog";
import { AdminSelect, AdminSheet } from "@/components/AdminUi";
import {
  adminGetAkspenHome,
  adminPutAkspenHome,
  fetchAkspenMaterials,
  type AkspenHomeConfig,
} from "@/lib/akspen";
import { TOOL_OPTIONS } from "@/lib/toolsList";

interface AdminNovel {
  slug: string;
  title: string;
  author_name: string;
  genre: string;
  status: string;
  is_public: boolean;
  takedown_at: string | null;
  reads_count: number;
  published_chapters: number;
}

function pesanError(err: unknown, cadangan: string): string {
  if (err instanceof ApiError && err.message && err.message !== err.code)
    return err.message;
  if (err instanceof TypeError)
    return "Tidak dapat terhubung ke server. Periksa koneksimu lalu coba lagi.";
  return cadangan;
}

const btn =
  "inline-flex min-h-[44px] items-center justify-center rounded-full px-3.5 text-[13px] font-bold ring-1 ring-inset transition-colors disabled:opacity-50";
const btnNetral = `${btn} bg-white/70 text-ink/70 ring-ink/10 hover:text-ink dark:bg-white/[0.08] dark:text-white/70 dark:ring-white/15 dark:hover:text-white`;
const btnBahaya = `${btn} bg-danger-soft text-danger ring-danger/25 hover:bg-danger hover:text-white dark:bg-danger/15 dark:text-danger-bright dark:ring-danger/30`;

function Kotak({
  judul,
  keterangan,
  error,
  notice,
  children,
}: {
  judul: string;
  keterangan: string;
  error: string;
  notice: string;
  children: React.ReactNode;
}) {
  return (
    <section className="aks-admin-glass aks-admin-card rounded-[24px] p-4 sm:p-6">
      <h2 className="font-reader text-[22px] font-bold leading-tight text-ink dark:text-white">
        {judul}
      </h2>
      <span aria-hidden="true" className="mt-2 block h-[3px] w-12 rounded-full bg-ice" />
      <p className="mt-2.5 line-clamp-2 text-sm leading-6 text-ink/65 dark:text-white/65">{keterangan}</p>
      {error ? (
        <p role="alert" className="mt-4 rounded-2xl bg-danger-soft px-4 py-3 text-sm font-semibold text-danger dark:bg-danger/15 dark:text-danger-bright">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="mt-4 rounded-2xl bg-success-soft px-4 py-3 text-sm font-semibold text-success dark:bg-success/15 dark:text-success-bright">
          {notice}
        </p>
      ) : null}
      <div className="mt-5">{children}</div>
    </section>
  );
}

export function AdminNovels() {
  const confirm = useConfirm();
  const [novels, setNovels] = useState<AdminNovel[] | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");

  const muat = useCallback(async () => {
    try {
      const data = await authFetch<{ novels: AdminNovel[] }>(
        "/api/v1/admin/novels?limit=200",
      );
      setNovels(data.novels ?? []);
      setError("");
    } catch (err) {
      setError(pesanError(err, "Daftar novel gagal dimuat."));
      setNovels([]);
    }
  }, []);

  useEffect(() => {
    void muat();
  }, [muat]);

  async function aksi(novel: AdminNovel, kind: "sembunyi" | "tampil" | "hapus") {
    if (kind === "hapus") {
      const ok = await confirm(
        `Hapus novel "${novel.title}" permanen? Semua bab dan komentarnya ikut terhapus dan tidak bisa dikembalikan.`,
        { title: "Hapus Novel?", destructive: true, confirmLabel: "Hapus Permanen" },
      );
      if (!ok) return;
    }
    setBusy(novel.slug);
    setError("");
    setNotice("");
    try {
      if (kind === "hapus") {
        await authFetch(`/api/v1/admin/novels/${encodeURIComponent(novel.slug)}`, {
          method: "DELETE",
        });
        setNovels((prev) => (prev ?? []).filter((n) => n.slug !== novel.slug));
        setNotice(`Novel "${novel.title}" sudah dihapus.`);
      } else {
        await authFetch(
          `/api/v1/admin/novels/${encodeURIComponent(novel.slug)}/${kind === "sembunyi" ? "takedown" : "restore"}`,
          { method: "POST", body: JSON.stringify({ reason: "Panel Admin AKSPEN" }) },
        );
        await muat();
        setNotice(
          kind === "sembunyi"
            ? `Novel "${novel.title}" disembunyikan dari publik.`
            : `Novel "${novel.title}" ditampilkan lagi.`,
        );
      }
    } catch (err) {
      setError(pesanError(err, `Novel "${novel.title}" gagal diubah.`));
    } finally {
      setBusy("");
    }
  }

  const q = query.trim().toLowerCase();
  const tampil = (novels ?? []).filter(
    (n) =>
      !q ||
      `${n.title} ${n.author_name} ${n.genre}`.toLowerCase().includes(q),
  );

  return (
    <Kotak
      judul="Novel"
      keterangan="Semua novel member dan seed. Sembunyikan dari publik, tampilkan lagi, atau hapus permanen."
      error={error}
      notice={notice}
    >
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Cari judul, penulis, genre…"
        aria-label="Cari novel"
        className="aks-input mt-0 max-w-xl rounded-full shadow-lift"
      />
      {novels === null ? (
        <div className="aks-skeleton mt-5 h-24" aria-busy="true" />
      ) : tampil.length === 0 ? (
        <p className="mt-5 text-sm text-ink/55 dark:text-white/55">
          Tidak ada novel yang cocok.
        </p>
      ) : (
        <ul className="mt-5 space-y-2.5">
          {tampil.map((n) => {
            const tersembunyi = n.takedown_at !== null || !n.is_public;
            return (
              <li
                key={n.slug}
                className="rounded-[20px] border border-ink/10 bg-white/45 p-4 backdrop-blur dark:border-white/10 dark:bg-black/20"
              >
                <div className="flex flex-wrap items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-ink dark:text-white" title={n.title}>
                      {n.title}
                    </p>
                    <p className="mt-0.5 truncate text-[13px] text-ink/60 dark:text-white/60">
                      {n.author_name} · {n.genre} · {n.published_chapters} bab ·{" "}
                      {n.reads_count.toLocaleString("id-ID")} pembaca
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.06em] ring-1 ring-inset ${
                      tersembunyi
                        ? "bg-warning-soft text-warning ring-warning/25 dark:bg-warning/15 dark:text-warning-bright dark:ring-warning/30"
                        : "bg-success-soft text-success ring-success/25 dark:bg-success/15 dark:text-success-bright dark:ring-success/30"
                    }`}
                  >
                    {tersembunyi ? "Tersembunyi" : "Tampil"}
                  </span>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {tersembunyi ? (
                    <button type="button" disabled={busy === n.slug} onClick={() => void aksi(n, "tampil")} className={btnNetral}>
                      Tampilkan
                    </button>
                  ) : (
                    <button type="button" disabled={busy === n.slug} onClick={() => void aksi(n, "sembunyi")} className={btnNetral}>
                      Sembunyikan
                    </button>
                  )}
                  <button type="button" disabled={busy === n.slug} onClick={() => void aksi(n, "hapus")} className={btnBahaya}>
                    Hapus
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Kotak>
  );
}

const KIND_LABEL: Record<string, string> = {
  pengumuman: "Pengumuman",
  materi: "Materi",
  badge: "Jalur Badge",
  tanya_ai: "Tanya AI",
  praktik: "Praktik",
  tools: "Tools Belajar",
};

interface SectionDraft {
  kind: string;
  titleId: string;
  /** materi: "updated" (terbaru) | "manual" (pilihan sendiri) */
  materiSource: string;
  materiSlugs: string[];
  toolSlugs: string[];
  itemLimit: number;
  sortOrder: number;
  isVisible: boolean;
}

function draftDariSection(s: HomeSectionConfig): SectionDraft {
  return {
    kind: s.kind,
    titleId: s.titleId,
    materiSource: s.sourceType === "manual" ? "manual" : "updated",
    materiSlugs: s.kind === "materi" && s.sourceType === "manual" ? [...s.novelSlugs] : [],
    toolSlugs: s.kind === "tools" && s.sourceType === "manual" ? [...s.novelSlugs] : [],
    itemLimit: s.itemLimit || 8,
    sortOrder: s.sortOrder,
    isVisible: s.isVisible,
  };
}

function draftBaru(): SectionDraft {
  return {
    kind: "materi",
    titleId: "",
    materiSource: "updated",
    materiSlugs: [],
    toolSlugs: [],
    itemLimit: 8,
    sortOrder: 0,
    isVisible: true,
  };
}

/** Payload API dari draft: isi section menentukan sumber + pilihan. */
function payloadDraft(d: SectionDraft): Partial<HomeSectionConfig> {
  const base: Partial<HomeSectionConfig> = {
    kind: d.kind as HomeSectionConfig["kind"],
    titleId: d.titleId.trim(),
    sourceValue: "",
    itemLimit: Math.min(30, Math.max(1, Math.floor(d.itemLimit) || 8)),
    sortOrder: Math.max(0, Math.floor(d.sortOrder) || 0),
    isVisible: d.isVisible,
  };
  if (d.kind === "materi" && d.materiSource === "manual") {
    return { ...base, sourceType: "manual", novelSlugs: d.materiSlugs };
  }
  if (d.kind === "materi") {
    return { ...base, sourceType: "updated", novelSlugs: [] };
  }
  if (d.kind === "tools" && d.toolSlugs.length > 0) {
    return { ...base, sourceType: "manual", novelSlugs: d.toolSlugs };
  }
  return { ...base, sourceType: "none", novelSlugs: [] };
}

function ringkasanIsi(s: HomeSectionConfig): string {
  if (s.kind === "materi" && s.sourceType === "manual")
    return `Materi pilihan sendiri · ${s.novelSlugs.length} materi`;
  if (s.kind === "materi") return `Materi terbaru · maks ${s.itemLimit}`;
  if (s.kind === "tools" && s.sourceType === "manual")
    return `Tools pilihan · ${s.novelSlugs.length} tools`;
  if (s.kind === "tools") return "Tools bawaan";
  if (s.kind === "badge") return `Jalur badge · maks ${s.itemLimit}`;
  return KIND_LABEL[s.kind] ?? s.kind;
}

function PilihanCentang({
  label,
  keterangan,
  items,
  dipilih,
  onChange,
}: {
  label: string;
  keterangan: string;
  items: { slug: string; name: string }[];
  dipilih: string[];
  onChange: (slugs: string[]) => void;
}) {
  const toggle = (slug: string, on: boolean) =>
    onChange(on ? [...dipilih, slug] : dipilih.filter((x) => x !== slug));
  return (
    <div>
      <span className="aks-label">{label}</span>
      <p className="mt-0.5 text-[13px] leading-5 text-ink/60 dark:text-white/60">{keterangan}</p>
      <div className="mt-2 max-h-52 space-y-1 overflow-y-auto rounded-[18px] border border-ink/10 bg-white/50 p-2 backdrop-blur dark:border-white/10 dark:bg-black/20">
        {items.length === 0 ? (
          <p className="px-2 py-3 text-sm text-ink/55 dark:text-white/55">Belum ada pilihan.</p>
        ) : (
          items.map((item) => (
            <label
              key={item.slug}
              className="flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-full px-3 text-sm font-semibold text-ink/80 transition-colors hover:bg-ice-soft/70 dark:text-white/80 dark:hover:bg-white/[0.08]"
            >
              <input
                type="checkbox"
                checked={dipilih.includes(item.slug)}
                onChange={(e) => toggle(item.slug, e.target.checked)}
              />
              <span className="min-w-0 truncate">{item.name}</span>
            </label>
          ))
        )}
      </div>
      <p className="mt-1.5 text-[13px] font-semibold text-ink/55 dark:text-white/55">
        {dipilih.length} dipilih
      </p>
    </div>
  );
}

function SectionForm({
  draft,
  setDraft,
  materiPilihan,
  urutanPlaceholder,
}: {
  draft: SectionDraft;
  setDraft: (d: SectionDraft) => void;
  materiPilihan: { slug: string; name: string }[] | null;
  urutanPlaceholder: string;
}) {
  const set = (patch: Partial<SectionDraft>) => setDraft({ ...draft, ...patch });
  return (
    <>
      <label className="block">
        <span className="aks-label">Judul section</span>
        <input
          value={draft.titleId}
          onChange={(e) => set({ titleId: e.target.value })}
          placeholder={KIND_LABEL[draft.kind] ?? "Judul section"}
          className="aks-input"
        />
      </label>
      <div>
        <span className="aks-label">Isi section</span>
        <AdminSelect
          ariaLabel="Isi section"
          className="mt-1.5"
          value={draft.kind}
          onChange={(kind) => set({ kind })}
          options={Object.entries(KIND_LABEL).map(([kind, label]) => ({ value: kind, label }))}
        />
      </div>

      {draft.kind === "materi" ? (
        <>
          <div>
            <span className="aks-label">Sumber materi</span>
            <AdminSelect
              ariaLabel="Sumber materi"
              className="mt-1.5"
              value={draft.materiSource}
              onChange={(materiSource) => set({ materiSource })}
              options={[
                { value: "updated", label: "Materi terbaru" },
                { value: "manual", label: "Pilihan sendiri" },
              ]}
            />
          </div>
          {draft.materiSource === "manual" ? (
            materiPilihan === null ? (
              <p className="text-sm font-semibold text-ink/60 dark:text-white/60">Memuat daftar materi…</p>
            ) : (
              <PilihanCentang
                label="Materi yang ditampilkan"
                keterangan="Centang materi terbit yang mau tampil di section ini, urut sesuai centangan."
                items={materiPilihan}
                dipilih={draft.materiSlugs}
                onChange={(materiSlugs) => set({ materiSlugs })}
              />
            )
          ) : null}
        </>
      ) : null}

      {draft.kind === "tools" ? (
        <PilihanCentang
          label="Tools yang ditampilkan"
          keterangan="Centang tools yang mau tampil. Kosongkan semua buat pakai tools bawaan."
          items={TOOL_OPTIONS}
          dipilih={draft.toolSlugs}
          onChange={(toolSlugs) => set({ toolSlugs })}
        />
      ) : null}

      {draft.kind === "pengumuman" ? (
        <p className="rounded-[18px] border border-ink/10 bg-white/50 px-4 py-3 text-sm leading-6 text-ink/70 backdrop-blur dark:border-white/10 dark:bg-black/20 dark:text-white/70">
          Isinya teks pengumuman di atas daftar section. Section ini mengatur judul, posisi, dan tampil/sembunyinya.
        </p>
      ) : null}

      {draft.kind === "materi" || draft.kind === "badge" ? (
        <label className="block">
          <span className="aks-label">
            {draft.kind === "badge" ? "Jumlah jalur ditampilkan" : "Jumlah materi ditampilkan"}
          </span>
          <input
            type="number"
            min={1}
            max={30}
            value={draft.itemLimit}
            onChange={(e) => set({ itemLimit: Number(e.target.value) })}
            className="aks-input"
          />
        </label>
      ) : null}

      <label className="block">
        <span className="aks-label">Urutan</span>
        <input
          type="number"
          min={0}
          value={draft.sortOrder || ""}
          placeholder={urutanPlaceholder}
          onChange={(e) => set({ sortOrder: Number(e.target.value) })}
          className="aks-input"
        />
        <span className="mt-1 block text-[13px] text-ink/55 dark:text-white/55">
          Angka kecil tampil duluan. Bisa juga pakai tombol naik/turun di daftar.
        </span>
      </label>

      <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-full border border-ink/10 bg-white/55 px-4 text-sm font-semibold text-ink/80 backdrop-blur dark:border-white/10 dark:bg-white/[0.06] dark:text-white/80">
        <input
          type="checkbox"
          checked={draft.isVisible}
          onChange={(e) => set({ isVisible: e.target.checked })}
        />
        Tampilkan di Beranda
      </label>
    </>
  );
}

/**
 * Beranda (satu pintu, Rizieq 2026-12-26: Konfigurasi Beranda +
 * Section Beranda digabung, jangan dobel): teks pengumuman +
 * daftar section (isi, urutan, tampil/sembunyi) dalam satu panel.
 */
export function AdminBeranda() {
  const confirm = useConfirm();
  const [sections, setSections] = useState<HomeSectionConfig[] | null>(null);
  const [config, setConfig] = useState<AkspenHomeConfig | null>(null);
  const [pengumuman, setPengumuman] = useState("");
  const [tambahOpen, setTambahOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [draft, setDraft] = useState<SectionDraft>(draftBaru);
  const [materiPilihan, setMateriPilihan] = useState<{ slug: string; name: string }[] | null>(null);
  const [formError, setFormError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");

  const muat = useCallback(async () => {
    try {
      setSections(await adminListHomeSections());
      setError("");
    } catch (err) {
      setError(pesanError(err, "Section Beranda gagal dimuat."));
      setSections([]);
    }
    try {
      const cfg = await adminGetAkspenHome();
      setConfig(cfg);
      setPengumuman(cfg.announcement ?? "");
    } catch {
      setError((prev) => prev || "Pengumuman gagal dimuat.");
    }
  }, []);

  useEffect(() => {
    void muat();
  }, [muat]);

  // Daftar materi terbit buat pemilih isi, dimuat saat dibutuhkan.
  useEffect(() => {
    if (draft.kind !== "materi" || draft.materiSource !== "manual" || materiPilihan !== null) return;
    let alive = true;
    fetchAkspenMaterials()
      .then((data) => {
        if (!alive) return;
        setMateriPilihan(
          data.materials
            .filter((m) => m.status === "published")
            .map((m) => ({ slug: m.slug, name: m.title })),
        );
      })
      .catch(() => {
        if (alive) setMateriPilihan([]);
      });
    return () => {
      alive = false;
    };
  }, [draft.kind, draft.materiSource, materiPilihan]);

  async function jalan(id: string, fn: () => Promise<void>, gagal: string) {
    setBusy(id);
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (err) {
      setError(pesanError(err, gagal));
    } finally {
      setBusy("");
    }
  }

  function validasiDraft(): string {
    if (!draft.titleId.trim()) return "Judul section wajib diisi.";
    if (draft.kind === "materi" && draft.materiSource === "manual" && draft.materiSlugs.length === 0)
      return "Centang minimal satu materi, atau ganti sumbernya ke Materi terbaru.";
    return "";
  }

  return (
    <Kotak
      judul="Beranda"
      keterangan="Pengumuman dan section Beranda: isi, urutan, tampil/sembunyi."
      error={error}
      notice={notice}
    >
      <div className="rounded-[20px] border border-ink/10 bg-white/45 p-4 backdrop-blur dark:border-white/10 dark:bg-black/20">
        <label className="block">
          <span className="aks-label">Teks pengumuman</span>
          <textarea
            className="aks-input"
            rows={2}
            value={pengumuman}
            onChange={(e) => setPengumuman(e.target.value)}
            placeholder="Kosongkan kalau tidak ada pengumuman…"
          />
        </label>
        <p className="mt-1.5 text-[13px] leading-5 text-ink/55 dark:text-white/55">
          Tampil lewat section Pengumuman di daftar bawah. Atur posisi dan tampil/sembunyinya dari sana.
        </p>
        <button
          type="button"
          disabled={busy === "pengumuman" || !config}
          className={`${btn} mt-3 bg-ice-calm text-white ring-ice-calm hover:bg-ice-calmHover`}
          onClick={() =>
            void jalan(
              "pengumuman",
              async () => {
                if (!config) return;
                const saved = await adminPutAkspenHome({
                  ...config,
                  announcement: pengumuman.trim(),
                  announcement_visible: pengumuman.trim().length > 0,
                });
                setConfig(saved);
                setNotice("Pengumuman tersimpan.");
              },
              "Pengumuman gagal disimpan.",
            )
          }
        >
          {busy === "pengumuman" ? "Menyimpan…" : "Simpan Pengumuman"}
        </button>
      </div>

      <p className="aks-label mt-6">Section Beranda</p>
      {sections === null ? (
        <div className="aks-skeleton mt-2 h-24" aria-busy="true" />
      ) : (
        <ul className="mt-2 space-y-2.5">
          {sections.map((s, i) => (
            <li
              key={s.id}
              className="rounded-[20px] border border-ink/10 bg-white/45 p-4 backdrop-blur dark:border-white/10 dark:bg-black/20"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-ice-soft/80 px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.06em] text-ice-deep ring-1 ring-inset ring-ice-calm/20 dark:bg-ice/15 dark:text-ice-bright dark:ring-ice/30">
                  {KIND_LABEL[s.kind] ?? s.kind}
                </span>
                <span className="text-[13px] font-semibold text-ink/50 dark:text-white/50">
                  Urutan {i + 1}
                </span>
                {!s.isVisible ? (
                  <span className="rounded-full bg-warning-soft px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.06em] text-warning ring-1 ring-inset ring-warning/25 dark:bg-warning/15 dark:text-warning-bright dark:ring-warning/30">
                    Tersembunyi
                  </span>
                ) : null}
              </div>
              <p className="mt-2 line-clamp-2 break-words font-semibold text-ink dark:text-white" title={s.titleId}>
                {s.titleId || KIND_LABEL[s.kind] || s.kind}
              </p>
              <p className="mt-0.5 text-[13px] text-ink/60 dark:text-white/60">{ringkasanIsi(s)}</p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy === s.id}
                  onClick={() => {
                    setDraft(draftDariSection(s));
                    setEditId(s.id);
                    setFormError("");
                  }}
                  className={btnNetral}
                >
                  Edit
                </button>
                <button
                  type="button"
                  aria-label="Naikkan section"
                  disabled={busy === s.id || i === 0}
                  onClick={() =>
                    void jalan(s.id, async () => setSections(await adminMoveHomeSection(s.id, "up")), "Section gagal dipindah.")
                  }
                  className={btnNetral}
                >
                  ↑
                </button>
                <button
                  type="button"
                  aria-label="Turunkan section"
                  disabled={busy === s.id || i === sections.length - 1}
                  onClick={() =>
                    void jalan(s.id, async () => setSections(await adminMoveHomeSection(s.id, "down")), "Section gagal dipindah.")
                  }
                  className={btnNetral}
                >
                  ↓
                </button>
                <button
                  type="button"
                  disabled={busy === s.id}
                  onClick={() =>
                    void (async () => {
                      const ok = await confirm(
                        `Hapus section "${s.titleId || KIND_LABEL[s.kind] || s.kind}" dari Beranda?`,
                        { title: "Hapus Section?", destructive: true, confirmLabel: "Hapus" },
                      );
                      if (!ok) return;
                      await jalan(
                        s.id,
                        async () => {
                          await adminDeleteHomeSection(s.id);
                          setSections((prev) => (prev ?? []).filter((x) => x.id !== s.id));
                          setNotice("Section dihapus dari Beranda.");
                        },
                        "Section gagal dihapus.",
                      );
                    })()
                  }
                  className={btnBahaya}
                >
                  Hapus
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        className={`${btn} mt-5 bg-ice-calm text-white ring-ice-calm hover:bg-ice-calmHover`}
        onClick={() => { setDraft(draftBaru()); setFormError(""); setTambahOpen(true); }}
      >
        Tambah Section
      </button>
      <AdminSheet open={tambahOpen} title="Tambah Section Beranda" onClose={() => setTambahOpen(false)}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const masalah = validasiDraft();
            if (masalah) { setFormError(masalah); return; }
            void jalan(
              "baru",
              async () => {
                const created = await adminCreateHomeSection(payloadDraft(draft));
                setSections((prev) => [...(prev ?? []), created].sort((a, b) => a.sortOrder - b.sortOrder));
                setTambahOpen(false);
                setNotice(`Section "${draft.titleId.trim()}" ditambah ke Beranda.`);
              },
              "Section gagal ditambah.",
            );
          }}
        >
          <SectionForm draft={draft} setDraft={setDraft} materiPilihan={materiPilihan} urutanPlaceholder="Terakhir" />
          {formError || error ? <p role="alert" className="text-sm font-semibold text-danger dark:text-danger-bright">{formError || error}</p> : null}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy === "baru"} className={`${btn} bg-ice-calm text-white ring-ice-calm hover:bg-ice-calmHover`}>
              {busy === "baru" ? "Menambah…" : "Tambah Section"}
            </button>
            <button type="button" className={btnNetral} onClick={() => setTambahOpen(false)}>Batal</button>
          </div>
        </form>
      </AdminSheet>
      <AdminSheet open={editId !== null} title="Edit Section Beranda" onClose={() => setEditId(null)}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!editId) return;
            const masalah = validasiDraft();
            if (masalah) { setFormError(masalah); return; }
            const id = editId;
            void jalan(
              id,
              async () => {
                const updated = await adminUpdateHomeSection(id, payloadDraft(draft));
                setSections((prev) =>
                  (prev ?? []).map((x) => (x.id === id ? updated : x)).sort((a, b) => a.sortOrder - b.sortOrder),
                );
                setEditId(null);
                setNotice("Section disimpan.");
              },
              "Section gagal disimpan.",
            );
          }}
        >
          <SectionForm draft={draft} setDraft={setDraft} materiPilihan={materiPilihan} urutanPlaceholder="Urutan" />
          {formError || error ? <p role="alert" className="text-sm font-semibold text-danger dark:text-danger-bright">{formError || error}</p> : null}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy !== ""} className={`${btn} bg-ice-calm text-white ring-ice-calm hover:bg-ice-calmHover`}>
              {busy ? "Menyimpan…" : "Simpan Section"}
            </button>
            <button type="button" className={btnNetral} onClick={() => setEditId(null)}>Batal</button>
          </div>
        </form>
      </AdminSheet>
    </Kotak>
  );
}
