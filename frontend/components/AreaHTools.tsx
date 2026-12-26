"use client";

// Area H: tools tambahan bahasa + kepenulisan/sastra.
// Sepuluh komponen slug (lihat AREA_H_TOOL_COMPONENTS di
// bawah) siap didaftarkan panel integrasi; file ini tidak
// menyentuh toolsList/ToolsRegistry/AdminToolsAi.
// Aturan: tanpa link/embed keluar di UI member (atribusi
// teks saja), tanpa fitur suara. Popup memakai
// DictionaryPopup existing (frosted 70% + blur kuat).
// Hasil/detail/analisis selalu popup tengah DictionaryPopup/
// AiResultPopup (scroll internal, klik luar/silang); daftar,
// input, dan sesi belajar (kuis, anotasi, pilih kosakata)
// tetap di halaman.
// AI/admin memakai pola existing: kind AI lama
// (bab/blurb), antrean analisis admin kind bab, mode
// picker AnalysisModePicker, hasil AiResultPopup.
// Tamu selalu dapat hasil cepat.

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AnalysisModePicker } from "@/components/AnalysisAdminUi";
import { AiAnalysisCard, AiResultPopup, CleanAiText } from "@/components/AiResultCard";
import { CategoryFilter } from "@/components/CategoryFilter";
import { DictionaryPopup } from "@/components/DictionaryPopup";
import { SaveToFlashcardButton } from "@/components/FlashcardTools";
import { EntryList, EntryPopup, usePanelEntries } from "@/components/PanelEntries";
import {
  mergeDisplayEntries,
  panelToDisplay,
  type DisplayEntry,
} from "@/lib/toolsEntries";
import {
  analysisErrorMessage,
  createAnalysisRequest,
  type AnalysisKind,
  type AnalysisMode,
} from "@/lib/akspenAnalysis";
import {
  runAkspenAiTool,
  sendAkspenAiChat,
  type AkspenAiToolKind,
  type KepenulisanAiToolKind,
} from "@/lib/akspenAi";
import { KLASIK, KLASIK_GENRES, filterKlasik, type KlasikWork } from "@/lib/areaG";
import {
  ANNOTATION_KINDS,
  AREA_H_ATTRIBUTION,
  CLIFF_TYPES,
  CLOSE_READING_PROMPTS,
  DIALOG_TAG_EMOTIONS,
  ENGLISH_KINDS,
  ENGLISH_LEVELS,
  SCRIPTS,
  TIMELINE_TYPES,
  analyzePacing,
  analyzeVoices,
  annotationExport,
  closeReadingStats,
  countWordsH,
  extractVocabulary,
  filterCliffPatterns,
  filterDialogTags,
  filterEnglishSet,
  filterScriptEntries,
  filterTimeline,
  filterVocabulary,
  formatCitation,
  generatePitch,
  generateQuiz,
  parseAnnotations,
  quizScore,
  sortBibliography,
  splitSentences,
  transliterate,
  type AnnotationKind,
  type AreaHSlug,
  type CitationInput,
  type CitationResult,
  type CitationStyle,
  type CitationType,
  type CliffPattern,
  type CloseAnnotation,
  type DialogTagEntry,
  type EnglishEntry,
  type PacingResult,
  type PitchInput,
  type PitchResult,
  type QuizQuestion,
  type ScriptEntry,
  type TimelineEntry,
  type TransliterationMode,
  type VocabCandidate,
  type VoiceResult,
} from "@/lib/areaH";
import { useAuth } from "@/lib/auth";

/* ---------------- shared ---------------- */

function SectionHeader({ id, title, sub }: { id: string; title: string; sub: string }) {
  return (
    <div>
      <h1 id={id} className="aks-section-title">{title}</h1>
      <span aria-hidden="true" className="mt-2 block h-[2px] w-14 rounded-full bg-ice" />
      <p className="mt-2.5 max-w-2xl text-sm leading-6 text-ink/65 dark:text-white/65">{sub}</p>
    </div>
  );
}

function Attribution() {
  return (
    <p className="mt-4 text-[12px] leading-5 text-ink/45 dark:text-white/45">
      {AREA_H_ATTRIBUTION}
    </p>
  );
}

