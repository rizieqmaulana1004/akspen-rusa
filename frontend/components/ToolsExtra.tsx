"use client";

// Tools Belajar tambahan: Tesaurus (dataset KBBI lokal server),
// Kamus Bahasa Dunia (API gratis MyMemory + Wiktionary, ringan,
// tanpa dataset raksasa di VPS), Kosakata Sastra (server, admin
// tambah/edit lewat panel Kamus), generator nama tokoh, dan
// analisis dialog vs narasi.

import { useEffect, useMemo, useRef, useState } from "react";
import { fetchGlossaryTerms, type GlossaryTerm } from "@/lib/glossary";
import { lookupKbbi } from "@/lib/kbbi";
import { DictionaryList } from "@/components/DictionaryList";
import { DictionaryPopup } from "@/components/DictionaryPopup";
import { generateNames, NAME_ORIGINS, NAME_ORIGIN_LABELS, NAME_ERAS, NAME_ERA_LABELS, type GeneratedName, type NameEra, type NameGender, type NameGenre } from "@/lib/nameGenerator";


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
  "inline-flex min-h-[44px] max-w-full items-center break-words rounded-full border border-ice/40 bg-ice-soft/70 px-3.5 py-1.5 text-left text-sm font-semibold text-ice-deep transition hover:bg-ice hover:text-white dark:border-ice/30 dark:bg-ice/10 dark:text-ice-bright";

/* ---------------- Tesaurus ---------------- */

export function TesaurusSection() {
  const [word, setWord] = useState("");
  const [result, setResult] = useState<{ lemma: string; synonyms: string[]; antonyms: string[] } | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "notfound" | "error">("idle");
  const [popupOpen, setPopupOpen] = useState(false);
  const [popupWord, setPopupWord] = useState("");
  const reqRef = useRef(0);

  async function search(raw: string, syncInput = true) {
    const q = raw.trim();
    if (!q) return;
    const req = ++reqRef.current;
    if (syncInput) setWord(q);
    setPopupWord(q);
    setPopupOpen(true);
    setState("loading");
    const res = await lookupKbbi(q);
    if (reqRef.current !== req) return;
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
          className="flex flex-wrap gap-2"
        >
          <input value={word} onChange={(e) => setWord(e.target.value)}
            placeholder="Coba: senang, besar, cepat…"
            className="aks-input mt-0 min-w-[160px] flex-1" aria-label="Kata yang dicari padanannya" />
          <button type="submit" className="aks-btn-primary shrink-0" disabled={state === "loading"}>
            {state === "loading" ? "Mencari…" : "Cari"}
          </button>
        </form>
        {popupOpen ? (
          <DictionaryPopup eyebrow="Tesaurus" title={result?.lemma ?? popupWord} onClose={() => { setPopupOpen(false); setWord(""); setResult(null); setState("idle"); }}>
            {state === "loading" ? (
              <p role="status" className="py-6 text-center text-sm font-semibold text-ink/60 dark:text-white/60">
                Mencari padanan…
              </p>
            ) : state === "notfound" ? (
              <p className="text-sm leading-6 text-ink/65 dark:text-white/65">
                Kata itu belum ada di tesaurus. Coba bentuk dasarnya.
              </p>
            ) : state === "error" ? (
              <p className="text-sm font-semibold text-danger">
                Server belum bisa dihubungi. Coba lagi sebentar.
              </p>
            ) : result ? (
          <div className="space-y-4">
            <div>
              <h3 className="text-sm font-bold">Sinonim</h3>
              {result.synonyms.length ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  {result.synonyms.map((w) => (
                    <button key={w} type="button" className={chip} onClick={() => void search(w, false)}>{w}</button>
                  ))}
                </div>
              ) : <p className="mt-1.5 text-sm text-ink/60 dark:text-white/60">Tidak tercatat.</p>}
            </div>
            <div>
              <h3 className="text-sm font-bold">Antonim</h3>
              {result.antonyms.length ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  {result.antonyms.map((w) => (
                    <button key={w} type="button" className={chip} onClick={() => void search(w, false)}>{w}</button>
                  ))}
                </div>
              ) : <p className="mt-1.5 text-sm text-ink/60 dark:text-white/60">Tidak tercatat.</p>}
            </div>
          </div>
            ) : null}
          </DictionaryPopup>
        ) : null}
        <DictionaryList kind="tesaurus" query={word} onPick={(w) => void search(w, false)} />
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

