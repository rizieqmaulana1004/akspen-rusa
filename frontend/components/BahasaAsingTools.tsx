"use client";

// Tools Bahasa Asing tahap 1 (Area C): Fonetik IPA teks saja
// (audio pengucapan ditunda), Konjugasi subset
// bahasa populer, Tes Level CEFR lokal, dan Koreksi Kalimat
// AI (kind koreksi di /akspen-ai/analyze, kuota bersama Tanya
// AI) dengan fallback pemeriksaan cepat. Penjelasan selalu
// Bahasa Indonesia. Dataset lokal di lib/bahasaAsing; data
// pribadi member tidak dikirim ke mana pun dari tool ini
// kecuali kalimat koreksi ke backend VPS utama saat member
// menekan tombol AI.

import Link from "@/components/LocaleLink";
import { useEffect, useMemo, useRef, useState } from "react";
import { authFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { ModalShell } from "@/components/ModalShell";
import { DictionaryPopup } from "@/components/DictionaryPopup";
import { AiResultPopup } from "@/components/AiResultCard";
import { ToolFilterBar, ToolPicker } from "@/components/ToolFilter";
import { SaveToFlashcardButton } from "@/components/FlashcardTools";
import {
  CEFR_QUESTIONS,
  IPA_PHONEMES,
  KONJUGASI,
  konjugasiLanguage,
  koreksiLokal,
  lookupIpa,
  parseKoreksiAi,
  scoreCefr,
  searchIpa,
  searchKonjugasi,
  type CefrResult,
} from "@/lib/bahasaAsing";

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

/* ---------------- Fonetik IPA ---------------- */

export function FonetikIpaSection() {
  const [word, setWord] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [popupOpen, setPopupOpen] = useState(false);
  const [symbol, setSymbol] = useState<(typeof IPA_PHONEMES)[number] | null>(null);
  const [emptyHint, setEmptyHint] = useState(false);
  const entry = submitted ? lookupIpa(submitted) : null;
  const list = useMemo(() => searchIpa(word), [word]);

  function open(raw: string) {
    const q = raw.trim();
    if (!q) { setEmptyHint(true); return; }
    setEmptyHint(false);
    setSubmitted(q);
    setPopupOpen(true);
  }

  return (
    <section aria-labelledby="fonetik-ipa-title">
      <Title id="fonetik-ipa-title" sub="Transkripsi bunyi IPA kata Inggris populer dalam bentuk teks. Penjelasan tetap Bahasa Indonesia.">
        Fonetik IPA
      </Title>
      <div className="aks-card aks-card-pad mt-4">
        <form
          onSubmit={(e) => { e.preventDefault(); open(word); }}
          className="flex flex-col gap-2 sm:flex-row"
        >
          <label className="min-w-0 flex-1">
            <span className="aks-label mb-1.5">Kata Bahasa Inggris</span>
            <input value={word} onChange={(e) => { setWord(e.target.value); setEmptyHint(false); }}
              placeholder="Contoh: beautiful, island, Wednesday…"
              className="aks-input mt-0 w-full min-w-0"
              aria-label="Kata Bahasa Inggris yang dicari fonetiknya" />
          </label>
          <button type="submit" className="aks-btn-primary w-full shrink-0 self-end sm:w-auto">
            Cek Fonetik
          </button>
        </form>
        {emptyHint ? (
          <p role="alert" className="mt-2 text-sm font-semibold text-danger">
            Tulis kata Bahasa Inggris dulu, baru cek fonetiknya.
          </p>
        ) : (
          <p className="mt-2 text-[13px] text-ink/55 dark:text-white/55">
            Kata populer dan yang ejaannya menipu.
          </p>
        )}

        {popupOpen ? (
          <ModalShell
            label={`Fonetik: ${submitted}`}
            onClose={() => setPopupOpen(false)}
            closeOnBack
            frosted
            panelClassName="max-w-lg"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ice-deep dark:text-ice-bright">
                  Fonetik IPA · Inggris (Amerika)
                </p>
                <h3 className="mt-1 break-words font-reader text-[26px] font-bold leading-tight text-ink dark:text-white">
                  {entry?.word ?? submitted}
                </h3>
              </div>
              <button type="button" onClick={() => setPopupOpen(false)}
                aria-label="Tutup"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink/[0.06] text-lg font-bold text-ink/70 transition hover:bg-ink/[0.1] dark:bg-white/[0.08] dark:text-white/70 dark:hover:bg-white/[0.14]">
                ×
              </button>
            </div>
            {entry ? (
              <div className="mt-3 space-y-3">
                <p className="font-reader text-[22px] font-bold text-ice-deep dark:text-ice-bright">
                  /{entry.ipa}/
                </p>
                <p className="text-sm leading-6 text-ink/80 dark:text-white/80">
                  Arti: <strong>{entry.arti}</strong>. Tanda ˈ menandai
                  tekanan utama; ː artinya bunyi dipanjangkan.
                </p>
              </div>
            ) : (
              <p className="mt-3 text-sm leading-6 text-ink/75 dark:text-white/75">
                Kata ini belum ada di daftar IPA kami, jadi transkripsinya
                tidak ditampilkan daripada mengarang. Kamu tetap bisa
                menyimpannya ke flashcard buat dipelajari.
              </p>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              <SaveToFlashcardButton
                language="en"
                word={entry?.word ?? submitted}
                meaning={entry ? `${entry.arti} (/${entry.ipa}/)` : ""}
                source="fonetik"
              />
            </div>
            <button type="button" onClick={() => setPopupOpen(false)}
              className="aks-btn-secondary mt-5 w-full">
              Tutup
            </button>
          </ModalShell>
        ) : null}

        <h3 className="mt-6 text-sm font-bold">Daftar Kata</h3>
        <div className="mt-2 max-h-[420px] overflow-y-auto overscroll-contain rounded-2xl border border-ink/10 px-2 dark:border-white/10 sm:max-h-[520px]">
          <ul className="divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
            {list.map((e) => (
              <li key={e.word}>
                <button type="button" onClick={() => open(e.word)}
                  aria-label={`Lihat fonetik ${e.word}`}
                  className="flex min-h-[48px] w-full items-center gap-3 px-1 py-2.5 text-left transition hover:bg-ice-soft/50 dark:hover:bg-white/[0.04]">
                  <span className="min-w-0 flex-1 truncate font-reader text-[16px] font-bold text-ink dark:text-white">
                    {e.word}
                  </span>
                  <span className="shrink-0 text-sm text-ink/55 dark:text-white/55">
                    /{e.ipa}/
                  </span>
                  <span aria-hidden="true" className="shrink-0 text-ink/35 dark:text-white/35">›</span>
                </button>
              </li>
            ))}
            {list.length === 0 ? (
              <li className="py-6 text-center text-sm text-ink/60 dark:text-white/60">
Tidak ada kata yang cocok.
              </li>
            ) : null}
          </ul>
        </div>

        <h3 className="mt-6 text-sm font-bold">Panduan Simbol IPA</h3>
        <p className="mt-1 text-[13px] leading-5 text-ink/55 dark:text-white/55">
          Simbol yang paling sering muncul, dijelaskan pakai bunyi
          Bahasa Indonesia terdekat.
        </p>
        <ul className="mt-3 grid max-h-[420px] gap-2 overflow-y-auto overscroll-contain pr-1 sm:grid-cols-2">
          {IPA_PHONEMES.map((p) => (
            <li key={p.symbol}>
              <button type="button" onClick={() => setSymbol(p)}
                aria-label={`Lihat simbol IPA ${p.symbol}`}
                className="flex min-h-[56px] w-full items-center gap-3 rounded-2xl border border-ink/10 px-3.5 py-2.5 text-left transition hover:border-ice/50 hover:bg-ice-soft/50 dark:border-white/10 dark:hover:bg-white/[0.04]">
                <span className="shrink-0 font-reader text-[20px] font-bold text-ice-deep dark:text-ice-bright">{p.symbol}</span>
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink/70 dark:text-white/70">{p.contoh}</span>
                <span aria-hidden="true" className="shrink-0 text-ink/35 dark:text-white/35">›</span>
              </button>
            </li>
          ))}
        </ul>
        {symbol ? (
          <DictionaryPopup eyebrow="Panduan Simbol IPA" title={symbol.symbol}
            onClose={() => setSymbol(null)}>
            <p className="text-sm font-semibold text-ink/65 dark:text-white/65">{symbol.contoh}</p>
            <p className="mt-2 text-sm leading-6 text-ink/80 dark:text-white/80">{symbol.cara}</p>
          </DictionaryPopup>
        ) : null}
      </div>
    </section>
  );
}

/* ---------------- Konjugasi ---------------- */

export function KonjugasiSection() {
  const [code, setCode] = useState("en");
  const [query, setQuery] = useState("");
  const [selectedVerb, setSelectedVerb] = useState<(typeof KONJUGASI)[number]["verbs"][number] | null>(null);
  const lang = konjugasiLanguage(code);
  const [sort, setSort] = useState("az");
  const verbs = useMemo(() => {
    const rows = [...searchKonjugasi(lang, query)];
    rows.sort((a, b) => sort === "za"
      ? b.dasar.localeCompare(a.dasar, "id")
      : a.dasar.localeCompare(b.dasar, "id"));
    return rows;
  }, [lang, query, sort]);

  return (
    <section aria-labelledby="konjugasi-title">
      <Title id="konjugasi-title" sub="Klik kartu kata kerja buat tabel bentuknya.">
        Konjugasi Kata Kerja
      </Title>
      <div className="aks-card aks-card-pad mt-4">
        <label className="mt-4 block">
          <span className="aks-label mb-1.5">Cari kata kerja</span>
          <input value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder="Kata dasar atau artinya…"
            className="aks-input mt-0 w-full"
            aria-label="Cari kata kerja konjugasi" />
        </label>

        <ToolFilterBar
          title="Filter Konjugasi"
          groups={[{
            id: "bahasa", label: "Bahasa",
            options: KONJUGASI.map((l) => ({ value: l.code, label: l.name })),
            value: code, defaultValue: "en",
            onChange: (v) => { setCode(v); setSelectedVerb(null); },
          }]}
          countLabel={`${verbs.length} kata kerja · ${lang.name}`}
          sort={{ options: [{ value: "az", label: "A–Z" }, { value: "za", label: "Z–A" }], value: sort, onChange: setSort }}
        />
        <ul className="mt-3 grid max-h-[520px] gap-2 overflow-y-auto overscroll-contain pr-1 sm:grid-cols-2">
          {verbs.map((verb) => (
            <li key={verb.dasar}>
              <button type="button" onClick={() => setSelectedVerb(verb)}
                aria-label={`Lihat konjugasi ${verb.dasar}`}
                className="flex min-h-[64px] w-full items-center gap-3 rounded-2xl border border-ink/10 px-3.5 py-2.5 text-left transition hover:border-ice/50 hover:bg-ice-soft/50 dark:border-white/10 dark:hover:bg-white/[0.04]">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-reader text-[17px] font-bold text-ink dark:text-white">{verb.dasar}</span>
                  <span className="block truncate text-sm text-ink/60 dark:text-white/60">{verb.arti}</span>
                </span>
                <span className="shrink-0 rounded-md bg-ice-soft px-2 py-0.5 text-[12px] font-bold text-ice-deep dark:bg-ice/15 dark:text-ice-bright">{verb.pola}</span>
                <span aria-hidden="true" className="shrink-0 text-ink/35 dark:text-white/35">›</span>
              </button>
            </li>
          ))}
          {verbs.length === 0 ? (
            <li className="py-6 text-center text-sm text-ink/60 dark:text-white/60 sm:col-span-2">
              Kata kerja itu belum ada di daftar {lang.name}. Coba kata dasar lain atau arti Indonesianya.
            </li>
          ) : null}
        </ul>
        {selectedVerb ? (
          <DictionaryPopup eyebrow={`Konjugasi · ${lang.name} · ${selectedVerb.pola}`}
            title={selectedVerb.dasar} onClose={() => setSelectedVerb(null)}>
            <p className="text-sm font-semibold text-ink/65 dark:text-white/65">{selectedVerb.arti}</p>
            <div className="mt-3 max-h-[46vh] overflow-y-auto overscroll-contain">
              <table className="w-full text-left text-sm">
                <thead><tr className="text-ink/55 dark:text-white/55">
                  <th scope="col" className="py-1.5 pr-3 font-semibold">Bentuk</th>
                  <th scope="col" className="py-1.5 font-semibold">Kata</th>
                </tr></thead>
                <tbody className="divide-y divide-ink/[0.06] dark:divide-white/[0.06]">
                  {selectedVerb.forms.map((f) => (
                    <tr key={f.label}>
                      <td className="py-2 pr-3 text-ink/65 dark:text-white/65">{f.label}</td>
                      <td className="py-2 font-reader text-[16px] font-bold text-ink dark:text-white">{f.form}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-sm leading-6 text-ink/75 dark:text-white/75">{selectedVerb.catatan}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <SaveToFlashcardButton language={lang.code}
                word={selectedVerb.dasar.replace(/\s*\(.*\)$/, "")}
                meaning={selectedVerb.arti} source="konjugasi" />
            </div>
          </DictionaryPopup>
        ) : null}
      </div>
    </section>
  );
}

/* ---------------- Tes Level CEFR ---------------- */

export function TesCefrSection() {
  const [answers, setAnswers] = useState<(number | null)[]>(
    () => CEFR_QUESTIONS.map(() => null),
  );
  const [index, setIndex] = useState(0);
  const [result, setResult] = useState<CefrResult | null>(null);
  const [showReview, setShowReview] = useState(false);
  const answered = answers.filter((a) => a !== null).length;
  const total = CEFR_QUESTIONS.length;
  const q = CEFR_QUESTIONS[index];
  const isLast = index === total - 1;

  function submit() {
    setResult(scoreCefr(answers));
    setShowReview(false);
  }
  function reset() {
    setAnswers(CEFR_QUESTIONS.map(() => null));
    setIndex(0);
    setResult(null);
    setShowReview(false);
  }
  function choose(oi: number) {
    if (showReview) return;
    setAnswers((prev) => {
      const next = [...prev];
      next[index] = oi;
      return next;
    });
  }

  return (
    <section aria-labelledby="tes-cefr-title">
      <Title id="tes-cefr-title" sub="25 soal, satu soal per layar. Jawab semua, lihat levelmu.">
        Tes Level CEFR
      </Title>
      <div className="aks-card aks-card-pad mt-4">
        <p className="text-sm font-semibold text-ink/70 dark:text-white/70" aria-live="polite">
          {showReview
            ? `Pembahasan soal ${index + 1} dari ${total}.`
            : `Soal ${index + 1} dari ${total} · terjawab ${answered}.`}
        </p>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-ink/[0.07] dark:bg-white/[0.08]" aria-hidden="true">
          <div
            className="h-full rounded-full bg-ice-calm transition-all"
            style={{ width: `${((index + 1) / total) * 100}%` }}
          />
        </div>

        <div className="mt-5">
          <p className="flex flex-wrap items-baseline gap-x-2.5">
            {showReview ? (
              <span className="rounded-md bg-ice-soft px-2 py-0.5 text-[12px] font-bold text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
                {`${q.level} `}
              </span>
            ) : null}
            <span className="font-reader text-[19px] font-bold leading-7 text-ink dark:text-white">
              {q.soal}
            </span>
          </p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2" role="radiogroup"
            aria-label={`Pilihan soal ${index + 1}`}>
            {q.pilihan.map((opt, oi) => {
              const selected = answers[index] === oi;
              const reviewState = showReview
                ? oi === q.jawaban
                  ? "border-emerald-500/60 bg-emerald-500/10"
                  : selected
                    ? "border-danger/60 bg-danger/10"
                    : "border-ink/10 dark:border-white/10"
                : selected
                  ? "border-ice bg-ice-soft/80 dark:bg-ice/15"
                  : "border-ink/10 hover:border-ice/50 dark:border-white/10";
              return (
                <button key={oi} type="button" role="radio"
                  aria-checked={selected}
                  disabled={showReview}
                  onClick={() => choose(oi)}
                  className={`flex min-h-[48px] items-center rounded-xl border px-3.5 py-2 text-left text-sm font-semibold text-ink transition dark:text-white ${reviewState}`}>
                  {opt}
                </button>
              );
            })}
          </div>
          {showReview ? (
            <p className="mt-3 text-sm leading-6 text-ink/70 dark:text-white/70">
              {answers[index] === q.jawaban ? "Benar. " : `Jawaban benar: ${q.pilihan[q.jawaban]}. `}
              {q.penjelasan}
            </p>
          ) : null}
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-2">
          <button type="button" className="aks-btn-secondary"
            disabled={index === 0}
            onClick={() => setIndex((i) => Math.max(0, i - 1))}>
            Sebelumnya
          </button>
          {!isLast ? (
            <button type="button" className="aks-btn-primary"
              onClick={() => setIndex((i) => Math.min(total - 1, i + 1))}>
              Berikutnya
            </button>
          ) : !showReview ? (
            <button type="button" className="aks-btn-primary"
              disabled={answered < total}
              onClick={submit}>
              Lihat Hasil
            </button>
          ) : null}
          <button type="button" className="aks-btn-ghost" onClick={reset}>
            Ulangi Tes
          </button>
        </div>
        {isLast && !showReview && answered < total ? (
          <p className="mt-2 text-[13px] text-ink/55 dark:text-white/55">
            {`Masih ada ${total - answered} soal belum terjawab. Pakai tombol Sebelumnya buat melengkapinya.`}
          </p>
        ) : null}

        {result ? (
          <ModalShell
            label={`Hasil tes CEFR: ${result.label}`}
            onClose={() => setResult(null)}
            closeOnBack
            frosted
            panelClassName="max-w-lg"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ice-deep dark:text-ice-bright">
                  Hasil Tes Level CEFR
                </p>
                <h3 className="mt-1 font-reader text-[30px] font-bold leading-tight text-ink dark:text-white">
                  {result.label}
                </h3>
              </div>
              <button type="button" onClick={() => setResult(null)}
                aria-label="Tutup"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink/[0.06] text-lg font-bold text-ink/70 transition hover:bg-ink/[0.1] dark:bg-white/[0.08] dark:text-white/70 dark:hover:bg-white/[0.14]">
                ×
              </button>
            </div>
            <p className="mt-2 text-sm leading-6 text-ink/75 dark:text-white/75">
              {`Skor ${result.totalBenar} dari ${result.totalSoal} soal benar. Level naik selama kamu benar minimal 3 dari 5 soal di level itu.`}
            </p>
            <ul className="mt-4 space-y-1.5">
              {result.perLevel.map((row) => (
                <li key={row.level} className="flex items-center gap-3 text-sm">
                  <span className="w-8 shrink-0 font-bold">{`${row.level} `}</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-ink/[0.07] dark:bg-white/[0.08]">
                    <span className="block h-full rounded-full bg-ice-calm"
                      style={{ width: `${(row.benar / row.soal) * 100}%` }} />
                  </span>
                  <span className="shrink-0 font-semibold text-ink/65 dark:text-white/65">
                    {row.benar}/{row.soal}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-sm leading-6 text-ink/80 dark:text-white/80">
              <strong>Rekomendasi:</strong> {result.rekomendasi}
            </p>
            <p className="mt-2 text-[13px] leading-5 text-ink/55 dark:text-white/55">
              Ini perkiraan dari 25 soal tata bahasa dan kosakata, bukan
              sertifikat resmi. Kemampuan bicara dan menulis bisa beda.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <button type="button" className="aks-btn-primary flex-1"
                onClick={() => { setShowReview(true); setIndex(0); setResult(null); }}>
                Lihat Pembahasan
              </button>
              <button type="button" className="aks-btn-secondary flex-1"
                onClick={() => setResult(null)}>
                Tutup
              </button>
            </div>
          </ModalShell>
        ) : null}
      </div>
    </section>
  );
}

/* ---------------- Koreksi Kalimat ---------------- */

const KOREKSI_LANGUAGES: [string, string][] = [
  ["en", "Inggris"], ["es", "Spanyol"], ["fr", "Prancis"],
  ["de", "Jerman"], ["ja", "Jepang"], ["ar", "Arab"],
  ["ko", "Korea"], ["zh", "Mandarin"], ["pt", "Portugis"],
  ["it", "Italia"], ["nl", "Belanda"], ["ru", "Rusia"],
  ["id", "Indonesia"],
];

interface KoreksiResult {
  hasil: string;
  poin: string[];
  sumber: "ai" | "lokal";
  catatan: string;
}

export function KoreksiKalimatSection() {
  const { user, loading: authLoading } = useAuth();
  const [language, setLanguage] = useState("en");
  const [text, setText] = useState("");
  const [result, setResult] = useState<KoreksiResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [emptyHint, setEmptyHint] = useState(false);
  const reqRef = useRef(0);
  const langName = KOREKSI_LANGUAGES.find(([c]) => c === language)?.[1] ?? language;

  function runLocal(catatan: string) {
    const local = koreksiLokal(text, language);
    setResult({
      hasil: local.hasil, poin: local.poin,
      sumber: "lokal", catatan,
    });
  }

  async function runAi() {
    const kalimat = text.trim();
    if (busy) return;
    if (kalimat.length < 3) { setEmptyHint(true); return; }
    setEmptyHint(false);
    if (!user) {
      runLocal("Kamu belum masuk, jadi ini pemeriksaan cepat. Masuk untuk koreksi AI yang lebih dalam.");
      return;
    }
    const req = ++reqRef.current;
    setBusy(true);
    setError("");
    try {
      const data = await authFetch<{ reply?: string; usage?: { remaining?: number } }>(
        "/api/v1/akspen-ai/analyze",
        {
          method: "POST",
          body: JSON.stringify({ kind: "koreksi", text: kalimat, language }),
        },
      );
      if (reqRef.current !== req) return;
      const parsed = parseKoreksiAi(data.reply ?? "");
      if (!parsed.hasil && parsed.poin.length === 0) {
        throw new Error("Balasan AI kosong.");
      }
      const remaining = data.usage?.remaining;
      setResult({
        hasil: parsed.hasil || kalimat,
        poin: parsed.poin,
        sumber: "ai",
        catatan: typeof remaining === "number"
          ? `Dinilai AI. Sisa jatah AI hari ini: ${remaining}.`
          : "Dinilai AI.",
      });
    } catch {
      if (reqRef.current !== req) return;
      // AI gagal/kuota habis: fallback lokal tetap tampil,
      // jujur dilabeli lokal, bukan pura-pura AI.
      runLocal("AI belum bisa dipakai (jatah habis atau layanan sedang gangguan), jadi ini pemeriksaan cepatnya.");
    } finally {
      if (reqRef.current === req) setBusy(false);
    }
  }

  return (
    <section aria-labelledby="koreksi-kalimat-title">
      <Title id="koreksi-kalimat-title" sub="Koreksi kalimat plus penjelasan Bahasa Indonesia.">
        Koreksi Kalimat
      </Title>
      <div className="aks-card aks-card-pad mt-4">
        <ToolPicker label="Bahasa kalimat" title="Pilih Bahasa Kalimat" className="max-w-xs"
          options={KOREKSI_LANGUAGES.map(([code, name]) => ({ value: code, label: name }))}
          value={language}
          onChange={(v) => { setLanguage(v); setResult(null); }} />
        <label className="mt-3 block">
          <span className="aks-label mb-1.5">Kalimat Bahasa {langName}</span>
          <textarea value={text}
            onChange={(e) => { setText(e.target.value); setEmptyHint(false); }}
            rows={3} maxLength={2000}
            placeholder={language === "en"
              ? "Contoh: I goes to school yesterday and he don't know."
              : `Tulis kalimat Bahasa ${langName} di sini…`}
            className="aks-input mt-0 w-full resize-y leading-7"
            aria-label={`Kalimat Bahasa ${langName} yang dikoreksi`} />
        </label>
        {emptyHint ? (
          <p role="alert" className="mt-2 text-sm font-semibold text-danger">
            Tulis kalimatnya dulu (minimal 3 huruf), baru koreksi.
          </p>
        ) : null}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" className="aks-btn-primary"
            disabled={busy || authLoading}
            onClick={() => void runAi()}>
            {busy ? "Mengoreksi…" : user ? "Koreksi dengan AI" : "Koreksi Kalimat"}
          </button>
          {user ? (
          <button type="button" className="aks-btn-secondary"
            disabled={busy}
            onClick={() => { if (text.trim().length < 3) { setEmptyHint(true); return; } runLocal("Pemeriksaan cepat: pola kesalahan umum saja, tanpa AI dan tanpa memakai jatah."); }}>
            Cek Lokal Saja
          </button>
          ) : null}
          {!user && !authLoading ? (
            <Link
              href={`/login?next=${encodeURIComponent("/tools/koreksi-kalimat")}`}
              className="aks-btn-secondary">
              Masuk buat AI
            </Link>
          ) : null}
        </div>
        {error ? (
          <p role="alert" className="mt-2 text-sm font-semibold text-danger">{error}</p>
        ) : null}

        {result ? (
          <AiResultPopup
            eyebrow={result.sumber === "ai" ? "Koreksi AI" : "Pemeriksaan Cepat"}
            title="Hasil Koreksi"
            note={result.catatan}
            onClose={() => setResult(null)}>
            <p className="break-words font-reader text-[19px] font-bold leading-7 text-ink dark:text-white">
              {result.hasil}
            </p>
            {result.poin.length > 0 ? (
              <>
                <p className="mt-4 text-[13px] font-semibold text-ink/55 dark:text-white/55">
                  Penjelasan
                </p>
                <ul className="mt-1.5 list-disc space-y-1.5 pl-5 text-sm leading-6 text-ink/80 dark:text-white/80">
                  {result.poin.map((poin, i) => <li key={i}>{poin}</li>)}
                </ul>
              </>
            ) : null}
          </AiResultPopup>
        ) : null}
      </div>
    </section>
  );
}
