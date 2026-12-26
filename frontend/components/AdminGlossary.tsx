"use client";

// Panel admin Kamus Istilah Kepenulisan: tambah/edit/hapus
// istilah dinamis dari server (izin Studio Materi di server).

import { useEffect, useState, type FormEvent } from "react";
import { useConfirm } from "@/components/ConfirmDialog";
import { ApiError } from "@/lib/api";
import {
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
  const [kind, setKind] = useState<"istilah" | "sastra">("istilah");
  const [tambahOpen, setTambahOpen] = useState(false);
  const [formAwal, setFormAwal] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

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
            placeholder="Contoh: Dialog Tag"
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
            placeholder="Dialog, Struktur, Teknik…"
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
      <h2 className="font-reader text-[22px] font-bold leading-tight text-ink dark:text-white">Istilah &amp; Kosakata Sastra</h2>
      <span aria-hidden="true" className="mt-2 block h-[3px] w-12 rounded-full bg-ice" />
      <p className="mt-2.5 line-clamp-2 text-sm leading-6 text-ink/65 dark:text-white/65">
        Tampil di Tools Belajar; perubahan langsung berlaku.
      </p>
      <div className="mt-4 flex gap-2">
        {([["istilah", "Kamus Istilah"], ["sastra", "Kosakata Sastra"]] as const).map(([k, label]) => (
          <button key={k} type="button" aria-pressed={kind === k}
            onClick={() => { setKind(k); setTerms(null); setEditingId(null); setForm(EMPTY); }}
            className={`min-h-[44px] rounded-full px-4 py-2 text-sm font-semibold transition ${
              kind === k ? "bg-ice text-white" : "bg-ink/[0.06] text-ink/75 dark:bg-white/[0.08] dark:text-white/75"}`}>
            {label}
          </button>
        ))}
      </div>
      <button type="button" disabled={terms === null || loadFailed}
        title={terms === null || loadFailed ? "Tunggu daftar istilah termuat dulu" : undefined}
        className="aks-btn-primary mt-4 shadow-lift disabled:opacity-60"
        onClick={() => { setEditingId(null); setForm(EMPTY); setFormAwal(JSON.stringify(EMPTY)); setError(""); setTambahOpen(true); }}>
        Tambah {kind === "istilah" ? "Istilah" : "Kosakata"}
      </button>
      <AdminSheet open={tambahOpen} title={kind === "istilah" ? "Tambah Istilah" : "Tambah Kosakata Sastra"}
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

      <div className="mt-6 border-t border-ink/10 pt-4 dark:border-white/10">
        <AdminList
          labelHeader={kind === "istilah" ? "Istilah" : "Kosakata"}
          searchPlaceholder="Coba: POV, dialog\u2026"
          filterLabel="Semua kategori"
          countLabel={kind === "istilah" ? "istilah" : "kosakata"}
          loading={terms === null}
          loadingText="Memuat istilah\u2026"
          countText={loadFailed && (terms ?? []).length === 0 ? "Jumlah istilah belum diketahui" : undefined}
          emptyText={loadFailed ? "Daftar istilah belum termuat. Coba Muat Ulang di atas." : "Belum ada data."}
          items={(terms ?? []).map((term, idx) => ({
            id: term.id,
            label: term.term,
            search: `${term.category} ${term.definition} ${term.example}`,
            filter: term.category || undefined,
            order: idx,
            detail: [
              [kind === "istilah" ? "Istilah" : "Kosakata", term.term],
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