/* ---------------- Kamus Bahasa Dunia + Translate ----------------
   Kamus beneran (Rizieq 2026-12-25): arti, kelas kata, contoh
   dari Wiktionary (CC BY-SA), padanan bahasa tujuan dari
   MyMemory. Translate tetap ada, terpisah di tool sendiri. */

const COMMON_WORDS: Record<string, string[]> = {
  id: ["cinta", "rumah", "buku", "air", "makan", "tidur", "jalan", "waktu", "hati", "cerita", "malam", "pagi"],
  en: ["love", "house", "book", "water", "eat", "sleep", "road", "time", "heart", "story", "night", "morning"],
  ms: ["cinta", "rumah", "buku", "air", "makan", "tidur", "jalan", "masa", "hati", "cerita", "malam", "pagi"],
  ar: ["حب", "بيت", "كتاب", "ماء", "أكل", "نوم", "طريق", "وقت", "قلب", "قصة", "ليل", "صباح"],
  ja: ["愛", "家", "本", "水", "食べる", "寝る", "道", "時間", "心", "物語", "夜", "朝"],
  ko: ["사랑", "집", "책", "물", "먹다", "자다", "길", "시간", "마음", "이야기", "밤", "아침"],
  "zh-CN": ["爱", "家", "书", "水", "吃", "睡觉", "路", "时间", "心", "故事", "夜", "早上"],
  es: ["amor", "casa", "libro", "agua", "comer", "dormir", "camino", "tiempo", "corazón", "historia", "noche", "mañana"],
  fr: ["amour", "maison", "livre", "eau", "manger", "dormir", "route", "temps", "cœur", "histoire", "nuit", "matin"],
  de: ["Liebe", "Haus", "Buch", "Wasser", "essen", "schlafen", "Weg", "Zeit", "Herz", "Geschichte", "Nacht", "Morgen"],
  nl: ["liefde", "huis", "boek", "water", "eten", "slapen", "weg", "tijd", "hart", "verhaal", "nacht", "ochtend"],
  ru: ["любовь", "дом", "книга", "вода", "есть", "спать", "дорога", "время", "сердце", "история", "ночь", "утро"],
  jv: ["tresna", "omah", "buku", "banyu", "mangan", "turu", "dalan", "wektu", "ati", "crita", "wengi", "esuk"],
  su: ["cinta", "imah", "buku", "cai", "dahar", "sare", "jalan", "waktu", "haté", "carita", "peuting", "isuk"],
};

function stripHtmlText(html: string): string {
  const noTags = html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]*>/g, " ");
  const decoded = typeof document !== "undefined"
    ? (() => { const t = document.createElement("textarea"); t.innerHTML = noTags; return t.value; })()
    : noTags;
  return decoded
    .replace(/\{\{[^}]*\}\}/g, " ")
    .replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, "$2")
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .trim();
}

interface DictSense { pos: string; definitions: { text: string; examples: { text: string; gloss: string }[] }[] }

/* Arti Wiktionary Inggris diterjemahkan ke bahasa tujuan, jangan
   tampil Inggris mentah (Rizieq 2026-12-25). */
const POS_ID: Record<string, string> = {
  Noun: "Nomina", Verb: "Verba", Adjective: "Adjektiva", Adverb: "Adverbia",
  Pronoun: "Pronomina", Preposition: "Preposisi", Conjunction: "Konjungsi",
  Interjection: "Interjeksi", Numeral: "Numeralia", Particle: "Partikel",
  ProperNoun: "Nama diri", "Proper noun": "Nama diri", Phrase: "Frasa",
  Prefix: "Prefiks", Suffix: "Sufiks", Determiner: "Determinator",
};

