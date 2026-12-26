"use client";

// Panel admin rombak: Kelola Kamus (KBBI dataset + entri kustom
// KBBI/tesaurus, kosakata sastra & istilah lewat AdminGlossary),
// Atur Tools (tampil/sembunyi + urutan), Konfigurasi AI
// (provider/model/key write-only/batas harian, Super User).

import { useCallback, useEffect, useRef, useState } from "react";
import { useConfirm } from "@/components/ConfirmDialog";
import { ApiError, authFetch } from "@/lib/api";
import { AdminGlossary } from "@/components/AdminGlossary";
import { AdminSelect, AdminSheet } from "@/components/AdminUi";
import { AdminList } from "@/components/AdminList";
import { TOOL_OPTIONS } from "@/lib/toolsList";
import { FeatureFlagsAdmin, SourceRegistryAdmin } from "@/components/SourceRegistryAdmin";

const card =
  "aks-admin-glass aks-admin-card rounded-[24px] p-4 sm:p-6";
const title =
  "font-reader text-[22px] font-bold leading-tight text-ink dark:text-white";
const desc = "mt-2.5 line-clamp-2 text-sm leading-6 text-ink/65 dark:text-white/65";

function Head({ children, sub }: { children: string; sub: string }) {
  return (
    <>
      <h2 className={title}>{children}</h2>
      <span aria-hidden="true" className="mt-2 block h-[3px] w-12 rounded-full bg-ice" />
      <p className={desc}>{sub}</p>
    </>
  );
}

/** Kartu config: label + keterangan + aksi Buka; isi config
 *  tampil sebagai popup, bukan bertumpuk ke bawah. */
function ConfigCard({ label, keterangan, onClick }: {
  label: string; keterangan: string; onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick}
      className="aks-admin-glass aks-admin-card flex min-h-[76px] w-full items-center gap-3 rounded-[20px] p-4 text-left transition-transform active:scale-[0.99]">
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-bold text-ink dark:text-white">{label}</span>
        <span className="mt-0.5 block text-[13px] leading-5 text-ink/55 dark:text-white/55">{keterangan}</span>
      </span>
      <span className="aks-btn-secondary aks-btn-sm shrink-0">Buka</span>
    </button>
  );
}

interface KamusEntry {
  id: string;
  word: string;
  word_class: string;
  meaning: string;
  standard_form: string;
  synonyms: string[];
  antonyms: string[];
}

