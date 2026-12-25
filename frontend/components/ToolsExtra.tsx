"use client";

// Tools Belajar tambahan: Tesaurus (dataset KBBI lokal server),
// Kamus Bahasa Dunia (API gratis MyMemory + Wiktionary, ringan,
// tanpa dataset raksasa di VPS), Kosakata Sastra (server, admin
// tambah/edit lewat panel Kamus), generator nama tokoh, dan
// analisis dialog vs narasi.

import { useEffect, useMemo, useState } from "react";
import { fetchGlossaryTerms, type GlossaryTerm } from "@/lib/glossary";
import { lookupKbbi } from "@/lib/kbbi";
import { DictionaryList } from "@/components/DictionaryList";

function Title({ children, sub }: { children: string; sub: string }) {
  return (
    <div>
      <h2 className="aks-section-title">{children}</h2>
      <span aria-hidden="true" className="mt-2 block h-[2px] w-14 rounded-full bg-ice" />
      <p className="mt-2.5 max-w-2xl text-sm leading-6 text-ink/65 dark:text-white/65">{sub}</p>
    </div>
  );
}

const chip =
  "rounded-full border border-ice/40 bg-ice-soft/70 px-3 py-1.5 text-sm font-semibold text-ice-deep transition hover:bg-ice hover:text-white dark:border-ice/30 dark:bg-ice/10 dark:text-ice-bright";

/* ---------------- Tesaurus ---------------- */

export function TesaurusSection() {
  const [word, setWord] = useState("");
  const [result, setResult] = useState<{ lemma: string; synonyms: string[]; antonyms: string[] } | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "notfound" | "error">("idle");

  async function search(raw: string) {
    const q = raw.trim();
    if (!q) return;
    setWord(q);
    setState("loading");
    const res = await lookupKbbi(q);
    if (res.kind === "found") {
      setResult({ lemma: res.entry.lemma, synonyms: res.entry.synonyms, antonyms: res.entry.antonyms });
      setState("idle");
    } else {
      setResult(null);
      setState(res.kind === "unavailable" ? "error" : "notfound");
    }
  }

  return (
    <section aria-labelledby="tesaurus-title">
      <Title sub="Sinonim dan antonim dari dataset lokal. Klik padanan buat lanjut mencari.">
        Tesaurus Sinonim &amp; Antonim
      </Title>
      <div className="aks-card aks-card-pad mt-4">
        <form
          onSubmit={(e) => { e.preventDefault(); void search(word); }}
          className="flex gap-2"
        >
          <input value={word} onChange={(e) => setWord(e.target.value)}
            placeholder="Coba: senang, besar, cepat…"
            className="aks-input min-w-0 flex-1" aria-label="Kata yang dicari padanannya" />
          <button type="submit" className="aks-btn-primary shrink-0" disabled={state === "loading"}>
            {state === "loading" ? "Mencari…" : "Cari"}
          </button>
        </form>
        {state === "notfound" && (
          <p className="mt-4 text-sm text-ink/65 dark:text-white/65">
            Kata itu belum ada di tesaurus. Coba bentuk dasarnya.
          </p>
        )}
        {state === "error" && (
          <p className="mt-4 text-sm font-semibold text-danger">
            Server belum bisa dihubungi. Coba lagi sebentar.
          </p>
        )}
        {result && (
          <div className="mt-5 space-y-4">
            <div>
              <h3 className="text-sm font-bold">Sinonim “{result.lemma}”</h3>
              {result.synonyms.length ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  {result.synonyms.map((w) => (
                    <button key={w} type="button" className={chip} onClick={() => void search(w)}>{w}</button>
                  ))}
                </div>
              ) : <p className="mt-1.5 text-sm text-ink/60 dark:text-white/60">Tidak tercatat.</p>}
            </div>
            <div>
              <h3 className="text-sm font-bold">Antonim “{result.lemma}”</h3>
              {result.antonyms.length ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  {result.antonyms.map((w) => (
                    <button key={w} type="button" className={chip} onClick={() => void search(w)}>{w}</button>
                  ))}
                </div>
              ) : <p className="mt-1.5 text-sm text-ink/60 dark:text-white/60">Tidak tercatat.</p>}
            </div>
          </div>
        )}
        <DictionaryList kind="tesaurus" query={word} onPick={(w) => void search(w)} />
      </div>
    </section>
  );
}

/* ---------------- Kamus Bahasa Dunia ---------------- */