async function fetchDictionary(word: string, from: string): Promise<{ senses: DictSense[]; defLang: string }> {
  const code = from === "zh-CN" ? "zh" : from;
  // 1) Wiktionary Inggris: entri semua bahasa, arti bahasa Inggris.
  try {
    const res = await fetch(
      `https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(word)}`,
    );
    if (res.ok) {
      const data = (await res.json()) as Record<string, {
        partOfSpeech?: string;
        definitions?: { definition?: string; examples?: string[]; parsedExamples?: { example?: string }[] }[];
      }[]>;
      const sections = data[code] ?? (code === "id" ? data["ms"] : undefined) ?? [];
      const senses = sections.map((sec) => ({
        pos: sec.partOfSpeech ?? "",
        definitions: (sec.definitions ?? []).slice(0, 4).map((d) => ({
          text: stripHtmlText(d.definition ?? ""),
          examples: (d.parsedExamples ?? []).length > 0
            ? (d.parsedExamples ?? []).map((e) => ({
                text: stripHtmlText(e.example ?? ""),
                gloss: stripHtmlText((e as { translation?: string }).translation ?? ""),
              })).filter((e) => e.text).slice(0, 2)
            : (d.examples ?? []).map((ex) => ({ text: stripHtmlText(ex), gloss: "" }))
                .filter((e) => e.text).slice(0, 2),
        })).filter((d) => d.text),
      })).filter((s) => s.definitions.length > 0);
      if (senses.length > 0) return { senses, defLang: "en" };
    }
  } catch { /* lanjut fallback */ }
  // 2) Edisi Wiktionary bahasa asal: ringkasan teks.
  try {
    const edition = code === "zh" ? "zh" : code;
    const res = await fetch(
      `https://${edition}.wiktionary.org/w/api.php?action=query&prop=extracts&explaintext=1&format=json&origin=*&titles=${encodeURIComponent(word)}`,
    );
    if (res.ok) {
      const data = (await res.json()) as { query?: { pages?: Record<string, { extract?: string }> } };
      const extract = Object.values(data.query?.pages ?? {})[0]?.extract ?? "";
      const lines = extract.split("\n").map((l) => l.trim())
        .filter((l) => l && !l.startsWith("==") && l.length > 3).slice(1, 7);
      if (lines.length > 0) {
        return { senses: [{ pos: "", definitions: lines.map((text) => ({ text, examples: [] })) }], defLang: code };
      }
    }
  } catch { /* tidak ada */ }
  return { senses: [], defLang: "en" };
}

async function translateText(text: string, from: string, to: string): Promise<string> {
  if (!text.trim() || from === to) return text;
  try {
    const res = await fetch(
      `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(from)}&tl=${encodeURIComponent(to)}&dt=t&q=${encodeURIComponent(text)}`,
    );
    if (res.ok) {
      const data = (await res.json()) as [ [string][] ];
      const out = (data[0] ?? []).map((seg) => seg[0] ?? "").join("").trim();
      if (out) return out;
    }
  } catch { /* fallback MyMemory */ }
  const res = await fetch(
    `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(from)}|${encodeURIComponent(to)}`,
  );
  if (!res.ok) throw new Error("http");
  const data = (await res.json()) as { responseData?: { translatedText?: string } };
  const out = data.responseData?.translatedText?.trim() ?? "";
  return /MYMEMORY WARNING/i.test(out) ? "" : out;
}

async function localizeSenses(senses: DictSense[], defLang: string, to: string): Promise<DictSense[]> {
  if (defLang === to) return senses;
  return Promise.all(senses.map(async (sense) => ({
    pos: to === "id" && POS_ID[sense.pos] ? POS_ID[sense.pos]
      : sense.pos ? await translateText(sense.pos, defLang, to).catch(() => sense.pos) : "",
    definitions: await Promise.all(sense.definitions.map(async (d) => ({
      text: await translateText(d.text, defLang, to).catch(() => d.text),
      examples: await Promise.all(d.examples.map(async (ex) => ({
        text: ex.text,
        gloss: ex.gloss ? await translateText(ex.gloss, defLang, to).catch(() => ex.gloss) : "",
      }))),
    }))),
  })));
}

