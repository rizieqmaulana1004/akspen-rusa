"use client";

// Analisis Bab / Dialog / Narasi + Prompt Latihan: hitungan
// pasti lokal (kata, kalimat, porsi dialog), penilaian
// Dinilai AI / Dinilai Admin / Dua-duanya (antrean admin +
// riwayat member, hasil AI disimpan sebagai ai_result).
// AI gagal/kuota habis/tamu -> fallback analisis lokal tetap
// tampil; hasil hanya penilaian, teks member tidak diubah.

import Link from "@/components/LocaleLink";
import { useEffect, useMemo, useRef, useState } from "react";
import { runAkspenAiTool, type AkspenAiToolKind } from "@/lib/akspenAi";
import {
  analysisErrorMessage,
  createAnalysisRequest,
  type AnalysisMode,
  type AnalysisRequestItem,
  type CreateAnalysisPayload,
} from "@/lib/akspenAnalysis";
import {
  AnalysisModePicker,
  RIWAYAT_ANALISIS_HREF,
  defaultAnalysisTitle,
  submitAnalysis,
} from "@/components/AnalysisAdminUi";
import { useAuth } from "@/lib/auth";
import { AiAnalysisCard, AiPromptCard, AiResultPopup } from "@/components/AiResultCard";
import { randomPracticePrompt, repeatedWords, textStats, type PracticePrompt } from "@/lib/toolsBelajar";
import { AiDiffReview } from "@/components/AiDiffReview";
import { saveGuestToolSave, toolExample } from "@/lib/toolShell";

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

/** Hitungan spesifik per jenis: bab/dialog/narasi tidak boleh
 *  menghasilkan vonis cepat yang identik. */