const LANGUAGES: [string, string][] = [
  ["id", "Indonesia"], ["en", "Inggris"], ["ms", "Melayu"], ["ar", "Arab"],
  ["zh-CN", "Mandarin"], ["ja", "Jepang"], ["ko", "Korea"], ["hi", "Hindi"],
  ["ur", "Urdu"], ["bn", "Bengali"], ["ta", "Tamil"], ["te", "Telugu"],
  ["th", "Thailand"], ["vi", "Vietnam"], ["tl", "Tagalog"], ["my", "Myanmar"],
  ["km", "Khmer"], ["lo", "Lao"], ["es", "Spanyol"], ["pt", "Portugis"],
  ["fr", "Prancis"], ["de", "Jerman"], ["it", "Italia"], ["nl", "Belanda"],
  ["ru", "Rusia"], ["uk", "Ukraina"], ["pl", "Polandia"], ["cs", "Ceko"],
  ["sk", "Slowakia"], ["hu", "Hungaria"], ["ro", "Rumania"], ["bg", "Bulgaria"],
  ["sr", "Serbia"], ["hr", "Kroasia"], ["el", "Yunani"], ["tr", "Turki"],
  ["fa", "Persia"], ["he", "Ibrani"], ["sw", "Swahili"], ["ha", "Hausa"],
  ["yo", "Yoruba"], ["ig", "Igbo"], ["am", "Amharik"], ["so", "Somalia"],
  ["fi", "Finlandia"], ["sv", "Swedia"], ["no", "Norwegia"], ["da", "Denmark"],
  ["is", "Islandia"], ["ga", "Irlandia"], ["cy", "Wales"], ["eu", "Basque"],
  ["ca", "Katalan"], ["gl", "Galicia"], ["lt", "Lituania"], ["lv", "Latvia"],
  ["et", "Estonia"], ["sl", "Slovenia"], ["mk", "Makedonia"], ["sq", "Albania"],
  ["hy", "Armenia"], ["ka", "Georgia"], ["az", "Azerbaijan"], ["kk", "Kazakh"],
  ["uz", "Uzbek"], ["mn", "Mongol"], ["ne", "Nepali"], ["si", "Sinhala"],
  ["pa", "Punjabi"], ["mr", "Marathi"], ["gu", "Gujarati"], ["kn", "Kannada"],
  ["ml", "Malayalam"], ["ps", "Pashto"], ["ku", "Kurdi"], ["jv", "Jawa"],
  ["su", "Sunda"],
];