export function KamusBahasaSection() {
  const [from, setFrom] = useState("en");
  const [to, setTo] = useState("id");
  const [word, setWord] = useState("");
  const [senses, setSenses] = useState<DictSense[] | null>(null);
  const [padanan, setPadanan] = useState("");
  const [state, setState] = useState<"idle" | "loading" | "notfound" | "error">("idle");
  const [popupOpen, setPopupOpen] = useState(false);
  const [popupWord, setPopupWord] = useState("");
  const reqRef = useRef(0);

  async function search(raw?: string) {
    const q = (raw ?? word).trim();
    if (!q) return;
    const req = ++reqRef.current;
    setWord(q);
    setPopupWord(q);
    setPopupOpen(true);
    setState("loading");
    setSenses(null);
    setPadanan("");
    try {
      const [dict, trans] = await Promise.all([
        fetchDictionary(q, from),
        from !== to ? translateText(q, from, to).catch(() => "") : Promise.resolve(""),
      ]);
      const found = await localizeSenses(dict.senses, dict.defLang, to);
      if (reqRef.current !== req) return;
      setSenses(found);
      setPadanan(trans);
      setState(found.length > 0 || trans ? "idle" : "notfound");
    } catch {
      if (reqRef.current === req) setState("error");
    }
  }

  // Ganti bahasa = hasil lama tidak berlaku lagi; jangan sampai
  // arti bahasa lama tampil berlabel bahasa baru.
  const changeLang = (nextFrom: string, nextTo: string) => {
    reqRef.current += 1;
    setFrom(nextFrom);
    setTo(nextTo);
    setSenses(null);
    setPadanan("");
    setState("idle");
    setPopupOpen(false);
  };

  const selectCls = "aks-input mt-0 min-h-[44px] min-w-0 flex-1";
  const fromName = LANGUAGES.find(([c]) => c === from)?.[1] ?? from;
  const toName = LANGUAGES.find(([c]) => c === to)?.[1] ?? to;
  return (
    <section aria-labelledby="kamus-bahasa-title">
      <Title sub="Kamus beneran: arti, kelas kata, dan contoh. Padanan bahasa tujuan di bawahnya.">
        Kamus Bahasa Dunia
      </Title>
      <div className="aks-card aks-card-pad mt-4">
        <div className="flex items-center gap-2">
          <select value={from} onChange={(e) => changeLang(e.target.value, to)} className={selectCls} aria-label="Bahasa asal">
            {LANGUAGES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          </select>
          <button type="button" aria-label="Tukar bahasa"
            className="aks-btn-secondary shrink-0 px-3"
            onClick={() => changeLang(to, from)}>⇄</button>
          <select value={to} onChange={(e) => changeLang(from, e.target.value)} className={selectCls} aria-label="Bahasa tujuan">
            {LANGUAGES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          </select>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); void search(); }} className="mt-3 flex flex-wrap gap-2">
          <input value={word} onChange={(e) => setWord(e.target.value)}
            placeholder="Kata yang mau dicari di kamus…"
            className="aks-input mt-0 min-w-[160px] flex-1" aria-label="Kata yang dicari di kamus" />
          <button type="submit" className="aks-btn-primary shrink-0" disabled={state === "loading"}>
            {state === "loading" ? "Mencari…" : "Cari di Kamus"}
          </button>
        </form>
        {popupOpen ? (
          <DictionaryPopup
            eyebrow={`Kamus Bahasa ${fromName}`}
            title={popupWord}
            onClose={() => setPopupOpen(false)}
          >
            {state === "loading" ? (
              <p role="status" className="py-6 text-center text-sm font-semibold text-ink/60 dark:text-white/60">
                Mencari di kamus…
              </p>
            ) : state === "notfound" ? (
              <p className="text-sm leading-6 text-ink/65 dark:text-white/65">
                Kata itu belum ada di kamus {fromName}. Coba bentuk dasarnya.
              </p>
            ) : state === "error" ? (
              <p className="text-sm font-semibold text-danger">
                Kamus belum bisa dihubungi. Coba lagi sebentar.
              </p>
            ) : senses && senses.length > 0 ? (
          <article>
            <p className="text-[13px] font-semibold text-ink/55 dark:text-white/55">
              Bahasa {fromName}
              {padanan ? <> · padanan {toName}: <span className="text-ice-deep dark:text-ice-bright">{padanan}</span></> : null}
            </p>
            {senses.map((sense, i) => (
              <div key={i} className="mt-4">
                {sense.pos && (
                  <span className="rounded-md bg-ice-soft px-2 py-0.5 text-[12px] font-bold text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
                    {sense.pos}
                  </span>
                )}
                <ol className="mt-2 list-decimal space-y-2 pl-5">
                  {sense.definitions.map((d, j) => (
                    <li key={j} className="break-words text-sm leading-6 text-ink/85 dark:text-white/85">
                      {d.text}
                      {d.examples.map((ex, k) => (
                        <span key={k} className="mt-0.5 block font-reader italic text-ink/60 dark:text-white/60">
                          “{ex.text}”{ex.gloss ? <> — {ex.gloss}</> : null}
                        </span>
                      ))}
                    </li>
                  ))}
                </ol>
              </div>
            ))}
            <p className="mt-4 border-t border-ink/10 pt-3 text-[12px] leading-5 text-ink/50 dark:border-white/10 dark:text-white/50">
              Arti dari Wiktionary (CC BY-SA), diterjemahkan ke bahasa {toName}.
            </p>
          </article>
            ) : padanan ? (
              <p className="text-sm leading-6 text-ink/75 dark:text-white/75">
                Arti kamus belum ketemu, padanan {toName}-nya:{" "}
                <strong className="text-ice-deep dark:text-ice-bright">{padanan}</strong>
              </p>
            ) : null}
          </DictionaryPopup>
        ) : null}
        <div className="mt-6 border-t border-ink/10 pt-4 dark:border-white/10">
          {COMMON_WORDS[from] ? (
            <>
              <h3 className="text-sm font-bold">Kata Umum Bahasa {fromName}</h3>
              <div className="mt-2 flex flex-wrap gap-2">
                {COMMON_WORDS[from].map((w) => (
                  <button key={w} type="button" className={chip}
                    onClick={() => void search(w)}>
                    {w}
                  </button>
                ))}
              </div>
            </>
          ) : null}
          <details className="mt-5">
            <summary className="flex min-h-[44px] cursor-pointer items-center text-sm font-bold">
              {`Daftar Bahasa (${LANGUAGES.length})`}
            </summary>
            <p className="mt-1 text-[13px] text-ink/55 dark:text-white/55">
              Klik buat jadi bahasa asal.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {LANGUAGES.map(([code, name]) => (
                <button key={code} type="button" onClick={() => changeLang(code, to)}
                  aria-pressed={from === code}
                  className={from === code
                    ? "inline-flex min-h-[44px] items-center rounded-full bg-ice-calm px-3.5 py-1.5 text-sm font-semibold text-white"
                    : chip}>
                  {name}
                </button>
              ))}
            </div>
          </details>
        </div>
      </div>
    </section>
  );
}

