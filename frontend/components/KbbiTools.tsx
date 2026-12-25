"use client";

// Cek KBBI, kata baku, sinonim, dan cek ejaan PUEBI/EYD
// buat Tools Belajar. Makna/sinonim dari API JSON gratis
// kbbi.net (cadangan raf555 kbbi-api), hasil di-cache client
// (lib/kbbi.ts); kata baku + ejaan rule-based lokal tetap
// jalan walau API mati. Data KBBI © Badan Pengembangan dan
// Pembinaan Bahasa, dipakai nonkomersial buat komunitas
// belajar — atribusi kecil di bawah hasil.

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { checkEjaan } from "@/lib/ejaan";
import {
  fetchKbbiAutocomplete,
  lookupKbbi,
  type KbbiResult,
} from "@/lib/kbbi";
import { bentukBaku } from "@/lib/kataBaku";

function Title({ id, children, sub }: { id: string; children: string; sub: string }) {
  return (
    <div>
      <h2 id={id} className="aks-section-title">{children}</h2>
      <span aria-hidden="true" className="mt-2 block h-[2px] w-14 rounded-full bg-ice" />
      <p className="mt-2.5 max-w-2xl text-sm leading-6 text-ink/65 dark:text-white/65">
        {sub}
      </p>
    </div>
  );
}

function Attribution({ source }: { source?: "kbbi.net" | "raf555" }) {
  return (
    <p className="mt-4 border-t border-ink/10 pt-3 text-[12px] leading-5 text-ink/50 dark:border-white/10 dark:text-white/50">
      Data KBBI © Badan Pengembangan dan Pembinaan Bahasa,
      ditampilkan nonkomersial untuk komunitas belajar AKSPEN
      RUSA
      {source === "raf555" ? (
        <>
          {" "}lewat API cadangan{" "}
          <a href="https://kbbi.raf555.dev" target="_blank" rel="noreferrer noopener" className="aks-link">
            raf555 kbbi-api
          </a>
          .
        </>
      ) : (
        <>
          {" "}lewat API gratis{" "}
          <a href="https://www.kbbi.net" target="_blank" rel="noreferrer noopener" className="aks-link">
            kbbi.net
          </a>
          .
        </>
      )}{" "}
      Hasil di-cache di browsermu biar tidak membebani API.
    </p>
  );
}

type LookupState =
  | { kind: "idle" }
  | { kind: "loading"; word: string }
  | { kind: "done"; word: string; result: KbbiResult };

