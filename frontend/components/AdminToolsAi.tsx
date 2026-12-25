"use client";

// Panel admin rombak: Kelola Kamus (KBBI dataset + entri kustom
// KBBI/tesaurus, kosakata sastra & istilah lewat AdminGlossary),
// Atur Tools (tampil/sembunyi + urutan), Konfigurasi AI
// (provider/model/key write-only/batas harian, Super User).

import { useEffect, useState } from "react";
import { useConfirm } from "@/components/ConfirmDialog";
import { authFetch } from "@/lib/api";
import { AdminGlossary } from "@/components/AdminGlossary";
import { AdminSheet } from "@/components/AdminUi";

const card =
  "aks-admin-glass aks-admin-card rounded-[24px] p-4 sm:p-6";
const title =
  "font-reader text-[22px] font-bold leading-tight text-ink dark:text-white";
const desc = "mt-2.5 text-sm leading-6 text-ink/65 dark:text-white/65";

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

  const load = () =>
    authFetch<{ entries: KamusEntry[]; dataset_entries: number }>(
      "/api/v1/admin/akspen-kamus-custom",
    ).then((d) => {
      setEntries(d.entries ?? []);
      setDataset(d.dataset_entries ?? 0);
    }).catch(() => setMsg("Data kamus belum bisa dimuat."));

  useEffect(() => { void load(); }, []);

  const save = async () => {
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
      setEntries(d.entries ?? []);
      setForm({ word: "", word_class: "", meaning: "", standard_form: "", synonyms: "", antonyms: "" });
      setMsg("Entri kamus tersimpan, langsung dipakai KBBI & Tesaurus.");
      setModalOpen(false);
    } catch {
      setMsg("Gagal menyimpan entri.");
    }
  };

  return (
    <div className="space-y-5">
      <section className={card}>
        <Head sub={`Dataset KBBI lokal ${dataset.toLocaleString("id-ID")} entri (termasuk sinonim/antonim Tesaurus) jalan di server tanpa API luar. Di bawah ini entri kustom admin: menimpa/menambah dataset, langsung tampil di KBBI & Tesaurus. Kamus Bahasa Dunia memakai API gratis dari browser member, tanpa dataset di VPS.`}>
          KBBI &amp; Tesaurus
        </Head>
        {msg ? <p role="status" className="mt-3 text-sm font-semibold">{msg}</p> : null}
        <button type="button" className="aks-btn-primary mt-4 shadow-lift" onClick={() => { setForm({ word: "", word_class: "", meaning: "", standard_form: "", synonyms: "", antonyms: "" }); setModalOpen(true); }}>Tambah Entri</button>
        <AdminSheet open={modalOpen} title="Edit Entri Kamus" onClose={() => setModalOpen(false)}>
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
        <button type="button" onClick={() => void save()} disabled={!form.word.trim()}
          className="aks-btn-primary mt-4 shadow-lift">Simpan entri</button>

        </AdminSheet>
        <input type="search" value={query} aria-label="Cari entri kamus"
          placeholder="Cari entri kustom…" className="aks-input mt-6 rounded-full"
          onChange={(e) => { setQuery(e.target.value); setPage(1); }} />
        <div className="mt-3 max-h-[360px] space-y-2 overflow-auto">
          {entries.filter((e) => !query || e.word.includes(query.toLowerCase())).length === 0 ? (
            <p className="text-sm text-ink/55 dark:text-white/55">Belum ada entri kustom yang cocok.</p>
          ) : entries.filter((e) => !query || e.word.includes(query.toLowerCase()))
              .slice((page - 1) * 20, page * 20).map((e) => (
            <div key={e.id} className="flex flex-wrap items-center gap-2 rounded-[18px] border border-ink/10 bg-white/50 px-3.5 py-2.5 dark:border-white/10 dark:bg-black/20">
              <span className="font-bold">{e.word}</span>
              <span className="min-w-0 flex-1 truncate text-sm text-ink/65 dark:text-white/65">{e.meaning}</span>
              <button type="button" className="aks-btn-ghost aks-btn-sm" onClick={() =>
                { setForm({ word: e.word, word_class: e.word_class, meaning: e.meaning,
                  standard_form: e.standard_form, synonyms: e.synonyms.join(", "),
                  antonyms: e.antonyms.join(", ") }); setModalOpen(true); }}>Edit</button>
              <button type="button" className="aks-btn-ghost aks-btn-sm text-danger" onClick={async () => {
                if (!await confirm(`Hapus entri "${e.word}"?`)) return;
                const d = await authFetch<{ entries: KamusEntry[] }>(
                  `/api/v1/admin/akspen-kamus-custom/${e.id}`, { method: "DELETE" });
                setEntries(d.entries ?? []);
              }}>Hapus</button>
            </div>
          ))}
        </div>
        <div className="mt-3 flex items-center gap-2 text-sm">
          <span>{entries.length} entri kustom</span>
          <span className="ml-auto flex gap-1">
            <button type="button" className="aks-btn-ghost aks-btn-sm" disabled={page <= 1}
              onClick={() => setPage(page - 1)}>Sebelumnya</button>
            <button type="button" className="aks-btn-ghost aks-btn-sm"
              disabled={page * 20 >= entries.length}
              onClick={() => setPage(page + 1)}>Berikutnya</button>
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
  "analisis-dialog": "Analisis Dialog & Narasi",
  "nama-tokoh": "Generator Nama Tokoh",
  "prompt-latihan": "Prompt Latihan",
};