export function TranslateSection() {
  const [from, setFrom] = useState("id");
  const [to, setTo] = useState("en");
  const [text, setText] = useState("");
  const [result, setResult] = useState("");
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [copied, setCopied] = useState(false);
  const reqRef = useRef(0);

  async function run() {
    const q = text.trim();
    if (!q) return;
    const req = ++reqRef.current;
    setState("loading");
    setResult("");
    setCopied(false);
    try {
      const out = await translateText(q, from, to);
      if (reqRef.current !== req) return;
      setResult(out);
      setState(out ? "idle" : "error");
    } catch {
      if (reqRef.current === req) setState("error");
    }
  }

  const selectCls = "aks-input mt-0 min-h-[44px] min-w-0 flex-1";
  return (
    <section aria-labelledby="translate-title">
      <Title sub="Terjemahkan kata atau kalimat antar bahasa dunia.">
        Translate
      </Title>
      <div className="aks-card aks-card-pad mt-4">
        <div className="flex items-center gap-2">
          <select value={from} onChange={(e) => setFrom(e.target.value)} className={selectCls} aria-label="Bahasa asal">
            {LANGUAGES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          </select>
          <button type="button" aria-label="Tukar bahasa"
            className="aks-btn-secondary shrink-0 px-3"
            onClick={() => { reqRef.current += 1; setFrom(to); setTo(from); if (result) { setText(result); setResult(text); } setState("idle"); }}>⇄</button>
          <select value={to} onChange={(e) => setTo(e.target.value)} className={selectCls} aria-label="Bahasa tujuan">
            {LANGUAGES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          </select>
        </div>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4}
          placeholder="Tulis teks yang mau diterjemahkan…"
          className="aks-input mt-3 w-full resize-y leading-7" aria-label="Teks yang diterjemahkan" />
        <button type="button" className="aks-btn-primary mt-3"
          disabled={state === "loading" || !text.trim()} onClick={() => void run()}>
          {state === "loading" ? "Menerjemahkan…" : "Terjemahkan"}
        </button>
        {state === "error" && (
          <p className="mt-4 text-sm font-semibold text-danger">
            Translate belum bisa dihubungi. Coba lagi sebentar.
          </p>
        )}
        {result && (
          <div className="mt-4 rounded-2xl bg-ink/[0.05] px-4 py-3 dark:bg-white/[0.07]">
            <p className="whitespace-pre-wrap break-words font-reader text-xl font-bold leading-8">{result}</p>
            <button type="button" className="aks-btn-secondary mt-3 px-4"
              onClick={() => {
                void navigator.clipboard?.writeText(result)
                  .then(() => setCopied(true))
                  .catch(() => setCopied(false));
              }}>
              {copied ? "Tersalin" : "Salin Hasil"}
            </button>
          </div>
        )}
        <p className="mt-4 border-t border-ink/10 pt-3 text-[12px] leading-5 text-ink/50 dark:border-white/10 dark:text-white/50">
          Terjemahan otomatis gratis, hasil bisa kurang tepat untuk kalimat panjang.
        </p>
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
  const [loading, setLoading] = useState(true);
  const [limit, setLimit] = useState(20);
  const [selected, setSelected] = useState<GlossaryTerm | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchGlossaryTerms("", "sastra")
      .then((data) => { if (!cancelled) setTerms(data); })
      .catch(() => { if (!cancelled) setError(true); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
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
        <div className="flex gap-2">
          <input value={q} onChange={(e) => { setQ(e.target.value); setLimit(20); }}
            placeholder="Coba: sendu, senja, nestapa…"
            className="aks-input mt-0 min-w-0 flex-1" aria-label="Cari kosakata sastra" />
        </div>
        <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:px-0">
          {["", ...categories].map((c) => (
            <button key={c || "semua"} type="button"
              onClick={() => { setCategory(c); setLimit(20); }}
              aria-pressed={category === c}
              className={`inline-flex min-h-[44px] shrink-0 items-center rounded-full px-3.5 py-1.5 text-sm font-semibold transition ${
                category === c
                  ? "bg-ice-calm text-white"
                  : "bg-ink/[0.06] text-ink/75 dark:bg-white/[0.08] dark:text-white/75"}`}>
              {c || "Semua"}
            </button>
          ))}
        </div>
        {loading ? (
          <p role="status" className="mt-4 text-sm font-semibold text-ink/60 dark:text-white/60">
            Memuat kosakata sastra…
          </p>
        ) : error ? (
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
                <button key={t.id} type="button" onClick={() => setSelected(t)}
                  aria-label={`Lihat detail ${t.term}`}
                  className="rounded-2xl bg-ink/[0.04] px-4 py-3.5 text-left transition hover:ring-1 hover:ring-ice/50 dark:bg-white/[0.06]">
                  <p className="flex flex-wrap items-baseline gap-x-2">
                    <span className="min-w-0 break-words font-reader text-lg font-bold">{t.term}</span>
                    <span className="text-[11px] font-bold uppercase tracking-wide text-ice-deep dark:text-ice-bright">
                      {t.category}
                    </span>
                  </p>
                  <p className="mt-1 line-clamp-3 break-words text-sm leading-6 text-ink/80 dark:text-white/80">{t.definition}</p>
                  {t.example && (
                    <p className="mt-2 line-clamp-2 break-words border-l-2 border-ice/50 pl-3 font-reader text-sm italic leading-6 text-ink/70 dark:text-white/70">
                      {t.example}
                    </p>
                  )}
                </button>
              ))}
            </div>
            {shown.length > limit && (
              <button type="button" className="aks-btn-secondary mt-4"
                onClick={() => setLimit((n) => n + 20)}>
                Muat Lagi ({shown.length - limit} kata lagi)
              </button>
            )}
            {shown.length === 0 && (
              <p className="mt-4 text-sm text-ink/60 dark:text-white/60">
                Tidak ada kata yang cocok. Coba kata lain.
              </p>
            )}
          </>
        )}
      </div>
      {selected ? (
        <DictionaryPopup
          eyebrow={`Kosakata Sastra · ${selected.category}`}
          title={selected.term}
          onClose={() => setSelected(null)}
        >
          <p className="break-words text-[15px] leading-7 text-ink/85 dark:text-white/85">
            {selected.definition}
          </p>
          {selected.example ? (
            <p className="mt-3 break-words border-l-2 border-ice/50 pl-3 font-reader text-[15px] italic leading-7 text-ink/70 dark:text-white/70">
              {selected.example}
            </p>
          ) : null}
        </DictionaryPopup>
      ) : null}
    </section>
  );
}

