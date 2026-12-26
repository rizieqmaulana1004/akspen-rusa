"use client";

// Panel admin Kamus Istilah Kepenulisan: tambah/edit/hapus
// istilah dinamis dari server (izin Studio Materi di server).

import { useEffect, useState, type FormEvent } from "react";
import { useConfirm } from "@/components/ConfirmDialog";
import { ApiError } from "@/lib/api";
import {
  fetchDatasetSnapshots, importGlossaryDataset,
  rollbackDatasetSnapshot, type DatasetSnapshot,
  createGlossaryTerm,
  deleteGlossaryTerm,
  fetchAdminGlossaryTerms,
  patchGlossaryTerm,
  type GlossaryTerm,
} from "@/lib/glossary";
import { AdminSheet } from "@/components/AdminUi";
import { AdminList } from "@/components/AdminList";

const EMPTY = { term: "", category: "Umum", definition: "", example: "" };

export function AdminGlossary() {
  const confirm = useConfirm();
  const [terms, setTerms] = useState<GlossaryTerm[] | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [kind, setKind] = useState<"istilah" | "sastra" | "ungkapan">("istilah");
  const [tambahOpen, setTambahOpen] = useState(false);
  const [formAwal, setFormAwal] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [importText, setImportText] = useState("");
  const [importNamaBerkas, setImportNamaBerkas] = useState("");
  const [importNotice, setImportNotice] = useState("");
  const [importLangkah, setImportLangkah] = useState<1 | 2 | 3>(1);
  const [importTempel, setImportTempel] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [snapshots, setSnapshots] = useState<DatasetSnapshot[]>([]);

  async function reload() {
    try {
      setTerms(await fetchAdminGlossaryTerms(kind));
      setLoadFailed(false);
    } catch {
      setError("Daftar istilah belum bisa dimuat.");
      setLoadFailed(true);
      setTerms((prev) => prev ?? []);
    }
  }

  useEffect(() => {
    void reload();
    fetchDatasetSnapshots(kind).then(setSnapshots).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (editingId) await patchGlossaryTerm(editingId, { ...form, kind });
      else await createGlossaryTerm({ ...form, kind });
      setForm(EMPTY);
      setEditingId(null);
      setTambahOpen(false);
      await reload();
    } catch (err) {
      setError(
        err instanceof ApiError && err.message
          ? err.message
          : "Istilah gagal disimpan. Coba lagi.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(term: GlossaryTerm) {
    if (busy || !await confirm(`Hapus istilah “${term.term}”?`, { title: "Hapus Istilah?", destructive: true, confirmLabel: "Hapus" })) return;
    setBusy(true);
    setError("");
    try {
      await deleteGlossaryTerm(term.id);
      if (editingId === term.id) {
        setEditingId(null);
        setForm(EMPTY);
      }
      await reload();
    } catch (err) {
      setError(
        err instanceof ApiError && err.message
          ? err.message
          : "Istilah gagal dihapus. Coba lagi.",
      );
    } finally {
      setBusy(false);
    }
  }


  const formEl = (
      <form onSubmit={onSubmit} className="mt-4 grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="istilah-term" className="aks-label">Istilah</label>
          <input
            id="istilah-term"
            value={form.term}
            onChange={(e) => setForm({ ...form, term: e.target.value })}
            placeholder={kind === "ungkapan" ? "Contoh: Besar kepala" : "Contoh: Dialog Tag"}
            required
            maxLength={80}
            className="aks-input"
          />
        </div>
        <div>
          <label htmlFor="istilah-category" className="aks-label">Kategori</label>
          <input
            id="istilah-category"
            value={form.category}
            onChange={(e) => setForm({ ...form, category: e.target.value })}
            placeholder={kind === "ungkapan" ? "Idiom, Peribahasa, atau Majas" : "Dialog, Struktur, Teknik…"}
            maxLength={60}
            className="aks-input"
          />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="istilah-definition" className="aks-label">Penjelasan singkat</label>
          <textarea
            id="istilah-definition"
            value={form.definition}
            onChange={(e) => setForm({ ...form, definition: e.target.value })}
            rows={3}
            required
            maxLength={1000}
            className="aks-input resize-y leading-6"
          />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="istilah-example" className="aks-label">Contoh</label>
          <textarea
            id="istilah-example"
            value={form.example}
            onChange={(e) => setForm({ ...form, example: e.target.value })}
            rows={2}
            maxLength={1000}
            className="aks-input resize-y leading-6"
          />
        </div>
        {error ? <p role="alert" className="text-sm font-semibold text-danger dark:text-danger-bright sm:col-span-2">{error}</p> : null}
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <button type="submit" disabled={busy} className="aks-btn-primary">
            {busy ? "Menyimpan…" : editingId ? "Simpan Perubahan" : "Tambah Istilah"}
          </button>
          {editingId ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setEditingId(null);
                setForm(EMPTY);
              }}
              className="aks-btn-secondary"
            >
              Batal Edit
            </button>
          ) : null}
        </div>
      </form>
  );
  return (
    <section className="aks-admin-glass aks-admin-card rounded-[24px] p-4 sm:p-6">
      <h2 className="font-reader text-[22px] font-bold leading-tight text-ink dark:text-white">Istilah, Kosakata Sastra &amp; Ungkapan</h2>
      <span aria-hidden="true" className="mt-2 block h-[3px] w-12 rounded-full bg-ice" />
      <p className="mt-2.5 line-clamp-2 text-sm leading-6 text-ink/65 dark:text-white/65">
        Tampil di Tools Belajar; perubahan langsung berlaku.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setFilterOpen(true)}
          className="aks-btn-secondary min-h-[44px]" aria-haspopup="dialog">
          Filter: {kind === "istilah" ? "Kamus Istilah" : kind === "sastra" ? "Kosakata Sastra" : "Idiom/Peribahasa/Majas"}
        </button>
        <span className="text-[13px] text-ink/55 dark:text-white/55">
          {terms === null ? "Memuat daftar…" : `${terms.length} entri`}
        </span>
      </div>
      <AdminSheet open={filterOpen} title="Filter Kamus" onClose={() => setFilterOpen(false)}>
        <div className="grid gap-2" role="radiogroup" aria-label="Jenis kamus">
          {([["istilah", "Kamus Istilah", "Istilah kepenulisan dan sastra."], ["sastra", "Kosakata Sastra", "Kata-kata khas dunia sastra."], ["ungkapan", "Idiom/Peribahasa/Majas", "Ungkapan, peribahasa, dan majas."]] as const).map(([k, label, ket]) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k}
              onClick={() => { setKind(k); setTerms(null); setEditingId(null); setForm(EMPTY); setFilterOpen(false); setImportLangkah(1); setImportText(""); setImportNamaBerkas(""); setImportNotice(""); }}
              className={`flex min-h-[52px] items-center gap-3 rounded-[16px] px-4 py-3 text-left ring-1 ring-inset transition ${kind === k ? "bg-ice-soft ring-ice-calm/30 dark:bg-ice/15 dark:ring-ice/30" : "bg-ink/[0.03] ring-ink/[0.06] hover:bg-ink/[0.05] dark:bg-white/[0.04] dark:ring-white/[0.08]"}`}>
              <span aria-hidden="true" className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ring-2 ${kind === k ? "ring-ice" : "ring-ink/25 dark:ring-white/30"}`}>
                {kind === k ? <span className="h-2.5 w-2.5 rounded-full bg-ice" /> : null}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-bold text-ink dark:text-white">{label}</span>
                <span className="block text-[12px] leading-5 text-ink/55 dark:text-white/55">{ket}</span>
              </span>
            </button>
          ))}
        </div>
      </AdminSheet>
      <button type="button" disabled={terms === null || loadFailed}
        title={terms === null || loadFailed ? "Tunggu daftar istilah termuat dulu" : undefined}
        className="aks-btn-primary mt-4 shadow-lift disabled:opacity-60"
        onClick={() => { setEditingId(null); setForm(EMPTY); setFormAwal(JSON.stringify(EMPTY)); setError(""); setTambahOpen(true); }}>
        Tambah {kind === "istilah" ? "Istilah" : kind === "sastra" ? "Kosakata" : "Ungkapan"}
      </button>
      <AdminSheet open={tambahOpen} title={kind === "istilah" ? "Tambah Istilah" : kind === "sastra" ? "Tambah Kosakata Sastra" : "Tambah Ungkapan"}
        dirty={formAwal !== null && JSON.stringify(form) !== formAwal}
        closeDisabled={busy}
        onClose={() => { setTambahOpen(false); setForm(EMPTY); }}>{formEl}</AdminSheet>
      <AdminSheet open={editingId !== null} title="Edit Istilah"
        dirty={formAwal !== null && JSON.stringify(form) !== formAwal}
        closeDisabled={busy}
        onClose={() => { setEditingId(null); setForm(EMPTY); }}>{formEl}</AdminSheet>
      {error ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm font-semibold text-danger">{error}</p>
          {loadFailed ? (
            <button type="button" className="aks-btn-secondary aks-btn-sm" onClick={() => void reload()}>Muat Ulang</button>
          ) : null}
        </div>
      ) : null}

      <div className="mt-6 grid gap-3 border-t border-ink/10 pt-4 dark:border-white/10">
        <h3 className="text-sm font-bold">Impor Data Kamus</h3>
        <ol className="flex flex-wrap gap-2 text-[13px] font-semibold" aria-label="Langkah impor">
          {["1. Pilih berkas", "2. Periksa dulu", "3. Terapkan"].map((label, i) => (
            <li key={label} aria-current={importLangkah === i + 1 ? "step" : undefined}
              className={`rounded-full px-3 py-1.5 ${importLangkah === i + 1 ? "bg-ice text-white" : importLangkah > i + 1 ? "bg-success-soft text-success dark:bg-success/15 dark:text-success-bright" : "bg-ink/[0.06] text-ink/60 dark:bg-white/[0.08] dark:text-white/60"}`}>
              {label}
            </li>
          ))}
        </ol>
        <p className="text-[13px] leading-5 text-ink/55 dark:text-white/55">
          Berkas berisi daftar istilah. Isi lama tersimpan otomatis sebelum
          impor, jadi bisa dipulihkan kalau hasilnya tidak cocok.
        </p>
        {importLangkah === 1 ? (
          <div className="grid gap-2">
            <label className="aks-btn-secondary min-h-[48px] cursor-pointer justify-center">
              {importNamaBerkas ? `Berkas: ${importNamaBerkas}` : "Pilih Berkas"}
              <input type="file" accept=".json,application/json" className="sr-only"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  if (file.size > 1024 * 1024) {
                    setImportNotice("Berkas terlalu besar (maksimal 1 MB).");
                    return;
                  }
                  setImportText(await file.text());
                  setImportNamaBerkas(file.name);
                  setImportNotice("");
                }} />
            </label>
            <button type="button" className="aks-btn-ghost aks-btn-sm justify-self-start"
              onClick={() => setImportTempel((v) => !v)}>
              {importTempel ? "Sembunyikan tempel manual" : "Atau tempel isi berkas manual"}
            </button>
            {importTempel ? (
              <textarea value={importText} rows={4}
                onChange={(e) => { setImportText(e.target.value); setImportNamaBerkas(""); }}
                placeholder="Tempel isi berkas di sini"
                className="aks-input w-full resize-y font-mono text-[13px]"
                aria-label="Isi berkas impor" />
            ) : null}
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy || !importText.trim()}
                className="aks-btn-primary disabled:opacity-60"
                onClick={() => {
                  let parsed: unknown;
                  try { parsed = JSON.parse(importText); } catch {
                    setImportNotice("Isi berkas tidak terbaca. Pastikan berkasnya benar.");
                    return;
                  }
                  if (!Array.isArray(parsed) || parsed.length === 0) {
                    setImportNotice("Berkas tidak berisi daftar istilah.");
                    return;
                  }
                  setBusy(true);
                  importGlossaryDataset(kind, parsed, true)
                    .then((r) => {
                      setImportLangkah(2);
                      setImportNotice(r.errors.length === 0
                        ? `${r.valid ?? parsed.length} istilah siap diimpor. Belum ada yang berubah.`
                        : `${r.valid ?? 0} istilah benar, ${r.errors.length} bermasalah. Perbaiki berkasnya dulu, belum ada yang berubah.`);
                    })
                    .catch(() => setImportNotice("Pemeriksaan gagal. Coba lagi sebentar."))
                    .finally(() => setBusy(false));
                }}>
                {busy ? "Memeriksa…" : "Periksa Dulu"}
              </button>
              {importText ? (
                <button type="button" className="aks-btn-ghost"
                  onClick={() => { setImportText(""); setImportNamaBerkas(""); setImportNotice(""); }}>
                  Batalkan
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="grid gap-2">
            <p className="rounded-[14px] bg-ice-soft/60 px-3.5 py-2.5 text-sm font-semibold text-ink/80 dark:bg-white/[0.06] dark:text-white/80">
              {`${importNamaBerkas || "Isi tempel manual"} sudah diperiksa.`}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy}
                className="aks-btn-primary disabled:opacity-60"
                onClick={async () => {
                  let parsed: unknown;
                  try { parsed = JSON.parse(importText); } catch { return; }
                  if (!Array.isArray(parsed)) return;
                  if (!await confirm("Terapkan impor ini? Istilah yang sama akan diperbarui, isi lama tersimpan buat dipulihkan.", { title: "Terapkan Impor?", confirmLabel: "Terapkan" })) return;
                  setBusy(true);
                  importGlossaryDataset(kind, parsed, false)
                    .then(async (r) => {
                      setImportLangkah(3);
                      setImportNotice(`Impor selesai: ${r.imported ?? 0} istilah masuk.`);
                      setImportText("");
                      setImportNamaBerkas("");
                      await reload();
                      setSnapshots(await fetchDatasetSnapshots(kind));
                    })
                    .catch(() => setImportNotice("Impor ditolak. Periksa lagi berkasnya, belum ada yang berubah."))
                    .finally(() => setBusy(false));
                }}>
                {busy ? "Menerapkan…" : "Terapkan Impor"}
              </button>
              <button type="button" disabled={busy} className="aks-btn-ghost"
                onClick={() => { setImportLangkah(1); setImportText(""); setImportNamaBerkas(""); setImportNotice("Impor dibatalkan, tidak ada yang berubah."); }}>
                Batalkan
              </button>
            </div>
          </div>
        )}
        {importNotice ? (
          <p role="status" className="text-sm font-semibold">{importNotice}</p>
        ) : null}
        <details className="text-[12px] leading-5 text-ink/50 dark:text-white/50">
          <summary className="cursor-pointer font-semibold">Detail teknis berkas</summary>
          <p className="mt-1">
            Format JSON array; tiap istilah berisi term, definition, dan
            keterangan sumber (source_id, source, license). Lisensi
            NonCommercial ditolak server.
          </p>
        </details>
        {snapshots.length > 0 ? (
          <div className="grid gap-1.5">
            <p className="text-[13px] font-bold text-ink/70 dark:text-white/70">Pulihkan isi sebelum impor</p>
            <ul className="grid gap-1.5">
              {snapshots.slice(0, 5).map((snap) => (
                <li key={snap.id} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">
                    {`${snap.terms} istilah · ${new Date(snap.created_at).toLocaleString("id-ID")}`}
                  </span>
                  <button type="button" disabled={busy}
                    className="aks-btn-secondary aks-btn-sm"
                    onClick={async () => {
                      if (!await confirm("Pulihkan kamus ke isi sebelum impor itu? Isi sekarang ikut tersimpan.", { title: "Pulihkan Kamus?", confirmLabel: "Pulihkan" })) return;
                      setBusy(true);
                      rollbackDatasetSnapshot(snap.id)
                        .then(async () => {
                          setImportNotice("Kamus sudah dipulihkan.");
                          await reload();
                          setSnapshots(await fetchDatasetSnapshots(kind));
                        })
                        .catch(() => setImportNotice("Pemulihan gagal. Coba lagi."))
                        .finally(() => setBusy(false));
                    }}>
                    Pulihkan
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
      <div className="mt-6 border-t border-ink/10 pt-4 dark:border-white/10">
        <AdminList
          labelHeader={kind === "istilah" ? "Istilah" : kind === "sastra" ? "Kosakata" : "Ungkapan"}
          searchPlaceholder="Coba: POV, dialog…"
          filterLabel="Semua kategori"
          countLabel={kind === "istilah" ? "istilah" : kind === "sastra" ? "kosakata" : "ungkapan"}
          loading={terms === null}
          loadingText="Memuat istilah…"
          countText={loadFailed && (terms ?? []).length === 0 ? "Jumlah istilah belum diketahui" : undefined}
          emptyText={loadFailed ? "Daftar istilah belum termuat. Coba Muat Ulang di atas." : "Belum ada data."}
          items={(terms ?? []).map((term, idx) => ({
            id: term.id,
            label: term.term,
            search: `${term.category} ${term.definition} ${term.example}`,
            filter: term.category || undefined,
            order: idx,
            detail: [
              [kind === "istilah" ? "Istilah" : kind === "sastra" ? "Kosakata" : "Ungkapan", term.term],
              ["Kategori", term.category],
              ["Penjelasan", term.definition],
              ["Contoh", term.example],
            ] as [string, string][],
            actions: (
              <>
                <button type="button" disabled={busy}
                  onClick={() => { const awal = { term: term.term, category: term.category, definition: term.definition, example: term.example }; setEditingId(term.id); setForm(awal); setFormAwal(JSON.stringify(awal)); }}
                  className="aks-btn-ghost aks-btn-sm">Edit</button>
                <button type="button" disabled={busy} onClick={() => void onDelete(term)}
                  className="aks-btn-ghost aks-btn-sm text-danger">Hapus</button>
              </>
            ),
          }))}
        />
      </div>
    </section>
  );
}