function localSpecific(kind: Exclude<AkspenAiToolKind, "prompt">, text: string): string[] {
  const lines: string[] = [];
  const sentences = text.split(/[.!?…]+/).map((x) => x.trim()).filter(Boolean);
  const paragraphs = text.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
  const dialogTurns = text.match(/[“"][^”"]*[”"]/g) ?? [];
  if (kind === "bab") {
    const first100 = text.split(/\s+/).slice(0, 100).join(" ");
    const hook = /[“"]/.test(first100)
      ? "Pembuka langsung dialog"
      : /\?/.test(sentences[0] ?? "")
        ? "Pembuka berupa pertanyaan"
        : "Pembuka narasi/deskripsi";
    const sceneBreaks = (text.match(/^\s*(\*\*\*|---|###)\s*$/gm) ?? []).length;
    const names = new Set(
      [...text.matchAll(/\b[A-Z][a-z]{2,}\b/g)].map((m) => m[0]),
    );
    lines.push(`${hook}. Paragraf pertama ${(paragraphs[0] ?? "").split(/\s+/).filter(Boolean).length} kata.`);
    lines.push(`${paragraphs.length} paragraf · ${sceneBreaks} pemisah adegan · ${names.size} nama berkapital terbaca.`);
    const last = sentences[sentences.length - 1] ?? "";
    lines.push(last.length > 0 && last.length < 60
      ? "Kalimat penutup pendek, cenderung menggantung."
      : "Kalimat penutup panjang, cenderung menutup rapi.");
  } else if (kind === "dialog") {
    const turnWords = dialogTurns.map((t) =>
      t.replace(/[“”"]/g, "").trim().split(/\s+/).filter(Boolean).length);
    const avgTurn = turnWords.length
      ? Math.floor(turnWords.reduce((a, b) => a + b, 0) / turnWords.length) : 0;
    const longest = turnWords.length ? Math.max(...turnWords) : 0;
    const tags = text.match(/\b(kata|ujar|tanya|jawab|seru|bisik|teriak|gumam|sahut|tukas|celetuk)\b/gi) ?? [];
    const tagKinds = new Set(tags.map((t) => t.toLowerCase())).size;
    const questions = dialogTurns.filter((t) => t.includes("?")).length;
    lines.push(`${dialogTurns.length} giliran bicara · rata-rata ${avgTurn} kata/giliran · terpanjang ${longest} kata.`);
    lines.push(`${tags.length} dialog tag dari ${tagKinds} jenis kata · ${questions} giliran berupa pertanyaan.`);
    if (dialogTurns.length > 0 && tags.length === 0) {
      lines.push("Tidak ada dialog tag terbaca; pastikan pembaca tahu siapa yang bicara.");
    }
  } else {
    const narration = text.replace(/[“"][^”"]*[”"]/g, " ");
    const count = (re: RegExp) => [...narration.matchAll(re)].length;
    const first = count(/\b(aku|saya|gue|kami|kita)\b/gi);
    const third = count(/\b(dia|ia|mereka|beliau)\b/gi);
    const passive = count(/\bdi[a-z]{3,}\b/gi);
    const telling = count(/\b(marah|sedih|takut|senang|bahagia|gugup|malu|kecewa|lega|cemas)\b/gi);
    const sensory = count(/\b(bau|aroma|suara|bunyi|terdengar|terlihat|tampak|lembut|kasar|dingin|panas|gelap|terang|manis|pahit)\b/gi);
    lines.push(`Kata ganti narasi: orang pertama ${first}x, orang ketiga ${third}x (dialog tidak dihitung).`);
    lines.push(`Pasif di- ${passive}x · kata emosi langsung ${telling}x · kata indra ${sensory}x.`);
    if (telling > sensory && telling >= 3) {
      lines.push("Emosi lebih sering disebut daripada ditunjukkan lewat indra/aksi.");
    }
  }
  return lines;
}

function localVerdict(kind: AkspenAiToolKind, s: ReturnType<typeof localStats>): string {
  const notes: string[] = [];
  if (kind === "dialog" && s.dialogPct < 15) notes.push("Porsi dialog kecil, adegan terasa diceritakan, bukan dimainkan.");
  if (kind === "dialog" && s.dialogPct > 70) notes.push("Dialog mendominasi, sisipkan aksi/deskripsi penanda suasana.");
  if (kind === "bab" && s.paragraphs <= 2 && s.words > 300) notes.push("Bab panjang tapi paragrafnya sangat sedikit, pembaca tidak dapat jeda adegan.");
  if (kind === "bab" && s.dialogPct === 0 && s.words > 200) notes.push("Tidak ada dialog sama sekali di bab ini, tokoh belum terdengar suaranya.");
  if (kind === "narasi" && s.dialogPct > 60) notes.push("Isinya kebanyakan dialog, narasinya tipis untuk dinilai sebagai narasi.");
  if (s.longSentences > 0) notes.push(`${s.longSentences} kalimat lebih dari 30 kata, coba pecah biar napasnya enak.`);
  if (s.avgSentence > 25) notes.push("Rata-rata kalimat panjang, ritme bisa terasa berat.");
  if (s.repeats.length) notes.push(`Kata berulang: ${s.repeats.map((r) => `${r.word} (${r.count}x)`).join(", ")}.`);
  if (!notes.length) notes.push("Secara hitungan otomatis tidak ada masalah mencolok.");
  return notes.join(" ");
}

// Statistik lokal hanya tampil di popup hasil, bukan nempel di
// bawah textarea. Di halaman cukup penghitung kata ringkas.
function LocalStats({ stats, kind, text }: {
  stats: ReturnType<typeof localStats>;
  kind?: Exclude<AkspenAiToolKind, "prompt">;
  text?: string;
}) {
  return (
    <div className="space-y-3">
      <div>
        <div className="flex justify-between text-[13px] font-semibold">
          <span>Dialog {stats.dialogPct}%</span><span>Narasi {100 - stats.dialogPct}%</span>
        </div>
        <div className="mt-1.5 flex h-3 overflow-hidden rounded-full bg-ink/10 dark:bg-white/10">
          <div className="bg-ice transition-all" style={{ width: `${stats.dialogPct}%` }} />
        </div>
      </div>
      <p className="text-sm leading-6 text-ink/70 dark:text-white/70">
        {`${stats.words} kata · ${stats.sentences} kalimat · ${stats.paragraphs} paragraf · rata-rata ${stats.avgSentence} kata/kalimat · ${stats.longSentences} kalimat >30 kata.`}
      </p>
      {stats.repeats.length ? (
        <p className="text-sm leading-6 text-ink/70 dark:text-white/70">
          {`Kata berulang: ${stats.repeats.map((r) => `${r.word} (${r.count}x)`).join(", ")}.`}
        </p>
      ) : null}
      {kind && text ? localSpecific(kind, text).map((line) => (
        <p key={line} className="text-sm leading-6 text-ink/70 dark:text-white/70">
          {line}
        </p>
      )) : null}
    </div>
  );
}

const TOOL_SLUG: Record<Exclude<AkspenAiToolKind, "prompt">, string> = {
  bab: "analisis-bab",
  dialog: "analisis-dialog",
  narasi: "analisis-narasi",
};

const CHAPTER_FIELD_LABEL: Record<Exclude<AkspenAiToolKind, "prompt">, string> = {
  bab: "Judul bab",
  dialog: "Judul bab/adegan",
  narasi: "Judul bab/bagian",
};

const SUBMIT_LABEL: Record<AnalysisMode, string> = {
  ai: "Analisis AI",
  admin: "Kirim ke Admin",
  both: "Analisis AI + Kirim ke Admin",
};

interface AnalysisDraft {
  text: string;
  mode: AnalysisMode;
  title: string;
  workTitle: string;
  chapterTitle: string;
  note: string;
}

function AnalysisSection({ kind, title, sub, placeholder }: {
  kind: Exclude<AkspenAiToolKind, "prompt">; title: string; sub: string; placeholder: string;
}) {
  const { user, loading: authLoading } = useAuth();
  const [text, setText] = useState("");
  const [mode, setMode] = useState<AnalysisMode>("ai");
  const [reqTitle, setReqTitle] = useState("");
  const [workTitle, setWorkTitle] = useState("");
  const [chapterTitle, setChapterTitle] = useState("");
  const [memberNote, setMemberNote] = useState("");
  const [reply, setReply] = useState("");
  const [replyLocal, setReplyLocal] = useState(false);
  const [replyStats, setReplyStats] =
    useState<ReturnType<typeof localStats> | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<"ai" | "queue" | null>(null);
  const [popupOpen, setPopupOpen] = useState(false);
  const [localOpen, setLocalOpen] = useState(false);
  const [sentOpen, setSentOpen] = useState(false);
  const [savedItem, setSavedItem] = useState<AnalysisRequestItem | null>(null);
  const [pendingPayload, setPendingPayload] =
    useState<CreateAnalysisPayload | null>(null);
  const [submittedSignature, setSubmittedSignature] = useState("");
  const [revision, setRevision] = useState("");
  const [diffOpen, setDiffOpen] = useState(false);
  const stats = useMemo(() => localStats(text), [text]);

  // Draf tamu tidak hilang saat masuk: teks + mode + judul/karya
  // + catatan disimpan per tool di sessionStorage (tab ini saja,
  // bukan server/localStorage) dan dipulihkan saat halaman tool
  // dibuka lagi, termasuk sesudah login lewat ?next=. Format
  // lama (teks polos) tetap terbaca.
  const draftKey = `akspen-analisis-draf:${kind}`;
  const draftReady = useRef(false);
  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(draftKey);
      if (saved) {
        try {
          const draft = JSON.parse(saved) as Partial<AnalysisDraft>;
          if (typeof draft.text === "string") {
            setText(draft.text);
            if (draft.mode === "ai" || draft.mode === "admin" ||
              draft.mode === "both") setMode(draft.mode);
            setReqTitle(draft.title ?? "");
            setWorkTitle(draft.workTitle ?? "");
            setChapterTitle(draft.chapterTitle ?? "");
            setMemberNote(draft.note ?? "");
          } else {
            setText(saved);
          }
        } catch {
          setText(saved);
        }
      }
    } catch {
      // Penyimpanan diblokir: tool tetap jalan tanpa draf.
    }
    draftReady.current = true;
  }, [draftKey]);
  useEffect(() => {
    if (!draftReady.current) return;
    try {
      const draft: AnalysisDraft = {
        text, mode, title: reqTitle, workTitle, chapterTitle,
        note: memberNote,
      };
      if (text || reqTitle || workTitle || chapterTitle || memberNote) {
        window.sessionStorage.setItem(draftKey, JSON.stringify(draft));
      } else {
        window.sessionStorage.removeItem(draftKey);
      }
    } catch {
      // Abaikan: draf hanya kenyamanan, bukan data wajib.
    }
  }, [draftKey, text, mode, reqTitle, workTitle, chapterTitle, memberNote]);

  const signature = JSON.stringify({
    kind, mode, text, reqTitle, workTitle, chapterTitle, memberNote,
  });
  const alreadySent = submittedSignature !== "" &&
    submittedSignature === signature && !pendingPayload;

  function buildInput() {
    return {
      kind,
      mode,
      title: defaultAnalysisTitle({
        kind, title: reqTitle, workTitle, chapterTitle,
      }),
      workTitle: workTitle.trim(),
      chapterTitle: chapterTitle.trim(),
      text,
      note: memberNote.trim(),
    };
  }

  async function analyze() {
    if (busy || stats.words < 10 || alreadySent) return;
    setBusy(true); setNote(""); setError(""); setReply("");
    setReplyStats(stats);
    setPopupOpen(false); setLocalOpen(false); setSentOpen(false); setSavedItem(null);
    setPendingPayload(null);
    try {
      const result = await submitAnalysis(buildInput(), setStage);
      const notes: string[] = [];
      if (mode !== "admin" && text.length > 12000) {
        notes.push("Teks panjang: yang dinilai AI 12.000 karakter pertama.");
      }
      if (result.remaining !== null) {
        notes.push(`Sisa jatah AI hari ini: ${result.remaining}.`);
      }
      if (result.aiFailed && mode === "ai") {
        notes.unshift(
          "AI belum bisa dipakai (jatah habis atau layanan sedang gangguan), jadi belum tersimpan ke riwayat. Ini analisis cepatnya:",
        );
        setReply(localVerdict(kind, stats));
        setReplyLocal(true);
        setPopupOpen(true);
      } else if (result.aiFailed && mode === "both") {
        notes.unshift(
          "AI belum bisa dipakai, tapi kirimanmu tetap masuk antrean admin (status Menunggu). Ini analisis cepatnya:",
        );
        setReply(localVerdict(kind, stats));
        setReplyLocal(true);
        setPopupOpen(true);
        setSavedItem(result.item);
        setSubmittedSignature(signature);
      } else if (mode === "admin") {
        setSavedItem(result.item);
        setSubmittedSignature(signature);
        setSentOpen(true);
      } else {
        notes.unshift(
          mode === "both"
            ? "Hasil AI tersimpan dan kiriman masuk antrean admin (status Menunggu)."
            : "Hasil AI tersimpan di Riwayat Analisis.",
        );
        setReply(result.aiReply);
        setReplyLocal(false);
        setPopupOpen(true);
        setSavedItem(result.item);
        setSubmittedSignature(signature);
      }
      setNote(notes.join(" "));
    } catch (err) {
      // POST gagal sesudah AI jalan: simpan payload supaya kirim
      // ulang tidak menghabiskan kuota AI lagi.
      const attached = (err as { analysisPayload?: CreateAnalysisPayload })
        .analysisPayload;
      const payload = attached ?? { ...buildInput(), aiResult: "" };
      setPendingPayload(payload);
      if (payload.aiResult) {
        setReply(payload.aiResult);
        setReplyLocal(false);
        setPopupOpen(true);
        setNote(
          "Hasil AI sudah keluar, tapi belum tersimpan. Pakai tombol Kirim Ulang, AI tidak dijalankan lagi.",
        );
      }
      setError(
        `${analysisErrorMessage(err)} Teks dan isianmu tetap di sini, tidak hilang.`,
      );
    } finally {
      setBusy(false);
      setStage(null);
    }
  }

  async function retrySave() {
    if (busy || !pendingPayload) return;
    setBusy(true); setError(""); setStage("queue");
    try {
      const item = await createAnalysisRequest(pendingPayload);
      setSavedItem(item);
      setPendingPayload(null);
      setSubmittedSignature(signature);
      if (pendingPayload.mode === "admin") {
        setSentOpen(true);
      } else {
        setNote(
          pendingPayload.mode === "both"
            ? "Hasil AI tersimpan dan kiriman masuk antrean admin (status Menunggu)."
            : "Hasil AI tersimpan di Riwayat Analisis.",
        );
        if (reply) setPopupOpen(true);
      }
    } catch (err) {
      setError(
        `${analysisErrorMessage(err)} Teks dan isianmu tetap di sini, tidak hilang.`,
      );
    } finally {
      setBusy(false);
      setStage(null);
    }
  }

  const busyLabel = stage === "queue"
    ? "Mengirim…"
    : mode === "admin" ? "Mengirim…" : "Menganalisis…";
  const riwayatHref = savedItem
    ? `${RIWAYAT_ANALISIS_HREF}?id=${encodeURIComponent(savedItem.id)}`
    : RIWAYAT_ANALISIS_HREF;

  return (
    <section aria-labelledby={`${TOOL_SLUG[kind]}-title`}>
      <Title id={`${TOOL_SLUG[kind]}-title`} sub={sub}>{title}</Title>
      <div className="aks-card aks-card-pad mt-4">
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={9}
          maxLength={30000}
          placeholder={placeholder} className="aks-input w-full resize-y leading-7"
          aria-label={`Teks ${title}`} />
        {stats.words > 0 ? (
          <p className="mt-1.5 text-[12px] font-semibold tabular-nums text-ink/45 dark:text-white/45">
            {`${stats.words} kata`}
          </p>
        ) : null}

        <div className="mt-5">
          <AnalysisModePicker
            name={`${kind}-mode`}
            value={mode}
            onChange={setMode}
            disabled={busy}
          />
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div>
            <label className="aks-label" htmlFor={`${kind}-req-title`}>
              Judul analisis (opsional)
            </label>
            <input id={`${kind}-req-title`} value={reqTitle}
              onChange={(e) => setReqTitle(e.target.value)} maxLength={200}
              placeholder="Mis. Bab pembuka revisi 2" className="aks-input" />
          </div>
          <div>
            <label className="aks-label" htmlFor={`${kind}-work-title`}>
              Judul karya (opsional)
            </label>
            <input id={`${kind}-work-title`} value={workTitle}
              onChange={(e) => setWorkTitle(e.target.value)} maxLength={200}
              placeholder="Nama novel/karyamu" className="aks-input" />
          </div>
          <div>
            <label className="aks-label" htmlFor={`${kind}-chapter-title`}>
              {`${CHAPTER_FIELD_LABEL[kind]} (opsional)`}
            </label>
            <input id={`${kind}-chapter-title`} value={chapterTitle}
              onChange={(e) => setChapterTitle(e.target.value)} maxLength={200}
              placeholder="Mis. Bab 3 — Pertemuan" className="aks-input" />
          </div>
        </div>
        <div className="mt-3">
          <label className="aks-label" htmlFor={`${kind}-member-note`}>
            Catatan buat penilai (opsional)
          </label>
          <textarea id={`${kind}-member-note`} value={memberNote}
            onChange={(e) => setMemberNote(e.target.value)} rows={2}
            maxLength={1000} className="aks-input resize-y"
            placeholder="Fokus penilaian, konteks adegan, atau pertanyaanmu…" />
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {authLoading ? (
            <button type="button" disabled className="aks-btn-primary disabled:opacity-50">
              Memuat…
            </button>
          ) : user ? (
            <button type="button"
              disabled={busy || stats.words < 10 || alreadySent}
              onClick={() => void analyze()}
              className="aks-btn-primary disabled:opacity-50">
              {busy ? busyLabel : alreadySent ? "Sudah Terkirim" : SUBMIT_LABEL[mode]}
            </button>
          ) : (
            <>
              <button type="button" className="aks-btn-primary disabled:opacity-50"
                disabled={stats.words < 10}
                onClick={() => setLocalOpen(true)}>
                Lihat Hasil Cepat
              </button>
              <Link
                href={`/login?next=${encodeURIComponent(`/tools/${TOOL_SLUG[kind]}`)}`}
                className="aks-btn-secondary"
              >
                Masuk buat Dinilai AI/Admin
              </Link>
            </>
          )}
          {pendingPayload && user ? (
            <button type="button" disabled={busy}
              onClick={() => void retrySave()}
              className="aks-btn-secondary disabled:opacity-50">
              {busy ? "Mengirim…" : "Kirim Ulang"}
            </button>
          ) : null}
          {text ? (
            <button type="button" className="aks-btn-ghost" disabled={busy}
              onClick={() => {
                setText(""); setReply(""); setNote(""); setError("");
                setPopupOpen(false); setLocalOpen(false); setSentOpen(false);
                setSavedItem(null); setPendingPayload(null);
                setSubmittedSignature("");
              }}>Hapus Teks</button>
          ) : null}
        </div>
        <p className="mt-2 text-[13px] leading-5 text-ink/55 dark:text-white/55">
          {user
            ? mode === "admin"
              ? "Kiriman masuk antrean admin dan tampil di Riwayat Analisis dengan status Menunggu. Hasil hanya penilaian, teksmu tidak diubah."
              : mode === "both"
                ? "AI menilai sekarang (batas harian yang sama dengan Tanya AI), admin menyusul lewat antrean. Dua hasilnya bisa dibandingkan di Riwayat Analisis. Teksmu tidak diubah."
                : "Penilaian AI memakai batas harian yang sama dengan Tanya AI dan tersimpan di Riwayat Analisis. Hasil hanya penilaian, teksmu tidak diubah."
            : "Hasil cepat (kata, kalimat, porsi dialog) tampil sebagai popup dan bisa dipakai tanpa masuk. Buat dinilai AI/admin, masuk dulu; teks, judul, dan catatan yang sudah kamu isi tersimpan di tab ini dan tetap ada setelah masuk."}
          {stats.words > 0 && stats.words < 10
            ? " Penilaian butuh minimal 10 kata."
            : ""}
          {alreadySent
            ? " Ubah teks, mode, atau isian buat mengirim lagi."
            : ""}
        </p>
        {error && !popupOpen ? (
          <p role="alert" className="mt-3 rounded-[16px] bg-red-500/10 px-4 py-3 text-sm font-semibold leading-6 text-red-800 dark:text-red-200">
            {error}
          </p>
        ) : null}
        {note && !popupOpen && !sentOpen ? (
          <p role="status" aria-live="polite" className="mt-3 text-sm font-semibold leading-6 text-ink/75 dark:text-white/75">
            {note}
          </p>
        ) : null}
        {reply && !popupOpen ? (
          <button type="button" className="aks-btn-secondary mt-3"
            onClick={() => setPopupOpen(true)}>
            Lihat Hasil Analisis
          </button>
        ) : null}
        {reply && popupOpen ? (
          <AiResultPopup
            eyebrow={replyLocal ? "Analisis Cepat" : "Hasil Analisis AI"}
            title={title}
            note={note}
            onClose={() => setPopupOpen(false)}
          >
            <div className="space-y-3">
              {error ? (
                <p role="alert" className="rounded-[16px] bg-red-500/10 px-4 py-3 text-sm font-semibold leading-6 text-red-800 dark:text-red-200">
                  {error}
                </p>
              ) : null}
              <LocalStats stats={replyStats ?? stats} kind={kind} text={text} />
              <AiAnalysisCard reply={reply} local={replyLocal} />
              {savedItem || mode !== "ai" ? (
                <Link href={riwayatHref} className="aks-btn-secondary w-full">
                  Lihat di Riwayat Analisis
                </Link>
              ) : null}
            </div>
          </AiResultPopup>
        ) : null}
        {localOpen ? (
          <AiResultPopup
            eyebrow="Analisis Cepat"
            title={title}
            note="Ini hitungan otomatis. Masuk buat dinilai AI/admin."
            onClose={() => setLocalOpen(false)}
          >
            <div className="space-y-3">
              <LocalStats stats={stats} kind={kind} text={text} />
              <AiAnalysisCard reply={localVerdict(kind, stats)} local />
            </div>
          </AiResultPopup>
        ) : null}
        {text ? (
          <div className="mt-5 border-t border-ink/10 pt-4 dark:border-white/10">
            <h2 className="text-sm font-bold">Tinjau Saran Revisi AI</h2>
            <p className="mt-1 text-[13px] leading-5 text-ink/55 dark:text-white/55">
              Tempel teks hasil revisi AI, lalu terima atau tolak
              tiap potongan perubahan. Teks aslimu hanya berubah
              untuk potongan yang kamu terima.
            </p>
            <label className="sr-only" htmlFor={`revisi-${kind}`}>
              Teks revisi AI
            </label>
            <textarea id={`revisi-${kind}`} value={revision}
              onChange={(e) => { setRevision(e.target.value); setDiffOpen(false); }}
              rows={5} placeholder="Tempel revisi AI di sini…"
              className="aks-input mt-2 w-full" />
            {revision.trim() && revision.trim() !== text.trim() ? (
              <button type="button" className="aks-btn-secondary mt-2"
                onClick={() => setDiffOpen(true)}>
                Bandingkan Perubahan
              </button>
            ) : null}
            {diffOpen ? (
              <AiResultPopup
                eyebrow="Tinjau Saran Revisi AI"
                title={title}
                onClose={() => setDiffOpen(false)}
              >
                <AiDiffReview original={text} suggestion={revision}
                  onApply={(result) => {
                    setText(result);
                    setRevision("");
                    setDiffOpen(false);
                    setNote("Perubahan yang diterima sudah diterapkan ke teksmu.");
                  }} />
              </AiResultPopup>
            ) : null}
          </div>
        ) : null}
        {sentOpen ? (
          <AiResultPopup
            eyebrow="Terkirim ke Admin"
            title={title}
            onClose={() => setSentOpen(false)}
          >
            <div className="space-y-3">
              <p className="text-sm leading-6 text-ink/75 dark:text-white/75">
                {"Kirimanmu masuk antrean dengan status "}
                <strong className="text-ink dark:text-white">Menunggu</strong>
                {". Pantau status dan hasil penilaiannya di Riwayat Analisis. Teks aslimu tidak diubah."}
              </p>
              <LocalStats stats={replyStats ?? stats} kind={kind} text={text} />
              <Link href={riwayatHref} className="aks-btn-primary w-full">
                Lihat Riwayat Analisis
              </Link>
            </div>
          </AiResultPopup>
        ) : null}
      </div>
    </section>
  );
}

export function AnalisisBabSection() {
  return <AnalysisSection kind="bab" title="Analisis Bab"
    sub="Struktur, ritme, tokoh, POV, hook, dan penutup babmu dinilai AI, admin, atau dua-duanya."
    placeholder="Tempel satu bab atau potongan bab di sini…" />;
}

export function AnalisisDialogAiSection() {
  return <AnalysisSection kind="dialog" title="Analisis Dialog"
    sub="Porsi dialog dihitung otomatis; kealamian dialog dan penanda aksinya dinilai AI, admin, atau dua-duanya."
    placeholder="Tempel adeganmu di sini…" />;
}

export function AnalisisNarasiSection() {
  return <AnalysisSection kind="narasi" title="Analisis Narasi"
    sub="POV, deskripsi, ritme kalimat, dan show vs tell dinilai AI, admin, atau dua-duanya."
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
      if (r.remaining !== null) setNote(`Sisa jatah AI hari ini: ${r.remaining}.`);
    } catch {
      setAiPrompt("");
      setPrompt((prev) => randomPracticePrompt(prev));
      setPopupLocal(true); setPopupOpen(true); setGenerated(true);
      setNote("AI belum bisa dipakai, ini prompt cepatnya:");
    } finally { setBusy(false); }
  }

  return (
    <section aria-labelledby="prompt-latihan-title">
      <Title id="prompt-latihan-title" sub="Prompt pendek buat pemanasan menulis, siap pakai atau dibuat AI.">Prompt Latihan</Title>
      <div className="aks-card aks-card-pad mt-4">
        <p className="text-sm leading-6 text-ink/70 dark:text-white/70">
          Tekan Prompt Cepat atau Prompt AI, hasilnya tampil sebagai popup.
        </p>
        {note && !popupOpen ? <p role="status" aria-live="polite" className="mt-3 text-sm font-semibold">{note}</p> : null}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <input value={tema} onChange={(e) => setTema(e.target.value)}
            placeholder="Tema/genre (opsional)" aria-label="Tema prompt AI"
            className="aks-input w-full max-w-[240px] rounded-full" />
          <button type="button" className="aks-btn-primary"
            onClick={() => { setAiPrompt(""); setNote(""); setPrompt((prev) => randomPracticePrompt(prev)); setPopupLocal(true); setPopupOpen(true); setGenerated(true); }}>
            Prompt Cepat
          </button>
          {user ? (
            <button type="button" disabled={busy} onClick={() => void aiGenerate()} className="aks-btn-secondary disabled:opacity-50">
              {busy ? "Membuat…" : "Prompt AI"}
            </button>
          ) : (
            <Link href={`/login?next=${encodeURIComponent("/tools/prompt-latihan")}`} className="aks-btn-secondary">Masuk buat Prompt AI</Link>
          )}
          <Link href="/praktik" className="aks-btn-ghost">Lanjut ke Ujian Praktik</Link>
        </div>
        <p className="mt-2 text-[13px] text-ink/55 dark:text-white/55">
          Prompt AI memakai batas harian yang sama dengan Tanya AI. Prompt cepat gratis, tanpa memakai jatah AI dan tanpa masuk.
        </p>
        {generated && !popupOpen ? (
          <button type="button" className="aks-btn-secondary mt-3"
            onClick={() => setPopupOpen(true)}>
            Lihat Prompt
          </button>
        ) : null}
        {popupOpen ? (
          <AiResultPopup
            eyebrow={popupLocal ? "Prompt Cepat" : "Prompt AI"}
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