export function KbbiSection() {
  const [input, setInput] = useState("");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [state, setState] = useState<LookupState>({ kind: "idle" });
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestRef = useRef(0);

  useEffect(
    () => () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    },
    [],
  );

  function onInputChange(value: string) {
    setInput(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const q = value.trim();
    if (q.length < 2) {
      setSuggestions([]);
      setShowSuggestions(false);
      return;
    }
    // Debounce 350ms: autocomplete tidak menembak API tiap
    // ketikan.
    debounceRef.current = setTimeout(() => {
      void fetchKbbiAutocomplete(q).then((list) => {
        setSuggestions(list);
        setShowSuggestions(list.length > 0);
      });
    }, 350);
  }

  async function lookup(word: string) {
    const clean = word.trim().toLowerCase();
    if (!clean) return;
    setInput(clean);
    setShowSuggestions(false);
    const request = ++requestRef.current;
    setState({ kind: "loading", word: clean });
    const result = await lookupKbbi(clean);
    if (requestRef.current === request) {
      setState({ kind: "done", word: clean, result });
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void lookup(input);
  }

  const checkedWord = state.kind === "idle" ? "" : state.word;
  const baku = checkedWord ? bentukBaku(checkedWord) : null;

  return (
    <section id="kbbi" aria-labelledby="kbbi-title" className="scroll-mt-24">
      <Title
        id="kbbi-title"
        sub="Cek makna, kelas kata, kata baku, dan sinonim satu kata. Ketik lalu pilih saran, atau langsung tekan Cek."
      >
        Cek KBBI, Kata Baku &amp; Sinonim
      </Title>
      <div className="aks-card aks-card-pad mt-4">
        <form onSubmit={onSubmit} className="relative flex items-start gap-2">
          <div className="relative min-w-0 flex-1">
            <label htmlFor="kbbi-input" className="sr-only">
              Kata yang mau dicek
            </label>
            <input
              id="kbbi-input"
              type="text"
              value={input}
              onChange={(e) => onInputChange(e.target.value)}
              onFocus={() => setShowSuggestions(suggestions.length > 0)}
              onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
              placeholder="Contoh: merubah, dialog, abadi…"
              autoComplete="off"
              className="aks-input"
            />
            {showSuggestions ? (
              <ul
                aria-label="Saran kata"
                className="absolute inset-x-0 top-[calc(100%+6px)] z-30 overflow-hidden rounded-xl border border-ink/10 bg-white shadow-lift dark:border-white/10 dark:bg-graphite-surface"
              >
                {suggestions.map((word) => (
                  <li key={word}>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => void lookup(word)}
                      className="flex min-h-[44px] w-full items-center px-4 text-left text-sm font-semibold text-ink/85 transition hover:bg-ice-soft/70 dark:text-white/85 dark:hover:bg-white/[0.06]"
                    >
                      {word}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <button
            type="submit"
            disabled={state.kind === "loading" || input.trim().length === 0}
            className="aks-btn-primary shrink-0"
          >
            {state.kind === "loading" ? "Mengecek…" : "Cek"}
          </button>
        </form>

        {state.kind === "loading" ? (
          <p role="status" className="py-8 text-center text-sm font-semibold text-ink/60 dark:text-white/60">
            {`Mencari “${state.word}” di KBBI…`}
          </p>
        ) : null}

        {state.kind === "done" ? (
          <div className="mt-5">
            {/* Status kata baku lokal: tampil apa pun hasil API. */}
            {baku ? (
              <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm leading-6 text-danger dark:bg-danger/10 dark:text-danger-bright">
                <strong>{`“${checkedWord}” tidak baku.`}</strong>{" "}
                {`Bentuk bakunya “${baku}”.`}{" "}
                <button
                  type="button"
                  onClick={() => void lookup(baku)}
                  className="font-bold underline underline-offset-2"
                >
                  {`Cek “${baku}”`}
                </button>
              </p>
            ) : state.result.kind === "found" ? (
              <p className="rounded-xl bg-success-soft px-4 py-3 text-sm leading-6 text-success dark:bg-success/10">
                <strong>{`“${checkedWord}” baku`}</strong>
                {" — terdaftar sebagai entri KBBI."}
              </p>
            ) : null}

            {state.result.kind === "unavailable" ? (
              <div role="alert" className="mt-4 rounded-xl border border-ink/10 px-4 py-4 dark:border-white/10">
                <p className="text-[15px] font-bold text-ink dark:text-white">
                  KBBI sedang tidak bisa dihubungi
                </p>
                <p className="mt-1 text-sm leading-6 text-ink/70 dark:text-white/70">
                  {state.result.message}
                </p>
                <button
                  type="button"
                  onClick={() => void lookup(checkedWord)}
                  className="aks-btn-secondary mt-3"
                >
                  Coba Lagi
                </button>
              </div>
            ) : null}

            {state.result.kind === "not-found" ? (
              <div className="mt-4">
                <p className="text-sm leading-6 text-ink/75 dark:text-white/75">
                  {baku
                    ? `“${checkedWord}” memang tidak ada di KBBI karena tidak baku.`
                    : `“${checkedWord}” tidak ditemukan sebagai entri KBBI. Mungkin salah eja, bentuk berimbuhan, atau kata serapan yang belum dibakukan.`}
                </p>
                {state.result.suggestions.length > 0 ? (
                  <>
                    <p className="mt-3 text-sm font-bold text-ink dark:text-white">
                      Mungkin maksudmu:
                    </p>
                    <ul className="mt-2 flex flex-wrap gap-2">
                      {state.result.suggestions.map((word) => (
                        <li key={word}>
                          <button
                            type="button"
                            onClick={() => void lookup(word)}
                            className="inline-flex min-h-[40px] items-center rounded-full border border-ice/40 bg-ice-soft/70 px-3.5 text-sm font-semibold text-ice-deep transition hover:border-ice dark:border-ice/30 dark:bg-ice/10 dark:text-ice-bright"
                          >
                            {word}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : null}
              </div>
            ) : null}

            {state.result.kind === "found" ? (
              <article className="mt-4">
                <h3 className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="font-reader text-[26px] font-bold leading-tight text-ink dark:text-white">
                    {state.result.entry.lemma}
                  </span>
                  {state.result.entry.syllables ? (
                    <span className="text-sm font-semibold text-ink/55 dark:text-white/55">
                      {state.result.entry.syllables}
                    </span>
                  ) : null}
                  {state.result.entry.phonetic ? (
                    <span className="text-sm text-ink/55 dark:text-white/55">
                      {state.result.entry.phonetic}
                    </span>
                  ) : null}
                  {state.result.entry.fromCache ? (
                    <span className="rounded-full bg-ink/[0.06] px-2 py-0.5 text-[11px] font-bold text-ink/55 dark:bg-white/[0.08] dark:text-white/55">
                      dari cache
                    </span>
                  ) : null}
                </h3>
                <ol className="mt-3 space-y-2.5">
                  {state.result.entry.meanings.map((meaning, i) => (
                    <li key={i} className="text-sm leading-6 text-ink/85 dark:text-white/85">
                      {meaning.wordClass ? (
                        <span className="mr-2 rounded-md bg-ice-soft px-1.5 py-0.5 text-[12px] font-bold text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
                          {meaning.wordClass}
                        </span>
                      ) : null}
                      {meaning.definition}
                      {meaning.examples.length > 0 ? (
                        <span className="mt-0.5 block pl-1 text-ink/60 italic dark:text-white/60">
                          {meaning.examples.join("; ")}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ol>

                {state.result.entry.synonyms.length > 0 ? (
                  <div className="mt-5">
                    <h4 className="text-sm font-bold text-ink dark:text-white">
                      Sinonim
                    </h4>
                    <ul className="mt-2 flex flex-wrap gap-2">
                      {state.result.entry.synonyms.map((word) => (
                        <li key={word}>
                          <button
                            type="button"
                            onClick={() => void lookup(word)}
                            className="inline-flex min-h-[40px] items-center rounded-full border border-ice/40 bg-ice-soft/70 px-3.5 text-sm font-semibold text-ice-deep transition hover:border-ice dark:border-ice/30 dark:bg-ice/10 dark:text-ice-bright"
                          >
                            {word}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <p className="mt-5 text-sm leading-6 text-ink/60 dark:text-white/60">
                    Sinonim tidak tercatat di tesaurus untuk kata ini.
                  </p>
                )}

                {state.result.entry.antonyms.length > 0 ? (
                  <p className="mt-3 text-sm leading-6 text-ink/70 dark:text-white/70">
                    <strong className="text-ink dark:text-white">Antonim:</strong>{" "}
                    {state.result.entry.antonyms.join(", ")}
                  </p>
                ) : null}
                {state.result.entry.etymology ? (
                  <p className="mt-2 text-sm leading-6 text-ink/70 dark:text-white/70">
                    <strong className="text-ink dark:text-white">Etimologi:</strong>{" "}
                    {state.result.entry.etymology}
                  </p>
                ) : null}
              </article>
            ) : null}

            <Attribution
              source={
                state.result.kind === "found"
                  ? state.result.entry.source
                  : undefined
              }
            />
          </div>
        ) : null}
      </div>
    </section>
  );
}

export function EjaanSection() {
  const [text, setText] = useState("");
  const [checked, setChecked] = useState<string | null>(null);
  const findings = useMemo(
    () => (checked === null ? [] : checkEjaan(checked)),
    [checked],
  );

  return (
    <section id="cek-ejaan" aria-labelledby="cek-ejaan-title" className="scroll-mt-24">
      <Title
        id="cek-ejaan-title"
        sub="Tempel paragraf latihanmu, periksa kaidah dasar PUEBI/EYD: kata baku, di-/ke-, kapital, tanda baca, partikel. Rule-based di browser, teksmu tidak dikirim ke mana pun."
      >
        Cek Ejaan PUEBI/EYD
      </Title>
      <div className="aks-card aks-card-pad mt-4">
        <label htmlFor="cek-ejaan-input" className="aks-label">
          Teks yang mau diperiksa
        </label>
        <textarea
          id="cek-ejaan-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={6}
          placeholder="Contoh: dia pergi kerumah temannya , lalu di tulis surat itu!!"
          className="aks-input resize-y leading-7"
        />
        <button
          type="button"
          disabled={text.trim().length === 0}
          onClick={() => setChecked(text)}
          className="aks-btn-primary mt-3"
        >
          Periksa Ejaan
        </button>

        {checked !== null ? (
          findings.length === 0 ? (
            <p role="status" className="mt-4 rounded-xl bg-success-soft px-4 py-3 text-sm leading-6 text-success dark:bg-success/10">
              Tidak ada temuan kaidah dasar. Tetap baca ulang ya,
              cek ini hanya menangkap aturan yang bisa diperiksa
              mesin.
            </p>
          ) : (
            <>
              <p role="status" className="mt-4 text-sm font-bold text-ink dark:text-white">
                {`${findings.length} temuan:`}
              </p>
              <ul className="mt-2.5 space-y-2.5">
                {findings.map((finding, i) => (
                  <li
                    key={`${finding.rule}-${finding.excerpt}-${i}`}
                    className="rounded-xl border border-ink/10 px-4 py-3 dark:border-white/10"
                  >
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                      <span className="rounded-md bg-ice-soft px-1.5 py-0.5 text-[12px] font-bold text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
                        {finding.rule}
                      </span>
                      <span className="font-semibold text-danger line-through decoration-danger/50">
                        {finding.excerpt}
                      </span>
                      <span aria-hidden="true" className="text-ink/40 dark:text-white/40">→</span>
                      <span className="font-bold text-ice-deep dark:text-ice-bright">
                        {finding.suggestion}
                      </span>
                    </p>
                    <p className="mt-1 text-sm leading-6 text-ink/65 dark:text-white/65">
                      {finding.note}
                    </p>
                  </li>
                ))}
              </ul>
            </>
          )
        ) : null}
        <p className="mt-4 border-t border-ink/10 pt-3 text-[12px] leading-5 text-ink/50 dark:border-white/10 dark:text-white/50">
          Kaidah diringkas dari Pedoman Umum Ejaan Bahasa Indonesia
          (PUEBI/EYD) Badan Bahasa; cek rule-based ringan ala
          eyd-v, bukan pengganti membaca pedoman resminya.
        </p>
      </div>
    </section>
  );
}