export function AdminKamus() {
  const confirm = useConfirm();
  const [entries, setEntries] = useState<KamusEntry[]>([]);
  const [dataset, setDataset] = useState(0);
  const [form, setForm] = useState({
    word: "", word_class: "", meaning: "", standard_form: "",
    synonyms: "", antonyms: "",
  });
  const [msg, setMsg] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingWord, setEditingWord] = useState("");
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [formAwal, setFormAwal] = useState<string | null>(null);
  // Rename dua langkah (upsert baru + hapus lama) dibuat atomik
  // dari sisi UI: bila hapus lama gagal, state ini mengingatnya
  // dan tombol berikutnya hanya menyelesaikan hapus lama,
  // bukan mengulang upsert yang bisa mendobel.
  const [renamePending, setRenamePending] = useState<{ oldId: string; oldWord: string; newWord: string } | null>(null);

  const load = () =>
    authFetch<{ entries: KamusEntry[]; dataset_entries: number }>(
      "/api/v1/admin/akspen-kamus-custom",
    ).then((d) => {
      setEntries(d.entries ?? []);
      setDataset(d.dataset_entries ?? 0);
      setLoadState("ready");
    }).catch(() => {
      setLoadState("error");
      setMsg("Data kamus belum bisa dimuat. Jumlah entri belum diketahui.");
    });

  useEffect(() => { void load(); }, []);

  const save = async () => {
    if (busy || !form.word.trim()) return;
    // Selesaikan rename tertunda: hanya hapus entri lama.
    if (renamePending) {
      setBusy(true);
      setFormError("");
      try {
        const after = await authFetch<{ entries: KamusEntry[] }>(
          `/api/v1/admin/akspen-kamus-custom/${renamePending.oldId}`, { method: "DELETE" });
        setEntries(after.entries ?? []);
        setRenamePending(null);
        setForm({ word: "", word_class: "", meaning: "", standard_form: "", synonyms: "", antonyms: "" });
        setEditingId(null);
        setMsg(`Nama entri diganti jadi "${renamePending.newWord}".`);
        setModalOpen(false);
      } catch {
        setFormError(`Entri baru "${renamePending.newWord}" sudah tersimpan, tapi entri lama "${renamePending.oldWord}" belum terhapus. Klik Selesaikan Ganti Nama untuk mencoba lagi.`);
      } finally {
        setBusy(false);
      }
      return;
    }
    const wordBaru = form.word.trim();
    const gantiNama = Boolean(editingId) && wordBaru.toLowerCase() !== editingWord.toLowerCase();
    if (gantiNama) {
      const tabrakan = entries.find(
        (e) => e.id !== editingId && e.word.toLowerCase() === wordBaru.toLowerCase(),
      );
      if (tabrakan) {
        setFormError(`Kata "${wordBaru}" sudah ada sebagai entri kustom. Edit entri itu saja, atau pilih nama lain.`);
        return;
      }
      const ok = await confirm(
        `Ganti nama entri "${editingWord}" jadi "${wordBaru}"? Entri baru disimpan lalu entri lama dihapus.`,
        { title: "Ganti Nama Entri?", confirmLabel: "Ganti Nama" },
      );
      if (!ok) return;
    }
    setBusy(true);
    setFormError("");
    try {
      const d = await authFetch<{ entries: KamusEntry[] }>(
        "/api/v1/admin/akspen-kamus-custom",
        {
          method: "POST",
          body: JSON.stringify({
            word: form.word, word_class: form.word_class,
            meaning: form.meaning, standard_form: form.standard_form,
            synonyms: form.synonyms.split(",").map((x) => x.trim()).filter(Boolean),
            antonyms: form.antonyms.split(",").map((x) => x.trim()).filter(Boolean),
          }),
        },
      );
      // Upsert server kunci kata: ganti nama kata saat edit
      // membuat entri baru, entri lama harus dihapus supaya
      // tidak dobel. Bila hapus lama gagal, jangan pura-pura
      // gagal total: catat renamePending untuk diselesaikan.
      if (editingId && gantiNama) {
        try {
          const after = await authFetch<{ entries: KamusEntry[] }>(
            `/api/v1/admin/akspen-kamus-custom/${editingId}`, { method: "DELETE" });
          setEntries(after.entries ?? []);
        } catch {
          setEntries(d.entries ?? []);
          setRenamePending({ oldId: editingId, oldWord: editingWord, newWord: wordBaru });
          setFormError(`Entri baru "${wordBaru}" sudah tersimpan, tapi entri lama "${editingWord}" belum terhapus. Klik Selesaikan Ganti Nama untuk mencoba lagi.`);
          return;
        }
      } else {
        setEntries(d.entries ?? []);
      }
      setForm({ word: "", word_class: "", meaning: "", standard_form: "", synonyms: "", antonyms: "" });
      setEditingId(null);
      setMsg("Entri kamus tersimpan, langsung dipakai KBBI & Tesaurus.");
      setModalOpen(false);
    } catch {
      setFormError("Gagal menyimpan entri. Coba lagi.");
    } finally {
      setBusy(false);
    }
  };


  return (
    <div className="space-y-5">
      <section className={card}>
        <Head sub={loadState === "ready"
          ? `Dataset KBBI lokal ${dataset.toLocaleString("id-ID")} entri. Entri kustom di bawah menimpa/menambah dataset.`
          : loadState === "loading"
            ? "Memuat dataset KBBI dan entri kustom…"
            : "Dataset dan entri kustom belum termuat."}>
          KBBI &amp; Tesaurus
        </Head>
        {msg ? <p role={loadState === "error" ? "alert" : "status"} className={`mt-3 text-sm font-semibold ${loadState === "error" ? "text-danger dark:text-danger-bright" : ""}`}>{msg}</p> : null}
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" disabled={loadState !== "ready"}
            title={loadState !== "ready" ? "Tunggu data kamus termuat dulu" : undefined}
            className="aks-btn-primary shadow-lift disabled:opacity-60"
            onClick={() => { const awal = { word: "", word_class: "", meaning: "", standard_form: "", synonyms: "", antonyms: "" }; setForm(awal); setFormAwal(JSON.stringify(awal)); setEditingId(null); setEditingWord(""); setRenamePending(null); setFormError(""); setModalOpen(true); }}>Tambah Entri</button>
          {loadState === "error" ? (
            <button type="button" className="aks-btn-secondary" onClick={() => { setLoadState("loading"); setMsg(""); void load(); }}>Muat Ulang</button>
          ) : null}
        </div>
        <AdminSheet open={modalOpen} title={editingId ? "Edit Entri Kamus" : "Tambah Entri Kamus"}
          dirty={formAwal !== null && JSON.stringify(form) !== formAwal}
          closeDisabled={busy}
          onClose={() => setModalOpen(false)}>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <label className="block"><span className="aks-label">Kata</span>
            <input className="aks-input" value={form.word} onChange={(e) => setForm({ ...form, word: e.target.value })} /></label>
          <label className="block"><span className="aks-label">Kelas kata</span>
            <input className="aks-input" placeholder="n, v, a, adv…" value={form.word_class} onChange={(e) => setForm({ ...form, word_class: e.target.value })} /></label>
          <label className="block sm:col-span-2"><span className="aks-label">Makna</span>
            <textarea className="aks-input" rows={2} value={form.meaning} onChange={(e) => setForm({ ...form, meaning: e.target.value })} /></label>
          <label className="block"><span className="aks-label">Bentuk baku (bila kata tidak baku)</span>
            <input className="aks-input" value={form.standard_form} onChange={(e) => setForm({ ...form, standard_form: e.target.value })} /></label>
          <label className="block"><span className="aks-label">Sinonim (pisah koma)</span>
            <input className="aks-input" value={form.synonyms} onChange={(e) => setForm({ ...form, synonyms: e.target.value })} /></label>
          <label className="block"><span className="aks-label">Antonim (pisah koma)</span>
            <input className="aks-input" value={form.antonyms} onChange={(e) => setForm({ ...form, antonyms: e.target.value })} /></label>
        </div>
        {formError ? <p role="alert" className="mt-3 text-sm font-semibold text-danger dark:text-danger-bright">{formError}</p> : null}
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => void save()} disabled={busy || !form.word.trim()}
            className="aks-btn-primary shadow-lift">{busy ? "Menyimpan…" : renamePending ? "Selesaikan Ganti Nama" : "Simpan entri"}</button>
          <button type="button" onClick={() => setModalOpen(false)} className="aks-btn-ghost">Batal</button>
        </div>

        </AdminSheet>
        <div className="mt-6">
          <AdminList
            labelHeader="Kata"
            searchPlaceholder="Cari entri kustom…"
            filterLabel="Semua kelas kata"
            countLabel="entri kustom"
            loading={loadState === "loading"}
            loadingText="Memuat entri kustom…"
            countText={loadState !== "ready" ? "Jumlah entri kustom belum diketahui" : undefined}
            emptyText={loadState === "error" ? "Entri kustom belum termuat. Coba Muat Ulang di atas." : "Belum ada entri kustom."}
            items={entries.map((e, idx) => ({
              id: e.id,
              label: e.word,
              search: `${e.meaning} ${e.standard_form} ${e.synonyms.join(" ")} ${e.antonyms.join(" ")}`,
              filter: e.word_class || undefined,
              order: idx,
              detail: [
                ["Kata", e.word],
                ["Kelas kata", e.word_class],
                ["Makna", e.meaning],
                ["Bentuk baku", e.standard_form],
                ["Sinonim", e.synonyms.join(", ")],
                ["Antonim", e.antonyms.join(", ")],
              ] as [string, string][],
              actions: (
                <>
                  <button type="button" className="aks-btn-ghost aks-btn-sm" onClick={() =>
                    { const awal = { word: e.word, word_class: e.word_class, meaning: e.meaning,
                      standard_form: e.standard_form, synonyms: e.synonyms.join(", "),
                      antonyms: e.antonyms.join(", ") }; setForm(awal); setFormAwal(JSON.stringify(awal)); setEditingId(e.id); setEditingWord(e.word); setRenamePending(null); setFormError(""); setModalOpen(true); }}>Edit</button>
                  <button type="button" className="aks-btn-ghost aks-btn-sm text-danger" onClick={async () => {
                    if (!await confirm(`Hapus entri "${e.word}"?`, { title: "Hapus Entri?", destructive: true, confirmLabel: "Hapus" })) return;
                    try {
                      const d = await authFetch<{ entries: KamusEntry[] }>(
                        `/api/v1/admin/akspen-kamus-custom/${e.id}`, { method: "DELETE" });
                      setEntries(d.entries ?? []);
                    } catch {
                      setMsg(`Entri "${e.word}" gagal dihapus. Coba lagi.`);
                    }
                  }}>Hapus</button>
                </>
              ),
            }))}
          />
        </div>
      </section>
      <AdminGlossary />
    </div>
  );
}