export function KamusBahasaSection() {
  const [from, setFrom] = useState("id");
  const [to, setTo] = useState("en");
  const [word, setWord] = useState("");
  const [result, setResult] = useState("");
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");

  async function search() {
    const q = word.trim();
    if (!q) return;
    setState("loading");
    setResult("");
    try {
      const res = await fetch(
        `https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=${encodeURIComponent(from)}|${encodeURIComponent(to)}`,
      );
      if (!res.ok) throw new Error("http");
      const data = (await res.json()) as {
        responseData?: { translatedText?: string };
        matches?: { translation?: string; quality?: string }[];
      };
      const main = data.responseData?.translatedText?.trim() ?? "";
      const alts = [...new Set((data.matches ?? [])
        .map((m) => m.translation?.trim() ?? "")
        .filter((t) => t && t.toLowerCase() !== main.toLowerCase()))].slice(0, 5);
      setResult([main, ...alts].filter(Boolean).join("\n"));
      setState(main ? "idle" : "error");
    } catch {
      setState("error");
    }
  }

  const selectCls = "aks-input min-w-0 flex-1";
  return (
    <section aria-labelledby="kamus-bahasa-title">
      <Title sub="Arti kata antar bahasa dunia. API gratis, hasil bisa kurang tepat untuk kalimat panjang.">
        Kamus Bahasa Dunia
      </Title>
      <div className="aks-card aks-card-pad mt-4">
        <div className="flex items-center gap-2">
          <select value={from} onChange={(e) => setFrom(e.target.value)} className={selectCls} aria-label="Bahasa asal">
            {LANGUAGES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          </select>
          <button type="button" aria-label="Tukar bahasa"
            className="aks-btn-secondary shrink-0 px-3"
            onClick={() => { setFrom(to); setTo(from); }}>⇄</button>
          <select value={to} onChange={(e) => setTo(e.target.value)} className={selectCls} aria-label="Bahasa tujuan">
            {LANGUAGES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          </select>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); void search(); }} className="mt-3 flex gap-2">
          <input value={word} onChange={(e) => setWord(e.target.value)}
            placeholder="Kata atau frasa pendek…"
            className="aks-input min-w-0 flex-1" aria-label="Kata yang dicari artinya" />
          <button type="submit" className="aks-btn-primary shrink-0" disabled={state === "loading"}>
            {state === "loading" ? "Mencari…" : "Cari Arti"}
          </button>
        </form>
        {state === "error" && (
          <p className="mt-4 text-sm font-semibold text-danger">
            Kamus bahasa belum bisa dihubungi. Coba lagi sebentar.
          </p>
        )}
        {result && (
          <div className="mt-4 rounded-2xl bg-ink/[0.05] px-4 py-3 dark:bg-white/[0.07]">
            {result.split("\n").map((line, i) => (
              <p key={i} className={i === 0
                ? "font-reader text-xl font-bold"
                : "mt-1 text-sm text-ink/70 dark:text-white/70"}>{line}</p>
            ))}
          </div>
        )}
        <div className="mt-6 border-t border-ink/10 pt-4 dark:border-white/10">
          <h3 className="text-sm font-bold">Daftar Bahasa</h3>
          <p className="mt-1 text-[13px] text-ink/55 dark:text-white/55">
            {LANGUAGES.length} bahasa. Klik buat jadi bahasa tujuan.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {LANGUAGES.map(([code, name]) => (
              <button key={code} type="button" onClick={() => setTo(code)}
                className={to === code
                  ? "rounded-full bg-ice px-3 py-1.5 text-sm font-semibold text-white"
                  : chip}>
                {name}
              </button>
            ))}
          </div>
          <h3 className="mt-5 text-sm font-bold">Kata Umum</h3>
          <div className="mt-2 flex flex-wrap gap-2">
            {["cinta", "rumah", "buku", "air", "makan", "tidur", "jalan", "waktu", "hati", "cerita", "malam", "pagi"].map((w) => (
              <button key={w} type="button" className={chip}
                onClick={() => { setWord(w); }}>
                {w}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------------- Kosakata Sastra ---------------- */

export function KosakataSastraSection() {
  const [terms, setTerms] = useState<GlossaryTerm[]>([]);
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [error, setError] = useState(false);
  const [limit, setLimit] = useState(20);

  useEffect(() => {
    fetchGlossaryTerms("", "sastra")
      .then(setTerms)
      .catch(() => setError(true));
  }, []);

  const categories = useMemo(
    () => [...new Set(terms.map((t) => t.category))], [terms]);
  const shown = useMemo(() => terms.filter((t) => {
    if (category && t.category !== category) return false;
    const needle = q.trim().toLowerCase();
    return !needle || [t.term, t.category, t.definition, t.example]
      .join(" ").toLowerCase().includes(needle);
  }), [terms, q, category]);

  return (
    <section aria-labelledby="kosakata-sastra-title">
      <Title sub="Kata sastra, makna, dan contoh kalimatnya.">
        Kosakata Sastra
      </Title>
      <div className="aks-card aks-card-pad mt-4">
        <input value={q} onChange={(e) => setQ(e.target.value)}
          placeholder="Coba: sendu, senja, nestapa…"
          className="aks-input w-full" aria-label="Cari kosakata sastra" />
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
          {["", ...categories].map((c) => (
            <button key={c || "semua"} type="button"
              onClick={() => setCategory(c)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm font-semibold transition ${
                category === c
                  ? "bg-ice text-white"
                  : "bg-ink/[0.06] text-ink/75 dark:bg-white/[0.08] dark:text-white/75"}`}>
              {c || "Semua"}
            </button>
          ))}
        </div>
        {error ? (
          <p className="mt-4 text-sm font-semibold text-danger">
            Kosakata sastra belum bisa dimuat. Coba lagi sebentar.
          </p>
        ) : (
          <>
            <p className="mt-3 text-[13px] font-semibold text-ink/55 dark:text-white/55">
              {shown.length} kata
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {shown.slice(0, limit).map((t) => (
                <article key={t.id}
                  className="rounded-2xl bg-ink/[0.04] px-4 py-3.5 dark:bg-white/[0.06]">
                  <p className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-reader text-lg font-bold">{t.term}</span>
                    <span className="text-[11px] font-bold uppercase tracking-wide text-ice-deep dark:text-ice-bright">
                      {t.category}
                    </span>
                  </p>
                  <p className="mt-1 text-sm leading-6 text-ink/80 dark:text-white/80">{t.definition}</p>
                  {t.example && (
                    <p className="mt-2 border-l-2 border-ice/50 pl-3 font-reader text-sm italic leading-6 text-ink/70 dark:text-white/70">
                      {t.example}
                    </p>
                  )}
                </article>
              ))}
            </div>
            {shown.length > limit && (
              <button type="button" className="aks-btn-secondary mt-4"
                onClick={() => setLimit((n) => n + 20)}>
                Muat Lagi ({shown.length - limit} kata lagi)
              </button>
            )}
            {shown.length === 0 && terms.length > 0 && (
              <p className="mt-4 text-sm text-ink/60 dark:text-white/60">
                Tidak ada kata yang cocok. Coba kata lain.
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
}

/* ---------------- Generator Nama Tokoh ---------------- */

const FIRST = ["Arka", "Sari", "Bima", "Laras", "Raka", "Nadia", "Damar", "Intan", "Galih", "Maya", "Fajar", "Ratna", "Yoga", "Dewi", "Bagas", "Ayu", "Rizky", "Putri", "Andra", "Sekar", "Wira", "Nara", "Tara", "Ilham", "Citra", "Bayu", "Rani", "Dimas", "Lestari", "Eka"];
const LAST = ["Pratama", "Wijaya", "Saputra", "Nugroho", "Hidayat", "Kusuma", "Rahmawati", "Firmansyah", "Anggraini", "Setiawan", "Maharani", "Puspita", "Ramadhan", "Utami", "Hartono", "Salim", "Halim", "Gunawan", "Santoso", "Wibowo"];

export function NamaTokohSection() {
  const [names, setNames] = useState<string[]>([]);
  const generate = () => {
    const out = new Set<string>();
    while (out.size < 8) {
      out.add(`${FIRST[Math.floor(Math.random() * FIRST.length)]} ${LAST[Math.floor(Math.random() * LAST.length)]}`);
    }
    setNames([...out]);
  };
  useEffect(generate, []);
  return (
    <section aria-labelledby="nama-tokoh-title">
      <Title sub="Nama acak buat tokohmu. Klik buat menyalin.">
        Generator Nama Tokoh
      </Title>
      <div className="aks-card aks-card-pad mt-4">
        <div className="flex flex-wrap gap-2">
          {names.map((n) => (
            <button key={n} type="button" className={chip}
              onClick={() => void navigator.clipboard?.writeText(n)}>{n}</button>
          ))}
        </div>
        <button type="button" className="aks-btn-primary mt-4" onClick={generate}>
          Nama Lain
        </button>
      </div>
    </section>
  );
}

/* ---------------- Analisis Dialog ---------------- */

export function AnalisisDialogSection() {
  const [text, setText] = useState("");
  const stats = useMemo(() => {
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    const dialogParts = text.match(/[“"][^”"]*[”"]/g) ?? [];
    const dialogWords = dialogParts.join(" ").trim()
      ? dialogParts.join(" ").trim().split(/\s+/).length : 0;
    const sentences = text.split(/[.!?…]+/).filter((s) => s.trim()).length;
    const longSentences = text.split(/[.!?…]+/)
      .filter((s) => s.trim().split(/\s+/).filter(Boolean).length > 30).length;
    return {
      words, sentences, longSentences,
      dialogPct: words ? Math.round((dialogWords / words) * 100) : 0,
    };
  }, [text]);
  return (
    <section aria-labelledby="analisis-dialog-title">
      <Title sub="Porsi dialog vs narasi dan kalimat kepanjangan di drafmu.">
        Analisis Dialog &amp; Narasi
      </Title>
      <div className="aks-card aks-card-pad mt-4">
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={7}
          placeholder="Tempel adeganmu di sini…"
          className="aks-input w-full resize-y leading-7" aria-label="Teks adegan" />
        {stats.words > 0 && (
          <div className="mt-4 space-y-3">
            <div>
              <div className="flex justify-between text-[13px] font-semibold">
                <span>Dialog {stats.dialogPct}%</span>
                <span>Narasi {100 - stats.dialogPct}%</span>
              </div>
              <div className="mt-1.5 flex h-3 overflow-hidden rounded-full bg-ink/10 dark:bg-white/10">
                <div className="bg-ice transition-all" style={{ width: `${stats.dialogPct}%` }} />
              </div>
            </div>
            <p className="text-sm text-ink/70 dark:text-white/70">
              {stats.words} kata · {stats.sentences} kalimat ·{" "}
              {stats.longSentences} kalimat lebih dari 30 kata
              {stats.longSentences > 0 ? " (coba pecah biar napasnya enak)" : ""}.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