function NoteList({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <ul className="mt-3 space-y-1.5">
      {items.map((item) => (
        <li key={item} className="flex gap-2 text-sm leading-6 text-ink/70 dark:text-white/70">
          <span aria-hidden="true" className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-ice" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

function StatGrid({ stats }: { stats: [string, string][] }) {
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {stats.map(([label, value]) => (
        <div key={label} className="rounded-[16px] bg-ink/[0.035] px-3.5 py-3 dark:bg-white/[0.05]">
          <dt className="text-[11px] font-bold uppercase tracking-wide text-ink/50 dark:text-white/50">{label}</dt>
          <dd className="mt-0.5 text-base font-extrabold tabular-nums text-ink dark:text-white">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function CopyButton({ text, label = "Salin" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="aks-btn-secondary aks-btn-sm shrink-0"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        }).catch(() => setCopied(false));
      }}
    >
      {copied ? "Tersalin ✓" : label}
    </button>
  );
}

function TextField({
  id, label, value, onChange, placeholder, rows = 8, hint,
}: {
  id: string; label: string; value: string;
  onChange: (v: string) => void; placeholder: string;
  rows?: number; hint?: string;
}) {
  return (
    <div>
      <label className="aks-label" htmlFor={id}>{label}</label>
      <textarea
        id={id} value={value} rows={rows} maxLength={30000}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="aks-input w-full resize-y leading-7"
      />
      <p className="mt-1 text-[12px] font-semibold tabular-nums text-ink/45 dark:text-white/45">
        {hint ?? `${countWordsH(value)} kata`}
      </p>
    </div>
  );
}

function InputField({
  id, label, value, onChange, placeholder,
}: {
  id: string; label: string; value: string;
  onChange: (v: string) => void; placeholder?: string;
}) {
  return (
    <div>
      <label className="aks-label" htmlFor={id}>{label}</label>
      <input
        id={id} type="text" value={value} maxLength={300}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        className="aks-input w-full"
      />
    </div>
  );
}

function SearchInput({
  id, label, value, onChange, placeholder,
}: {
  id: string; label: string; value: string;
  onChange: (v: string) => void; placeholder: string;
}) {
  return (
    <div>
      <label className="sr-only" htmlFor={id}>{label}</label>
      <input
        id={id} type="search" value={value} inputMode="search"
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="aks-input w-full"
      />
    </div>
  );
}

/** Daftar baris label saja, scroll di kotaknya sendiri. */
function RowList({
  label, children, emptyText,
}: {
  label: string; children: ReactNode; emptyText: string;
}) {
  const hasChildren = Array.isArray(children) ? children.length > 0 : Boolean(children);
  if (!hasChildren) {
    return (
      <p className="py-8 text-center text-sm leading-6 text-ink/65 dark:text-white/65">
        {emptyText}
      </p>
    );
  }
  return (
    <ul
      aria-label={label}
      data-scroll-box
      className="mt-3 max-h-[420px] divide-y divide-ink/[0.07] overflow-y-auto overscroll-contain rounded-[16px] border border-ink/10 dark:divide-white/[0.08] dark:border-white/10"
    >
      {children}
    </ul>
  );
}

function RowButton({
  title, meta, onClick,
}: {
  title: string; meta?: string; onClick: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition hover:bg-ice-soft/60 dark:hover:bg-ice/10"
      >
        <span className="min-w-0">
          <span className="block truncate text-sm font-bold text-ink dark:text-white">{title}</span>
          {meta ? (
            <span className="mt-0.5 block truncate text-[12px] font-medium text-ink/55 dark:text-white/55">{meta}</span>
          ) : null}
        </span>
        <span aria-hidden="true" className="shrink-0 text-ink/35 dark:text-white/35">›</span>
      </button>
    </li>
  );
}

interface AiAdminBuild {
  valid: boolean;
  hint: string;
  /** Teks yang dikirim ke AI/admin. */
  text: string;
  note: string;
  title: string;
}

/**
 * Satu aksi utama pola existing: hasil cepat selalu tampil,
 * AI memakai kind lama, admin lewat antrean analisis.
 * Tamu: lokal saja.
 */
function AiAdminActions({
  slug, aiKind, adminKind, generative = false, build, onLocal,
}: {
  slug: string;
  aiKind: AkspenAiToolKind | KepenulisanAiToolKind;
  adminKind: AnalysisKind | null;
  generative?: boolean;
  build: () => AiAdminBuild;
  onLocal: () => void;
}) {
  const { user, loading } = useAuth();
  const [mode, setMode] = useState<AnalysisMode>("ai");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [aiReply, setAiReply] = useState("");
  const [popupOpen, setPopupOpen] = useState(false);

  const label = !user
    ? "Lihat Hasil Cepat"
    : mode === "admin"
      ? "Hasil Cepat + Kirim ke Admin"
      : mode === "both"
        ? "Hasil Cepat + AI + Admin"
        : "Hasil Cepat + Diagnosis AI";

  async function run(withRemote: boolean) {
    if (busy) return;
    const input = build();
    setError("");
    setNote("");
    if (!input.valid) {
      setError(input.hint);
      return;
    }
    onLocal();
    if (!withRemote || !user) {
      if (!user) setNote("Ini hitungan otomatis. Masuk buat diagnosis AI/admin.");
      return;
    }
    setBusy(true);
    let reply = "";
    let aiFailed = false;
    let remaining: number | null = null;
    if (mode !== "admin") {
      try {
        const r = await runAkspenAiTool(aiKind, input.text.slice(0, 12000));
        if (!r.reply.trim()) throw new Error("empty_reply");
        reply = r.reply;
        remaining = r.remaining;
      } catch {
        aiFailed = true;
      }
    }
    const notes: string[] = [];
    if (remaining !== null) notes.push(`Sisa jatah AI hari ini: ${remaining}.`);
    if (mode === "ai" && aiFailed) {
      notes.unshift("AI belum bisa dipakai (jatah habis atau layanan sedang gangguan). Ini hasil cepatnya:");
      setNote(notes.join(" "));
      setBusy(false);
      return;
    }
    try {
      await createAnalysisRequest({
        kind: adminKind ?? "bab",
        mode,
        title: input.title,
        workTitle: "",
        chapterTitle: "",
        text: input.text,
        note: input.note.slice(0, 1000),
        aiResult: reply,
      });
      notes.unshift(
        aiFailed
          ? "AI belum bisa dipakai, tapi kirimanmu tetap masuk antrean admin (status Menunggu)."
          : mode === "admin"
            ? "Kiriman masuk antrean admin (status Menunggu). Pantau di Riwayat Analisis."
            : mode === "both"
              ? "Hasil AI tersimpan dan kiriman masuk antrean admin (status Menunggu)."
              : "Hasil AI tersimpan di Riwayat Analisis.",
      );
    } catch (err) {
      notes.unshift(`${analysisErrorMessage(err)} Hasil cepat dan isianmu tetap di sini.`);
    }
    setNote(notes.join(" "));
    if (reply) {
      setAiReply(reply);
      setPopupOpen(true);
    }
    setBusy(false);
  }

  return (
    <div className="mt-5">
      {user && adminKind ? (
        <AnalysisModePicker
          name={`${slug}-mode`} value={mode} onChange={setMode} disabled={busy}
        />
      ) : null}
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button" disabled={busy || loading}
          onClick={() => void run(true)}
          className="aks-btn-primary w-full disabled:opacity-50 sm:w-auto"
        >
          {busy ? "Memproses…" : loading ? "Memuat…" : label}
        </button>
        {user ? (
          <button
            type="button" disabled={busy}
            onClick={() => void run(false)}
            className="aks-btn-secondary disabled:opacity-50"
          >
            Hasil Cepat Saja
          </button>
        ) : null}
        {aiReply && !popupOpen ? (
          <button type="button" className="aks-btn-ghost" onClick={() => setPopupOpen(true)}>
            Lihat Hasil AI
          </button>
        ) : null}
      </div>
      <p className="mt-2 text-[13px] leading-5 text-ink/55 dark:text-white/55">
        {user
          ? "Hitungan otomatis selalu tampil. AI memakai batas harian yang sama dengan Tanya AI; admin menilai lewat antrean Riwayat Analisis. Teksmu tidak diubah."
          : "Tanpa masuk: hasil cepat saja."}
      </p>
      {error ? (
        <p role="alert" className="mt-3 rounded-[16px] bg-red-500/10 px-4 py-3 text-sm font-semibold leading-6 text-red-800 dark:text-red-200">
          {error}
        </p>
      ) : null}
      {note ? (
        <p role="status" aria-live="polite" className="mt-3 text-sm font-semibold leading-6 text-ink/75 dark:text-white/75">
          {note}
        </p>
      ) : null}
      {aiReply && popupOpen ? (
        <AiResultPopup
          eyebrow="Hasil Diagnosis AI"
          title={build().title}
          note={note}
          onClose={() => setPopupOpen(false)}
        >
          {generative ? (
            <div className="rounded-[16px] bg-ink/[0.035] px-4 py-3.5 text-sm leading-6 text-ink/85 dark:bg-white/[0.05] dark:text-white/85">
              <CleanAiText text={aiReply} />
            </div>
          ) : (
            <AiAnalysisCard reply={aiReply} />
          )}
        </AiResultPopup>
      ) : null}
    </div>
  );
}

/* ============================================================
 * 1. pacing-cliffhanger
 * ============================================================ */

const PACING_EXAMPLE = `Rani menatap hujan dari jendela kamar. Surat itu masih tergeletak di meja, belum berani ia buka sejak tiga hari lalu.

"Kau harus membacanya," kata Bimo dari pintu. "Apa pun isinya."

Rani menggeleng. Tangannya gemetar. Di luar, petir menyambar dan semua lampu padam.

Lalu dari kegelapan terdengar langkah pelan mendekati pintu. Gagang pintu mulai berputar, dan suara yang sudah sepuluh tahun tidak ia dengar berbisik, "Pulanglah."`;

export function PacingCliffhangerSection() {
  const [text, setText] = useState("");
  const [result, setResult] = useState<PacingResult | null>(null);
  const [resultOpen, setResultOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [type, setType] = useState("");
  const [picked, setPicked] = useState<CliffPattern | null>(null);
  const patterns = useMemo(() => filterCliffPatterns(query, type), [query, type]);

  return (
    <section aria-labelledby="pacing-cliffhanger-title" className="scroll-mt-24">
      <SectionHeader
        id="pacing-cliffhanger-title"
        title="Pacing & Cliffhanger"
        sub="Ukur ritme babmu: tempo per segmen, porsi dialog, dan seberapa kuat gantungan di akhir."
      />
      <div className="aks-card aks-card-pad mt-4">
        <TextField
          id="pacing-text" label="Teks bab / adegan" value={text}
          onChange={setText} rows={10}
          placeholder="Tempel teks bab atau adeganmu di sini…"
        />
        <div className="mt-2">
          <button type="button" className="aks-btn-ghost aks-btn-sm" onClick={() => setText(PACING_EXAMPLE)}>
            Pakai Contoh Teks
          </button>
        </div>
        <AiAdminActions
          slug="pacing-cliffhanger" aiKind="bab" adminKind="bab"
          build={() => {
            const local = analyzePacing(text);
            return {
              valid: countWordsH(text) >= 40,
              hint: "Tempel teks minimal 40 kata dulu, biar pacing-nya terbaca.",
              text: `Nilai pacing dan cliffhanger teks berikut. ${local.summary}\n\n${text}`,
              note: `Tool: Pacing & Cliffhanger. ${local.summary}`,
              title: "Pacing & Cliffhanger",
            };
          }}
          onLocal={() => { setResult(analyzePacing(text)); setResultOpen(true); }}
        />

        {result && !resultOpen ? (
          <button type="button" className="aks-btn-ghost mt-3" onClick={() => setResultOpen(true)}>
            Lihat Hasil Pacing
          </button>
        ) : null}
        {result && resultOpen ? (
          <DictionaryPopup eyebrow="Hasil Analisis Cepat" title="Pacing & Cliffhanger" onClose={() => setResultOpen(false)}>
            <StatGrid stats={[
              ["Kata", String(result.words)],
              ["Paragraf", String(result.paragraphs)],
              ["Dialog", `${result.dialoguePct}%`],
              ["Cliffhanger", `${result.cliffScore}/100`],
            ]} />
            <p className="mt-3 text-sm font-bold text-ice-deep dark:text-ice-bright">
              {result.cliffLabel}
              <span className="font-semibold text-ink/60 dark:text-white/60">
                {` · rata-rata kalimat ${result.avgSentenceWords} kata · paragraf ${result.avgParagraphWords} kata · jeda adegan ${result.sceneBreaks}`}
              </span>
            </p>

            <h2 className="mt-5 text-sm font-bold">Tempo per Segmen</h2>
            <ol className="mt-2 space-y-2" aria-label="Tempo lima segmen teks">
              {result.segments.map((seg) => (
                <li key={seg.index} className="flex items-center gap-3">
                  <span className="w-16 shrink-0 text-[12px] font-bold tabular-nums text-ink/55 dark:text-white/55">
                    {`Bagian ${seg.index} `}
                  </span>
                  <span className="h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-ink/[0.07] dark:bg-white/[0.09]">
                    <span
                      className="block h-full rounded-full bg-ice"
                      style={{ width: `${seg.tempo}%` }}
                    />
                  </span>
                  <span className="w-36 shrink-0 text-right text-[12px] font-semibold tabular-nums text-ink/55 dark:text-white/55">
                    {`${seg.words} kata · dialog ${seg.dialoguePct}%`}
                  </span>
                </li>
              ))}
            </ol>

            {result.cliffSignals.length ? (
              <>
                <h2 className="mt-5 text-sm font-bold">Sinyal Cliffhanger yang Ada</h2>
                <NoteList items={result.cliffSignals} />
              </>
            ) : null}
            {result.cliffMissing.length ? (
              <p className="mt-3 text-sm leading-6 text-ink/65 dark:text-white/65">
                {`Belum terdeteksi: ${result.cliffMissing.join("; ").toLowerCase()}.`}
              </p>
            ) : null}
            <NoteList items={result.notes} />
          </DictionaryPopup>
        ) : null}

        <div className="mt-8 border-t border-ink/10 pt-5 dark:border-white/10">
          <h2 className="text-base font-bold">Pola Cliffhanger</h2>
          <p className="mt-1 text-sm leading-6 text-ink/65 dark:text-white/65">
            Dua belas pola akhir bab yang menggantung. Klik satu pola buat rumus dan contohnya.
          </p>
          <div className="mt-3">
            <SearchInput
              id="cliff-search" label="Cari pola cliffhanger" value={query}
              onChange={setQuery} placeholder="Cari pola cliffhanger…"
            />
            <CategoryFilter
              title="Filter Pola Cliffhanger" categories={CLIFF_TYPES}
              value={type} onChange={setType}
              countLabel={`${patterns.length} pola`}
              filterLabel="Jenis" allLabel="Semua Jenis"
            />
          </div>
          <RowList label="Daftar pola cliffhanger" emptyText="Pola tidak ditemukan. Coba kata lain atau jenis Semua.">
            {patterns.map((pattern) => (
              <RowButton
                key={pattern.id} title={pattern.name} meta={pattern.type}
                onClick={() => setPicked(pattern)}
              />
            ))}
          </RowList>
        </div>
        <Attribution />
      </div>

      {picked ? (
        <DictionaryPopup eyebrow={`Cliffhanger · ${picked.type}`} title={picked.name} onClose={() => setPicked(null)}>
          <p className="text-sm leading-6 text-ink/80 dark:text-white/80">{picked.formula}</p>
          <p className="mt-3 rounded-[16px] bg-ink/[0.035] px-4 py-3.5 font-reader text-[15px] leading-7 text-ink/85 dark:bg-white/[0.05] dark:text-white/85">
            {picked.example}
          </p>
          <p className="mt-3 text-sm leading-6 text-ink/65 dark:text-white/65">
            <strong className="text-ink dark:text-white">Hati-hati: </strong>
            {picked.caution}
          </p>
          <div className="mt-4">
            <CopyButton text={`${picked.name}: ${picked.formula} Contoh: ${picked.example}`} label="Salin Pola" />
          </div>
        </DictionaryPopup>
      ) : null}
    </section>
  );
}

/* ============================================================
 * 2. suara-tokoh-dialog
 * ============================================================ */

const VOICE_EXAMPLE = `Rani: "Aku nggak mau pergi, dong. Nggak mau. Titik."
Bimo: "Saya mohon Anda mempertimbangkan kembali. Keputusan ini menyangkut banyak orang."
Rani: "Ya udah, terserah. Aku nggak mau dengar lagi."
"Baik, saya yang akan menanggung akibatnya," tegas Bimo.
"Jangan bilang siapa-siapa ya," bisik Rani.`;

export function SuaraTokohDialogSection() {
  const [text, setText] = useState("");
  const [result, setResult] = useState<VoiceResult | null>(null);
  const [resultOpen, setResultOpen] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [emotion, setEmotion] = useState("");
  const [picked, setPicked] = useState<DialogTagEntry | null>(null);
  const tags = useMemo(() => filterDialogTags(query, emotion), [query, emotion]);

  function run() {
    const local = analyzeVoices(text);
    if (!local.totalLines) {
      setError('Belum ada dialog terbaca. Pakai format Nama: "..." atau "..." kata Nama, satu baris per ucapan.');
      setResult(null);
      return;
    }
    setError("");
    setResult(local);
    setResultOpen(true);
  }

  return (
    <section aria-labelledby="suara-tokoh-dialog-title" className="scroll-mt-24">
      <SectionHeader
        id="suara-tokoh-dialog-title"
        title="Suara Tokoh & Dialog Tag"
        sub="Periksa apakah tiap tokoh terdengar beda: ritme baris, ragam formal-santai, kata khas, dan frasa."
      />
      <div className="aks-card aks-card-pad mt-4">
        <TextField
          id="voice-text" label="Dialog beberapa tokoh" value={text}
          onChange={setText} rows={9}
          placeholder={'Rani: "Aku pergi sekarang."\n"Kau yakin?" tanya Bimo.'}
          hint={'Format: Nama: "..." atau "..." kata Nama, satu baris per ucapan.'}
        />
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className="aks-btn-primary" onClick={run}>
            Analisis Suara Tokoh
          </button>
          <button type="button" className="aks-btn-ghost" onClick={() => setText(VOICE_EXAMPLE)}>
            Pakai Contoh Dialog
          </button>
        </div>
        {error ? (
          <p role="alert" className="mt-3 rounded-[16px] bg-red-500/10 px-4 py-3 text-sm font-semibold leading-6 text-red-800 dark:text-red-200">
            {error}
          </p>
        ) : null}

        {result && !resultOpen ? (
          <button type="button" className="aks-btn-ghost mt-3" onClick={() => setResultOpen(true)}>
            Lihat Hasil Suara Tokoh
          </button>
        ) : null}
        {result && resultOpen ? (
          <DictionaryPopup eyebrow="Hasil Analisis Cepat" title="Suara Tokoh" onClose={() => setResultOpen(false)}>
            <p className="text-sm font-bold">{result.summary}</p>
            <div className="mt-3 grid gap-3">
              {result.profiles.map((profile) => (
                <article key={profile.speaker} className="rounded-[16px] border border-ink/10 px-4 py-3.5 dark:border-white/10">
                  <h2 className="font-reader text-lg font-bold">{profile.speaker}</h2>
                  <p className="mt-1 text-[13px] font-semibold leading-5 text-ink/60 dark:text-white/60">
                    {`${profile.lines} ucapan · rata-rata ${profile.avgWordsPerLine} kata/baris · tanya ${profile.questionPct}% · seru ${profile.exclaimPct}%`}
                  </p>
                  <p className="mt-1.5 text-sm font-bold text-ice-deep dark:text-ice-bright">{profile.register}</p>
                  {profile.signatureWords.length ? (
                    <p className="mt-2 text-sm leading-6 text-ink/75 dark:text-white/75">
                      <strong>Kata khas:</strong> {profile.signatureWords.join(", ")}
                    </p>
                  ) : null}
                  {profile.catchphrases.length ? (
                    <p className="mt-1 text-sm leading-6 text-ink/75 dark:text-white/75">
                      <strong>Frasa berulang:</strong> {profile.catchphrases.map((c) => `"${c}"`).join(", ")}
                    </p>
                  ) : null}
                  {profile.tags.length ? (
                    <p className="mt-1 text-sm leading-6 text-ink/75 dark:text-white/75">
                      <strong>Dialog tag:</strong> {profile.tags.join(", ")}
                    </p>
                  ) : null}
                  <NoteList items={profile.notes} />
                </article>
              ))}
            </div>
            <NoteList items={result.notes} />
          </DictionaryPopup>
        ) : null}

        <div className="mt-8 border-t border-ink/10 pt-5 dark:border-white/10">
          <h2 className="text-base font-bold">Bank Dialog Tag</h2>
          <p className="mt-1 text-sm leading-6 text-ink/65 dark:text-white/65">
            Empat puluh kata pengganti "kata" menurut emosi. Klik buat kapan pakainya dan contoh kalimat.
          </p>
          <div className="mt-3">
            <SearchInput
              id="tag-search" label="Cari dialog tag" value={query}
              onChange={setQuery} placeholder="Cari dialog tag…"
            />
            <CategoryFilter
              title="Filter Dialog Tag" categories={DIALOG_TAG_EMOTIONS}
              value={emotion} onChange={setEmotion}
              countLabel={`${tags.length} dialog tag`}
              filterLabel="Emosi" allLabel="Semua Emosi"
            />
          </div>
          <RowList label="Daftar dialog tag" emptyText="Dialog tag tidak ditemukan. Coba kata lain atau emosi Semua.">
            {tags.map((tag) => (
              <RowButton
                key={tag.tag} title={tag.tag} meta={tag.emotion}
                onClick={() => setPicked(tag)}
              />
            ))}
          </RowList>
        </div>
        <Attribution />
      </div>

      {picked ? (
        <DictionaryPopup eyebrow={`Dialog Tag · ${picked.emotion}`} title={picked.tag} onClose={() => setPicked(null)}>
          <p className="text-sm leading-6 text-ink/80 dark:text-white/80">{picked.when}</p>
          <p className="mt-3 rounded-[16px] bg-ink/[0.035] px-4 py-3.5 font-reader text-[15px] leading-7 text-ink/85 dark:bg-white/[0.05] dark:text-white/85">
            {picked.example}
          </p>
          <div className="mt-4">
            <CopyButton text={picked.example} label="Salin Contoh" />
          </div>
        </DictionaryPopup>
      ) : null}
    </section>
  );
}

/* ============================================================
 * 3. sinopsis-pitch-query
 * ============================================================ */

const PITCH_FIELDS: { key: keyof PitchInput; label: string; placeholder: string }[] = [
  { key: "title", label: "Judul naskah", placeholder: "Mis. Surat Terakhir di Dermaga" },
  { key: "genre", label: "Genre", placeholder: "Mis. drama keluarga / fantasi remaja" },
  { key: "protagonist", label: "Tokoh utama (nama + ciri)", placeholder: "Mis. Rani, guru muda yang takut laut" },
  { key: "desire", label: "Keinginan tokoh", placeholder: "Mis. menemukan ayahnya yang hilang di laut" },
  { key: "obstacle", label: "Rintangan utama", placeholder: "Mis. keluarganya menyembunyikan kebenaran bertahun-tahun" },
  { key: "stakes", label: "Taruhan bila gagal", placeholder: "Mis. ia kehilangan satu-satunya keluarga yang tersisa" },
  { key: "setting", label: "Latar tempat/waktu", placeholder: "Mis. kota pelabuhan kecil, 1998" },
  { key: "twist", label: "Pengungkapan besar (opsional)", placeholder: "Mis. surat-surat itu ditulis ibunya sendiri" },
  { key: "wordCount", label: "Jumlah kata naskah", placeholder: "Mis. sekitar 65.000" },
  { key: "comparable", label: "Pembanding (judul, teks saja)", placeholder: "Mis. novel-novel keluarga berlatar pesisir" },
  { key: "authorName", label: "Nama penulis", placeholder: "Nama yang dipakai di surat" },
  { key: "target", label: "Tujuan pengajuan", placeholder: "Mis. Redaksi Penerbit … / nama agen" },
];

const PITCH_OUTPUTS: { key: keyof PitchResult; label: string }[] = [
  { key: "logline", label: "Logline" },
  { key: "synopsisShort", label: "Sinopsis Pendek" },
  { key: "synopsisLong", label: "Sinopsis 3 Babak" },
  { key: "pitch30", label: "Pitch 30 Detik" },
  { key: "queryId", label: "Query Letter (Indonesia)" },
  { key: "queryEn", label: "Query Letter (English)" },
];

export function SinopsisPitchQuerySection() {
  const [input, setInput] = useState<PitchInput>({
    title: "", genre: "", protagonist: "", desire: "", obstacle: "",
    stakes: "", setting: "", twist: "", wordCount: "", authorName: "",
    target: "", comparable: "",
  });
  const [result, setResult] = useState<PitchResult | null>(null);
  const [resultOpen, setResultOpen] = useState(false);
  const [outputKey, setOutputKey] = useState<keyof PitchResult>("logline");
  const set = (key: keyof PitchInput) => (value: string) =>
    setInput((prev) => ({ ...prev, [key]: value }));

  const outputText = result ? String(result[outputKey]) : "";

  return (
    <section aria-labelledby="sinopsis-pitch-query-title" className="scroll-mt-24">
      <SectionHeader
        id="sinopsis-pitch-query-title"
        title="Sinopsis, Pitch & Query Letter"
        sub="Isi bahan ceritamu, dapatkan logline, sinopsis pendek dan tiga babak, pitch 30 detik, serta draf."
      />
      <div className="aks-card aks-card-pad mt-4">
        <div className="grid gap-4 sm:grid-cols-2">
          {PITCH_FIELDS.map((field) => (
            <InputField
              key={field.key} id={`pitch-${field.key}`} label={field.label}
              value={input[field.key]} onChange={set(field.key)}
              placeholder={field.placeholder}
            />
          ))}
        </div>
        <div className="mt-3">
          <button type="button" className="aks-btn-ghost aks-btn-sm"
            onClick={() => setInput({
              title: "Surat dari Senja", genre: "Drama keluarga",
              protagonist: "Rani, guru muda di kota kecil",
              desire: "menemukan ayahnya yang hilang sejak ia kecil",
              obstacle: "keluarganya menyembunyikan masa lalu sang ayah",
              stakes: "hubungannya dengan ibu bisa hancur",
              setting: "kota pesisir, masa kini",
              twist: "surat terakhir ayahnya ternyata ditulis ibunya",
              wordCount: "65000", authorName: "", target: "", comparable: "",
            })}>
            Pakai Contoh Isian
          </button>
        </div>
        <AiAdminActions
          slug="sinopsis-pitch-query" aiKind="blurb" adminKind="bab" generative
          build={() => {
            const local = generatePitch(input);
            return {
              valid: Boolean(input.title.trim() && input.protagonist.trim() && input.desire.trim()),
              hint: "Isi minimal judul, tokoh utama, dan keinginan tokoh dulu.",
              text: `Rapikan sinopsis dan pitch berikut tanpa mengubah fakta cerita. Judul: ${input.title}. Genre: ${input.genre}.\n\nLogline lokal: ${local.logline}\n\nSinopsis lokal: ${local.synopsisShort}\n\nPitch lokal: ${local.pitch30}`,
              note: `Tool: Sinopsis, Pitch & Query. ${local.summary}`,
              title: `Sinopsis & Pitch: ${input.title || "Tanpa Judul"}`,
            };
          }}
          onLocal={() => { setResult(generatePitch(input)); setResultOpen(true); }}
        />

        {result && !resultOpen ? (
          <button type="button" className="aks-btn-ghost mt-3" onClick={() => setResultOpen(true)}>
            Lihat Hasil Sinopsis &amp; Pitch
          </button>
        ) : null}
        {result && resultOpen ? (
          <DictionaryPopup eyebrow="Hasil Cepat" title="Sinopsis, Pitch & Query" onClose={() => setResultOpen(false)}>
            <p className="text-sm font-bold">{result.summary}</p>
            <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Pilihan hasil pitch">
              {PITCH_OUTPUTS.map((output) => (
                <button
                  key={output.key} type="button"
                  aria-pressed={outputKey === output.key}
                  onClick={() => setOutputKey(output.key)}
                  className={outputKey === output.key ? "aks-btn-secondary aks-btn-sm !border-ice !bg-ice-soft font-extrabold text-ice-deep dark:!bg-ice/20 dark:text-ice-bright" : "aks-btn-secondary aks-btn-sm"}
                >
                  {output.label}
                </button>
              ))}
            </div>
            <div className="mt-3 rounded-[16px] bg-ink/[0.035] px-4 py-3.5 dark:bg-white/[0.05]">
              <p className="whitespace-pre-wrap text-sm leading-7 text-ink/85 dark:text-white/85">{outputText}</p>
              <p className="mt-2 text-[12px] font-semibold tabular-nums text-ink/45 dark:text-white/45">
                {`${countWordsH(outputText)} kata`}
              </p>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <CopyButton text={outputText} label="Salin Hasil Ini" />
              <CopyButton
                text={PITCH_OUTPUTS.map((o) => `${o.label}\n${String(result[o.key])}`).join("\n\n")}
                label="Salin Semua"
              />
            </div>
            <h2 className="mt-5 text-sm font-bold">Kelengkapan Bahan</h2>
            <ul className="mt-2 grid gap-1.5">
              {result.checklist.map((item) => (
                <li key={item.label} className="flex items-center gap-2 text-sm text-ink/75 dark:text-white/75">
                  <span aria-hidden="true" className={item.ok ? "font-bold text-emerald-600 dark:text-emerald-400" : "font-bold text-ink/35 dark:text-white/35"}>
                    {item.ok ? "✓" : "○"}
                  </span>
                  {item.label}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[13px] leading-5 text-ink/55 dark:text-white/55">
              Draf ini kerangka dari bahanmu sendiri. Baca ulang, sesuaikan fakta
              pengajuan (status naskah, aturan tujuan), dan jangan kirim sebelum
              sinopsisnya benar-benar mewakili naskah.
            </p>
          </DictionaryPopup>
        ) : null}
        <Attribution />
      </div>
    </section>
  );
}

/* ============================================================
 * 4. riset-sitasi-pustaka
 * ============================================================ */

const CITATION_TYPES: { value: CitationType; label: string }[] = [
  { value: "buku", label: "Buku" },
  { value: "jurnal", label: "Artikel Jurnal" },
  { value: "bab-buku", label: "Bab dalam Buku" },
  { value: "situs", label: "Halaman Situs" },
  { value: "skripsi", label: "Skripsi/Tesis" },
];

const CITATION_STYLES: { key: CitationStyle; label: string; pick: (r: CitationResult) => string }[] = [
  { key: "APA", label: "APA 7", pick: (r) => r.apa },
  { key: "MLA", label: "MLA 9", pick: (r) => r.mla },
  { key: "Chicago AD", label: "Chicago Author-Date", pick: (r) => r.chicagoAd },
  { key: "Chicago NB", label: "Chicago Notes-Bibliography", pick: (r) => r.chicagoNb },
];

const CITATION_STORAGE = "akspen-area-h-daftar-pustaka";

interface SavedCitation {
  id: string;
  input: CitationInput;
}

function parseSavedCitations(raw: string | null): SavedCitation[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.filter(
      (item): item is SavedCitation =>
        Boolean(item) && typeof item === "object" &&
        typeof (item as SavedCitation).id === "string" &&
        Boolean((item as SavedCitation).input),
    );
  } catch {
    return [];
  }
}

export function RisetSitasiPustakaSection() {
  const [input, setInput] = useState<CitationInput>({
    type: "jurnal", authors: "", year: "", title: "", source: "",
    publisher: "", city: "", editor: "", volume: "", issue: "",
    pages: "", edition: "", identifier: "", accessed: "",
  });
  const [result, setResult] = useState<CitationResult | null>(null);
  const [resultOpen, setResultOpen] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<SavedCitation[]>([]);
  const [bibStyle, setBibStyle] = useState<CitationStyle>("APA");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<SavedCitation | null>(null);

  useEffect(() => {
    try {
      setSaved(parseSavedCitations(window.localStorage.getItem(CITATION_STORAGE)));
    } catch {
      setSaved([]);
    }
  }, []);

  const set = (key: keyof CitationInput) => (value: string) =>
    setInput((prev) => ({ ...prev, [key]: value }));

  function persist(next: SavedCitation[]) {
    setSaved(next);
    try {
      window.localStorage.setItem(CITATION_STORAGE, JSON.stringify(next));
    } catch {
      // Penyimpanan browser penuh/ditolak: daftar tetap tampil sesi ini.
    }
  }

  function run() {
    if (!input.title.trim()) {
      setError("Isi judul karya dulu.");
      setResult(null);
      return;
    }
    setError("");
    setResult(formatCitation(input));
    setResultOpen(true);
  }

  function saveEntry() {
    if (!input.title.trim()) {
      setError("Isi judul karya dulu sebelum menyimpan.");
      return;
    }
    const entry: SavedCitation = {
      id: `${Date.now()}-${saved.length}`,
      input: { ...input },
    };
    persist([...saved, entry]);
    setResult(formatCitation(input));
    setResultOpen(true);
    setError("");
  }

  const stylePick = CITATION_STYLES.find((s) => s.key === bibStyle)?.pick
    ?? ((r: CitationResult) => r.apa);
  const visibleSaved = saved.filter((entry) =>
    `${entry.input.authors} ${entry.input.title} ${entry.input.year} ${entry.input.source}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const bibliography = sortBibliography(
    visibleSaved.map((entry) => stylePick(formatCitation(entry.input))),
  );

  return (
    <section aria-labelledby="riset-sitasi-pustaka-title" className="scroll-mt-24">
      <SectionHeader
        id="riset-sitasi-pustaka-title"
        title="Riset, Sitasi & Daftar Pustaka"
        sub="Format sitasi APA 7, MLA 9, dan Chicago (author-date & notes-bibliography) dari satu isian."
      />
      <div className="aks-card aks-card-pad mt-4">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Jenis sumber">
          {CITATION_TYPES.map((type) => (
            <button
              key={type.value} type="button"
              aria-pressed={input.type === type.value}
              onClick={() => setInput((prev) => ({ ...prev, type: type.value }))}
              className={input.type === type.value ? "aks-btn-secondary aks-btn-sm !border-ice !bg-ice-soft font-extrabold text-ice-deep dark:!bg-ice/20 dark:text-ice-bright" : "aks-btn-secondary aks-btn-sm"}
            >
              {type.label}
            </button>
          ))}
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="aks-label" htmlFor="sitasi-authors">
              Penulis (satu per baris: Belakang, Nama Depan)
            </label>
            <textarea
              id="sitasi-authors" value={input.authors} rows={2}
              onChange={(e) => set("authors")(e.target.value)}
              placeholder={"Pratama, Rani Ayu\nWijaya, Bimo"}
              className="aks-input w-full resize-y leading-7"
            />
          </div>
          <InputField id="sitasi-year" label="Tahun" value={input.year} onChange={set("year")} placeholder="2024" />
          <InputField id="sitasi-title" label="Judul karya" value={input.title} onChange={set("title")} placeholder="Judul artikel/buku/bab" />
          <InputField
            id="sitasi-source"
            label={input.type === "jurnal" ? "Nama jurnal" : input.type === "bab-buku" ? "Judul buku induk" : input.type === "skripsi" ? "Universitas" : "Nama situs / sumber"}
            value={input.source} onChange={set("source")}
          />
          {input.type === "buku" || input.type === "bab-buku" ? <InputField id="sitasi-publisher" label="Penerbit" value={input.publisher} onChange={set("publisher")} /> : null}
          {input.type === "buku" || input.type === "bab-buku" || input.type === "skripsi" ? <InputField id="sitasi-city" label="Kota terbit" value={input.city} onChange={set("city")} placeholder="Jakarta" /> : null}
          {input.type === "bab-buku" ? <InputField id="sitasi-editor" label="Editor buku induk" value={input.editor} onChange={set("editor")} placeholder="Nama editor" /> : null}
          {input.type === "jurnal" ? <InputField id="sitasi-volume" label="Volume" value={input.volume} onChange={set("volume")} placeholder="12" /> : null}
          {input.type === "jurnal" ? <InputField id="sitasi-issue" label="Nomor terbitan" value={input.issue} onChange={set("issue")} placeholder="2" /> : null}
          {input.type === "jurnal" || input.type === "bab-buku" ? <InputField id="sitasi-pages" label="Halaman" value={input.pages} onChange={set("pages")} placeholder="101-118" /> : null}
          {input.type === "buku" ? <InputField id="sitasi-edition" label="Edisi (opsional)" value={input.edition} onChange={set("edition")} placeholder="edisi ke-2" /> : null}
          <InputField id="sitasi-identifier" label="DOI / alamat (teks saja)" value={input.identifier} onChange={set("identifier")} placeholder="10.xxxx/xxxxx" />
          {input.type === "situs" ? <InputField id="sitasi-accessed" label="Tanggal akses" value={input.accessed} onChange={set("accessed")} placeholder="27 Desember 2026" /> : null}
        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          <button type="button" className="aks-btn-primary" onClick={run}>
            Buat Sitasi
          </button>
          <button type="button" className="aks-btn-secondary" onClick={saveEntry}>
            Simpan ke Daftar Pustaka
          </button>
        </div>
        <p className="mt-2 text-[13px] leading-5 text-ink/55 dark:text-white/55">
          Daftar pustaka tersimpan di browser ini. Periksa nama diri dan huruf
          kapital judul sesudah format otomatis, terutama untuk APA.
        </p>
        {error ? (
          <p role="alert" className="mt-3 rounded-[16px] bg-red-500/10 px-4 py-3 text-sm font-semibold leading-6 text-red-800 dark:text-red-200">
            {error}
          </p>
        ) : null}

        {result && !resultOpen ? (
          <button type="button" className="aks-btn-ghost mt-3" onClick={() => setResultOpen(true)}>
            Lihat Hasil Sitasi
          </button>
        ) : null}
        {result && resultOpen ? (
          <DictionaryPopup eyebrow="Hasil Sitasi" title={input.title || "Sitasi"} onClose={() => setResultOpen(false)}>
          <div className="space-y-3">
            {CITATION_STYLES.map((style) => (
              <div key={style.key} className="rounded-[16px] bg-ink/[0.035] px-4 py-3.5 dark:bg-white/[0.05]">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="text-sm font-bold">{style.label}</h2>
                  <CopyButton text={style.pick(result)} />
                </div>
                <p className="mt-1.5 text-sm leading-7 text-ink/85 dark:text-white/85">{style.pick(result)}</p>
              </div>
            ))}
            <p className="text-sm leading-7 text-ink/75 dark:text-white/75">
              <strong>Sitasi dalam teks:</strong>
              {` APA ${result.inText.apa} · MLA ${result.inText.mla} · Chicago AD ${result.inText.chicagoAd}`}
            </p>
            <NoteList items={result.notes} />
          </div>
          </DictionaryPopup>
        ) : null}

        <div className="mt-8 border-t border-ink/10 pt-5 dark:border-white/10">
          <h2 className="text-base font-bold">Daftar Pustaka Tersimpan</h2>
          <div className="mt-3">
            <SearchInput
              id="pustaka-search" label="Cari daftar pustaka" value={query}
              onChange={setQuery} placeholder="Cari penulis/judul/tahun…"
            />
            <CategoryFilter
              title="Gaya Daftar Pustaka"
              categories={CITATION_STYLES.map((s) => s.key)}
              value={bibStyle}
              onChange={(value) => setBibStyle((value || "APA") as CitationStyle)}
              countLabel={`${visibleSaved.length} entri`}
              filterLabel="Gaya" allLabel="APA"
            />
          </div>
          <RowList label="Daftar pustaka tersimpan" emptyText="Belum ada entri tersimpan, atau tidak ada yang cocok dengan pencarian.">
            {visibleSaved.map((entry) => (
              <RowButton
                key={entry.id}
                title={entry.input.title}
                meta={entry.input.year}
                onClick={() => setPicked(entry)}
              />
            ))}
          </RowList>
          {bibliography.length ? (
            <div className="mt-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-bold">{`Daftar Pustaka (${bibStyle}, urut abjad)`}</h3>
                <CopyButton text={bibliography.join("\n")} label="Salin Daftar" />
              </div>
              <ol className="mt-2 max-h-[360px] space-y-2 overflow-y-auto overscroll-contain pr-1">
                {bibliography.map((line) => (
                  <li key={line} className="text-sm leading-7 text-ink/80 dark:text-white/80" style={{ paddingLeft: "1.5rem", textIndent: "-1.5rem" }}>
                    {line}
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
        </div>
        <Attribution />
      </div>

      {picked ? (
        <DictionaryPopup
          eyebrow="Entri Daftar Pustaka"
          title={picked.input.title}
          onClose={() => setPicked(null)}
        >
          <div className="space-y-3">
            {CITATION_STYLES.map((style) => (
              <div key={style.key}>
                <h3 className="text-sm font-bold">{style.label}</h3>
                <p className="mt-0.5 text-sm leading-7 text-ink/80 dark:text-white/80">
                  {style.pick(formatCitation(picked.input))}
                </p>
              </div>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <CopyButton text={stylePick(formatCitation(picked.input))} label={`Salin ${bibStyle}`} />
            <button
              type="button" className="aks-btn-secondary aks-btn-sm"
              onClick={() => {
                persist(saved.filter((entry) => entry.id !== picked.id));
                setPicked(null);
              }}
            >
              Hapus Entri
            </button>
          </div>
        </DictionaryPopup>
      ) : null}
    </section>
  );
}

/* ============================================================
 * 5. kosakata-bacaan-flashcard
 * ============================================================ */

export function KosakataBacaanFlashcardSection() {
  const [text, setText] = useState("");
  const [lang, setLang] = useState("id");
  const [candidates, setCandidates] = useState<VocabCandidate[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [meanings, setMeanings] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("skor");
  const [error, setError] = useState("");
  const [sampleId, setSampleId] = useState("");

  const visible = useMemo(
    () => filterVocabulary(candidates, query, sort as "skor" | "az" | "sering" | "jarang"),
    [candidates, query, sort],
  );
  const byWord = useMemo(
    () => new Map(candidates.map((c) => [c.word, c])),
    [candidates],
  );

  function extract() {
    if (countWordsH(text) < 20) {
      setError("Tempel teks bacaan minimal 20 kata dulu.");
      return;
    }
    setError("");
    setCandidates(extractVocabulary(text, lang));
    setSelected(new Set());
  }

  function toggle(word: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(word)) next.delete(word);
      else next.add(word);
      return next;
    });
  }

  function loadSample(id: string) {
    setSampleId(id);
    const work = KLASIK.find((w) => w.id === id);
    if (work) {
      setText([work.excerpt, ...work.lines].join("\n\n"));
      setLang(work.language.startsWith("Inggris") ? "en" : "id");
    }
  }

  const tokens = text.split(/(\s+)/).slice(0, 600);

  return (
    <section aria-labelledby="kosakata-bacaan-flashcard-title" className="scroll-mt-24">
      <SectionHeader
        id="kosakata-bacaan-flashcard-title"
        title="Kosakata dari Bacaan ke Flashcard"
        sub="Tempel teks bacaan, ekstrak kata yang layak dipelajari, pilih kata, isi artinya, lalu simpan ke."
      />
      <div className="aks-card aks-card-pad mt-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="aks-label" htmlFor="vocab-sample">Contoh teks klasik (domain publik)</label>
            <select
              id="vocab-sample" value={sampleId}
              onChange={(e) => loadSample(e.target.value)}
              className="aks-input w-full"
            >
              <option value="">Pilih cuplikan klasik…</option>
              {KLASIK.map((work) => (
                <option key={work.id} value={work.id}>
                  {`${work.title} — ${work.author}`}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="aks-label" htmlFor="vocab-lang">Bahasa teks</label>
            <select
              id="vocab-lang" value={lang}
              onChange={(e) => setLang(e.target.value)}
              className="aks-input w-full"
            >
              <option value="id">Indonesia</option>
              <option value="en">Inggris</option>
            </select>
          </div>
        </div>
        <div className="mt-4">
          <TextField
            id="vocab-text" label="Teks bacaan" value={text}
            onChange={setText} rows={8}
            placeholder="Tempel paragraf bacaanmu di sini…"
          />
        </div>
        <div className="mt-4">
          <button type="button" className="aks-btn-primary" onClick={extract}>
            Ekstrak Kosakata
          </button>
        </div>
        {error ? (
          <p role="alert" className="mt-3 rounded-[16px] bg-red-500/10 px-4 py-3 text-sm font-semibold leading-6 text-red-800 dark:text-red-200">
            {error}
          </p>
        ) : null}

        {/* Alur kerja tetap di halaman: klik kata di teks, daftar
            kandidat, isi arti, simpan flashcard (input/daftar/simpan,
            bukan hasil akhir). */}
        {candidates.length ? (
          <div className="mt-6 border-t border-ink/10 pt-5 dark:border-white/10" aria-live="polite">
            <h2 className="text-sm font-bold">Klik Kata di Teks buat Memilih</h2>
            <p className="mt-2 max-h-[220px] overflow-y-auto overscroll-contain rounded-[16px] bg-ink/[0.035] px-4 py-3.5 font-reader text-[15px] leading-8 dark:bg-white/[0.05]">
              {tokens.map((token, i) => {
                const word = token.toLowerCase().replace(/[^a-zà-ÿ'-]/g, "");
                if (!byWord.has(word)) return <span key={i}>{token}</span>;
                const active = selected.has(word);
                return (
                  <button
                    key={i} type="button" aria-pressed={active}
                    onClick={() => toggle(word)}
                    className={`rounded px-0.5 font-semibold underline decoration-ice decoration-2 underline-offset-4 transition ${active ? "bg-ice-soft text-ice-deep dark:bg-ice/20 dark:text-ice-bright" : "text-ink dark:text-white"}`}
                  >
                    {token}
                  </button>
                );
              })}
            </p>

            <div className="mt-5">
              <SearchInput
                id="vocab-search" label="Cari kandidat kosakata" value={query}
                onChange={setQuery} placeholder="Cari kata kandidat…"
              />
              <CategoryFilter
                title="Urutkan Kosakata" categories={[]}
                value="" onChange={() => undefined}
                countLabel={`${visible.length} kandidat · ${selected.size} dipilih`}
                sortOptions={[
                  { value: "skor", label: "Paling Layak Dipelajari" },
                  { value: "az", label: "A–Z" },
                  { value: "sering", label: "Paling Sering Muncul" },
                  { value: "jarang", label: "Paling Jarang Muncul" },
                ]}
                sortValue={sort} onSortChange={setSort}
              />
            </div>
            <RowList label="Kandidat kosakata" emptyText="Kandidat tidak ditemukan. Coba kata lain.">
              {visible.map((candidate) => (
                <li key={candidate.word}>
                  <label className="flex min-h-[52px] cursor-pointer items-center gap-3 px-4 py-2.5 transition hover:bg-ice-soft/60 dark:hover:bg-ice/10">
                    <input
                      type="checkbox"
                      checked={selected.has(candidate.word)}
                      onChange={() => toggle(candidate.word)}
                      className="h-5 w-5 shrink-0 accent-[var(--ice,#4a90c4)]"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-ink dark:text-white">
                        {candidate.word}
                      </span>
                      <span className="block truncate text-[12px] text-ink/50 dark:text-white/50">
                        {candidate.context}
                      </span>
                    </span>
                    <span className="shrink-0 text-[12px] font-semibold tabular-nums text-ink/50 dark:text-white/50">
                      {`${candidate.count}× · skor ${candidate.score}`}
                    </span>
                  </label>
                </li>
              ))}
            </RowList>

            {selected.size ? (
              <div className="mt-5">
                <h2 className="text-sm font-bold">{`Simpan ${selected.size} Kata ke Flashcard`}</h2>
                <p className="mt-1 text-[13px] leading-5 text-ink/55 dark:text-white/55">
                  Isi arti tiap kata, lalu simpan satu per satu. Arti kosong akan
                  dibuka form kecil oleh tombol simpan.
                </p>
                <ul className="mt-3 max-h-[480px] space-y-3 overflow-y-auto overscroll-contain pr-1">
                  {[...selected].map((word) => {
                    const candidate = byWord.get(word);
                    return (
                      <li key={word} className="rounded-[16px] border border-ink/10 px-4 py-3.5 dark:border-white/10">
                        <p className="font-reader text-lg font-bold">{word}</p>
                        {candidate?.context ? (
                          <p className="mt-0.5 text-[13px] leading-5 text-ink/60 dark:text-white/60">
                            {candidate.context}
                          </p>
                        ) : null}
                        <div className="mt-2.5 flex flex-wrap items-center gap-2">
                          <label className="sr-only" htmlFor={`vocab-meaning-${word}`}>
                            {`Arti ${word}`}
                          </label>
                          <input
                            id={`vocab-meaning-${word}`} type="text"
                            value={meanings[word] ?? ""}
                            onChange={(e) => setMeanings((prev) => ({ ...prev, [word]: e.target.value }))}
                            placeholder="Arti kata ini…"
                            className="aks-input mt-0 min-w-0 flex-1"
                          />
                          <SaveToFlashcardButton
                            language={lang} word={word}
                            meaning={meanings[word] ?? ""}
                            example={candidate?.context}
                            source="kamus"
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
        <Attribution />
      </div>
    </section>
  );
}

/* ============================================================
 * 6. kuis-pemahaman-teks
 * ============================================================ */

export function KuisPemahamanTeksSection() {
  const { user } = useAuth();
  const [text, setText] = useState("");
  const [sampleId, setSampleId] = useState("");
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [answers, setAnswers] = useState<(number | null)[]>([]);
  const [checked, setChecked] = useState(false);
  const [resultOpen, setResultOpen] = useState(false);
  const [error, setError] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiReply, setAiReply] = useState("");
  const [aiNote, setAiNote] = useState("");
  const [aiPopup, setAiPopup] = useState(false);

  function loadSample(id: string) {
    setSampleId(id);
    const work = KLASIK.find((w) => w.id === id);
    if (work) setText([work.excerpt, ...work.lines].join("\n\n"));
  }

  function build() {
    if (countWordsH(text) < 40) {
      setError("Tempel teks minimal 40 kata (beberapa kalimat) dulu.");
      return;
    }
    const quiz = generateQuiz(text, 8);
    if (quiz.length < 3) {
      setError("Teks ini belum cukup kaya buat kuis cepat. Tambah kalimat dengan nama, angka, atau kata sebab-akibat.");
      setQuestions([]);
      return;
    }
    setError("");
    setQuestions(quiz);
    setAnswers(quiz.map(() => null));
    setChecked(false);
    setResultOpen(false);
  }

  async function askAi() {
    if (aiBusy || countWordsH(text) < 40) {
      if (countWordsH(text) < 40) setError("Tempel teks minimal 40 kata dulu.");
      return;
    }
    setAiBusy(true);
    setAiNote("");
    try {
      const result = await sendAkspenAiChat(
        `Buat 5 soal pilihan ganda pemahaman teks berikut dalam bahasa Indonesia. ` +
        `Tiap soal: pertanyaan, 4 pilihan (A-D), lalu kunci jawaban dan penjelasan singkat di baris terpisah. ` +
        `Soal hanya boleh berdasarkan isi teks, jangan menambah fakta luar.\n\n${text.slice(0, 8000)}`,
      );
      setAiReply(result.reply);
      setAiPopup(true);
      if (result.remaining !== null) {
        setAiNote(`Sisa jatah AI hari ini: ${result.remaining}.`);
      }
    } catch {
      setAiNote("AI belum bisa dipakai (jatah habis atau layanan sedang gangguan). Kuis cepat tetap bisa dipakai.");
    } finally {
      setAiBusy(false);
    }
  }

  const score = quizScore(questions, answers);
  const allAnswered = questions.length > 0 && answers.every((a) => a !== null);

  return (
    <section aria-labelledby="kuis-pemahaman-teks-title" className="scroll-mt-24">
      <SectionHeader
        id="kuis-pemahaman-teks-title"
        title="Kuis Pemahaman Teks"
        sub="Ubah teks bacaanmu atau cuplikan klasik menjadi kuis: rumpang, detail, benar-salah, sebab-akibat,."
      />
      <div className="aks-card aks-card-pad mt-4">
        <div>
          <label className="aks-label" htmlFor="kuis-sample">Contoh teks klasik (domain publik)</label>
          <select
            id="kuis-sample" value={sampleId}
            onChange={(e) => loadSample(e.target.value)}
            className="aks-input w-full"
          >
            <option value="">Pilih cuplikan klasik…</option>
            {KLASIK.map((work) => (
              <option key={work.id} value={work.id}>
                {`${work.title} — ${work.author}`}
              </option>
            ))}
          </select>
        </div>
        <div className="mt-4">
          <TextField
            id="kuis-text" label="Teks bacaan" value={text}
            onChange={setText} rows={8}
            placeholder="Tempel teks bacaanmu di sini…"
          />
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className="aks-btn-primary" onClick={build}>
            Buat Kuis
          </button>
          {user ? (
            <button
              type="button" disabled={aiBusy}
              onClick={() => void askAi()}
              className="aks-btn-secondary disabled:opacity-50"
            >
              {aiBusy ? "Meminta Soal…" : "Minta Soal Tambahan AI"}
            </button>
          ) : null}
        </div>
        <p className="mt-2 text-[13px] leading-5 text-ink/55 dark:text-white/55">
          {user
            ? "Kuis cepat gratis, tanpa memakai jatah AI. Soal AI memakai batas harian yang sama dengan Tanya AI."
            : "Kuis cepat bisa dipakai tanpa masuk. Soal tambahan AI perlu masuk dulu."}
        </p>
        {error ? (
          <p role="alert" className="mt-3 rounded-[16px] bg-red-500/10 px-4 py-3 text-sm font-semibold leading-6 text-red-800 dark:text-red-200">
            {error}
          </p>
        ) : null}
        {aiNote && !aiPopup ? (
          <p role="status" className="mt-3 text-sm font-semibold leading-6 text-ink/75 dark:text-white/75">{aiNote}</p>
        ) : null}

        {questions.length ? (
          <div className="mt-6 border-t border-ink/10 pt-5 dark:border-white/10" aria-live="polite">
            <ol className="space-y-5">
              {questions.map((question, qi) => (
                <li key={question.id}>
                  <p className="text-[11px] font-bold uppercase tracking-wide text-ice-deep dark:text-ice-bright">
                    {`Soal ${qi + 1} · ${question.type}`}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-sm font-semibold leading-7 text-ink dark:text-white">
                    {question.prompt}
                  </p>
                  <div className="mt-2 grid gap-1.5" role="radiogroup" aria-label={`Pilihan soal ${qi + 1}`}>
                    {question.options.map((option, oi) => {
                      const active = answers[qi] === oi;
                      // Hasil benar/salah + penjelasan hanya di popup
                      // hasil akhir; sesi soal di halaman netral.
                      const tone = active
                        ? "border-ice bg-ice-soft dark:border-ice/60 dark:bg-ice/15"
                        : "border-ink/10 hover:border-ink/30 dark:border-white/10 dark:hover:border-white/30";
                      return (
                        <button
                          key={oi} type="button" role="radio" aria-checked={active}
                          disabled={checked}
                          onClick={() => setAnswers((prev) => prev.map((a, i) => (i === qi ? oi : a)))}
                          className={`min-h-[44px] rounded-[14px] border px-3.5 py-2.5 text-left text-sm font-semibold leading-6 transition ${tone}`}
                        >
                          {`${"ABCD"[oi]}. ${option}`}
                        </button>
                      );
                    })}
                  </div>
                </li>
              ))}
            </ol>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              {!checked ? (
                <button
                  type="button" disabled={!allAnswered}
                  onClick={() => { setChecked(true); setResultOpen(true); }}
                  className="aks-btn-primary disabled:opacity-50"
                >
                  {allAnswered ? "Periksa Jawaban" : `Jawab Semua Dulu (${answers.filter((a) => a !== null).length}/${questions.length})`}
                </button>
              ) : (
                <>
                  <button type="button" className="aks-btn-primary" onClick={() => setResultOpen(true)}>
                    Lihat Hasil Kuis
                  </button>
                  <button type="button" className="aks-btn-secondary" onClick={build}>
                    Buat Kuis Lagi
                  </button>
                </>
              )}
            </div>
          </div>
        ) : null}
        <Attribution />
      </div>

      {checked && resultOpen ? (
        <DictionaryPopup eyebrow="Hasil Akhir Kuis" title="Kuis Pemahaman Teks" onClose={() => setResultOpen(false)}>
          <p role="status" className="text-[28px] font-extrabold leading-none tabular-nums text-ice-deep dark:text-ice-bright">
            {`${score.correct}/${score.total}`}
            <span className="ml-2 text-base font-bold text-ink/60 dark:text-white/60">{`(${score.pct}%)`}</span>
          </p>
          <ol className="mt-4 space-y-4">
            {questions.map((question, qi) => {
              const mine = answers[qi];
              const benar = mine === question.answerIndex;
              return (
                <li key={question.id} className="rounded-[16px] bg-ink/[0.035] px-4 py-3.5 dark:bg-white/[0.05]">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-ice-deep dark:text-ice-bright">
                    {`Soal ${qi + 1} · ${question.type} · ${benar ? "Benar ✓" : "Salah ✗"}`}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-sm font-semibold leading-6 text-ink dark:text-white">
                    {question.prompt}
                  </p>
                  <p className="mt-1.5 text-sm leading-6 text-ink/75 dark:text-white/75">
                    {`Jawabanmu: ${mine === null ? "—" : `${"ABCD"[mine]}. ${question.options[mine]}`}`}
                  </p>
                  {!benar ? (
                    <p className="text-sm font-semibold leading-6 text-emerald-700 dark:text-emerald-300">
                      {`Kunci: ${"ABCD"[question.answerIndex]}. ${question.options[question.answerIndex]}`}
                    </p>
                  ) : null}
                  <p className="mt-1 text-[13px] leading-6 text-ink/65 dark:text-white/65">
                    {question.explanation}
                  </p>
                </li>
              );
            })}
          </ol>
          <button type="button" className="aks-btn-secondary mt-4 w-full" onClick={build}>
            Buat Kuis Lagi
          </button>
        </DictionaryPopup>
      ) : null}

      {aiReply && aiPopup ? (
        <AiResultPopup
          eyebrow="Soal Tambahan AI"
          title="Kuis Pemahaman Teks"
          note={aiNote}
          onClose={() => setAiPopup(false)}
        >
          <div className="rounded-[16px] bg-ink/[0.035] px-4 py-3.5 text-sm leading-6 text-ink/85 dark:bg-white/[0.05] dark:text-white/85">
            <CleanAiText text={aiReply} />
          </div>
          <div className="mt-4">
            <CopyButton text={aiReply} label="Salin Soal AI" />
          </div>
        </AiResultPopup>
      ) : null}
    </section>
  );
}

/* ============================================================
 * 7. false-friends-phrasal-irregular
 * ============================================================ */

export function FalseFriendsPhrasalIrregularSection() {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [level, setLevel] = useState("");
  const [sort, setSort] = useState("az");
  const [picked, setPicked] = useState<EnglishEntry | null>(null);
  const rows = useMemo(
    () => filterEnglishSet(query, kind, level, sort as "az" | "level"),
    [query, kind, level, sort],
  );

  return (
    <section aria-labelledby="false-friends-phrasal-irregular-title" className="scroll-mt-24">
      <SectionHeader
        id="false-friends-phrasal-irregular-title"
        title="False Friends, Phrasal & Irregular Verbs"
        sub="Kata Inggris yang menipu pembaca Indonesia, frasa kerja yang artinya tak bisa ditebak, dan kata kerja."
      />
      <div className="aks-card aks-card-pad mt-4">
        <SearchInput
          id="english-search" label="Cari kata Inggris" value={query}
          onChange={setQuery} placeholder="Cari kata, arti, atau contoh…"
        />
        <CategoryFilter
          title="Filter Kelompok Kata" categories={ENGLISH_KINDS}
          value={kind} onChange={setKind}
          countLabel={`${rows.length} entri`}
          sortOptions={[
            { value: "az", label: "A–Z" },
            { value: "level", label: "Level CEFR" },
          ]}
          sortValue={sort} onSortChange={setSort}
          filterLabel="Kelompok" allLabel="Semua Kelompok"
        />
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Filter level CEFR">
          {["", ...ENGLISH_LEVELS].map((value) => (
            <button
              key={value || "semua"} type="button"
              aria-pressed={level === value}
              onClick={() => setLevel(value)}
              className={level === value ? "aks-btn-secondary aks-btn-sm !border-ice !bg-ice-soft font-extrabold text-ice-deep dark:!bg-ice/20 dark:text-ice-bright" : "aks-btn-secondary aks-btn-sm"}
            >
              {value || "Semua Level"}
            </button>
          ))}
        </div>
        <RowList label="Daftar false friends, phrasal verbs, dan irregular verbs" emptyText="Entri tidak ditemukan. Coba kata lain atau filter Semua.">
          {rows.map((entry) => (
            <RowButton
              key={entry.id} title={entry.head}
              meta={`${entry.kind === "False Friends" ? "False Friend" : entry.kind === "Phrasal Verbs" ? "Phrasal" : "Irregular"} · ${entry.level}`}
              onClick={() => setPicked(entry)}
            />
          ))}
        </RowList>
        <Attribution />
      </div>

      {picked ? (
        <DictionaryPopup
          eyebrow={`${picked.kind} · ${picked.level}`}
          title={picked.head}
          onClose={() => setPicked(null)}
        >
          <p className="text-sm font-bold text-ice-deep dark:text-ice-bright">{picked.forms}</p>
          <p className="mt-2 text-base font-bold leading-7 text-ink dark:text-white">{picked.meaning}</p>
          <p className="mt-2 text-sm leading-6 text-ink/70 dark:text-white/70">
            <strong className="text-ink dark:text-white">Jebakan: </strong>
            {picked.trap}
          </p>
          <div className="mt-3 rounded-[16px] bg-ink/[0.035] px-4 py-3.5 dark:bg-white/[0.05]">
            <p className="font-reader text-[15px] leading-7 text-ink/90 dark:text-white/90">{picked.example}</p>
            <p className="mt-1 text-sm leading-6 text-ink/65 dark:text-white/65">{picked.exampleId}</p>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <SaveToFlashcardButton
              language="en" word={picked.head} meaning={picked.meaning}
              example={picked.example} source="kamus"
            />
            <CopyButton text={`${picked.head} (${picked.forms}) = ${picked.meaning}. ${picked.example}`} />
          </div>
        </DictionaryPopup>
      ) : null}
    </section>
  );
}

/* ============================================================
 * 8. alfabet-aksara-transliterasi
 * ============================================================ */

const TRANSLITERATION_MODES: { value: TransliterationMode; label: string; placeholder: string }[] = [
  { value: "ke-latin", label: "Aksara Lain → Latin", placeholder: "Tempel teks Kiril/Yunani/Arab/Ibrani/kana/hangul/Devanagari/Jawa…" },
  { value: "latin-ke-kiril", label: "Latin → Kiril", placeholder: "Tulis bunyi Latin, mis. privet mir" },
  { value: "latin-ke-yunani", label: "Latin → Yunani", placeholder: "Tulis bunyi Latin, mis. kalimera" },
  { value: "latin-ke-hiragana", label: "Latin → Hiragana", placeholder: "Tulis suku kata, mis. arigatou" },
  { value: "latin-ke-katakana", label: "Latin → Katakana", placeholder: "Tulis suku kata, mis. koohii" },
];


/** Dataset panel aksara + bahasa daerah: jelajah/cari server,
 *  muat bertahap, filter bahasa/kategori dari detail panel.
 *  Panel mati = entri aksara lokal tampil sebagai fallback. */
function BahasaDaerahAksaraPanel() {
  const [query, setQuery] = useState("");
  const [language, setLanguage] = useState("");
  const [selected, setSelected] = useState<DisplayEntry | null>(null);
  const panel = usePanelEntries(["aksara", "bahasa-daerah"], query);

  const categories = useMemo(
    () => [...new Set([
      ...panel.entries.map((e) => e.language || e.category).filter(Boolean),
      ...SCRIPTS.map((info) => info.name),
    ])],
    [panel.entries],
  );
  const visible = useMemo(() => {
    const fromPanel = panel.entries
      .map((e) => panelToDisplay(e, e.type === "aksara" ? "Aksara" : "Bahasa Daerah"))
      .filter((e) => !language || e.category === language);
    // Jelajah saat panel aktif: daftar panel saja biar
    // pagination tidak tertimbun ratusan huruf lokal (grid
    // aksara lokal tetap ada di atas). Cari/panel mati:
    // entri lokal ikut tampil sebagai fallback.
    const lokal: DisplayEntry[] = (panel.panelActive && !query.trim()
      ? []
      : filterScriptEntries(query, ""))
      .filter((e) => !language || e.script === language)
      .map((e) => ({
        key: `lokal-${e.script}-${e.char}`,
        term: e.char,
        category: e.script,
        meaning: `${e.name} · bunyi: ${e.sound}`,
        example: e.example,
        detail: "",
        source: "",
        license: "",
        origin: "lokal",
      }));
    // Kata bahasa daerah sama boleh beda bahasa: dedupe
    // istilah+kategori, bukan istilah saja.
    return mergeDisplayEntries(
      [fromPanel, lokal],
      (e) => `${e.term.toLowerCase()}|${e.category.toLowerCase()}`,
    );
  }, [panel.entries, panel.panelActive, query, language]);

  return (
    <div className="aks-card aks-card-pad mt-4">
      <h2 className="text-base font-bold">Bahasa Daerah & Aksara Nusantara</h2>
      <p className="mt-1 text-sm leading-6 text-ink/65 dark:text-white/65">
        Kata dan aksara bahasa daerah: makna, bahasa asal, dan contohnya.
      </p>
      <div className="mt-3">
        <SearchInput
          id="bahasa-daerah-search" label="Cari bahasa daerah dan aksara"
          value={query} onChange={setQuery}
          placeholder="Cari kata daerah, mis. mangan, wilujeng…"
        />
      </div>
      <CategoryFilter
        title="Filter Bahasa Daerah & Aksara"
        categories={categories}
        value={language}
        onChange={setLanguage}
        countLabel={panel.panelActive ? `${panel.total} entri` : `${visible.length} entri`}
        filterLabel="Bahasa / Aksara"
        allLabel="Semua Bahasa"
      />
      <EntryList
        entries={visible}
        emptyText="Entri tidak ditemukan. Coba kata lain atau lepas filter bahasa."
        hasMore={panel.hasMore}
        loadingMore={panel.loadingMore}
        onLoadMore={panel.loadMore}
        resetKey={`${query}|${language}`}
        metaOf={(e) => e.category}
        onPick={setSelected}
      />
      {selected ? (
        <EntryPopup
          eyebrow={selected.category}
          entry={selected}
          onClose={() => setSelected(null)}
        />
      ) : null}
    </div>
  );
}

export function AlfabetAksaraTransliterasiSection() {
  const [query, setQuery] = useState("");
  const [script, setScript] = useState("Latin Berdiakritik");
  const [picked, setPicked] = useState<ScriptEntry | null>(null);
  const [mode, setMode] = useState<TransliterationMode>("ke-latin");
  const [source, setSource] = useState("");
  const [output, setOutput] = useState("");
  const [outputOpen, setOutputOpen] = useState(false);

  const entries = useMemo(() => filterScriptEntries(query, script), [query, script]);
  const scriptInfo = SCRIPTS.find((s) => s.name === script);
  const modeInfo = TRANSLITERATION_MODES.find((m) => m.value === mode);

  return (
    <section aria-labelledby="alfabet-aksara-transliterasi-title" className="scroll-mt-24">
      <SectionHeader
        id="alfabet-aksara-transliterasi-title"
        title="Alfabet, Aksara & Transliterasi"
        sub="Subset huruf dasar sepuluh aksara dalam teks: Latin berdiakritik, Kiril, Yunani, Arab, Ibrani,."
      />
      <div className="aks-card aks-card-pad mt-4">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Pilihan aksara">
          {SCRIPTS.map((info) => (
            <button
              key={info.name} type="button"
              aria-pressed={script === info.name}
              onClick={() => setScript(info.name)}
              className={script === info.name ? "aks-btn-secondary aks-btn-sm !border-ice !bg-ice-soft font-extrabold text-ice-deep dark:!bg-ice/20 dark:text-ice-bright" : "aks-btn-secondary aks-btn-sm"}
            >
              {info.name}
            </button>
          ))}
        </div>
        {scriptInfo ? (
          <p className="mt-3 text-[13px] font-semibold text-ink/55 dark:text-white/55">
            {`${scriptInfo.language} · arah tulis ${scriptInfo.direction}`}
          </p>
        ) : null}
        <div className="mt-3">
          <SearchInput
            id="script-search" label="Cari huruf" value={query}
            onChange={setQuery} placeholder="Cari huruf, nama, atau bunyi…"
          />
        </div>
        <p role="status" className="mt-2 text-[13px] font-semibold tabular-nums text-ink/55 dark:text-white/55">
          {`${entries.length} huruf`}
        </p>
        {entries.length ? (
          <ul
            aria-label={`Huruf ${script}`}
            data-scroll-box
            className="mt-2 grid max-h-[420px] grid-cols-4 gap-2 overflow-y-auto overscroll-contain pr-1 sm:grid-cols-6 lg:grid-cols-8"
          >
            {entries.map((entry) => (
              <li key={`${entry.script}-${entry.char}`}>
                <button
                  type="button"
                  onClick={() => setPicked(entry)}
                  aria-label={`${entry.char}, ${entry.name}, bunyi ${entry.sound}`}
                  className="flex min-h-[76px] w-full flex-col items-center justify-center gap-1 rounded-[16px] border border-ink/10 px-2 py-2.5 transition hover:border-ice hover:bg-ice-soft/60 dark:border-white/10 dark:hover:bg-ice/10"
                >
                  <span className="font-reader text-[26px] font-bold leading-none text-ink dark:text-white">
                    {entry.char}
                  </span>
                  <span className="max-w-full truncate text-[11px] font-bold text-ink/55 dark:text-white/55">
                    {entry.sound}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-8 text-center text-sm leading-6 text-ink/65 dark:text-white/65">
            Huruf tidak ditemukan di aksara ini. Coba kata lain.
          </p>
        )}

        <div className="mt-8 border-t border-ink/10 pt-5 dark:border-white/10">
          <h2 className="text-base font-bold">Transliterasi Teks</h2>
          <p className="mt-1 text-sm leading-6 text-ink/65 dark:text-white/65">
            Pendekatan bunyi buat belajar membaca, bukan ejaan baku. Arab dan
            Ibrani tanpa tanda vokal hasilnya kerangka konsonan.
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Arah transliterasi">
            {TRANSLITERATION_MODES.map((item) => (
              <button
                key={item.value} type="button"
                aria-pressed={mode === item.value}
                onClick={() => setMode(item.value)}
                className={mode === item.value ? "aks-btn-secondary aks-btn-sm !border-ice !bg-ice-soft font-extrabold text-ice-deep dark:!bg-ice/20 dark:text-ice-bright" : "aks-btn-secondary aks-btn-sm"}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="mt-4">
            <TextField
              id="transliteration-source" label="Teks asal" value={source}
              onChange={setSource} rows={4}
              placeholder={modeInfo?.placeholder ?? ""}
              hint={`${source.length} karakter`}
            />
          </div>
          <div className="mt-3">
            <button
              type="button" className="aks-btn-primary"
              onClick={() => { setOutput(transliterate(source, mode)); setOutputOpen(true); }}
            >
              Transliterasikan
            </button>
          </div>
          {output && !outputOpen ? (
            <button type="button" className="aks-btn-ghost mt-3" onClick={() => setOutputOpen(true)}>
              Lihat Hasil Transliterasi
            </button>
          ) : null}
          {output && outputOpen ? (
            <DictionaryPopup
              eyebrow={`Transliterasi · ${modeInfo?.label ?? ""}`}
              title="Hasil Transliterasi"
              onClose={() => setOutputOpen(false)}
            >
              <p className="whitespace-pre-wrap break-words font-reader text-lg leading-8 text-ink dark:text-white">
                {output}
              </p>
              <div className="mt-4">
                <CopyButton text={output} label="Salin Hasil" />
              </div>
            </DictionaryPopup>
          ) : null}
        </div>
        <Attribution />
      </div>
      <BahasaDaerahAksaraPanel />

      {picked ? (
        <DictionaryPopup
          eyebrow={`${picked.script} · ${scriptInfo?.language ?? ""}`}
          title={picked.char}
          onClose={() => setPicked(null)}
        >
          <p className="text-base font-bold leading-7">
            {picked.name}
            <span className="text-ice-deep dark:text-ice-bright">{` · bunyi: ${picked.sound}`}</span>
          </p>
          {picked.example ? (
            <p className="mt-2 text-sm leading-6 text-ink/75 dark:text-white/75">{picked.example}</p>
          ) : null}
          {scriptInfo ? (
            <p className="mt-2 text-sm leading-6 text-ink/65 dark:text-white/65">
              {`Arah tulis ${scriptInfo.direction}. ${scriptInfo.note}`}
            </p>
          ) : null}
          <div className="mt-4">
            <CopyButton text={picked.char} label="Salin Huruf" />
          </div>
        </DictionaryPopup>
      ) : null}
    </section>
  );
}

/* ============================================================
 * 9. linimasa-sastra
 * ============================================================ */

export function LinimasaSastraSection() {
  const [query, setQuery] = useState("");
  const [region, setRegion] = useState("");
  const [type, setType] = useState("");
  const [sort, setSort] = useState("kronologis");
  const [picked, setPicked] = useState<TimelineEntry | null>(null);
  const rows = useMemo(
    () => filterTimeline(query, region, type, sort as "kronologis" | "terbaru" | "az"),
    [query, region, type, sort],
  );

  return (
    <section aria-labelledby="linimasa-sastra-title" className="scroll-mt-24">
      <SectionHeader
        id="linimasa-sastra-title"
        title="Linimasa Sastra"
        sub="Peristiwa sastra Indonesia dan dunia dalam urutan waktu: karya, penulis, gerakan sastra, dan lembaga."
      />
      <div className="aks-card aks-card-pad mt-4">
        <SearchInput
          id="timeline-search" label="Cari linimasa sastra" value={query}
          onChange={setQuery} placeholder="Cari karya, penulis, tahun…"
        />
        <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Filter wilayah">
          {["", "Indonesia", "Dunia"].map((value) => (
            <button
              key={value || "semua"} type="button"
              aria-pressed={region === value}
              onClick={() => setRegion(value)}
              className={region === value ? "aks-btn-secondary aks-btn-sm !border-ice !bg-ice-soft font-extrabold text-ice-deep dark:!bg-ice/20 dark:text-ice-bright" : "aks-btn-secondary aks-btn-sm"}
            >
              {value || "Indonesia + Dunia"}
            </button>
          ))}
        </div>
        <CategoryFilter
          title="Filter Linimasa Sastra" categories={TIMELINE_TYPES}
          value={type} onChange={setType}
          countLabel={`${rows.length} peristiwa`}
          sortOptions={[
            { value: "kronologis", label: "Kronologis" },
            { value: "terbaru", label: "Terbaru Dulu" },
            { value: "az", label: "A–Z" },
          ]}
          sortValue={sort} onSortChange={setSort}
          filterLabel="Jenis" allLabel="Semua Jenis"
        />

        {rows.length ? (
          <ol
            aria-label="Linimasa sastra"
            data-scroll-box
            className="relative mt-4 max-h-[560px] space-y-1 overflow-y-auto overscroll-contain pr-1"
          >
            {rows.map((entry) => (
              <li key={`${entry.year}-${entry.title}`} className="relative pl-[108px] sm:pl-32">
                <span
                  aria-hidden="true"
                  className="absolute left-[98px] top-0 h-full w-px bg-ink/10 dark:bg-white/10 sm:left-[118px]"
                />
                <span className="absolute left-0 top-3 w-[92px] text-right text-[12px] font-extrabold leading-4 tabular-nums text-ice-deep dark:text-ice-bright sm:w-28 sm:text-[13px]">
                  {entry.yearLabel}
                </span>
                <span
                  aria-hidden="true"
                  className="absolute left-[94px] top-[18px] h-2.5 w-2.5 rounded-full bg-ice ring-4 ring-ice-soft dark:ring-ice/15 sm:left-[114px]"
                />
                <button
                  type="button"
                  onClick={() => setPicked(entry)}
                  className="block min-h-[52px] w-full rounded-[16px] px-3.5 py-2.5 text-left transition hover:bg-ice-soft/60 dark:hover:bg-ice/10"
                >
                  <span className="block text-sm font-bold leading-6 text-ink dark:text-white">
                    {entry.title}
                  </span>
                  <span className="block text-[12px] font-semibold leading-5 text-ink/55 dark:text-white/55">
                    {`${entry.region} · ${entry.era} · ${entry.figure}`}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        ) : (
          <p className="py-8 text-center text-sm leading-6 text-ink/65 dark:text-white/65">
            Peristiwa tidak ditemukan. Coba kata lain atau filter Semua.
          </p>
        )}
        <Attribution />
      </div>

      {picked ? (
        <DictionaryPopup
          eyebrow={`${picked.region} · ${picked.era} · ${picked.type}`}
          title={picked.title}
          onClose={() => setPicked(null)}
        >
          <p className="text-sm font-bold text-ice-deep dark:text-ice-bright">
            {`${picked.yearLabel} · ${picked.figure}`}
          </p>
          <p className="mt-2 text-sm leading-7 text-ink/85 dark:text-white/85">{picked.note}</p>
          <div className="mt-4">
            <CopyButton
              text={`${picked.yearLabel} — ${picked.title} (${picked.figure}). ${picked.note}`}
              label="Salin Catatan"
            />
          </div>
        </DictionaryPopup>
      ) : null}
    </section>
  );
}

/* ============================================================
 * 10. close-reading-klasik
 * ============================================================ */

const CLOSE_STORAGE = "akspen-area-h-close-reading";

export function CloseReadingKlasikSection() {
  const [query, setQuery] = useState("");
  const [genre, setGenre] = useState("");
  const [sort, setSort] = useState("az");
  const [work, setWork] = useState<KlasikWork | null>(null);
  const [annotations, setAnnotations] = useState<CloseAnnotation[]>([]);
  const [activeSentence, setActiveSentence] = useState<number | null>(null);
  const [kind, setKind] = useState<AnnotationKind>("Diksi");
  const [note, setNote] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [detailOpen, setDetailOpen] = useState(false);

  useEffect(() => {
    try {
      setAnnotations(parseAnnotations(window.localStorage.getItem(CLOSE_STORAGE)));
    } catch {
      setAnnotations([]);
    }
  }, []);

  const works = useMemo(() => filterKlasik(query, genre, sort as "az" | "penulis" | "tahun"), [query, genre, sort]);
  const fullText = work ? [work.excerpt, ...work.lines].join(" ") : "";
  const sentences = useMemo(() => splitSentences(fullText), [fullText]);
  const stats = useMemo(() => closeReadingStats(fullText), [fullText]);
  const ownAnnotations = work
    ? annotations.filter((a) => a.workId === work.id)
    : [];

  function persist(next: CloseAnnotation[]) {
    setAnnotations(next);
    try {
      window.localStorage.setItem(CLOSE_STORAGE, JSON.stringify(next));
    } catch {
      // Penyimpanan browser penuh/ditolak: catatan tetap tampil sesi ini.
    }
  }

  function pickWork(next: KlasikWork) {
    setWork(next);
    setDetailOpen(true);
    setActiveSentence(null);
    setNote("");
    setEditingId(null);
    setMessage("");
  }

  function saveAnnotation() {
    if (!work || activeSentence === null || !note.trim()) return;
    if (editingId) {
      persist(annotations.map((a) =>
        a.id === editingId ? { ...a, kind, note: note.trim() } : a,
      ));
      setMessage("Anotasi diperbarui dan tersimpan di browser ini.");
    } else {
      persist([
        ...annotations,
        {
          id: `${Date.now()}-${annotations.length}`,
          workId: work.id,
          sentenceIndex: activeSentence,
          quote: sentences[activeSentence] ?? "",
          kind,
          note: note.trim(),
          createdAt: new Date().toISOString(),
        },
      ]);
      setMessage("Anotasi tersimpan di browser ini.");
    }
    setNote("");
    setEditingId(null);
  }

  const prompt = CLOSE_READING_PROMPTS.find((p) => p.kind === kind)?.prompt;

  return (
    <section aria-labelledby="close-reading-klasik-title" className="scroll-mt-24">
      <SectionHeader
        id="close-reading-klasik-title"
        title="Close Reading Teks Klasik"
        sub="Baca cuplikan pendek karya domain publik kalimat demi kalimat, tandai diksi, citraan, majas,."
      />
      <div className="aks-card aks-card-pad mt-4">
        <SearchInput
          id="close-search" label="Cari karya klasik" value={query}
          onChange={setQuery} placeholder="Cari judul atau penulis klasik…"
        />
        <CategoryFilter
          title="Filter Karya Klasik" categories={KLASIK_GENRES}
          value={genre} onChange={setGenre}
          countLabel={`${works.length} karya`}
          sortOptions={[
            { value: "az", label: "Judul A–Z" },
            { value: "penulis", label: "Penulis A–Z" },
            { value: "tahun", label: "Tahun Terbit" },
          ]}
          sortValue={sort} onSortChange={setSort}
          filterLabel="Genre" allLabel="Semua Genre"
        />
        <RowList label="Daftar karya klasik" emptyText="Karya tidak ditemukan. Coba kata lain atau genre Semua.">
          {works.map((item) => (
            <RowButton
              key={item.id}
              title={item.title}
              meta={`${item.author} · ${item.year}`}
              onClick={() => pickWork(item)}
            />
          ))}
        </RowList>

        {work ? (
          <div className="mt-6 border-t border-ink/10 pt-5 dark:border-white/10" aria-live="polite">
            <h2 className="font-reader text-[24px] font-bold leading-tight">{work.title}</h2>
            <p className="mt-1 text-sm font-semibold text-ink/60 dark:text-white/60">
              {`${work.author} · ${work.year} · ${work.language} · ${work.genre}`}
            </p>
            <button type="button" className="aks-btn-ghost aks-btn-sm mt-2" onClick={() => setDetailOpen(true)}>
              Lihat Detail &amp; Statistik Karya
            </button>

            <h3 className="mt-5 text-sm font-bold">Klik Kalimat buat Menganotasi</h3>
            <div className="mt-2 space-y-1.5">
              {sentences.map((sentence, index) => {
                const count = ownAnnotations.filter((a) => a.sentenceIndex === index).length;
                const active = activeSentence === index;
                return (
                  <button
                    key={index} type="button" aria-pressed={active}
                    onClick={() => {
                      setActiveSentence(active ? null : index);
                      setEditingId(null);
                      setNote("");
                    }}
                    className={`block w-full rounded-[14px] border px-3.5 py-2.5 text-left font-reader text-[15px] leading-7 transition ${active ? "border-ice bg-ice-soft dark:border-ice/60 dark:bg-ice/15" : "border-ink/10 hover:border-ink/30 dark:border-white/10 dark:hover:border-white/30"}`}
                  >
                    {sentence}
                    {count ? (
                      <span className="ml-2 rounded-full bg-ice px-2 py-0.5 align-middle font-sans text-[11px] font-bold text-white">
                        {`${count} catatan`}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[12px] leading-5 text-ink/45 dark:text-white/45">
              {work.attribution}
            </p>

            {activeSentence !== null ? (
              <div className="mt-5 rounded-[16px] border border-ink/10 px-4 py-3.5 dark:border-white/10">
                <h3 className="text-sm font-bold">
                  {editingId ? "Ubah Anotasi" : "Anotasi Kalimat Ini"}
                </h3>
                <div className="mt-2.5 flex flex-wrap gap-1.5" role="group" aria-label="Jenis anotasi">
                  {ANNOTATION_KINDS.map((value) => (
                    <button
                      key={value} type="button"
                      aria-pressed={kind === value}
                      onClick={() => setKind(value)}
                      className={kind === value ? "aks-btn-secondary aks-btn-sm !border-ice !bg-ice-soft font-extrabold text-ice-deep dark:!bg-ice/20 dark:text-ice-bright" : "aks-btn-secondary aks-btn-sm"}
                    >
                      {value}
                    </button>
                  ))}
                </div>
                {prompt ? (
                  <p className="mt-2.5 text-[13px] leading-6 text-ink/60 dark:text-white/60">{prompt}</p>
                ) : null}
                <label className="sr-only" htmlFor="close-note">Catatan anotasi</label>
                <textarea
                  id="close-note" value={note} rows={3} maxLength={2000}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Tulis pengamatanmu tentang kalimat ini…"
                  className="aks-input w-full resize-y leading-7"
                />
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button" disabled={!note.trim()}
                    onClick={saveAnnotation}
                    className="aks-btn-primary disabled:opacity-50"
                  >
                    {editingId ? "Simpan Perubahan" : "Simpan Anotasi"}
                  </button>
                  <button
                    type="button" className="aks-btn-ghost"
                    onClick={() => { setActiveSentence(null); setEditingId(null); setNote(""); }}
                  >
                    Batal
                  </button>
                </div>
              </div>
            ) : null}
            {message ? (
              <p role="status" className="mt-3 text-sm font-semibold leading-6 text-emerald-700 dark:text-emerald-300">
                {message}
              </p>
            ) : null}

            {ownAnnotations.length ? (
              <div className="mt-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-sm font-bold">Anotasiku di Karya Ini</h3>
                  <CopyButton
                    text={annotationExport(work.title, work.author, ownAnnotations)}
                    label="Salin Semua Catatan"
                  />
                </div>
                <ul className="mt-3 max-h-[480px] space-y-2.5 overflow-y-auto overscroll-contain pr-1">
                  {ownAnnotations
                    .slice()
                    .sort((a, b) => a.sentenceIndex - b.sentenceIndex)
                    .map((annotation) => (
                      <li key={annotation.id} className="rounded-[16px] bg-ink/[0.035] px-4 py-3.5 dark:bg-white/[0.05]">
                        <p className="text-[11px] font-bold uppercase tracking-wide text-ice-deep dark:text-ice-bright">
                          {annotation.kind}
                        </p>
                        <p className="mt-1 font-reader text-[15px] italic leading-7 text-ink/85 dark:text-white/85">
                          {`"${annotation.quote}"`}
                        </p>
                        <p className="mt-1 text-sm leading-6 text-ink/80 dark:text-white/80">
                          {annotation.note}
                        </p>
                        <div className="mt-2.5 flex flex-wrap gap-2">
                          <button
                            type="button" className="aks-btn-secondary aks-btn-sm"
                            onClick={() => {
                              setActiveSentence(annotation.sentenceIndex);
                              setKind(annotation.kind);
                              setNote(annotation.note);
                              setEditingId(annotation.id);
                            }}
                          >
                            Ubah
                          </button>
                          <button
                            type="button" className="aks-btn-ghost aks-btn-sm"
                            onClick={() => persist(annotations.filter((a) => a.id !== annotation.id))}
                          >
                            Hapus
                          </button>
                        </div>
                      </li>
                    ))}
                </ul>
              </div>
            ) : (
              <p className="mt-5 text-sm leading-6 text-ink/60 dark:text-white/60">
                Belum ada anotasi di karya ini. Klik satu kalimat di atas buat mulai.
              </p>
            )}
          </div>
        ) : (
          <p className="mt-5 text-sm leading-6 text-ink/60 dark:text-white/60">
            Pilih satu karya dari daftar buat mulai membaca dekat.
          </p>
        )}
        <Attribution />
      </div>

      {work && detailOpen ? (
        <DictionaryPopup eyebrow={`Close Reading · ${work.genre}`} title={work.title} onClose={() => setDetailOpen(false)}>
          <p className="text-sm font-semibold text-ink/60 dark:text-white/60">
            {`${work.author} · ${work.year} · ${work.language} · ${work.genre}`}
          </p>
          <p className="mt-2 text-sm leading-6 text-ink/75 dark:text-white/75">{work.synopsis}</p>
          <div className="mt-4">
            <StatGrid stats={[
              ["Kalimat", String(stats.sentences)],
              ["Kata", String(stats.words)],
              ["Rata-rata Kalimat", `${stats.avgSentenceWords} kata`],
              ["Anotasiku", String(ownAnnotations.length)],
            ]} />
          </div>
          {stats.repeatedWords.length ? (
            <p className="mt-3 text-sm leading-6 text-ink/70 dark:text-white/70">
              <strong className="text-ink dark:text-white">{`Kata berulang: `}</strong>
              {stats.repeatedWords.map((w) => `${w.word} (${w.count}×)`).join(", ")}
            </p>
          ) : null}
          <p className="mt-3 text-[12px] leading-5 text-ink/45 dark:text-white/45">
            {work.attribution}
          </p>
          <p className="mt-2 text-[13px] leading-5 text-ink/55 dark:text-white/55">
            Tutup popup ini buat lanjut klik kalimat dan menganotasi di halaman.
          </p>
        </DictionaryPopup>
      ) : null}
    </section>
  );
}

/* ---------------- peta slug buat panel integrasi ---------------- */

export const AREA_H_TOOL_COMPONENTS: Record<AreaHSlug, () => ReactNode> = {
  "pacing-cliffhanger": () => <PacingCliffhangerSection />,
  "suara-tokoh-dialog": () => <SuaraTokohDialogSection />,
  "sinopsis-pitch-query": () => <SinopsisPitchQuerySection />,
  "riset-sitasi-pustaka": () => <RisetSitasiPustakaSection />,
  "kosakata-bacaan-flashcard": () => <KosakataBacaanFlashcardSection />,
  "kuis-pemahaman-teks": () => <KuisPemahamanTeksSection />,
  "false-friends-phrasal-irregular": () => <FalseFriendsPhrasalIrregularSection />,
  "alfabet-aksara-transliterasi": () => <AlfabetAksaraTransliterasiSection />,
  "linimasa-sastra": () => <LinimasaSastraSection />,
  "close-reading-klasik": () => <CloseReadingKlasikSection />,
};