export function AdminToolsConfig() {
  const [tools, setTools] = useState<ToolSetting[]>([]);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    authFetch<{ tools: ToolSetting[] }>("/api/v1/akspen-tools-config")
      .then((d) => setTools([...(d.tools ?? [])].sort((a, b) => a.sort - b.sort)))
      .catch(() => setMsg("Konfigurasi tools belum bisa dimuat."));
  }, []);
  const move = (i: number, dir: -1 | 1) => {
    const next = [...tools];
    const t = i + dir;
    if (t < 0 || t >= next.length) return;
    [next[i], next[t]] = [next[t], next[i]];
    setTools(next.map((x, j) => ({ ...x, sort: (j + 1) * 10 })));
  };
  const save = async () => {
    try {
      await authFetch("/api/v1/admin/akspen-tools-config", {
        method: "PUT", body: JSON.stringify({ tools }),
      });
      setMsg("Tools tersimpan. Halaman /tools mengikuti urutan ini.");
    } catch { setMsg("Gagal menyimpan tools."); }
  };
  return (
    <section className={card}>
      <Head sub="Tampil/sembunyi dan urutan Tools Belajar di halaman /tools.">
        Atur Tools
      </Head>
      {msg ? <p role="status" className="mt-3 text-sm font-semibold">{msg}</p> : null}
      <div className="mt-5 space-y-2">
        {tools.map((t, i) => (
          <div key={t.slug} className="flex flex-wrap items-center gap-2 rounded-[18px] border border-ink/10 bg-white/50 px-3.5 py-2.5 dark:border-white/10 dark:bg-black/20">
            <span className="min-w-0 flex-1 font-semibold">{TOOL_NAMES[t.slug] ?? t.slug}</span>
            <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full bg-ice-soft/60 px-3.5 text-sm font-semibold dark:bg-white/[0.06]">
              <input type="checkbox" checked={t.visible}
                onChange={(e) => setTools(tools.map((x) =>
                  x.slug === t.slug ? { ...x, visible: e.target.checked } : x))} />
              Tampil
            </label>
            <button type="button" className="aks-btn-ghost aks-btn-sm" aria-label="Naikkan" onClick={() => move(i, -1)}>{"↑"}</button>
            <button type="button" className="aks-btn-ghost aks-btn-sm" aria-label="Turunkan" onClick={() => move(i, 1)}>{"↓"}</button>
          </div>
        ))}
      </div>
      <button type="button" onClick={() => void save()} className="aks-btn-primary mt-4 shadow-lift">
        Simpan tools
      </button>
    </section>
  );
}

export function AdminAiConfig() {
  const [form, setForm] = useState({
    provider: "gemini", model: "", base_url: "",
    daily_limit: 20, api_key: "",
  });
  const [keySet, setKeySet] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    authFetch<{ provider: string; model: string; base_url: string;
      daily_limit: number; key_configured: boolean }>(
      "/api/v1/admin/akspen-ai-config",
    ).then((d) => {
      setForm({ provider: d.provider, model: d.model,
        base_url: d.base_url ?? "", daily_limit: d.daily_limit, api_key: "" });
      setKeySet(d.key_configured);
    }).catch(() => setMsg("Konfigurasi AI hanya untuk Super User."));
  }, []);
  const save = async () => {
    try {
      const d = await authFetch<{ key_configured: boolean }>(
        "/api/v1/admin/akspen-ai-config",
        { method: "PUT", body: JSON.stringify(form) },
      );
      setKeySet(d.key_configured);
      setForm({ ...form, api_key: "" });
      setMsg("Konfigurasi AI tersimpan. Key tidak ditampilkan lagi.");
    } catch { setMsg("Gagal menyimpan konfigurasi AI."); }
  };
  return (
    <section className={card}>
      <Head sub="Provider, model, API key, dan batas harian Tanya AI. Key tersimpan di server saja, tidak pernah ditampilkan. Kosongkan key untuk mempertahankan yang lama.">
        Konfigurasi API AI
      </Head>
      {msg ? <p role="status" className="mt-3 text-sm font-semibold">{msg}</p> : null}
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <label className="block"><span className="aks-label">Provider</span>
          <select className="aks-input" value={form.provider}
            onChange={(e) => setForm({ ...form, provider: e.target.value })}>
            <option value="gemini">Gemini</option>
            <option value="openai">OpenAI / kompatibel</option>
          </select></label>
        <label className="block"><span className="aks-label">Model</span>
          <input className="aks-input" placeholder="gemini-2.0-flash" value={form.model}
            onChange={(e) => setForm({ ...form, model: e.target.value })} /></label>
        <label className="block sm:col-span-2"><span className="aks-label">
          API key {keySet ? "(sudah terisi)" : "(belum terisi)"}</span>
          <input className="aks-input" type="password" autoComplete="off"
            placeholder={keySet ? "Kosongkan bila tidak diganti" : "Tempel API key"}
            value={form.api_key}
            onChange={(e) => setForm({ ...form, api_key: e.target.value })} /></label>
        <label className="block"><span className="aks-label">Base URL (opsional)</span>
          <input className="aks-input" placeholder="https://api.openai.com/v1" value={form.base_url}
            onChange={(e) => setForm({ ...form, base_url: e.target.value })} /></label>
        <label className="block"><span className="aks-label">Batas harian per member</span>
          <input className="aks-input" type="number" min={1} max={1000} value={form.daily_limit}
            onChange={(e) => setForm({ ...form, daily_limit: Number(e.target.value) })} /></label>
      </div>
      <button type="button" onClick={() => void save()} className="aks-btn-primary mt-4 shadow-lift">
        Simpan konfigurasi AI
      </button>
    </section>
  );
}
