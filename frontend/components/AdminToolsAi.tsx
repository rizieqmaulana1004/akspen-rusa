"use client";

// Panel admin rombak: Kelola Kamus (KBBI dataset + entri kustom
// KBBI/tesaurus, kosakata sastra & istilah lewat AdminGlossary),
// Atur Tools (tampil/sembunyi + urutan), Konfigurasi AI
// (provider/model/key write-only/batas harian, Super User).

import { useEffect, useState } from "react";
import { useConfirm } from "@/components/ConfirmDialog";
import { authFetch } from "@/lib/api";
import { AdminGlossary } from "@/components/AdminGlossary";
import { AdminSelect, AdminSheet } from "@/components/AdminUi";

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
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingWord, setEditingWord] = useState("");
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = () =>
    authFetch<{ entries: KamusEntry[]; dataset_entries: number }>(
      "/api/v1/admin/akspen-kamus-custom",
    ).then((d) => {
      setEntries(d.entries ?? []);
      setDataset(d.dataset_entries ?? 0);
    }).catch(() => setMsg("Data kamus belum bisa dimuat."));

  useEffect(() => { void load(); }, []);

  const save = async () => {
    if (busy || !form.word.trim()) return;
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
      // tidak dobel.
      if (editingId && form.word.trim().toLowerCase() !== editingWord.toLowerCase()) {
        const after = await authFetch<{ entries: KamusEntry[] }>(
          `/api/v1/admin/akspen-kamus-custom/${editingId}`, { method: "DELETE" });
        setEntries(after.entries ?? []);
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

  const filtered = entries.filter((e) => {
    const q = query.trim().toLowerCase();
    return !q || `${e.word} ${e.meaning}`.toLowerCase().includes(q);
  });
  const pages = Math.max(1, Math.ceil(filtered.length / 20));
  const halaman = Math.min(page, pages);

  return (
    <div className="space-y-5">
      <section className={card}>
        <Head sub={`Dataset KBBI lokal ${dataset.toLocaleString("id-ID")} entri. Entri kustom di bawah menimpa/menambah dataset.`}>
          KBBI &amp; Tesaurus
        </Head>
        {msg ? <p role="status" className="mt-3 text-sm font-semibold">{msg}</p> : null}
        <button type="button" className="aks-btn-primary mt-4 shadow-lift" onClick={() => { setForm({ word: "", word_class: "", meaning: "", standard_form: "", synonyms: "", antonyms: "" }); setEditingId(null); setFormError(""); setModalOpen(true); }}>Tambah Entri</button>
        <AdminSheet open={modalOpen} title={editingId ? "Edit Entri Kamus" : "Tambah Entri Kamus"} onClose={() => setModalOpen(false)}>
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
            className="aks-btn-primary shadow-lift">{busy ? "Menyimpan…" : "Simpan entri"}</button>
          <button type="button" onClick={() => setModalOpen(false)} className="aks-btn-ghost">Batal</button>
        </div>

        </AdminSheet>
        <input type="search" value={query} aria-label="Cari entri kamus"
          placeholder="Cari entri kustom…" className="aks-input mt-6 rounded-full"
          onChange={(e) => { setQuery(e.target.value); setPage(1); }} />
        <div className="mt-3 max-h-[360px] space-y-2 overflow-auto">
          {filtered.length === 0 ? (
            <p className="text-sm text-ink/55 dark:text-white/55">Belum ada entri kustom yang cocok.</p>
          ) : filtered
              .slice((halaman - 1) * 20, halaman * 20).map((e) => (
            <div key={e.id} className="flex flex-wrap items-center gap-2 rounded-[18px] border border-ink/10 bg-white/50 px-3.5 py-2.5 dark:border-white/10 dark:bg-black/20">
              <span className="font-bold">{e.word}</span>
              <span className="min-w-0 flex-1 basis-[160px] truncate text-sm text-ink/65 dark:text-white/65" title={e.meaning}>{e.meaning}</span>
              <button type="button" className="aks-btn-ghost aks-btn-sm" onClick={() =>
                { setForm({ word: e.word, word_class: e.word_class, meaning: e.meaning,
                  standard_form: e.standard_form, synonyms: e.synonyms.join(", "),
                  antonyms: e.antonyms.join(", ") }); setEditingId(e.id); setEditingWord(e.word); setFormError(""); setModalOpen(true); }}>Edit</button>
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
            </div>
          ))}
        </div>
        <div className="mt-3 flex items-center gap-2 text-sm">
          <span>{filtered.length} entri kustom · halaman {halaman}/{pages}</span>
          <span className="ml-auto flex gap-1">
            <button type="button" className="aks-btn-ghost aks-btn-sm" disabled={halaman <= 1}
              onClick={() => setPage(halaman - 1)}>Sebelumnya</button>
            <button type="button" className="aks-btn-ghost aks-btn-sm"
              disabled={halaman >= pages}
              onClick={() => setPage(halaman + 1)}>Berikutnya</button>
          </span>
        </div>
      </section>
      <AdminGlossary />
    </div>
  );
}

interface ToolSetting { slug: string; visible: boolean; sort: number }
const TOOL_NAMES: Record<string, string> = {
  "tanya-ai": "Tanya AI", kbbi: "Cek KBBI & Kata Baku",
  tesaurus: "Tesaurus", "kamus-bahasa": "Kamus Bahasa Dunia",
  "kosakata-sastra": "Kosakata Sastra",
  "kamus-istilah": "Kamus Istilah Kepenulisan",
  "cek-ejaan": "Cek Ejaan PUEBI/EYD",
  "hitung-kata": "Hitung Kata & Kata Berulang",
  "analisis-bab": "Analisis Bab",
  "analisis-dialog": "Analisis Dialog & Narasi", "analisis-narasi": "Analisis Narasi",
  "nama-tokoh": "Generator Nama Tokoh",
  "prompt-latihan": "Prompt Latihan",
};

export function AdminToolsConfig() {
  const [tools, setTools] = useState<ToolSetting[] | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    authFetch<{ tools: ToolSetting[] }>("/api/v1/akspen-tools-config")
      .then((d) => setTools([...(d.tools ?? [])].sort((a, b) => a.sort - b.sort)))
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
      setMsg("Tools tersimpan. Halaman /tools mengikuti urutan ini.");
    } catch { setMsg("Gagal menyimpan tools."); } finally { setBusy(false); }
  };
  return (
    <section className={card}>
      <Head sub="Tampil/sembunyi dan urutan Tools Belajar di halaman /tools.">
        Atur Tools
      </Head>
      {msg ? <p role="status" className="mt-3 text-sm font-semibold">{msg}</p> : null}
      {tools === null ? (
        <p className="mt-5 text-sm font-semibold text-ink/60 dark:text-white/60">{msg || "Memuat tools…"}</p>
      ) : tools.length === 0 ? (
        <p className="mt-5 text-sm text-ink/55 dark:text-white/55">Belum ada tools terdaftar.</p>
      ) : (
      <div className="mt-5 space-y-2">
        {tools.map((t, i) => (
          <div key={t.slug} className="flex flex-wrap items-center gap-2 rounded-[18px] border border-ink/10 bg-white/50 px-3.5 py-2.5 dark:border-white/10 dark:bg-black/20">
            <span className="min-w-0 flex-1 basis-[160px] truncate font-semibold">{TOOL_NAMES[t.slug] ?? t.slug}</span>
            <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full bg-ice-soft/60 px-3.5 text-sm font-semibold dark:bg-white/[0.06]">
              <input type="checkbox" checked={t.visible}
                onChange={(e) => setTools((prev) => (prev ?? []).map((x) =>
                  x.slug === t.slug ? { ...x, visible: e.target.checked } : x))} />
              Tampil
            </label>
            <button type="button" disabled={i === 0} className="aks-btn-ghost aks-btn-sm disabled:opacity-40" aria-label={`Naikkan ${TOOL_NAMES[t.slug] ?? t.slug}`} onClick={() => move(i, -1)}>{"↑"}</button>
            <button type="button" disabled={i === tools.length - 1} className="aks-btn-ghost aks-btn-sm disabled:opacity-40" aria-label={`Turunkan ${TOOL_NAMES[t.slug] ?? t.slug}`} onClick={() => move(i, 1)}>{"↓"}</button>
          </div>
        ))}
      </div>
      )}
      <button type="button" disabled={busy || !tools} onClick={() => void save()} className="aks-btn-primary mt-4 shadow-lift">
        {busy ? "Menyimpan…" : "Simpan tools"}
      </button>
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
  });
  const [keySet, setKeySet] = useState(false);
  const [fallbackKeySet, setFallbackKeySet] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [msg, setMsg] = useState("");
  const [terlarang, setTerlarang] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    authFetch<{ provider: string; model: string; base_url: string;
      daily_limit: number; key_configured: boolean;
      fallback_provider?: string; fallback_model?: string;
      fallback_base_url?: string; fallback_key_configured?: boolean }>(
      "/api/v1/admin/akspen-ai-config",
    ).then((d) => {
      setForm({ provider: d.provider, model: d.model,
        base_url: d.base_url ?? "", daily_limit: d.daily_limit, api_key: "",
        fallback_provider: d.fallback_provider ?? "",
        fallback_model: d.fallback_model ?? "",
        fallback_base_url: d.fallback_base_url ?? "",
        fallback_api_key: "" });
      setKeySet(d.key_configured);
      setFallbackKeySet(Boolean(d.fallback_key_configured));
      setLoaded(true);
    }).catch(() => {
      setTerlarang(true);
      setMsg("Konfigurasi AI hanya untuk Super User.");
    });
  }, []);
  const save = async () => {
    if (busy) return;
    if (!Number.isFinite(form.daily_limit) || form.daily_limit < 1 || form.daily_limit > 1000) {
      setMsg("Batas harian harus 1–1000.");
      return;
    }
    if (form.fallback_provider && !form.fallback_model.trim()) {
      setMsg("Model cadangan wajib diisi.");
      return;
    }
    setBusy(true);
    try {
      const d = await authFetch<{ key_configured: boolean;
        fallback_key_configured?: boolean }>(
        "/api/v1/admin/akspen-ai-config",
        { method: "PUT", body: JSON.stringify({
          ...form, clear_fallback: !form.fallback_provider }) },
      );
      setKeySet(d.key_configured);
      setFallbackKeySet(Boolean(d.fallback_key_configured));
      setForm({ ...form, api_key: "", fallback_api_key: "" });
      setMsg("Konfigurasi AI tersimpan. Key tidak ditampilkan lagi.");
    } catch { setMsg("Gagal menyimpan konfigurasi AI."); } finally { setBusy(false); }
  };
  const providerOptions = [
    { value: "gemini", label: "Gemini" },
    { value: "openai", label: "OpenAI / kompatibel" },
  ];
  return (
    <section className={card}>
      <Head sub="Provider utama + cadangan Tanya AI. Semua bisa diganti dari sini, tanpa edit kode. Kosongkan key untuk mempertahankan yang lama.">
        Konfigurasi API AI
      </Head>
      {msg ? <p role="status" className="mt-3 text-sm font-semibold">{msg}</p> : null}
      {terlarang ? null : (<>
      {loaded ? (
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <div className="rounded-[18px] border border-ink/10 bg-white/50 px-4 py-3 dark:border-white/10 dark:bg-black/20">
            <p className="text-xs font-bold uppercase tracking-wide text-ink/55 dark:text-white/55">Utama</p>
            <p className="mt-1 font-bold">{aiProviderName(form.provider, form.base_url)} · {form.model || "-"}</p>
            <p className="text-sm text-ink/65 dark:text-white/65">Key {keySet ? "sudah terisi" : "belum terisi"} · batas {form.daily_limit}/member/hari</p>
          </div>
          <div className="rounded-[18px] border border-ink/10 bg-white/50 px-4 py-3 dark:border-white/10 dark:bg-black/20">
            <p className="text-xs font-bold uppercase tracking-wide text-ink/55 dark:text-white/55">Cadangan</p>
            <p className="mt-1 font-bold">{form.fallback_provider
              ? `${aiProviderName(form.fallback_provider, form.fallback_base_url)} · ${form.fallback_model || "-"}`
              : "Tidak ada"}</p>
            <p className="text-sm text-ink/65 dark:text-white/65">{form.fallback_provider
              ? `Key ${fallbackKeySet ? "sudah terisi" : "belum terisi"} · dipakai otomatis bila utama gagal`
              : "Tambahkan di bawah bila perlu"}</p>
          </div>
        </div>
      ) : null}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold">Preset:</span>
        <button type="button" className="aks-btn-secondary aks-btn-sm" onClick={() => { setForm({ ...form, provider: "openai", base_url: "https://api.zephrouter.com/v1", model: "glm-4.7-flash" }); setMsg("Preset Zephrouter utama terisi. Tinggal tempel API key sk-zeph-… lalu simpan."); }}>Zephrouter sebagai utama</button>
        <button type="button" className="aks-btn-secondary aks-btn-sm" onClick={() => { setForm({ ...form, fallback_provider: "openai", fallback_base_url: "https://api.zephrouter.com/v1", fallback_model: "glm-4.7-flash" }); setMsg("Preset Zephrouter cadangan terisi. Tinggal tempel API key sk-zeph-… lalu simpan."); }}>Zephrouter sebagai cadangan</button>
        <span className="text-[13px] text-ink/55 dark:text-white/55">Model paket Unlimited, base URL terisi otomatis.</span>
      </div>
      <h3 className="mt-6 font-bold">Provider utama</h3>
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
        <label className="block"><span className="aks-label">Batas harian per member</span>
          <input className="aks-input" type="number" min={1} max={1000} value={form.daily_limit}
            onChange={(e) => setForm({ ...form, daily_limit: Number(e.target.value) })} /></label>
      </div>
      <h3 className="mt-6 font-bold">Provider cadangan</h3>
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
      <button type="button" disabled={busy} onClick={() => void save()} className="aks-btn-primary mt-4 shadow-lift">
        {busy ? "Menyimpan…" : "Simpan konfigurasi AI"}
      </button>
      </>)}
    </section>
  );
}
