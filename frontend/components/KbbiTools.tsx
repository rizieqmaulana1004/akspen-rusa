"use client";

// Cek KBBI, kata baku, sinonim, dan cek ejaan PUEBI/EYD
// buat Tools Belajar. Makna/sinonim dari dataset KBBI lokal
// di server AKSPEN sendiri (lib/kbbi.ts), tanpa API luar;
// kata baku + ejaan rule-based lokal tetap jalan walau server
// mati. Data KBBI © Badan Pengembangan dan Pembinaan Bahasa,
// dipakai nonkomersial buat komunitas belajar — atribusi
// kecil di bawah hasil.

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { checkEjaan } from "@/lib/ejaan";
import {
  fetchKbbiAutocomplete,
  lookupKbbi,
  type KbbiResult,
} from "@/lib/kbbi";
import { bentukBaku } from "@/lib/kataBaku";
import { DictionaryList } from "@/components/DictionaryList";
import { DictionaryPopup } from "@/components/DictionaryPopup";
import { CategoryFilter } from "@/components/CategoryFilter";

function Title({ id, children, sub }: { id: string; children: string; sub: string }) {
  return (
    <div>
      <h1 id={id} className="aks-section-title">{children}</h1>
      <span aria-hidden="true" className="mt-2 block h-[2px] w-14 rounded-full bg-ice" />
      <p className="mt-2.5 max-w-2xl text-sm leading-6 text-ink/65 dark:text-white/65">
        {sub}
      </p>
    </div>
  );
}