interface ToolSetting { slug: string; visible: boolean; sort: number }
const TOOL_NAMES: Record<string, string> = Object.fromEntries(
  TOOL_OPTIONS.map((t) => [t.slug, t.name]),
);

export function AdminToolsConfig() {
  const [tools, setTools] = useState<ToolSetting[] | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [toolsAwal, setToolsAwal] = useState<string | null>(null);
  // Reorder hanya aman di tampilan urutan tanpa filter/cari:
  // naik/turun memindah tetangga global, bukan tetangga terlihat.
  const [view, setView] = useState({ filtered: false, sort: "urutan" });
  const [configOpen, setConfigOpen] = useState<null | "tools" | "panel" | "sumber" | "sakelar">(null);
  const reorderAman = !view.filtered && view.sort === "urutan";
  const onViewChange = useCallback((v: { filtered: boolean; sort: string }) => {
    setView((prev) => (prev.filtered === v.filtered && prev.sort === v.sort ? prev : v));
  }, []);
  useEffect(() => {
    authFetch<{ tools: ToolSetting[] }>("/api/v1/akspen-tools-config")
      .then((d) => {
        const urut = [...(d.tools ?? [])].sort((a, b) => a.sort - b.sort);
        setTools(urut);
        setToolsAwal(JSON.stringify(urut));
      })
      .catch(() => setMsg("Konfigurasi tools belum bisa dimuat."));
  }, []);
  const move = (i: number, dir: -1 | 1) => {
    if (!tools) return;
    const next = [...tools];
    const t = i + dir;
    if (t < 0 || t >= next.length) return;
    [next[i], next[t]] = [next[t], next[i]];
    setTools(next.map((x, j) => ({ ...x, sort: (j + 1) * 10 })));
  };
  const save = async () => {
    if (!tools || busy) return;
    setBusy(true);
    try {
      await authFetch("/api/v1/admin/akspen-tools-config", {
        method: "PUT", body: JSON.stringify({ tools }),
      });
      setToolsAwal(JSON.stringify(tools));
      setMsg("Tools tersimpan. Halaman /tools mengikuti urutan ini.");
    } catch { setMsg("Gagal menyimpan tools."); } finally { setBusy(false); }
  };
  const isiTools = (
    <div>
      <p className="text-sm leading-6 text-ink/65 dark:text-white/65">
        Tampil/sembunyi dan urutan Tools Belajar di halaman /tools.
      </p>
      {msg ? <p role="status" className="mt-3 text-sm font-semibold">{msg}</p> : null}
      <div className="mt-5">
        <AdminList
          labelHeader="Nama Tools"
          searchPlaceholder="Cari tools…"
          filterLabel="Semua status"
          countLabel="tools"
          countText={tools === null
            ? msg
              ? "Jumlah tools belum diketahui"
              : "Memuat tools…"
            : undefined}
          loading={tools === null}
          loadingText={msg || "Memuat tools…"}
          emptyText="Belum ada tools terdaftar."
          defaultSort="urutan"
          onViewChange={onViewChange}
          items={(tools ?? []).map((t, i) => ({
            id: t.slug,
            label: TOOL_NAMES[t.slug] ?? "Tools",
            search: t.slug,
            filter: t.visible ? "Tampil" : "Sembunyi",
            order: t.sort,
            detail: [
              ["Nama tools", TOOL_NAMES[t.slug] ?? "Tools"],
              ["Status", t.visible ? "Tampil" : "Sembunyi"],
              ["Urutan", String(i + 1)],
            ] as [string, string][],
            actions: (
              <>
                <label className="flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full bg-ice-soft/60 px-2.5 text-[13px] font-semibold dark:bg-white/[0.06]">
                  <input type="checkbox" checked={t.visible}
                    onChange={(e) => setTools((prev) => (prev ?? []).map((x) =>
                      x.slug === t.slug ? { ...x, visible: e.target.checked } : x))} />
                  Tampil
                </label>
                <button type="button" disabled={i === 0 || !reorderAman}
                  title={!reorderAman ? "Kosongkan pencarian/filter dan pakai urutan Urutan untuk menggeser" : undefined}
                  className="aks-btn-ghost aks-btn-sm disabled:opacity-40" aria-label={`Naikkan ${TOOL_NAMES[t.slug] ?? "tools"}`} onClick={() => move(i, -1)}>{"\u2191"}</button>
                <button type="button" disabled={i === (tools?.length ?? 0) - 1 || !reorderAman}
                  title={!reorderAman ? "Kosongkan pencarian/filter dan pakai urutan Urutan untuk menggeser" : undefined}
                  className="aks-btn-ghost aks-btn-sm disabled:opacity-40" aria-label={`Turunkan ${TOOL_NAMES[t.slug] ?? "tools"}`} onClick={() => move(i, 1)}>{"\u2193"}</button>
              </>
            ),
          }))}
        />
      </div>
      {!reorderAman ? (
        <p role="status" className="mt-3 text-[13px] font-medium text-ink/55 dark:text-white/55">
          Tombol naik/turun mati selama pencarian/filter aktif atau urutan bukan Urutan, supaya tools tidak berpindah ke posisi yang tidak terlihat.
        </p>
      ) : null}
      {tools && toolsAwal !== null && JSON.stringify(tools) !== toolsAwal ? (
        <p role="status" className="mt-3 inline-flex rounded-full bg-warning-soft px-3 py-1.5 text-[13px] font-bold text-warning dark:bg-warning/15 dark:text-warning-bright">
          Ada perubahan tools belum tersimpan.
        </p>
      ) : null}
      <div>
      <button type="button" disabled={busy || !tools} onClick={() => void save()} className="aks-btn-primary mt-4 shadow-lift">
        {busy ? "Menyimpan…" : "Simpan tools"}
      </button>
      </div>
    </div>
  );
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <ConfigCard label="Tampil & Urutan Tools"
        keterangan="Tools mana yang tampil di halaman Tools Belajar, dan urutannya."
        onClick={() => setConfigOpen("tools")} />
      <ConfigCard label="API Panel Dataset"
        keterangan="Panel dataset kamus eksternal: URL, token, dan status koneksi."
        onClick={() => setConfigOpen("panel")} />
      <ConfigCard label="Sumber Data & Kill Switch"
        keterangan="Lisensi sumber data dan sakelar mematikan sumber per dataset."
        onClick={() => setConfigOpen("sumber")} />
      <ConfigCard label="Sakelar Fitur"
        keterangan="Nyalakan/matikan fitur tools tanpa deploy."
        onClick={() => setConfigOpen("sakelar")} />
      <AdminSheet open={configOpen === "tools"} title="Tampil & Urutan Tools"
        dirty={tools !== null && toolsAwal !== null && JSON.stringify(tools) !== toolsAwal}
        closeDisabled={busy}
        onClose={() => setConfigOpen(null)}>
        {configOpen === "tools" ? isiTools : null}
      </AdminSheet>
      <AdminSheet open={configOpen === "panel"} title="API Panel Dataset"
        onClose={() => setConfigOpen(null)}>
        {configOpen === "panel" ? <AdminToolsApiConfig tanpaJudul /> : null}
      </AdminSheet>
      <AdminSheet open={configOpen === "sumber"} title="Sumber Data & Kill Switch"
        onClose={() => setConfigOpen(null)}>
        {configOpen === "sumber" ? <SourceRegistryAdmin tanpaJudul /> : null}
      </AdminSheet>
      <AdminSheet open={configOpen === "sakelar"} title="Sakelar Fitur"
        onClose={() => setConfigOpen(null)}>
        {configOpen === "sakelar" ? <FeatureFlagsAdmin tanpaJudul /> : null}
      </AdminSheet>
    </div>
  );
}

