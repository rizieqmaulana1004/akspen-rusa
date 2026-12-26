"use client";

// Tools Belajar tambahan: Tesaurus (dataset KBBI lokal server),
// Kamus Bahasa Dunia (API gratis MyMemory + Wiktionary, ringan,
// tanpa dataset raksasa di VPS), Kosakata Sastra (server, admin
// tambah/edit lewat panel Kamus), generator nama tokoh, dan
// analisis dialog vs narasi.

import { useEffect, useMemo, useRef, useState } from "react";
import { fetchGlossaryTerms, type GlossaryTerm } from "@/lib/glossary";
import { lookupKbbi } from "@/lib/kbbi";
import { API_URL } from "@/lib/apiUrl";
import { CategoryFilter } from "@/components/CategoryFilter";
import {
  EntryList,
  EntryPopup,
  glossaryToDisplay,
  usePanelEntries,
} from "@/components/PanelEntries";
import {
  filterDisplayEntries,
  mergeDisplayEntries,
  panelToDisplay,
  type DisplayEntry,
} from "@/lib/toolsEntries";
import { DictionaryList } from "@/components/DictionaryList";
import { DictionaryPopup } from "@/components/DictionaryPopup";
import { SaveToFlashcardButton } from "@/components/FlashcardTools";
import { generateNames, NAME_ORIGINS, NAME_ORIGIN_LABELS, NAME_ERAS, NAME_ERA_LABELS, type GeneratedName, type NameEra, type NameGender, type NameGenre } from "@/lib/nameGenerator";