/* ---------------- Generator Nama Tokoh ---------------- */

const NAMA_FAVORIT_KEY = "akspen-nama-favorit";

export function NamaTokohSection() {
  const [origin, setOrigin] = useState("indonesian");
  const [gender, setGender] = useState<NameGender>("neutral");
  const [genre, setGenre] = useState<NameGenre>("modern");
  const [era, setEra] = useState<NameEra>("modern");
  const [count, setCount] = useState(12);
  const [names, setNames] = useState<GeneratedName[]>([]);
  const [copied, setCopied] = useState("");
  const [favorites, setFavorites] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(NAMA_FAVORIT_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch { return []; }
  });

  const generate = (o = origin, g = gender, gr = genre, e = era, c = count) => {
    setNames(generateNames({ count: c, origin: o, gender: g, genre: gr, era: e, exclude: favorites }));
    setCopied("");
  };
  useEffect(() => { generate(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const copy = (text: string) => {
    void navigator.clipboard?.writeText(text).then(() => setCopied(text)).catch(() => setCopied(""));
  };
  const toggleFavorite = (name: string) => {
    setFavorites((prev) => {
      const next = prev.includes(name) ? prev.filter((n) => n !== name) : [name, ...prev];
      try { localStorage.setItem(NAMA_FAVORIT_KEY, JSON.stringify(next)); } catch { /* abaikan */ }
      return next;
    });
  };

  const selectCls = "aks-input mt-0 w-full min-w-0";
  return (
    <section aria-labelledby="nama-tokoh-title">
      <Title sub="Nama asli per negara, bisa diatur era lampau, modern, atau masa depan. Klik nama buat menyalin, bintang buat favorit.">
        Generator Nama Tokoh
      </Title>
      <div className="aks-card aks-card-pad mt-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <label className="block min-w-0">
            <span className="aks-label">Negara</span>
            <select className={selectCls} value={origin} aria-label="Negara"
              onChange={(e) => { setOrigin(e.target.value); generate(e.target.value); }}>
              {NAME_ORIGINS.map((o) => (
                <option key={o} value={o}>{NAME_ORIGIN_LABELS[o] ?? o}</option>
              ))}
            </select>
          </label>
          <label className="block min-w-0">
            <span className="aks-label">Era</span>
            <select className={selectCls} value={era} aria-label="Era"
              onChange={(e) => { const v = e.target.value as NameEra; setEra(v); generate(origin, gender, genre, v); }}>
              {NAME_ERAS.map((e) => (
                <option key={e} value={e}>{NAME_ERA_LABELS[e]}</option>
              ))}
            </select>
          </label>
          <label className="block min-w-0">
            <span className="aks-label">Gender</span>
            <select className={selectCls} value={gender} aria-label="Gender"
              onChange={(e) => { const v = e.target.value as NameGender; setGender(v); generate(origin, v); }}>
              <option value="neutral">Netral</option>
              <option value="male">Laki-laki</option>
              <option value="female">Perempuan</option>
            </select>
          </label>
          <label className="block min-w-0">
            <span className="aks-label">Genre</span>
            <select className={selectCls} value={genre} aria-label="Genre"
              onChange={(e) => { const v = e.target.value as NameGenre; setGenre(v); generate(origin, gender, v); }}>
              <option value="modern">Modern</option>
              <option value="romance">Romansa</option>
              <option value="mystery">Misteri / Klasik</option>
              <option value="fantasy">Fantasi</option>
            </select>
          </label>
          <label className="block min-w-0">
            <span className="aks-label">Jumlah</span>
            <select className={selectCls} value={count} aria-label="Jumlah nama"
              onChange={(e) => { const v = Number(e.target.value); setCount(v); generate(origin, gender, genre, era, v); }}>
              {[12, 24, 48, 96].map((c) => (
                <option key={c} value={c}>{c} nama</option>
              ))}
            </select>
          </label>
        </div>

        <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {names.map((n) => (
            <li key={n.full} className="flex min-w-0 items-center gap-1 rounded-2xl border border-ink/[0.08] px-3 py-2 dark:border-white/10">
              <button type="button" onClick={() => copy(n.full)}
                className="min-w-0 flex-1 break-words text-left font-reader text-[16px] font-semibold leading-snug text-ink dark:text-white"
                aria-label={`Salin ${n.full}`}>
                {n.full}
              </button>
              <button type="button" onClick={() => toggleFavorite(n.full)}
                aria-label={favorites.includes(n.full) ? `Hapus favorit ${n.full}` : `Favoritkan ${n.full}`}
                aria-pressed={favorites.includes(n.full)}
                className={`shrink-0 rounded-full px-2 py-1 text-lg leading-none transition ${favorites.includes(n.full) ? "text-amber-500" : "text-ink/30 hover:text-amber-500 dark:text-white/30"}`}>
                {favorites.includes(n.full) ? "★" : "☆"}
              </button>
            </li>
          ))}
        </ul>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" className="aks-btn-primary" onClick={() => generate()}>
            Buat Nama Lagi
          </button>
          <button type="button" className="aks-btn-secondary"
            onClick={() => copy(names.map((n) => n.full).join("\n"))}>
            Salin Semua
          </button>
          {copied ? (
            <p role="status" className="text-sm font-semibold text-success dark:text-success-bright">
              Tersalin{copied.includes("\n") ? ` ${copied.split("\n").length} nama` : `: ${copied}`}
            </p>
          ) : null}
        </div>

        {favorites.length > 0 ? (
          <div className="mt-6 border-t border-ink/[0.08] pt-4 dark:border-white/10">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-ink dark:text-white">Favorit ({favorites.length})</h3>
              <button type="button" className="aks-btn-ghost aks-btn-sm" onClick={() => copy(favorites.join("\n"))}>
                Salin Favorit
              </button>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {favorites.map((n) => (
                <span key={n} className="inline-flex max-w-full items-center gap-1 rounded-full border border-amber-400/50 bg-amber-50 px-3 py-1.5 text-sm font-semibold text-ink dark:bg-amber-400/10 dark:text-white">
                  <button type="button" className="min-w-0 break-words text-left" onClick={() => copy(n)} aria-label={`Salin ${n}`}>{n}</button>
                  <button type="button" className="shrink-0 px-1 text-ink/40 hover:text-danger dark:text-white/40"
                    onClick={() => toggleFavorite(n)} aria-label={`Hapus favorit ${n}`}>×</button>
                </span>
              ))}
            </div>
          </div>
        ) : null}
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
      dialogPct: words ? Math.min(100, Math.round((dialogWords / words) * 100)) : 0,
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
        {text ? (
          <button type="button" className="aks-btn-secondary mt-3" onClick={() => setText("")}>
            Hapus Teks
          </button>
        ) : null}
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