interface ToolsApiStatus {
  configured?: boolean;
  enabled?: boolean;
  reachable?: boolean;
  auth_ok?: boolean;
  auth_required?: boolean;
  latency_ms?: number;
  version?: string;
  error?: string;
}

function AdminToolsApiConfig({ tanpaJudul = false }: { tanpaJudul?: boolean }) {
  const [enabled, setEnabled] = useState(false);
  const [baseUrl, setBaseUrl] = useState("");
  const [token, setToken] = useState("");
  const [tokenConfigured, setTokenConfigured] = useState(false);
  const [clearToken, setClearToken] = useState(false);
  const [status, setStatus] = useState<ToolsApiStatus | null>(null);
  const [msg, setMsg] = useState("");
  const [msgKind, setMsgKind] = useState<"success" | "error" | "info">("info");
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [savedSnapshot, setSavedSnapshot] = useState("");

  const snapshot = (en: boolean, url: string, tokConf: boolean) =>
    JSON.stringify({ en, url: url.trim().replace(/\/$/, ""), tokConf });
  const dirty = loaded && (
    snapshot(enabled, baseUrl, tokenConfigured) !== savedSnapshot ||
    token.trim() !== "" || clearToken
  );

  const refreshStatus = useCallback(async () => {
    try {
      const d = await authFetch<ToolsApiStatus>("/api/v1/admin/tools-api/status");
      setStatus(d);
      return d;
    } catch {
      setStatus({ reachable: false, error: "status_unavailable" });
      return null;
    }
  }, []);

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      const d = await authFetch<{ enabled: boolean; base_url: string; token_configured: boolean }>(
        "/api/v1/admin/tools-api/config");
      setEnabled(Boolean(d.enabled));
      setBaseUrl(d.base_url ?? "");
      setTokenConfigured(Boolean(d.token_configured));
      setSavedSnapshot(snapshot(Boolean(d.enabled), d.base_url ?? "", Boolean(d.token_configured)));
      setLoaded(true);
      setMsg("");
      void refreshStatus();
    } catch (err) {
      setLoadError(true);
      setMsgKind("error");
      setMsg(err instanceof ApiError && (err.status === 401 || err.status === 403)
        ? "Config API panel hanya buat Super User/Admin Utama."
        : "Config API panel belum bisa dimuat. Form tidak dibuka supaya config asli tidak tertimpa.");
    }
  }, [refreshStatus]);

  useEffect(() => { void load(); }, [load]);

  const statusLabel = !loaded
    ? "Memuat…"
    : status?.reachable && status?.auth_ok
      ? `Terhubung${status.version ? ` v${status.version}` : ""}${typeof status.latency_ms === "number" ? ` · ${status.latency_ms} ms` : ""}`
      : status?.reachable
        ? "Panel hidup, token belum benar"
        : status?.configured
          ? "Belum terhubung · fallback lokal"
          : "Belum dikonfigurasi · fallback lokal";
  const statusOk = Boolean(status?.reachable && status?.auth_ok);

  const validate = (forTest: boolean): string => {
    const url = baseUrl.trim();
    if (!url) return "URL panel wajib diisi dulu.";
    if (!/^https?:\/\/\S+$/.test(url)) return "URL panel harus diawali http:// atau https:// dan tanpa spasi.";
    if (!forTest && enabled && clearToken && !token.trim())
      return "Panel aktif tapi token mau dihapus. Isi token baru, atau matikan panel dulu.";
    return "";
  };

  const test = async () => {
    if (testing || busy || !loaded) return;
    const problem = validate(true);
    if (problem) { setMsgKind("error"); setMsg(problem); return; }
    setTesting(true);
    setMsgKind("info");
    setMsg("Menghubungi panel…");
    try {
      const d = await authFetch<ToolsApiStatus>("/api/v1/admin/tools-api/test", {
        method: "POST",
        body: JSON.stringify({ enabled, base_url: baseUrl.trim(), token: token.trim(), clear_token: clearToken }),
      });
      setStatus(d);
      if (d.reachable && d.auth_ok) {
        setMsgKind("success");
        setMsg(`Koneksi berhasil${d.version ? ` (panel v${d.version})` : ""}, token benar. ${enabled ? "Tinggal Simpan API panel." : "Nyalakan Aktifkan panel, lalu Simpan API panel."}`);
      } else if (d.reachable) {
        setMsgKind("error");
        setMsg(d.auth_required
          ? "Panel hidup, tapi token salah atau kosong. Samakan token dengan API_TOKEN di .env panel, lalu Tes Koneksi lagi."
          : "Panel hidup, tapi endpoint dataset menolak. Cek token panel, lalu Tes Koneksi lagi.");
      } else {
        setMsgKind("error");
        setMsg("Panel tidak terjangkau dari VPS utama. Cek URL, port, dan panelnya hidup, lalu Tes Koneksi lagi. Web tetap jalan pakai fallback lokal.");
      }
    } catch {
      setMsgKind("error");
      setMsg("Tes koneksi gagal. Cek URL panel publik dan izin akun, lalu coba lagi.");
    } finally {
      setTesting(false);
    }
  };

  const save = async () => {
    if (busy || testing || !loaded) return;
    if (enabled || baseUrl.trim()) {
      const problem = validate(false);
      if (problem) { setMsgKind("error"); setMsg(problem); return; }
    }
    setBusy(true);
    setMsgKind("info");
    setMsg("Menyimpan config API panel…");
    try {
      const d = await authFetch<{ enabled: boolean; base_url: string; token_configured: boolean }>(
        "/api/v1/admin/tools-api/config",
        { method: "PUT", body: JSON.stringify({ enabled, base_url: baseUrl.trim(), token: token.trim(), clear_token: clearToken }) });
      setEnabled(Boolean(d.enabled));
      setBaseUrl(d.base_url ?? "");
      setTokenConfigured(Boolean(d.token_configured));
      setSavedSnapshot(snapshot(Boolean(d.enabled), d.base_url ?? "", Boolean(d.token_configured)));
      setToken("");
      setClearToken(false);
      const fresh = await refreshStatus();
      if (!d.enabled) {
        setMsgKind("info");
        setMsg("Config tersimpan, tapi panel belum aktif. Nyalakan Aktifkan panel lalu Simpan lagi supaya dataset panel dipakai. Sekarang fallback lokal yang jalan.");
      } else if (fresh?.reachable && fresh?.auth_ok) {
        setMsgKind("success");
        setMsg("Config API panel tersimpan dan panel terhubung. Dataset panel sekarang dipakai.");
      } else if (fresh?.reachable) {
        setMsgKind("error");
        setMsg("Config tersimpan, panel hidup, tapi token belum benar. Perbaiki token lalu Tes Koneksi dan Simpan lagi. Fallback lokal tetap jalan.");
      } else {
        setMsgKind("error");
        setMsg("Config tersimpan, tapi panel belum terjangkau dari VPS utama. Cek URL/port/panel hidup. Fallback lokal tetap jalan.");
      }
    } catch {
      setMsgKind("error");
      setMsg("Gagal menyimpan. Cek URL panel publik dan izin akun, lalu coba lagi.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={tanpaJudul ? undefined : card} aria-labelledby={tanpaJudul ? undefined : "api-panel-title"} aria-label={tanpaJudul ? "API panel dataset" : undefined}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {tanpaJudul ? null : (<>
            <h2 id="api-panel-title" className={title}>API Panel Dataset</h2>
            <span aria-hidden="true" className="mt-2 block h-[3px] w-12 rounded-full bg-ice" />
          </>)}
          <p className={desc}>
            Kamus, dataset, indeks, cache non-sensitif saja. AI, auth, data member tetap di VPS utama.
          </p>
        </div>
        <span role="status" className={`inline-flex min-h-[36px] shrink-0 items-center gap-2 rounded-full px-3.5 text-[13px] font-bold ${statusOk
          ? "bg-success-soft text-success dark:bg-success/15 dark:text-success-bright"
          : "bg-warning-soft text-warning dark:bg-warning/15 dark:text-warning-bright"}`}>
          <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${statusOk ? "bg-success" : "bg-warning"}`} />
          {statusLabel}
        </span>
      </div>

      {!loaded ? (
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <p className="text-sm text-ink/60 dark:text-white/60">
            {loadError ? "Belum termuat." : "Memuat config API panel…"}
          </p>
          {loadError ? (
            <button type="button" className="aks-btn-secondary aks-btn-sm" onClick={() => void load()}>Muat Ulang</button>
          ) : null}
        </div>
      ) : (
        <>
          <ol className="mt-5 grid gap-2 text-[13px] font-semibold text-ink/65 dark:text-white/65 sm:grid-cols-3">
            <li className="rounded-2xl bg-ice-soft/60 px-3.5 py-2.5 dark:bg-white/[0.06]">1. Isi URL + token panel</li>
            <li className="rounded-2xl bg-ice-soft/60 px-3.5 py-2.5 dark:bg-white/[0.06]">2. Tes Koneksi sampai berhasil</li>
            <li className="rounded-2xl bg-ice-soft/60 px-3.5 py-2.5 dark:bg-white/[0.06]">3. Aktifkan panel, lalu Simpan</li>
          </ol>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-ink/10 bg-white/50 px-4 py-3.5 dark:border-white/10 dark:bg-black/20">
            <span className="min-w-0">
              <span className="block text-[15px] font-bold">Aktifkan panel</span>
              <span className="block text-[13px] leading-5 text-ink/60 dark:text-white/60">
                {enabled ? "Dataset panel dipakai, fallback lokal bila panel mati." : "Mati: semua tools pakai dataset lokal VPS utama."}
              </span>
            </span>
            <button type="button" role="switch" aria-checked={enabled}
              aria-label="Aktifkan panel"
              onClick={() => setEnabled((v) => !v)}
              className={`relative h-11 w-[76px] shrink-0 rounded-full transition ${enabled ? "bg-ice" : "bg-ink/20 dark:bg-white/20"}`}>
              <span aria-hidden="true" className={`absolute top-1 h-9 w-9 rounded-full bg-white shadow transition-all ${enabled ? "left-[36px]" : "left-1"}`} />
              <span className={`absolute inset-y-0 flex items-center text-[11px] font-extrabold ${enabled ? "left-3 text-white" : "right-2.5 text-ink/60 dark:text-white/70"}`}>
                {enabled ? "ON" : "OFF"}
              </span>
            </button>
          </div>

          <div className="mt-5 grid gap-4">
            <label className="block">
              <span className="aks-label">URL panel</span>
              <input className="aks-input mt-1.5 w-full" value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="http://id2.lexdigitalhost.web.id:25569" inputMode="url" autoComplete="off" />
            </label>
            <div>
              <label className="block" htmlFor="tools-api-token">
                <span className="aks-label">Token panel</span>
              </label>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <input id="tools-api-token" className="aks-input min-w-0 flex-1" type="password" value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder={tokenConfigured ? "Kosongkan bila token tidak diganti" : "Tempel token dari .env panel"}
                  autoComplete="new-password" />
                <span className={`inline-flex min-h-[36px] shrink-0 items-center rounded-full px-3 text-[13px] font-bold ${tokenConfigured
                  ? "bg-success-soft text-success dark:bg-success/15 dark:text-success-bright"
                  : "bg-warning-soft text-warning dark:bg-warning/15 dark:text-warning-bright"}`}>
                  {tokenConfigured ? "Token tersimpan" : "Token belum tersimpan"}
                </span>
              </div>
              <p className="mt-1.5 text-[13px] leading-5 text-ink/55 dark:text-white/55">
                Token tersimpan terenkripsi dan tidak ditampilkan lagi. Kosongkan bila tidak diganti.
              </p>
              {tokenConfigured ? (
                <label className="mt-2 flex min-h-[44px] cursor-pointer items-center gap-2.5 text-sm font-semibold text-danger dark:text-danger-bright">
                  <input type="checkbox" className="h-5 w-5 shrink-0" checked={clearToken}
                    onChange={(e) => setClearToken(e.target.checked)} />
                  Hapus token tersimpan saat Simpan
                </label>
              ) : null}
            </div>
          </div>

          {dirty ? (
            <p role="status" className="mt-4 inline-flex rounded-full bg-warning-soft px-3 py-1.5 text-[13px] font-bold text-warning dark:bg-warning/15 dark:text-warning-bright">
              Ada perubahan belum tersimpan.
            </p>
          ) : null}
        </>
      )}

      {msg ? (
        <p role={msgKind === "error" ? "alert" : "status"}
          className={`mt-4 rounded-2xl px-4 py-3 text-sm font-semibold leading-6 ${msgKind === "success"
            ? "bg-success-soft text-success dark:bg-success/15 dark:text-success-bright"
            : msgKind === "error"
              ? "bg-danger-soft text-danger dark:bg-danger/15 dark:text-danger-bright"
              : "bg-ice-soft/70 text-ink/75 dark:bg-white/[0.07] dark:text-white/80"}`}>
          {msg}
        </p>
      ) : null}

      {loaded ? (
        <div className="mt-5 flex flex-wrap gap-2.5">
          <button type="button" disabled={busy || testing} onClick={() => void test()}
            className="aks-btn-secondary min-h-[48px] flex-1 sm:flex-none">
            {testing ? "Menghubungi panel…" : "Tes Koneksi"}
          </button>
          <button type="button" disabled={busy || testing} onClick={() => void save()}
            className="aks-btn-primary min-h-[48px] flex-1 shadow-lift sm:flex-none">
            {busy ? "Menyimpan…" : "Simpan API panel"}
          </button>
        </div>
      ) : null}
    </section>
  );
}

function aiProviderName(provider: string, baseUrl: string): string {
  const host = baseUrl.toLowerCase();
  if (host.includes("sumopod")) return "SumoPod";
  if (host.includes("zephrouter")) return "Zephrouter";
  if (host.includes("openrouter")) return "OpenRouter";
  if (host.includes("groq")) return "Groq";
  return provider === "gemini" ? "Gemini" : "OpenAI / kompatibel";
}

export function AdminAiConfig() {
  const [form, setForm] = useState({
    provider: "gemini", model: "", base_url: "",
    daily_limit: 20, api_key: "",
    fallback_provider: "", fallback_model: "",
    fallback_base_url: "", fallback_api_key: "",
    fallback2_provider: "", fallback2_model: "",
    fallback2_base_url: "", fallback2_api_key: "",
  });
  const [keySet, setKeySet] = useState(false);
  const [fallbackKeySet, setFallbackKeySet] = useState(false);
  const [fallback2KeySet, setFallback2KeySet] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [msg, setMsg] = useState("");
  const [terlarang, setTerlarang] = useState(false);
  // Gagal muat selain 403 bukan "terlarang": form tetap tertutup
  // (jangan simpan default menimpa konfigurasi asli), ada retry.
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [aiOpen, setAiOpen] = useState<null | "utama" | "cadangan" | "cadangan2">(null);
  const loadConfig = useCallback(() => {
    setLoadError(false);
    authFetch<{ provider: string; model: string; base_url: string;
      daily_limit: number; key_configured: boolean;
      fallback_provider?: string; fallback_model?: string;
      fallback_base_url?: string; fallback_key_configured?: boolean;
      fallback2_provider?: string; fallback2_model?: string;
      fallback2_base_url?: string; fallback2_key_configured?: boolean }>(
      "/api/v1/admin/akspen-ai-config",
    ).then((d) => {
      setForm({ provider: d.provider, model: d.model,
        base_url: d.base_url ?? "", daily_limit: d.daily_limit, api_key: "",
        fallback_provider: d.fallback_provider ?? "",
        fallback_model: d.fallback_model ?? "",
        fallback_base_url: d.fallback_base_url ?? "",
        fallback_api_key: "",
        fallback2_provider: d.fallback2_provider ?? "",
        fallback2_model: d.fallback2_model ?? "",
        fallback2_base_url: d.fallback2_base_url ?? "",
        fallback2_api_key: "" });
      setKeySet(d.key_configured);
      setFallbackKeySet(Boolean(d.fallback_key_configured));
      setFallback2KeySet(Boolean(d.fallback2_key_configured));
      setLoaded(true);
      setMsg("");
    }).catch((err) => {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        setTerlarang(true);
        setMsg("Konfigurasi AI hanya untuk Super User.");
      } else {
        setLoadError(true);
        setMsg("Konfigurasi AI belum bisa dimuat. Form tidak dibuka supaya konfigurasi asli tidak tertimpa.");
      }
    });
  }, []);
  useEffect(() => { loadConfig(); }, [loadConfig]);
  const save = async () => {
    // Jangan pernah simpan sebelum konfigurasi asli termuat:
    // form default akan mengosongkan provider cadangan/key.
    if (busy || !loaded) return;
    if (!Number.isFinite(form.daily_limit) || form.daily_limit < 0 || form.daily_limit > 1000) {
      setMsg("Batas harian harus 0–1000 (0 = tanpa batas).");
      return;
    }
    if (!form.model.trim()) {
      setMsg("Model utama wajib diisi.");
      return;
    }
    if ((form.fallback_provider && !form.fallback_model.trim()) ||
        (form.fallback2_provider && !form.fallback2_model.trim())) {
      setMsg("Model cadangan wajib diisi.");
      return;
    }
    for (const url of [form.base_url, form.fallback_base_url, form.fallback2_base_url]) {
      if (url.trim() && !/^https:\/\/\S+$/.test(url.trim())) {
        setMsg("Base URL harus https:// yang valid, atau kosongkan.");
        return;
      }
    }
    setBusy(true);
    try {
      const d = await authFetch<{ key_configured: boolean;
        fallback_key_configured?: boolean;
        fallback2_key_configured?: boolean }>(
        "/api/v1/admin/akspen-ai-config",
        { method: "PUT", body: JSON.stringify({
          ...form, clear_fallback: !form.fallback_provider,
          clear_fallback2: !form.fallback2_provider }) },
      );
      setKeySet(d.key_configured);
      setFallbackKeySet(Boolean(d.fallback_key_configured));
      setFallback2KeySet(Boolean(d.fallback2_key_configured));
      setForm({ ...form, api_key: "", fallback_api_key: "", fallback2_api_key: "" });
      setMsg("Konfigurasi AI tersimpan. Key tidak ditampilkan lagi.");
    } catch { setMsg("Gagal menyimpan konfigurasi AI."); } finally { setBusy(false); }
  };
  const providerOptions = [
    { value: "gemini", label: "Gemini" },
    { value: "openai", label: "OpenAI / kompatibel" },
  ];
  return (
    <section className={card}>
      <Head sub="Provider utama + dua cadangan Tanya AI. Semua bisa diganti dari sini, tanpa edit kode. Kosongkan key untuk mempertahankan yang lama.">
        Konfigurasi API AI
      </Head>
      {msg ? <p role={loadError ? "alert" : "status"} className="mt-3 text-sm font-semibold">{msg}</p> : null}
      {terlarang ? null : !loaded ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <p className="text-sm text-ink/60 dark:text-white/60">
            {loadError ? "Belum termuat." : "Memuat konfigurasi AI…"}
          </p>
          {loadError ? (
            <button type="button" className="aks-btn-secondary aks-btn-sm" onClick={loadConfig}>Muat Ulang</button>
          ) : null}
        </div>
      ) : (<>
      {loaded ? (
        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          <button type="button" onClick={() => setAiOpen("utama")} className="rounded-[18px] border border-ink/10 bg-white/50 px-4 py-3 text-left transition-transform active:scale-[0.99] dark:border-white/10 dark:bg-black/20">
            <p className="text-xs font-bold uppercase tracking-wide text-ink/55 dark:text-white/55">Utama · Ketuk buat edit</p>
            <p className="mt-1 font-bold">{aiProviderName(form.provider, form.base_url)} · {form.model || "-"}</p>
            <p className="text-sm text-ink/65 dark:text-white/65">Key {keySet ? "sudah terisi" : "belum terisi"} · {form.daily_limit === 0 ? "tanpa batas harian" : `batas ${form.daily_limit}/member/hari`}</p>
          </button>
          <button type="button" onClick={() => setAiOpen("cadangan")} className="rounded-[18px] border border-ink/10 bg-white/50 px-4 py-3 text-left transition-transform active:scale-[0.99] dark:border-white/10 dark:bg-black/20">
            <p className="text-xs font-bold uppercase tracking-wide text-ink/55 dark:text-white/55">Cadangan · Ketuk buat edit</p>
            <p className="mt-1 font-bold">{form.fallback_provider
              ? `${aiProviderName(form.fallback_provider, form.fallback_base_url)} · ${form.fallback_model || "-"}`
              : "Tidak ada"}</p>
            <p className="text-sm text-ink/65 dark:text-white/65">{form.fallback_provider
              ? `Key ${fallbackKeySet ? "sudah terisi" : "belum terisi"} · dipakai otomatis bila utama gagal`
              : "Ketuk buat menambahkan"}</p>
          </button>
          <button type="button" onClick={() => setAiOpen("cadangan2")} className="rounded-[18px] border border-ink/10 bg-white/50 px-4 py-3 text-left transition-transform active:scale-[0.99] dark:border-white/10 dark:bg-black/20">
            <p className="text-xs font-bold uppercase tracking-wide text-ink/55 dark:text-white/55">Cadangan 2 · Ketuk buat edit</p>
            <p className="mt-1 font-bold">{form.fallback2_provider
              ? `${aiProviderName(form.fallback2_provider, form.fallback2_base_url)} · ${form.fallback2_model || "-"}`
              : "Tidak ada"}</p>
            <p className="text-sm text-ink/65 dark:text-white/65">{form.fallback2_provider
              ? `Key ${fallback2KeySet ? "sudah terisi" : "belum terisi"} · dipakai bila utama + cadangan gagal`
              : "Ketuk buat menambahkan"}</p>
          </button>
        </div>
      ) : null}
      <AdminSheet open={aiOpen === "utama"} title="Provider AI Utama" closeDisabled={busy} onClose={() => setAiOpen(null)}>
        {aiOpen === "utama" ? (<>        <div className="mb-4 flex flex-wrap items-center gap-2">
          <span className="text-sm font-bold">Preset:</span>
          <button type="button" className="aks-btn-secondary aks-btn-sm" onClick={() => { setForm({ ...form, provider: "openai", base_url: "https://api.zephrouter.com/v1", model: "glm-4.7-flash" }); setMsg("Preset Zephrouter utama terisi. Tinggal tempel API key lalu simpan."); }}>Zephrouter sebagai utama</button>
        </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div><span className="aks-label">Provider utama</span>
          <AdminSelect ariaLabel="Provider utama" className="mt-1.5" value={form.provider}
            onChange={(v) => setForm({ ...form, provider: v })}
            options={providerOptions} /></div>
        <label className="block"><span className="aks-label">Model utama</span>
          <input className="aks-input" placeholder="gemini-3.5-flash-lite" value={form.model}
            onChange={(e) => setForm({ ...form, model: e.target.value })} /></label>
        <label className="block sm:col-span-2"><span className="aks-label">
          API key utama {keySet ? "(sudah terisi)" : "(belum terisi)"}</span>
          <input className="aks-input" type="password" autoComplete="off"
            placeholder={keySet ? "Kosongkan bila tidak diganti" : "Tempel API key"}
            value={form.api_key}
            onChange={(e) => setForm({ ...form, api_key: e.target.value })} /></label>
        <label className="block"><span className="aks-label">Base URL utama (opsional)</span>
          <input className="aks-input" placeholder="https://api.openai.com/v1" value={form.base_url}
            onChange={(e) => setForm({ ...form, base_url: e.target.value })} /></label>
        <label className="block"><span className="aks-label">Batas harian per member (0 = tanpa batas)</span>
          <input className="aks-input" type="number" min={0} max={1000} value={form.daily_limit}
            onChange={(e) => setForm({ ...form, daily_limit: Number(e.target.value) })} /></label>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" disabled={busy || !loaded} onClick={() => void save()} className="aks-btn-primary shadow-lift disabled:opacity-60">
          {busy ? "Menyimpan…" : "Simpan konfigurasi AI"}
        </button>
        <button type="button" className="aks-btn-ghost" onClick={() => setAiOpen(null)}>Tutup</button>
      </div>
</>) : null}
      </AdminSheet>
      <AdminSheet open={aiOpen === "cadangan"} title="Provider AI Cadangan" closeDisabled={busy} onClose={() => setAiOpen(null)}>
        {aiOpen === "cadangan" ? (<>        <div className="mb-4 flex flex-wrap items-center gap-2">
          <span className="text-sm font-bold">Preset:</span>
          <button type="button" className="aks-btn-secondary aks-btn-sm" onClick={() => { setForm({ ...form, fallback_provider: "openai", fallback_base_url: "https://api.zephrouter.com/v1", fallback_model: "glm-4.7-flash" }); setMsg("Preset Zephrouter cadangan terisi. Tinggal tempel API key lalu simpan."); }}>Zephrouter sebagai cadangan</button>
        </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div><span className="aks-label">Provider cadangan</span>
          <AdminSelect ariaLabel="Provider cadangan" className="mt-1.5" value={form.fallback_provider}
            onChange={(v) => setForm({ ...form, fallback_provider: v })}
            options={[{ value: "", label: "Tidak ada" }, ...providerOptions]} /></div>
        <label className="block"><span className="aks-label">Model cadangan</span>
          <input className="aks-input" placeholder="glm-5.3-flash" value={form.fallback_model}
            onChange={(e) => setForm({ ...form, fallback_model: e.target.value })} /></label>
        <label className="block sm:col-span-2"><span className="aks-label">
          API key cadangan {fallbackKeySet ? "(sudah terisi)" : "(belum terisi)"}</span>
          <input className="aks-input" type="password" autoComplete="off"
            placeholder={fallbackKeySet ? "Kosongkan bila tidak diganti" : "Tempel API key cadangan"}
            value={form.fallback_api_key}
            onChange={(e) => setForm({ ...form, fallback_api_key: e.target.value })} /></label>
        <label className="block sm:col-span-2"><span className="aks-label">Base URL cadangan</span>
          <input className="aks-input" placeholder="https://ai.sumopod.com/v1" value={form.fallback_base_url}
            onChange={(e) => setForm({ ...form, fallback_base_url: e.target.value })} /></label>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" disabled={busy || !loaded} onClick={() => void save()} className="aks-btn-primary shadow-lift disabled:opacity-60">
          {busy ? "Menyimpan…" : "Simpan konfigurasi AI"}
        </button>
        <button type="button" className="aks-btn-ghost" onClick={() => setAiOpen(null)}>Tutup</button>
      </div>
</>) : null}
      </AdminSheet>
      <AdminSheet open={aiOpen === "cadangan2"} title="Provider AI Cadangan 2" closeDisabled={busy} onClose={() => setAiOpen(null)}>
        {aiOpen === "cadangan2" ? (<>        <div className="mb-4 flex flex-wrap items-center gap-2">
          <span className="text-sm font-bold">Preset:</span>
          <button type="button" className="aks-btn-secondary aks-btn-sm" onClick={() => { setForm({ ...form, fallback2_provider: "openai", fallback2_base_url: "https://api.groq.com/openai/v1", fallback2_model: "openai/gpt-oss-20b" }); setMsg("Preset Groq cadangan 2 terisi. Tinggal tempel API key Groq lalu simpan."); }}>Groq sebagai cadangan 2</button>
        </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div><span className="aks-label">Provider cadangan 2</span>
          <AdminSelect ariaLabel="Provider cadangan 2" className="mt-1.5" value={form.fallback2_provider}
            onChange={(v) => setForm({ ...form, fallback2_provider: v })}
            options={[{ value: "", label: "Tidak ada" }, ...providerOptions]} /></div>
        <label className="block"><span className="aks-label">Model cadangan 2</span>
          <input className="aks-input" placeholder="openai/gpt-oss-20b" value={form.fallback2_model}
            onChange={(e) => setForm({ ...form, fallback2_model: e.target.value })} /></label>
        <label className="block sm:col-span-2"><span className="aks-label">
          API key cadangan 2 {fallback2KeySet ? "(sudah terisi)" : "(belum terisi)"}</span>
          <input className="aks-input" type="password" autoComplete="off"
            placeholder={fallback2KeySet ? "Kosongkan bila tidak diganti" : "Tempel API key cadangan 2"}
            value={form.fallback2_api_key}
            onChange={(e) => setForm({ ...form, fallback2_api_key: e.target.value })} /></label>
        <label className="block sm:col-span-2"><span className="aks-label">Base URL cadangan 2</span>
          <input className="aks-input" placeholder="https://api.groq.com/openai/v1" value={form.fallback2_base_url}
            onChange={(e) => setForm({ ...form, fallback2_base_url: e.target.value })} /></label>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" disabled={busy || !loaded} onClick={() => void save()} className="aks-btn-primary shadow-lift disabled:opacity-60">
          {busy ? "Menyimpan…" : "Simpan konfigurasi AI"}
        </button>
        <button type="button" className="aks-btn-ghost" onClick={() => setAiOpen(null)}>Tutup</button>
      </div>
</>) : null}
      </AdminSheet>
      </>)}
    </section>
  );
}
