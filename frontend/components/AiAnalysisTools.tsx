"use client";

// Analisis Bab / Dialog / Narasi + Prompt Latihan: hitungan
// pasti lokal (kata, kalimat, porsi dialog), penilaian
// kualitatif AI provider panel admin (kuota bersama Tanya AI).
// AI gagal/kuota habis/tamu -> fallback analisis lokal tetap tampil.

import Link from "@/components/LocaleLink";
import { useEffect, useMemo, useRef, useState } from "react";
import { runAkspenAiTool, type AkspenAiToolKind } from "@/lib/akspenAi";
import { useAuth } from "@/lib/auth";
import { AiAnalysisCard, AiPromptCard, AiResultPopup } from "@/components/AiResultCard";
import { randomPracticePrompt, repeatedWords, textStats, type PracticePrompt } from "@/lib/toolsBelajar";

function Title({ id, children, sub }: { id: string; children: string; sub: string }) {
  return (
    <div>
      <h1 id={id} className="aks-section-title">{children}</h1>
      <span aria-hidden="true" className="mt-2 block h-[2px] w-14 rounded-full bg-ice" />
      <p className="mt-2.5 max-w-2xl text-sm leading-6 text-ink/65 dark:text-white/65">{sub}</p>
    </div>
  );
}

function localStats(text: string) {
  const stats = textStats(text);
  const dialogParts = text.match(/[“"][^”"]*[”"]/g) ?? [];
  const dialogWords = dialogParts.join(" ").trim()
    ? dialogParts.join(" ").trim().split(/\s+/).length : 0;
  const longSentences = text.split(/[.!?…]+/)
    .filter((s) => s.trim().split(/\s+/).filter(Boolean).length > 30).length;
  return {
    ...stats, longSentences,
    dialogPct: stats.words ? Math.min(100, Math.round((dialogWords / stats.words) * 100)) : 0,
    avgSentence: stats.sentences ? Math.round(stats.words / stats.sentences) : 0,
    repeats: repeatedWords(text).slice(0, 5),
  };
}

function localVerdict(kind: AkspenAiToolKind, s: ReturnType<typeof localStats>): string {
  const notes: string[] = [];
  if (kind === "dialog" && s.dialogPct < 15) notes.push("Porsi dialog kecil, adegan terasa diceritakan, bukan dimainkan.");
  if (kind === "dialog" && s.dialogPct > 70) notes.push("Dialog mendominasi, sisipkan aksi/deskripsi penanda suasana.");
  if (s.longSentences > 0) notes.push(`${s.longSentences} kalimat lebih dari 30 kata, coba pecah biar napasnya enak.`);
  if (s.avgSentence > 25) notes.push("Rata-rata kalimat panjang, ritme bisa terasa berat.");
  if (s.repeats.length) notes.push(`Kata berulang: ${s.repeats.map((r) => `${r.word} (${r.count}x)`).join(", ")}.`);
  if (!notes.length) notes.push("Secara hitungan lokal tidak ada masalah mencolok.");
  return notes.join(" ");
}

const TOOL_SLUG: Record<Exclude<AkspenAiToolKind, "prompt">, string> = {
  bab: "analisis-bab",
  dialog: "analisis-dialog",
  narasi: "analisis-narasi",
};

function AnalysisSection({ kind, title, sub, placeholder }: {
  kind: Exclude<AkspenAiToolKind, "prompt">; title: string; sub: string; placeholder: string;
}) {
  const { user } = useAuth();
  const [text, setText] = useState("");
  const [reply, setReply] = useState("");
  const [replyLocal, setReplyLocal] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [popupOpen, setPopupOpen] = useState(false);
  const stats = useMemo(() => localStats(text), [text]);

  // Teks tamu tidak hilang saat masuk: draf disimpan per tool
  // di sessionStorage (tab ini saja, bukan server/localStorage)
  // dan dipulihkan saat halaman tool dibuka lagi, termasuk
  // sesudah login yang balik ke tool ini lewat ?next=.
  const draftKey = `akspen-analisis-draf:${kind}`;
  const draftReady = useRef(false);
  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(draftKey);
      if (saved) setText(saved);
    } catch {
      // Penyimpanan diblokir: tool tetap jalan tanpa draf.
    }
    draftReady.current = true;
  }, [draftKey]);
  useEffect(() => {
    if (!draftReady.current) return;
    try {
      if (text) window.sessionStorage.setItem(draftKey, text);
      else window.sessionStorage.removeItem(draftKey);
    } catch {
      // Abaikan: draf hanya kenyamanan, bukan data wajib.
    }
  }, [draftKey, text]);

  async function analyze() {
    if (busy || stats.words < 10) return;
    setBusy(true); setNote(""); setReply(""); setPopupOpen(false);
    try {
      const r = await runAkspenAiTool(kind, text.slice(0, 12000));
      // Balasan AI kosong bukan hasil: perlakukan sebagai gagal
      // supaya analisis lokal tetap tampil, bukan diam saja.
      if (!r.reply.trim()) throw new Error("empty_reply");
      setReply(r.reply); setReplyLocal(false); setPopupOpen(true);
      const notes: string[] = [];
      if (text.length > 12000) {
        notes.push("Teks panjang: yang dinilai AI 12.000 karakter pertama.");
      }
      if (r.remaining !== null) notes.push(`Sisa kuota AI hari ini: ${r.remaining}.`);
      setNote(notes.join(" "));
    } catch {
      setNote("AI belum bisa dipakai (kuota habis / provider gagal). Ini analisis lokalnya:");
      setReply(localVerdict(kind, stats)); setReplyLocal(true); setPopupOpen(true);
    } finally { setBusy(false); }
  }

  return (
    <section aria-labelledby={`${TOOL_SLUG[kind]}-title`}>
      <Title id={`${TOOL_SLUG[kind]}-title`} sub={sub}>{title}</Title>
      <div className="aks-card aks-card-pad mt-4">
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={9}
          maxLength={30000}
          placeholder={placeholder} className="aks-input w-full resize-y leading-7"
          aria-label={`Teks ${title}`} />
        {stats.words > 0 && (
          <div className="mt-4 space-y-3">
            <div>
              <div className="flex justify-between text-[13px] font-semibold">
                <span>Dialog {stats.dialogPct}%</span><span>Narasi {100 - stats.dialogPct}%</span>
              </div>
              <div className="mt-1.5 flex h-3 overflow-hidden rounded-full bg-ink/10 dark:bg-white/10">
                <div className="bg-ice transition-all" style={{ width: `${stats.dialogPct}%` }} />
              </div>
            </div>
            <p className="text-sm text-ink/70 dark:text-white/70">
              {`${stats.words} kata · ${stats.sentences} kalimat · ${stats.paragraphs} paragraf · rata-rata ${stats.avgSentence} kata/kalimat · ${stats.longSentences} kalimat >30 kata.`}
            </p>
          </div>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          {user ? (
            <button type="button" disabled={busy || stats.words < 10} onClick={() => void analyze()}
              className="aks-btn-primary disabled:opacity-50">
              {busy ? "Menganalisis…" : "Analisis AI"}
            </button>
          ) : (
            <Link
              href={`/login?next=${encodeURIComponent(`/tools/${TOOL_SLUG[kind]}`)}`}
              className="aks-btn-primary"
            >
              Masuk buat Analisis AI
            </Link>
          )}
          {text ? (
            <button type="button" className="aks-btn-secondary"
              onClick={() => { setText(""); setReply(""); setNote(""); setPopupOpen(false); }}>Hapus Teks</button>
          ) : null}
        </div>
        <p className="mt-2 text-[13px] text-ink/55 dark:text-white/55">
          {user
            ? "Hitungan kata, kalimat, dan porsi dialog dihitung lokal di perangkatmu. Penilaian AI memakai kuota harian yang sama dengan Tanya AI."
            : "Hitungan kata, kalimat, dan porsi dialog bisa dipakai tanpa masuk dan dihitung lokal di perangkatmu. Penilaian AI perlu masuk dulu; teks yang sudah kamu tulis tersimpan di tab ini dan tetap ada setelah masuk."}
          {stats.words > 0 && stats.words < 10
            ? " Analisis AI butuh minimal 10 kata."
            : ""}
        </p>
        {reply && !popupOpen ? (
          <button type="button" className="aks-btn-secondary mt-3"
            onClick={() => setPopupOpen(true)}>
            Lihat Hasil Analisis
          </button>
        ) : null}
        {reply && popupOpen ? (
          <AiResultPopup
            eyebrow={replyLocal ? "Analisis Lokal" : "Hasil Analisis AI"}
            title={title}
            note={note}
            onClose={() => setPopupOpen(false)}
          >
            <AiAnalysisCard reply={reply} local={replyLocal} />
          </AiResultPopup>
        ) : null}
      </div>
    </section>
  );
}

export function AnalisisBabSection() {
  return <AnalysisSection kind="bab" title="Analisis Bab"
    sub="Struktur, ritme, tokoh, POV, hook, dan penutup babmu dinilai AI."
    placeholder="Tempel satu bab atau potongan bab di sini…" />;
}

export function AnalisisDialogAiSection() {
  return <AnalysisSection kind="dialog" title="Analisis Dialog"
    sub="Porsi dialog dihitung lokal; kealamian dialog dan penanda aksinya dinilai AI. Narasi utuh dinilai di Analisis Narasi."
    placeholder="Tempel adeganmu di sini…" />;
}

export function AnalisisNarasiSection() {
  return <AnalysisSection kind="narasi" title="Analisis Narasi"
    sub="POV, deskripsi, ritme kalimat, dan show vs tell dinilai AI."
    placeholder="Tempel narasi atau adeganmu di sini…" />;
}

export function PromptLatihanAi() {
  const { user } = useAuth();
  const [prompt, setPrompt] = useState<PracticePrompt>(() => randomPracticePrompt(null, () => 0));
  const [aiPrompt, setAiPrompt] = useState("");
  const [tema, setTema] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [popupOpen, setPopupOpen] = useState(false);
  const [popupLocal, setPopupLocal] = useState(false);
  const [generated, setGenerated] = useState(false);

  // Tema tamu tidak hilang saat masuk, pola sama draf Analisis.
  const temaReady = useRef(false);
  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem("akspen-prompt-tema");
      if (saved) setTema(saved);
    } catch { /* penyimpanan diblokir: abaikan */ }
    temaReady.current = true;
  }, []);
  useEffect(() => {
    if (!temaReady.current) return;
    try {
      if (tema) window.sessionStorage.setItem("akspen-prompt-tema", tema);
      else window.sessionStorage.removeItem("akspen-prompt-tema");
    } catch { /* abaikan */ }
  }, [tema]);

  async function aiGenerate() {
    if (busy) return;
    setBusy(true); setNote(""); setPopupOpen(false);
    try {
      const r = await runAkspenAiTool("prompt", "", tema.trim());
      if (!r.reply.trim()) throw new Error("empty_reply");
      setAiPrompt(r.reply); setPopupLocal(false); setPopupOpen(true); setGenerated(true);
      if (r.remaining !== null) setNote(`Sisa kuota AI hari ini: ${r.remaining}.`);
    } catch {
      setAiPrompt("");
      setPrompt((prev) => randomPracticePrompt(prev));
      setPopupLocal(true); setPopupOpen(true); setGenerated(true);
      setNote("AI belum bisa dipakai, ini prompt lokalnya:");
    } finally { setBusy(false); }
  }

  return (
    <section aria-labelledby="prompt-latihan-title">
      <Title id="prompt-latihan-title" sub="Prompt pendek buat pemanasan menulis, lokal atau dibuat AI.">Prompt Latihan</Title>
      <div className="aks-card aks-card-pad mt-4">
        {aiPrompt ? (
          <p className="text-sm font-semibold text-ink/70 dark:text-white/70">
            Prompt AI sudah dibuat, tampil sebagai popup.
          </p>
        ) : (
          <>
            <p className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-ice-soft px-3 py-1 text-[12px] font-bold text-ice-deep dark:bg-ice/15 dark:text-ice-bright">{`${prompt.tema} `}</span>
              <span className="text-[13px] font-semibold text-ink/55 dark:text-white/55">{`Target: ${prompt.target}`}</span>
            </p>
            <p className="mt-3 max-w-3xl font-reader text-[19px] leading-relaxed text-ink dark:text-white">{prompt.prompt}</p>
          </>
        )}
        {note ? <p role="status" aria-live="polite" className="mt-3 text-sm font-semibold">{note}</p> : null}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <input value={tema} onChange={(e) => setTema(e.target.value)}
            placeholder="Tema/genre (opsional)" aria-label="Tema prompt AI"
            className="aks-input w-full max-w-[240px] rounded-full" />
          {user ? (
            <button type="button" disabled={busy} onClick={() => void aiGenerate()} className="aks-btn-primary disabled:opacity-50">
              {busy ? "Membuat…" : "Prompt AI"}
            </button>
          ) : (
            <Link href={`/login?next=${encodeURIComponent("/tools/prompt-latihan")}`} className="aks-btn-primary">Masuk buat Prompt AI</Link>
          )}
          <button type="button" className="aks-btn-ghost"
            onClick={() => { setAiPrompt(""); setNote(""); setPrompt((prev) => randomPracticePrompt(prev)); setPopupLocal(true); setPopupOpen(true); setGenerated(true); }}>
            Prompt Lokal Lain
          </button>
          <Link href="/praktik" className="aks-btn-ghost">Lanjut ke Ujian Praktik</Link>
        </div>
        <p className="mt-2 text-[13px] text-ink/55 dark:text-white/55">
          Prompt AI memakai kuota harian yang sama dengan Tanya AI. Prompt lokal gratis tanpa kuota dan tanpa masuk.
        </p>
        {generated && !popupOpen ? (
          <button type="button" className="aks-btn-secondary mt-3"
            onClick={() => setPopupOpen(true)}>
            Lihat Prompt
          </button>
        ) : null}
        {popupOpen ? (
          <AiResultPopup
            eyebrow={popupLocal ? "Prompt Lokal" : "Prompt AI"}
            title="Prompt Latihan"
            note={note}
            onClose={() => setPopupOpen(false)}
          >
            {aiPrompt ? <AiPromptCard reply={aiPrompt} /> : (
              <>
                <p className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-ice-soft px-3 py-1 text-[12px] font-bold text-ice-deep dark:bg-ice/15 dark:text-ice-bright">{`${prompt.tema} `}</span>
                  <span className="text-[13px] font-semibold text-ink/55 dark:text-white/55">{`Target: ${prompt.target}`}</span>
                </p>
                <p className="mt-3 font-reader text-[19px] leading-relaxed text-ink dark:text-white">{prompt.prompt}</p>
              </>
            )}
          </AiResultPopup>
        ) : null}
      </div>
    </section>
  );
}