function Title({ id, children, sub }: { id: string; children: string; sub: string }) {
  return (
    <div>
      <h1 id={id} className="aks-section-title">{children}</h1>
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
      <Title id="tesaurus-title" sub="Sinonim dan antonim. Klik padanan buat lanjut mencari.">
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
          <button type="submit" className="aks-btn-primary shrink-0" disabled={state === "loading" || !word.trim()}>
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
              <div role="alert">
                <p className="text-sm font-semibold text-danger">Server belum bisa dihubungi.</p>
                <button type="button" className="aks-btn-secondary mt-3" onClick={() => void search(popupWord, false)}>Coba Lagi</button>
              </div>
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
   Kata tampil dalam bahasa yang dipilih (mis. Bengali),
   penjelasan kamus tetap Bahasa Indonesia (Rizieq
   2026-12-26): arti dari KBBI lokal server, cadangan
   Wiktionary Indonesia, terakhir definisi Inggris yang
   diterjemahkan ke Indonesia. Translate tetap terpisah. */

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


async function fetchDictionary(word: string, from: string): Promise<{ senses: DictSense[]; defLang: string }> {
  const code = from === "zh-CN" ? "zh" : from;
  // Inggris: dataset lokal subset Wiktionary/Kaikki di server
  // AKSPEN, definisi apa adanya. Di luar subset lanjut API.
  if (code === "en") {
    try {
      const res = await fetch(`${API_URL}/api/v1/english-dict?q=${encodeURIComponent(word.toLowerCase())}`, { credentials: "include" });
      if (res.ok) {
        const data = (await res.json()) as { found?: boolean; senses?: { pos: string; definitions: { text: string; examples: string[] }[] }[] };
        if (data.found && data.senses?.length) {
          return {
            senses: data.senses.map((sec) => ({
              pos: sec.pos,
              definitions: sec.definitions.map((d) => ({
                text: d.text,
                examples: (d.examples ?? []).map((text) => ({ text, gloss: "" })),
              })),
            })),
            defLang: "en",
          };
        }
      }
    } catch { /* lanjut API Wiktionary */ }
  }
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
  // Server AKSPEN dulu: browser member kadang kena blokir/
  // kuota API gratis, IP server bersih + ada cache.
  try {
    const res = await fetch(
      `${API_URL}/api/v1/translate?q=${encodeURIComponent(text)}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      { credentials: "include" },
    );
    if (res.ok) {
      const data = (await res.json()) as { translated?: string };
      if (data.translated?.trim()) return data.translated.trim();
    }
  } catch { /* lanjut langsung dari browser */ }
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

const POS_ID: Record<string, string> = {
  noun: "Kata benda", verb: "Kata kerja", adjective: "Kata sifat",
  adverb: "Kata keterangan", pronoun: "Kata ganti", preposition: "Kata depan",
  conjunction: "Kata hubung", interjection: "Kata seru", numeral: "Kata bilangan",
  article: "Kata sandang", particle: "Partikel", symbol: "Simbol",
  "proper noun": "Nama diri", phrase: "Frasa", prefix: "Awalan", suffix: "Akhiran",
};

/** Penjelasan kamus selalu Bahasa Indonesia, apa pun bahasa
 * kata yang dipilih. Urutan: KBBI lokal server, Wiktionary
 * edisi Indonesia, definisi Wiktionary Inggris diterjemahkan. */
async function fetchIndonesianExplanation(word: string): Promise<DictSense[]> {
  try {
    const kbbi = await lookupKbbi(word);
    if (kbbi.kind === "found" && kbbi.entry.meanings.length > 0) {
      const byClass = new Map<string, DictSense>();
      for (const m of kbbi.entry.meanings.slice(0, 8)) {
        const pos = m.wordClass || "";
        if (!byClass.has(pos)) byClass.set(pos, { pos, definitions: [] });
        byClass.get(pos)!.definitions.push({
          text: m.definition,
          examples: (m.examples ?? []).slice(0, 2).map((text) => ({ text, gloss: "" })),
        });
      }
      return [...byClass.values()];
    }
  } catch { /* lanjut Wiktionary Indonesia */ }
  try {
    const res = await fetch(
      `https://id.wiktionary.org/w/api.php?action=query&prop=extracts&explaintext=1&format=json&origin=*&titles=${encodeURIComponent(word)}`,
    );
    if (res.ok) {
      const data = (await res.json()) as { query?: { pages?: Record<string, { extract?: string }> } };
      const extract = Object.values(data.query?.pages ?? {})[0]?.extract ?? "";
      const section = extract.split(/==\s*Bahasa Indonesia\s*==/)[1]?.split(/\n==[^=]/)[0] ?? "";
      const lines = section.split("\n").map((l) => l.trim()).filter((l) =>
        l.length > 3 && !l.startsWith("==") &&
        !/Kamus Besar Bahasa Indonesia/i.test(l) &&
        !/^(Dari bahasa|Serapan)\b/i.test(l) &&
        !/\(posesif/i.test(l)).slice(0, 6);
      if (lines.length > 0) {
        return [{ pos: "", definitions: lines.map((text) => ({ text, examples: [] })) }];
      }
    }
  } catch { /* lanjut definisi diterjemahkan */ }
  const dict = await fetchDictionary(word, "id");
  if (dict.senses.length === 0 || dict.defLang === "id") return dict.senses;
  const texts: string[] = [];
  for (const s of dict.senses) for (const d of s.definitions) {
    texts.push(d.text);
    for (const e of d.examples) texts.push(e.text);
  }
  let out: string[] = [];
  try {
    out = (await translateText(texts.join("\n"), dict.defLang, "id"))
      .split("\n").map((t) => t.trim());
  } catch { /* per baris di bawah */ }
  if (out.length !== texts.length || out.some((t) => !t)) {
    out = await Promise.all(texts.map((t) => translateText(t, dict.defLang, "id").catch(() => t)));
  }
  let i = 0;
  return dict.senses.map((s) => ({
    pos: POS_ID[s.pos.toLowerCase()] ?? s.pos,
    definitions: s.definitions.map((d) => ({
      text: out[i++] || d.text,
      examples: d.examples.map((e) => ({ text: out[i++] || e.text, gloss: "" })),
    })),
  }));
}

const BILINGUAL_WORDS: [string, string][] = [
  ["cinta","love"],["hati","heart"],["rumah","house"],["buku","book"],["air","water"],["api","fire"],["tanah","earth"],["angin","wind"],["langit","sky"],["bulan","moon"],["matahari","sun"],["bintang","star"],["malam","night"],["pagi","morning"],["siang","noon"],["senja","dusk"],["hujan","rain"],["laut","sea"],["sungai","river"],["gunung","mountain"],["hutan","forest"],["pohon","tree"],["bunga","flower"],["daun","leaf"],["jalan","road"],["kota","city"],["desa","village"],["waktu","time"],["hari","day"],["tahun","year"],["hidup","life"],["mati","death"],["mimpi","dream"],["cerita","story"],["kata","word"],["bahasa","language"],["suara","voice"],["mata","eye"],["tangan","hand"],["kaki","foot"],["kepala","head"],["wajah","face"],["senyum","smile"],["tangis","cry"],["tawa","laugh"],["takut","fear"],["berani","brave"],["kuat","strong"],["lemah","weak"],["cepat","fast"],["lambat","slow"],["besar","big"],["kecil","small"],["panjang","long"],["pendek","short"],["tinggi","tall"],["rendah","low"],["jauh","far"],["dekat","near"],["baru","new"],["lama","old"],["baik","good"],["buruk","bad"],["benar","true"],["salah","wrong"],["terang","bright"],["gelap","dark"],["panas","hot"],["dingin","cold"],["manis","sweet"],["pahit","bitter"],["makan","eat"],["minum","drink"],["tidur","sleep"],["bangun","wake"],["lari","run"],["jalan kaki","walk"],["duduk","sit"],["berdiri","stand"],["bicara","speak"],["dengar","listen"],["lihat","see"],["tulis","write"],["baca","read"],["pikir","think"],["rasa","feel"],["ingat","remember"],["lupa","forget"],["datang","come"],["pergi","go"],["pulang","return"],["tinggal","stay"],["cari","search"],["temu","meet"],["beri","give"],["ambil","take"],["buat","make"],["kerja","work"],["main","play"],["belajar","learn"],["ajar","teach"],["tanya","ask"],["jawab","answer"],["mulai","begin"],["akhir","end"],["awal","start"],["tengah","middle"],["atas","above"],["bawah","below"],["dalam","inside"],["luar","outside"],["depan","front"],["belakang","back"],["kiri","left"],["kanan","right"],["teman","friend"],["keluarga","family"],["anak","child"],["ibu","mother"],["ayah","father"],["kakak","sibling"],["orang","person"],["nama","name"],["dunia","world"],["negeri","country"],["raja","king"],["ratu","queen"],["pahlawan","hero"],["musuh","enemy"],["perang","war"],["damai","peace"],["bebas","free"],["adil","fair"],["jujur","honest"],["setia","loyal"],["sabar","patient"],["marah","angry"],["sedih","sad"],["senang","happy"],["rindu","longing"],["harap","hope"],["janji","promise"],["rahasia","secret"],["kenangan","memory"],["masa depan","future"],["masa lalu","past"],["sekarang","now"],["besok","tomorrow"],["kemarin","yesterday"],["selalu","always"],["tidak pernah","never"],["mungkin","maybe"],["pasti","certain"],["sama","same"],["beda","different"],["lain","other"],["semua","all"],["setiap","every"],["banyak","many"],["sedikit","few"],["lebih","more"],["kurang","less"],["cukup","enough"],["penuh","full"],["kosong","empty"],["berat","heavy"],["ringan","light"],["keras","hard"],["lembut","soft"],["tajam","sharp"],["halus","smooth"],["kasar","rough"],["bersih","clean"],["kotor","dirty"],["aman","safe"],["bahaya","danger"],["sakit","sick"],["sehat","healthy"],["lelah","tired"],["lapar","hungry"],["haus","thirsty"],["kenyang","full"],["cantik","beautiful"],["tampan","handsome"],["jelek","ugly"],["muda","young"],["tua","old"],["kaya","rich"],["miskin","poor"],["pintar","smart"],["bodoh","stupid"],["lucu","funny"],["serius","serious"],["diam","silent"],["ramai","crowded"],["sepi","quiet"],["indah","beautiful"],["ajaib","magical"],["aneh","strange"],["biasa","ordinary"],["istimewa","special"],["penting","important"],["sulit","difficult"],["mudah","easy"],["mahal","expensive"],["murah","cheap"],["gratis","free"],["bayar","pay"],["jual","sell"],["beli","buy"],["pasar","market"],["toko","shop"],["uang","money"],["harga","price"],
];

const BILINGUAL_CATEGORIES: Record<string, string> = {};
for (const w of ["makan","minum","tidur","bangun","lari","jalan kaki","duduk","berdiri","bicara","dengar","lihat","tulis","baca","pikir","rasa","ingat","lupa","datang","pergi","pulang","tinggal","cari","temu","beri","ambil","buat","kerja","main","belajar","ajar","tanya","jawab","mulai","bayar","jual","beli"]) BILINGUAL_CATEGORIES[w] = "Kata Kerja";
for (const w of ["berani","kuat","lemah","cepat","lambat","besar","kecil","panjang","pendek","tinggi","rendah","jauh","dekat","baru","lama","baik","buruk","benar","salah","terang","gelap","panas","dingin","manis","pahit","bebas","adil","jujur","setia","sabar","marah","sedih","senang","sama","beda","lain","semua","setiap","banyak","sedikit","lebih","kurang","cukup","penuh","kosong","berat","ringan","keras","lembut","tajam","halus","kasar","bersih","kotor","aman","sakit","sehat","lelah","lapar","haus","kenyang","cantik","tampan","jelek","muda","tua","kaya","miskin","pintar","bodoh","lucu","serius","diam","ramai","sepi","indah","ajaib","aneh","biasa","istimewa","penting","sulit","mudah","mahal","murah","gratis"]) BILINGUAL_CATEGORIES[w] = "Kata Sifat";
for (const w of ["selalu","tidak pernah","mungkin","pasti","sekarang","besok","kemarin","awal","akhir","tengah","atas","bawah","dalam","luar","depan","belakang","kiri","kanan"]) BILINGUAL_CATEGORIES[w] = "Percakapan";
function bilingualCategory(id: string): string {
  return BILINGUAL_CATEGORIES[id] ?? "Kata Benda";
}

export function KamusBahasaSection() {
  const [from, setFrom] = useState("en");
  const [word, setWord] = useState("");
  const [senses, setSenses] = useState<DictSense[] | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "notfound" | "error">("idle");
  const [popupOpen, setPopupOpen] = useState(false);
  const [popupWord, setPopupWord] = useState("");
  const [langSort, setLangSort] = useState("az");
  const [langPopupOpen, setLangPopupOpen] = useState(false);
  const [langQuery, setLangQuery] = useState("");
  
  const [listSort, setListSort] = useState("az");
  const [listCategory, setListCategory] = useState("");
  const [listLimit, setListLimit] = useState(30);
  const [translation, setTranslation] = useState("");
  const listSentinelRef = useRef<HTMLLIElement | null>(null);
  const reqRef = useRef(0);

  // Kata dicari dalam Bahasa Indonesia; hasilnya kata dalam
  // bahasa yang dipilih + penjelasan tetap Bahasa Indonesia.
  async function search(raw?: string, lang?: string) {
    const q = (raw ?? word).trim();
    const chosen = lang ?? from;
    if (!q) return;
    const req = ++reqRef.current;
    setWord(q);
    setPopupWord(q);
    setPopupOpen(true);
    setState("loading");
    setSenses(null);
    setTranslation("");
    try {
      const knownEn = chosen === "en"
        ? BILINGUAL_WORDS.find(([id]) => id === q.toLowerCase())?.[1]
        : undefined;
      const [explanation, trans] = await Promise.all([
        fetchIndonesianExplanation(q).catch(() => [] as DictSense[]),
        knownEn
          ? Promise.resolve(knownEn)
          : chosen !== "id"
            ? translateText(q, "id", chosen).catch(() => "")
            : Promise.resolve(q),
      ]);
      if (reqRef.current !== req) return;
      setSenses(explanation);
      setTranslation(trans);
      setState(explanation.length > 0 || trans ? "idle" : "notfound");
    } catch {
      if (reqRef.current === req) setState("error");
    }
  }

  // Ganti bahasa = hasil lama tidak berlaku lagi; jangan sampai
  // arti bahasa lama tampil berlabel bahasa baru.
  const changeLang = (nextFrom: string) => {
    reqRef.current += 1;
    setFrom(nextFrom);
    setSenses(null);
    setTranslation("");
    setState("idle");
    setPopupOpen(false);
  };

  const selectCls = "aks-input mt-0 min-h-[44px] min-w-0 flex-1";
  const fromName = LANGUAGES.find(([c]) => c === from)?.[1] ?? from;
  const bilingual = useMemo(() => {
    const needle = word.trim().toLowerCase();
    const rows = BILINGUAL_WORDS.filter(([id, en]) =>
      (!listCategory || bilingualCategory(id) === listCategory) &&
      (!needle || id.includes(needle) || en.includes(needle)));
    return rows.sort((a, b) => listSort === "za" ? b[0].localeCompare(a[0], "id") : a[0].localeCompare(b[0], "id"));
  }, [word, listSort, listCategory]);
  useEffect(() => { setListLimit(30); }, [word, listSort, listCategory]);
  useEffect(() => {
    const el = listSentinelRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => { if (entries[0]?.isIntersecting) setListLimit((n) => n + 30); },
      { root: el.closest("[data-scroll-box]"), rootMargin: "200px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [bilingual.length, listLimit]);
  return (
    <section aria-labelledby="kamus-bahasa-title">
      <Title id="kamus-bahasa-title" sub="Kata dalam bahasa yang dipilih, penjelasan tetap Bahasa Indonesia.">
        Kamus Bahasa Dunia
      </Title>
      <div className="aks-card aks-card-pad mt-4">
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-[180px] flex-1">
            <span className="aks-label mb-1.5">Bahasa kata</span>
            <select value={from} onChange={(e) => changeLang(e.target.value)} className={selectCls} aria-label="Bahasa kata yang dipilih">
              {LANGUAGES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
            </select>
          </label>
          <span className="mb-1 shrink-0 rounded-full bg-ice-soft px-3 py-1.5 text-[13px] font-bold text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
            Penjelasan: Indonesia
          </span>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); void search(); }} className="mt-3 flex flex-col gap-2 sm:flex-row">
          <label className="min-w-0 flex-1">
            <span className="aks-label mb-1.5">Kata Bahasa Indonesia</span>
            <input value={word} onChange={(e) => setWord(e.target.value)}
              placeholder="Contoh: cinta, rumah, cerita…"
              className="aks-input mt-0 w-full min-w-0" aria-label="Kata Bahasa Indonesia yang dicari di kamus" />
          </label>
          <button type="submit" className="aks-btn-primary shrink-0 self-end" disabled={state === "loading"}>
            {state === "loading" ? "Mencari…" : "Cari di Kamus"}
          </button>
        </form>
        
        {popupOpen ? (
          <DictionaryPopup
            eyebrow={`Kamus Bahasa ${fromName}`}
            title={translation || popupWord}
            onClose={() => setPopupOpen(false)}
          >
            {state === "loading" ? (
              <p role="status" className="py-6 text-center text-sm font-semibold text-ink/60 dark:text-white/60">
                Mencari di kamus…
              </p>
            ) : state === "notfound" ? (
              <p className="text-sm leading-6 text-ink/65 dark:text-white/65">
                Kata itu belum ada di kamus. Coba bentuk dasar Bahasa Indonesianya.
              </p>
            ) : state === "error" ? (
              <div role="alert">
                <p className="text-sm font-semibold text-danger">Kamus belum bisa dihubungi.</p>
                <button type="button" className="aks-btn-secondary mt-3" onClick={() => void search(popupWord)}>Coba Lagi</button>
              </div>
            ) : senses ? (
          <article>
            <p className="text-[13px] font-semibold text-ink/55 dark:text-white/55">
              Bahasa {fromName}
              {from !== "id" ? <> · Indonesia: <span className="text-ice-deep dark:text-ice-bright">{popupWord}</span></> : null}
            </p>
            {senses.length === 0 ? (
              <p className="mt-3 text-sm leading-6 text-ink/65 dark:text-white/65">
                Penjelasan Bahasa Indonesianya belum ada untuk kata ini.
              </p>
            ) : null}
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
            {translation && from !== "id" ? (
              <div className="mt-4">
                <SaveToFlashcardButton
                  language={from}
                  word={translation}
                  meaning={popupWord}
                  source="kamus"
                />
              </div>
            ) : null}
            <p className="mt-4 border-t border-ink/10 pt-3 text-[12px] leading-5 text-ink/50 dark:border-white/10 dark:text-white/50">
              Penjelasan Bahasa Indonesia dari KBBI / Wiktionary (CC BY-SA).
            </p>
          </article>
            ) : null}
          </DictionaryPopup>
        ) : null}
        <div className="mt-6 border-t border-ink/10 pt-4 dark:border-white/10">
          <h3 className="text-sm font-bold">Daftar Kata Indonesia – {fromName}</h3>
          <CategoryFilter
            title="Filter Daftar Kata"
            categories={["Kata Benda", "Kata Kerja", "Kata Sifat", "Percakapan"]}
            value={listCategory}
            onChange={setListCategory}
            countLabel={`${bilingual.length} kata`}
            sortOptions={[
              { value: "az", label: "A–Z" },
              { value: "za", label: "Z–A" },
            ]}
            sortValue={listSort}
            onSortChange={setListSort}
          />
          <div data-scroll-box className="mt-3 max-h-[420px] overflow-y-auto overscroll-contain rounded-2xl border border-ink/10 px-2 dark:border-white/10 sm:max-h-[520px]">
            <ul className="divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
              {bilingual.slice(0, listLimit).map(([id]) => (
                <li key={id}>
                  <button type="button"
                    onClick={() => void search(id)}
                    aria-label={`Lihat ${id} dalam Bahasa ${fromName}`}
                    className="flex min-h-[48px] w-full items-center gap-3 px-1 py-2.5 text-left transition hover:bg-ice-soft/50 dark:hover:bg-white/[0.04]">
                    <span className="min-w-0 flex-1 truncate font-reader text-[16px] font-bold text-ink dark:text-white">{id}</span>
                    <span aria-hidden="true" className="shrink-0 text-ink/35 dark:text-white/35">›</span>
                  </button>
                </li>
              ))}
              {bilingual.length > listLimit ? (
                <li ref={listSentinelRef} aria-hidden="true" className="py-3 text-center text-[13px] font-semibold text-ink/45 dark:text-white/45">
                  Memuat lagi…
                </li>
              ) : null}
              {bilingual.length === 0 ? (
                <li className="py-6 text-center text-sm text-ink/60 dark:text-white/60">Tidak ada kata yang cocok.</li>
              ) : null}
            </ul>
          </div>
          <button type="button" onClick={() => setLangPopupOpen(true)}
            className="aks-btn-secondary mt-5 w-full sm:w-auto">
            {`Pilih Bahasa (${LANGUAGES.length})`}
          </button>
          {langPopupOpen ? (
            <DictionaryPopup eyebrow="Kamus Bahasa Dunia" title="Pilih Bahasa"
              onClose={() => setLangPopupOpen(false)}>
              <label className="block">
                <span className="aks-label mb-1.5">Cari bahasa</span>
                <input value={langQuery} onChange={(e) => setLangQuery(e.target.value)}
                  placeholder="Contoh: Jepang, Arab, Bengali…"
                  className="aks-input mt-0 w-full" aria-label="Cari bahasa" />
              </label>
              <CategoryFilter
                title="Filter Daftar Bahasa"
                categories={[]}
                value=""
                onChange={() => {}}
                countLabel={`${LANGUAGES.filter(([, name]) => name.toLowerCase().includes(langQuery.trim().toLowerCase())).length} bahasa`}
                sortOptions={[
                  { value: "az", label: "A–Z" },
                  { value: "za", label: "Z–A" },
                ]}
                sortValue={langSort}
                onSortChange={setLangSort}
              />
              <div className="mt-3 grid max-h-[46vh] gap-2 overflow-y-auto overscroll-contain pr-1 sm:grid-cols-2">
                {[...LANGUAGES]
                  .filter(([, name]) => name.toLowerCase().includes(langQuery.trim().toLowerCase()))
                  .sort((a, b) => langSort === "za" ? b[1].localeCompare(a[1], "id") : a[1].localeCompare(b[1], "id"))
                  .map(([code, name]) => (
                    <button key={code} type="button"
                      onClick={() => { changeLang(code); setLangPopupOpen(false); }}
                      aria-pressed={from === code}
                      className={`flex min-h-[48px] items-center justify-between gap-2 rounded-2xl border px-3.5 py-2 text-left text-sm font-semibold transition ${from === code
                        ? "border-ice bg-ice-soft/80 text-ice-deep dark:bg-ice/15 dark:text-ice-bright"
                        : "border-ink/10 text-ink hover:border-ice/50 hover:bg-ice-soft/50 dark:border-white/10 dark:text-white dark:hover:bg-white/[0.04]"}`}>
                      <span className="min-w-0 truncate">{name}</span>
                      <span aria-hidden="true" className="shrink-0 text-ink/35 dark:text-white/35">›</span>
                    </button>
                  ))}
                {LANGUAGES.filter(([, name]) => name.toLowerCase().includes(langQuery.trim().toLowerCase())).length === 0 ? (
                  <p role="status" className="py-6 text-center text-sm text-ink/60 dark:text-white/60 sm:col-span-2">
                    Bahasa tidak ketemu. Coba nama lain.
                  </p>
                ) : null}
              </div>
            </DictionaryPopup>
          ) : null}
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
  // Label hasil dibekukan saat menerjemahkan: ganti bahasa di
  // halaman sesudahnya tidak mengubah label hasil tersimpan.
  const [resultMeta, setResultMeta] = useState<{ from: string; to: string; source: string } | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [popupOpen, setPopupOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const reqRef = useRef(0);

  async function run() {
    const q = text.trim();
    if (!q) return;
    const req = ++reqRef.current;
    setState("loading");
    setResult("");
    setResultMeta({ from, to, source: q });
    setCopied(false);
    setPopupOpen(true);
    try {
      const out = await translateText(q, from, to);
      if (reqRef.current !== req) return;
      setResult(out);
      setState(out ? "idle" : "error");
    } catch {
      if (reqRef.current === req) setState("error");
    }
  }

  const langName = (code: string) => LANGUAGES.find(([c]) => c === code)?.[1] ?? code;
  const selectCls = "aks-input mt-0 min-h-[44px] min-w-0 flex-1";
  return (
    <section aria-labelledby="translate-title">
      <Title id="translate-title" sub="Terjemahkan kata atau kalimat antar bahasa dunia.">
        Penerjemah
      </Title>
      <div className="aks-card aks-card-pad mt-4">
        <div className="flex items-center gap-2">
          <select value={from} onChange={(e) => setFrom(e.target.value)} className={selectCls} aria-label="Bahasa asal">
            {LANGUAGES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          </select>
          <button type="button" aria-label="Tukar bahasa"
            className="aks-btn-secondary shrink-0 px-3"
            onClick={() => {
              reqRef.current += 1;
              setFrom(to); setTo(from); setState("idle"); setPopupOpen(false);
              if (result && resultMeta) {
                setText(result);
                setResult(text);
                setResultMeta({ from: resultMeta.to, to: resultMeta.from, source: result });
              }
            }}>⇄</button>
          <select value={to} onChange={(e) => setTo(e.target.value)} className={selectCls} aria-label="Bahasa tujuan">
            {LANGUAGES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          </select>
        </div>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4}
          placeholder="Tulis teks yang mau diterjemahkan…"
          className="aks-input mt-3 w-full resize-y leading-7" aria-label="Teks yang diterjemahkan" />
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="aks-btn-primary"
            disabled={state === "loading" || !text.trim()} onClick={() => void run()}>
            {state === "loading" ? "Menerjemahkan…" : "Terjemahkan"}
          </button>
          {result && !popupOpen ? (
            <button type="button" className="aks-btn-secondary" onClick={() => setPopupOpen(true)}>
              Lihat Hasil Terakhir
            </button>
          ) : null}
        </div>
        {popupOpen && resultMeta ? (
          <DictionaryPopup
            eyebrow="Penerjemah"
            title={`${langName(resultMeta.from)} → ${langName(resultMeta.to)}`}
            onClose={() => setPopupOpen(false)}
          >
            {state === "loading" ? (
              <p role="status" className="py-6 text-center text-sm font-semibold text-ink/60 dark:text-white/60">
                Menerjemahkan…
              </p>
            ) : state === "error" ? (
              <div role="alert">
                <p className="text-sm font-semibold text-danger">
                  Penerjemah belum bisa dihubungi. Coba lagi sebentar.
                </p>
                <button type="button" className="aks-btn-secondary mt-3" onClick={() => void run()}>Coba Lagi</button>
              </div>
            ) : result ? (
              <div>
                <p className="whitespace-pre-wrap break-words text-sm leading-6 text-ink/60 dark:text-white/60">
                  {resultMeta.source}
                </p>
                <div className="mt-3 max-h-[46vh] overflow-y-auto overscroll-contain rounded-2xl bg-ink/[0.05] px-4 py-3 dark:bg-white/[0.07]">
                  <p className="whitespace-pre-wrap break-words font-reader text-xl font-bold leading-8">{result}</p>
                </div>
                <button type="button" className="aks-btn-secondary mt-3 px-4"
                  onClick={() => {
                    void navigator.clipboard?.writeText(result)
                      .then(() => setCopied(true))
                      .catch(() => setCopied(false));
                  }}>
                  {copied ? "Tersalin" : "Salin Hasil"}
                </button>
              </div>
            ) : null}
          </DictionaryPopup>
        ) : null}
        <p className="mt-4 border-t border-ink/10 pt-3 text-[12px] leading-5 text-ink/50 dark:border-white/10 dark:text-white/50">
          Terjemahan otomatis gratis, hasil bisa kurang tepat untuk kalimat panjang.
        </p>
      </div>
    </section>
  );
}

/* ---------------- Kosakata Sastra ---------------- */

const SORT_OPTIONS = [
  { value: "az", label: "A–Z" },
  { value: "za", label: "Z–A" },
  { value: "kategori", label: "Kategori" },
];

export function KosakataSastraSection() {
  const [terms, setTerms] = useState<GlossaryTerm[]>([]);
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [selected, setSelected] = useState<DisplayEntry | null>(null);
  const [sort, setSort] = useState("az");
  // Dataset panel type "kosakata" digabung glossary admin
  // kind "sastra" (admin menimpa kata sama); panel mati =
  // glossary tampil utuh.
  const panel = usePanelEntries(["kosakata"], q);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    fetchGlossaryTerms("", "sastra")
      .then((data) => { if (!cancelled) setTerms(data); })
      .catch(() => { if (!cancelled) setError(true); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [reloadKey]);

  const categories = useMemo(
    () => [...new Set([
      ...terms.map((t) => t.category),
      ...panel.entries.map((e) => e.category || "Umum"),
    ])],
    [terms, panel.entries]);
  const shown = useMemo(() => {
    const admin = filterDisplayEntries(terms.map(glossaryToDisplay), q, category);
    const fromPanel = panel.entries
      .map((e) => panelToDisplay(e, "Umum"))
      .filter((e) => !category || e.category === category);
    const out = mergeDisplayEntries([admin, fromPanel]);
    if (sort === "za") out.sort((a, b) => b.term.localeCompare(a.term, "id"));
    else if (sort === "kategori") {
      out.sort((a, b) => a.category.localeCompare(b.category, "id") || a.term.localeCompare(b.term, "id"));
    } else out.sort((a, b) => a.term.localeCompare(b.term, "id"));
    return out;
  }, [terms, panel.entries, q, category, sort]);
  const showLoading = loading && panel.loading && !panel.panelActive;
  const showError = error && !panel.panelActive && !panel.loading;

  return (
    <section aria-labelledby="kosakata-sastra-title">
      <Title id="kosakata-sastra-title" sub="Kata sastra, makna, dan contoh kalimatnya.">
        Kosakata Sastra
      </Title>
      <div className="aks-card aks-card-pad mt-4">
        <div className="flex gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)}
            placeholder="Coba: sendu, senja, nestapa…"
            className="aks-input mt-0 min-w-0 flex-1" aria-label="Cari kosakata sastra" />
        </div>
        <CategoryFilter
          title="Filter Kosakata Sastra"
          categories={categories}
          value={category}
          onChange={setCategory}
          countLabel={panel.panelActive
            ? `${panel.total} kata`
            : showLoading ? "Memuat…" : showError ? "Gagal dimuat" : `${shown.length} kata`}
          sortOptions={SORT_OPTIONS}
          sortValue={sort}
          onSortChange={setSort}
        />
        {showLoading ? (
          <p role="status" className="mt-4 text-sm font-semibold text-ink/60 dark:text-white/60">
            Memuat kosakata sastra…
          </p>
        ) : showError ? (
          <div role="alert" className="mt-4 flex flex-wrap items-center gap-3">
            <p className="text-sm font-semibold text-danger">Kosakata sastra belum bisa dimuat.</p>
            <button type="button" className="aks-btn-secondary" onClick={() => setReloadKey((k) => k + 1)}>Coba Lagi</button>
          </div>
        ) : (
          <EntryList
            entries={shown}
            emptyText="Tidak ada kata yang cocok. Coba kata lain."
            hasMore={panel.hasMore}
            loadingMore={panel.loadingMore}
            onLoadMore={panel.loadMore}
            resetKey={`${q}|${category}|${sort}`}
            onPick={setSelected}
          />
        )}
      </div>
      {selected ? (
        <EntryPopup
          eyebrow={`Kosakata Sastra · ${selected.category}`}
          entry={selected}
          onClose={() => setSelected(null)}
        />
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
  const [namesOrigin, setNamesOrigin] = useState(origin);
  const [popupOpen, setPopupOpen] = useState(false);
  const [copied, setCopied] = useState("");
  const [favorites, setFavorites] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(NAMA_FAVORIT_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch { return []; }
  });

  // Hasil generate tampil popup card (scroll internal), bukan
  // nempel di bawah form. Ganti pilihan saja tidak membuka
  // popup; hasil lama tetap tersimpan buat dibuka lagi.
  const generate = () => {
    setNames(generateNames({ count, origin, gender, genre, era, exclude: favorites }));
    setNamesOrigin(origin);
    setCopied("");
    setPopupOpen(true);
  };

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
  const copiedNote = copied ? (
    <p role="status" className="text-sm font-semibold text-success dark:text-success-bright">
      {`Tersalin${copied.includes("\n") ? ` ${copied.split("\n").length} nama` : `: ${copied}`}`}
    </p>
  ) : null;

  const selectCls = "aks-input mt-0 w-full min-w-0";
  return (
    <section aria-labelledby="nama-tokoh-title">
      <Title id="nama-tokoh-title" sub="Nama asli per negara, bisa diatur era lampau, modern, atau masa depan.">
        Generator Nama Tokoh
      </Title>
      <div className="aks-card aks-card-pad mt-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <label className="block min-w-0">
            <span className="aks-label">Negara</span>
            <select className={selectCls} value={origin} aria-label="Negara"
              onChange={(e) => setOrigin(e.target.value)}>
              {NAME_ORIGINS.map((o) => (
                <option key={o} value={o}>{NAME_ORIGIN_LABELS[o] ?? o}</option>
              ))}
            </select>
          </label>
          <label className="block min-w-0">
            <span className="aks-label">Era</span>
            <select className={selectCls} value={era} aria-label="Era"
              onChange={(e) => setEra(e.target.value as NameEra)}>
              {NAME_ERAS.map((e) => (
                <option key={e} value={e}>{NAME_ERA_LABELS[e]}</option>
              ))}
            </select>
          </label>
          <label className="block min-w-0">
            <span className="aks-label">Jenis tokoh</span>
            <select className={selectCls} value={gender} aria-label="Jenis tokoh"
              onChange={(e) => setGender(e.target.value as NameGender)}>
              <option value="neutral">Netral</option>
              <option value="male">Laki-laki</option>
              <option value="female">Perempuan</option>
            </select>
          </label>
          <label className="block min-w-0">
            <span className="aks-label">Genre</span>
            <select className={selectCls} value={genre} aria-label="Genre"
              onChange={(e) => setGenre(e.target.value as NameGenre)}>
              <option value="modern">Modern</option>
              <option value="romance">Romansa</option>
              <option value="mystery">Misteri / Klasik</option>
              <option value="fantasy">Fantasi</option>
            </select>
          </label>
          <label className="block min-w-0">
            <span className="aks-label">Jumlah</span>
            <select className={selectCls} value={count} aria-label="Jumlah nama"
              onChange={(e) => setCount(Number(e.target.value))}>
              {[12, 24, 48, 96].map((c) => (
                <option key={c} value={c}>{`${c} nama`}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" className="aks-btn-primary" onClick={generate}>
            Buat Nama
          </button>
          {names.length > 0 && !popupOpen ? (
            <button type="button" className="aks-btn-secondary" onClick={() => setPopupOpen(true)}>
              {`Lihat Hasil Terakhir (${names.length})`}
            </button>
          ) : null}
          {!popupOpen ? copiedNote : null}
        </div>

        {popupOpen ? (
          <DictionaryPopup
            eyebrow="Generator Nama Tokoh"
            title={`${names.length} Nama ${NAME_ORIGIN_LABELS[namesOrigin] ?? namesOrigin}`}
            onClose={() => setPopupOpen(false)}
          >
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="aks-btn-primary" onClick={generate}>
                Buat Nama Lagi
              </button>
              <button type="button" className="aks-btn-secondary"
                onClick={() => copy(names.map((n) => n.full).join("\n"))}>
                Salin Semua
              </button>
              {copiedNote}
            </div>
            <ul className="mt-4 grid max-h-[50vh] gap-2 overflow-y-auto overscroll-contain pr-1 sm:grid-cols-2">
              {names.map((n) => (
                <li key={n.full} className="flex min-w-0 items-center gap-1 rounded-2xl border border-ink/[0.08] px-3 py-2 dark:border-white/10">
                  <button type="button" onClick={() => copy(n.full)}
                    className="flex min-h-[44px] min-w-0 flex-1 items-center break-words text-left font-reader text-[16px] font-semibold leading-snug text-ink dark:text-white"
                    aria-label={`Salin ${n.full}`}>
                    {n.full}
                  </button>
                  <button type="button" onClick={() => toggleFavorite(n.full)}
                    aria-label={favorites.includes(n.full) ? `Hapus favorit ${n.full}` : `Favoritkan ${n.full}`}
                    aria-pressed={favorites.includes(n.full)}
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-lg leading-none transition ${favorites.includes(n.full) ? "text-amber-500" : "text-ink/50 hover:text-amber-500 dark:text-white/50"}`}>
                    {favorites.includes(n.full) ? "★" : "☆"}
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[13px] leading-5 text-ink/55 dark:text-white/55">
              Ketuk nama buat menyalin, bintang buat favorit.
            </p>
          </DictionaryPopup>
        ) : null}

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
                <span key={n} className="inline-flex min-h-[44px] max-w-full items-center gap-1 rounded-full border border-amber-400/50 bg-amber-50 pl-3 pr-1 py-1 text-sm font-semibold text-ink dark:bg-amber-400/10 dark:text-white">
                  <button type="button" className="flex min-h-[44px] min-w-0 items-center break-words text-left" onClick={() => copy(n)} aria-label={`Salin ${n}`}>{n}</button>
                  <button type="button" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink/40 hover:text-danger dark:text-white/40"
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