function Attribution() {
  return (
    <p className="mt-4 border-t border-ink/10 pt-3 text-[12px] leading-5 text-ink/50 dark:border-white/10 dark:text-white/50">
      Data KBBI © Badan Bahasa, nonkomersial buat komunitas belajar.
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
  const [activeSuggestion, setActiveSuggestion] = useState(-1);
  const [state, setState] = useState<LookupState>({ kind: "idle" });
  const [popupOpen, setPopupOpen] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestRef = useRef(0);
  const suggestRef = useRef(0);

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
    const request = ++suggestRef.current;
    if (q.length < 2) {
      setSuggestions([]);
      setShowSuggestions(false);
      return;
    }
    // Debounce 350ms: autocomplete tidak menembak API tiap
    // ketikan. Respons lama yang datang belakangan dibuang.
    debounceRef.current = setTimeout(() => {
      void fetchKbbiAutocomplete(q).then((list) => {
        if (suggestRef.current !== request) return;
        setSuggestions(list);
        setActiveSuggestion(-1);
        setShowSuggestions(list.length > 0);
      });
    }, 350);
  }

  async function lookup(word: string, syncInput = true) {
    const clean = word.trim().toLowerCase();
    if (!clean) return;
    setPopupOpen(true);
    // Batalkan autocomplete yang masih antre supaya dropdown
    // tidak muncul lagi di atas hasil.
    if (debounceRef.current) clearTimeout(debounceRef.current);
    suggestRef.current += 1;
    if (syncInput) setInput(clean);
    setShowSuggestions(false);
    const request = ++requestRef.current;
    setState({ kind: "loading", word: clean });
    const result = await lookupKbbi(clean);
    if (requestRef.current === request) {
      setState({ kind: "done", word: clean, result });
    }
  }

  function closePopup() {
    // Tutup popup saja: input + daftar kata di halaman tetap.
    requestRef.current += 1;
    setPopupOpen(false);
    setState({ kind: "idle" });
    setInput("");
    setSuggestions([]);
    setShowSuggestions(false);
  }
  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void lookup(input);
  }

  const checkedWord = state.kind === "idle" ? "" : state.word;
  const baku =
    (state.kind === "done" ? state.result.baku : null) ??
    (checkedWord ? bentukBaku(checkedWord) : null);

  return (
    <section id="kbbi" aria-labelledby="kbbi-title" className="scroll-mt-24">
      <Title
        id="kbbi-title"
        sub="Makna, kata baku, dan sinonim satu kata."
      >
        Cek KBBI, Kata Baku &amp; Sinonim
      </Title>
      <div className="aks-card aks-card-pad mt-4">
        <form onSubmit={onSubmit} className="relative flex flex-wrap items-start gap-2">
          <div className="relative min-w-[170px] flex-1">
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
              role="combobox"
              aria-expanded={showSuggestions}
              aria-controls="kbbi-suggestions"
              aria-activedescendant={activeSuggestion >= 0 ? `kbbi-suggestion-${activeSuggestion}` : undefined}
              aria-autocomplete="list"
              onKeyDown={(e) => {
                if (e.key === "Escape") { setShowSuggestions(false); setActiveSuggestion(-1); }
                else if (e.key === "ArrowDown" && suggestions.length > 0) {
                  e.preventDefault(); setShowSuggestions(true);
                  setActiveSuggestion((i) => (i + 1) % suggestions.length);
                } else if (e.key === "ArrowUp" && suggestions.length > 0) {
                  e.preventDefault(); setShowSuggestions(true);
                  setActiveSuggestion((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
                } else if (e.key === "Enter" && showSuggestions && activeSuggestion >= 0) {
                  e.preventDefault();
                  void lookup(suggestions[activeSuggestion], false);
                } else if (e.key === "Home" && showSuggestions) {
                  e.preventDefault(); setActiveSuggestion(0);
                } else if (e.key === "End" && showSuggestions) {
                  e.preventDefault(); setActiveSuggestion(suggestions.length - 1);
                }
              }}
              placeholder="Contoh: mengubah, dialog, abadi…"
              autoComplete="off"
              className="aks-input mt-0"
            />
            {showSuggestions ? (
              <ul
                id="kbbi-suggestions"
                aria-label="Saran kata"
                role="listbox"
                className="aks-dropdown absolute inset-x-0 top-[calc(100%+6px)] z-30 max-h-72 overflow-y-auto overscroll-contain rounded-xl border border-ink/10 shadow-lift dark:border-white/10"
              >
                {suggestions.map((word, i) => (
                  <li key={word} role="option" id={`kbbi-suggestion-${i}`} aria-selected={i === activeSuggestion}>
                    <button
                      type="button"
                      tabIndex={-1}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setActiveSuggestion(i)}
                      onClick={() => void lookup(word, false)}
                      className={`flex min-h-[44px] w-full items-center break-words px-4 text-left text-sm font-semibold text-ink/85 transition hover:bg-ice-soft/70 dark:text-white/85 dark:hover:bg-white/[0.06] ${i === activeSuggestion ? "bg-ice-soft/70 dark:bg-white/[0.06]" : ""}`}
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

        {popupOpen && state.kind !== "idle" ? (
          <DictionaryPopup
            eyebrow="Cek KBBI"
            title={state.word}
            onClose={closePopup}
          >
            {state.kind === "loading" ? (
              <p role="status" className="py-8 text-center text-sm font-semibold text-ink/60 dark:text-white/60">
                {`Mencari “${state.word}” di KBBI…`}
              </p>
            ) : (
          <div>
            {/* Status kata baku lokal: tampil apa pun hasil API. */}
            {baku ? (
              <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm leading-6 text-danger dark:bg-danger/10 dark:text-danger-bright">
                <strong>{`“${checkedWord}” tidak baku.`}</strong>
                {` Bentuk bakunya “${baku}”. `}
                <button
                  type="button"
                  onClick={() => void lookup(baku, false)}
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
                  Server sedang tidak bisa dihubungi
                </p>
                <p className="mt-1 text-sm leading-6 text-ink/70 dark:text-white/70">
                  {state.result.message}
                </p>
                <button
                  type="button"
                  onClick={() => void lookup(checkedWord, false)}
                  className="aks-btn-secondary mt-3"
                >
                  Coba Lagi
                </button>
              </div>
            ) : null}

            {state.result.kind === "not-found" || (state.result.kind === "unavailable" && state.result.suggestions.length > 0) ? (
              <div className="mt-4">
                <p className="text-sm leading-6 text-ink/75 dark:text-white/75">
                  {state.result.kind === "unavailable"
                    ? "Bentuk bakunya:"
                    : baku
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
                            onClick={() => void lookup(word, false)}
                            className="inline-flex min-h-[44px] items-center rounded-full border border-ice/40 bg-ice-soft/70 px-3.5 text-sm font-semibold text-ice-deep transition hover:border-ice dark:border-ice/30 dark:bg-ice/10 dark:text-ice-bright"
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
                      tersimpan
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
                            onClick={() => void lookup(word, false)}
                            className="inline-flex min-h-[44px] items-center rounded-full border border-ice/40 bg-ice-soft/70 px-3.5 text-sm font-semibold text-ice-deep transition hover:border-ice dark:border-ice/30 dark:bg-ice/10 dark:text-ice-bright"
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
                    <strong className="text-ink dark:text-white">{`Antonim: `}</strong>
                    {state.result.entry.antonyms.join(", ")}
                  </p>
                ) : null}
                {state.result.entry.etymology ? (
                  <p className="mt-2 text-sm leading-6 text-ink/70 dark:text-white/70">
                    <strong className="text-ink dark:text-white">{`Etimologi: `}</strong>
                    {state.result.entry.etymology}
                  </p>
                ) : null}
              </article>
            ) : null}

            <Attribution />
          </div>
            )}
          </DictionaryPopup>
        ) : null}
        <DictionaryList kind="kbbi" query={input} onPick={(w) => void lookup(w, false)} />
      </div>
    </section>
  );
}

export function EjaanSection() {
  const [text, setText] = useState("");
  const [checked, setChecked] = useState<string | null>(null);
  const [popupOpen, setPopupOpen] = useState(false);
  const [rule, setRule] = useState("");
  const [sort, setSort] = useState("az");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<ReturnType<typeof checkEjaan>[number] | null>(null);
  const allFindings = useMemo(
    () => (checked === null ? [] : checkEjaan(checked)),
    [checked],
  );
  const rules = useMemo(() => [...new Set(allFindings.map((f) => f.rule))].sort(), [allFindings]);
  const findings = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rows = allFindings.filter((f) =>
      (!rule || f.rule === rule) &&
      (!needle || `${f.rule} ${f.excerpt} ${f.suggestion} ${f.note}`.toLowerCase().includes(needle)));
    return rows.sort((a, b) => sort === "za"
      ? b.excerpt.localeCompare(a.excerpt, "id")
      : sort === "kaidah"
        ? a.rule.localeCompare(b.rule, "id") || a.excerpt.localeCompare(b.excerpt, "id")
        : a.excerpt.localeCompare(b.excerpt, "id"));
  }, [allFindings, rule, sort, query]);

  function runCheck() {
    setChecked(text);
    setSelected(null);
    setQuery("");
    setRule("");
    setPopupOpen(true);
  }

  return (
    <section id="cek-ejaan" aria-labelledby="cek-ejaan-title" className="scroll-mt-24">
      <Title
        id="cek-ejaan-title"
        sub="Periksa ejaan paragraf latihanmu."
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
          onChange={(e) => { setText(e.target.value); setChecked(null); setPopupOpen(false); setSelected(null); }}
          rows={6}
          placeholder="Contoh: dia pergi kerumah temannya , lalu di tulis surat itu!!"
          className="aks-input resize-y leading-7"
        />
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={text.trim().length === 0}
            onClick={runCheck}
            className="aks-btn-primary w-full sm:w-auto"
          >
            Periksa Ejaan
          </button>
          {checked !== null && !popupOpen ? (
            <button type="button" className="aks-btn-secondary w-full sm:w-auto"
              onClick={() => { setSelected(null); setPopupOpen(true); }}>
              {allFindings.length === 0
                ? "Lihat Hasil Terakhir"
                : `Lihat Hasil Terakhir (${allFindings.length} temuan)`}
            </button>
          ) : null}
        </div>
        <p className="mt-4 border-t border-ink/10 pt-3 text-[12px] leading-5 text-ink/50 dark:border-white/10 dark:text-white/50">
          Ringkasan kaidah PUEBI/EYD Badan Bahasa, bukan pengganti pedoman resmi.
        </p>
      </div>
      {popupOpen && checked !== null ? (
        <DictionaryPopup
          eyebrow={selected ? `PUEBI/EYD · ${selected.rule}` : "Cek Ejaan PUEBI/EYD"}
          title={selected ? selected.excerpt
            : allFindings.length === 0 ? "Tidak Ada Temuan"
            : `${allFindings.length} Temuan`}
          onClose={() => { setPopupOpen(false); setSelected(null); }}
        >
          {selected ? (
            <div>
              <p className="text-[15px] leading-7 text-ink/85 dark:text-white/85">
                <span className="font-semibold text-danger line-through decoration-danger/50">{selected.excerpt}</span>
                {" → "}
                <strong className="text-ice-deep dark:text-ice-bright">{selected.suggestion}</strong>
              </p>
              <p className="mt-3 break-words text-[15px] leading-7 text-ink/75 dark:text-white/75">{selected.note}</p>
              <button type="button" className="aks-btn-secondary mt-4" onClick={() => setSelected(null)}>
                ← Daftar Temuan
              </button>
            </div>
          ) : allFindings.length === 0 ? (
            <p role="status" className="rounded-xl bg-success-soft px-4 py-3 text-sm leading-6 text-success dark:bg-success/10">
              Tidak ada temuan kaidah dasar. Tetap baca ulang ya,
              cek ini hanya menangkap aturan yang bisa diperiksa
              mesin.
            </p>
          ) : (
            <>
              <input value={query} onChange={(e) => setQuery(e.target.value)}
                placeholder="Cari temuan…"
                className="aks-input mt-0 min-w-0 w-full" aria-label="Cari temuan ejaan" />
              <CategoryFilter
                title="Filter Temuan Ejaan"
                categories={rules}
                value={rule}
                onChange={setRule}
                countLabel={`${findings.length} temuan`}
                sortOptions={[
                  { value: "az", label: "A–Z" },
                  { value: "za", label: "Z–A" },
                  { value: "kaidah", label: "Kaidah" },
                ]}
                sortValue={sort}
                onSortChange={setSort}
                filterLabel="Kaidah"
                allLabel="Semua Kaidah"
              />
              <div data-scroll-box className="mt-3 max-h-[46vh] overflow-y-auto overscroll-contain rounded-2xl border border-ink/10 px-2 dark:border-white/10">
              <ul className="divide-y divide-ink/[0.07] dark:divide-white/[0.07]">
                {findings.map((finding, i) => (
                  <li key={`${finding.rule}-${finding.excerpt}-${i}`}>
                    <button type="button" onClick={() => setSelected(finding)}
                      aria-label={`Lihat temuan ${finding.excerpt}`}
                      className="flex min-h-[48px] w-full items-center gap-3 px-1 py-2.5 text-left transition hover:bg-ice-soft/50 dark:hover:bg-white/[0.04]">
                      <span className="min-w-0 flex-1 truncate font-semibold text-danger line-through decoration-danger/50">
                        {finding.excerpt}
                      </span>
                      <span className="min-w-0 max-w-[45%] truncate text-[13px] font-semibold text-ink/55 dark:text-white/55">
                        {finding.rule}
                      </span>
                      <span aria-hidden="true" className="shrink-0 text-ink/35 dark:text-white/35">›</span>
                    </button>
                  </li>
                ))}
                {findings.length === 0 ? (
                  <li className="py-6 text-center text-sm text-ink/60 dark:text-white/60">Tidak ada temuan yang cocok.</li>
                ) : null}
              </ul>
              </div>
            </>
          )}
        </DictionaryPopup>
      ) : null}
    </section>
  );
}
