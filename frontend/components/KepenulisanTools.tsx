"use client";

// Tools Kepenulisan tahap 1 AKSPEN RUSA: Cek Kemiripan Teks,
// Konsistensi Tokoh & Timeline, Plot Hole, Show Don't Tell,
// Cek POV, Judul/Logline/Blurb/Hook, Outline/Beat Sheet/Arc.
// Hitungan pasti lokal (lib/kepenulisanCore.ts), diagnosis AI
// provider admin existing, pilihan Analisis Admin lewat antrean
// existing (kind dipetakan bab/narasi, nama tool di judul).
// Member bisa ambil teks karya/bab Studio Sastra dari tool;
// hasil bisa disimpan jadi catatan revisi dokumen notes karya
// tanpa menimpa naskah. Tamu: hitungan lokal tetap jalan.
// Batas arsitektur: semua panggilan di sini ke backend utama
// existing (authFetch /api/v1/... di VPS utama). Panel dataset
// non-sensitif tidak disentuh; naskah member tidak dikirim ke
// panel dalam bentuk apa pun.

import Link from "@/components/LocaleLink";
import { useMemo, useState, type ReactNode } from "react";
import { runAkspenAiTool } from "@/lib/akspenAi";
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
} from "@/components/AnalysisAdminUi";
import { AiAnalysisCard, AiResultPopup, CleanAiText } from "@/components/AiResultCard";
import { ModalShell } from "@/components/ModalShell";
import { useAuth } from "@/lib/auth";
import {
  fetchMyNovels,
  fetchStudioChapter,
  fetchStudioChapters,
  type StudioChapterMeta,
  type StudioNovel,
} from "@/lib/studio";
import {
  blurbCheck,
  characterConsistency,
  composeToolText,
  countWords,
  highlightShared,
  highlightWords,
  kepenulisanTool,
  outlineCheck,
  plotHoleSignals,
  povCheck,
  saveRevisionNote,
  showDontTell,
  stripChapterMarkup,
  textSimilarity,
  toolRequestTitle,
  type HighlightSegment,
  type KepenulisanToolDef,
  type KepenulisanToolId,
} from "@/lib/kepenulisan";

const MAX_TEXT = 30000;

function Title({ tool }: { tool: KepenulisanToolDef }) {
  return (
    <div>
      <h1 id={`${tool.slug}-title`} className="aks-section-title">{tool.name}</h1>
      <span aria-hidden="true" className="mt-2 block h-[2px] w-14 rounded-full bg-ice" />
      <p className="mt-2.5 max-w-2xl text-sm leading-6 text-ink/65 dark:text-white/65">
        {tool.desc}
      </p>
    </div>
  );
}

function Findings({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <ul className="space-y-1.5">
      {items.map((item, i) => (
        <li key={i} className="flex gap-2 text-sm leading-6 text-ink/80 dark:text-white/80">
          <span aria-hidden="true" className="mt-[9px] h-1 w-1 shrink-0 rounded-full bg-ice" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

function StatGrid({ stats }: { stats: [string, string][] }) {
  return (
    <dl className="grid grid-cols-2 gap-2 min-[480px]:grid-cols-4">
      {stats.map(([label, value]) => (
        <div key={label} className="rounded-[14px] bg-ink/[0.035] px-3 py-2.5 dark:bg-white/[0.05]">
          <dt className="text-[11px] font-bold uppercase tracking-wide text-ink/50 dark:text-white/50">
            {label}
          </dt>
          <dd className="mt-0.5 break-words text-[15px] font-extrabold tabular-nums text-ink dark:text-white">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Highlighted({ segments }: { segments: HighlightSegment[] }) {
  return (
    <p className="max-h-56 overflow-y-auto whitespace-pre-wrap break-words rounded-[14px] bg-ink/[0.03] px-3.5 py-3 font-reader text-[15px] leading-7 text-ink/85 dark:bg-white/[0.04] dark:text-white/85">
      {segments.map((s, i) =>
        s.hit ? (
          <mark key={i} className="rounded bg-amber-300/60 px-0.5 text-inherit dark:bg-amber-400/35">
            {s.text}
          </mark>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </p>
  );
}

function CheckList({ checks }: {
  checks: { label: string; ok: boolean; note: string }[];
}) {
  return (
    <ul className="space-y-2">
      {checks.map((c) => (
        <li key={c.label} className="flex gap-2.5 text-sm leading-6">
          <span
            aria-hidden="true"
            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold ${
              c.ok
                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
            }`}
          >
            {c.ok ? "✓" : "!"}
          </span>
          <span className="text-ink/80 dark:text-white/80">
            <strong className="text-ink dark:text-white">{c.label}.</strong> {c.note}
          </span>
        </li>
      ))}
    </ul>
  );
}

/* ---------------- pemilih karya/bab Studio Sastra ---------------- */

export interface StudioPick {
  slug: string;
  workTitle: string;
  chapterTitle: string;
  text: string;
}

function StudioPicker({ onPick, pickLabel }: {
  onPick: (pick: StudioPick) => void;
  pickLabel: string;
}) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [novels, setNovels] = useState<StudioNovel[] | null>(null);
  const [chapters, setChapters] = useState<StudioChapterMeta[]>([]);
  const [slug, setSlug] = useState("");
  const [chapterNumber, setChapterNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (!user) return null;

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (next && novels === null) {
      setBusy(true); setError("");
      try {
        setNovels(await fetchMyNovels());
      } catch {
        setError("Daftar karyamu gagal dimuat. Coba lagi.");
        setNovels([]);
      } finally { setBusy(false); }
    }
  }

  async function pickNovel(nextSlug: string) {
    setSlug(nextSlug); setChapterNumber(""); setChapters([]);
    if (!nextSlug) return;
    setBusy(true); setError("");
    try {
      setChapters(await fetchStudioChapters(nextSlug));
    } catch {
      setError("Daftar bab gagal dimuat. Coba lagi.");
    } finally { setBusy(false); }
  }

  async function apply() {
    if (!slug || !chapterNumber) return;
    setBusy(true); setError("");
    try {
      const chapter = await fetchStudioChapter(slug, Number(chapterNumber));
      const novel = novels?.find((n) => n.slug === slug);
      onPick({
        slug,
        workTitle: novel?.title ?? "",
        chapterTitle: `${chapter.chapterLabel} ${chapter.number}${chapter.title ? ` — ${chapter.title}` : ""}`,
        text: stripChapterMarkup(chapter.body).slice(0, MAX_TEXT),
      });
      setOpen(false);
    } catch {
      setError("Isi bab gagal dimuat. Coba lagi.");
    } finally { setBusy(false); }
  }

  return (
    <div className="mt-4">
      <button
        type="button" onClick={() => void toggle()}
        className="aks-btn-secondary w-full min-[480px]:w-auto"
      >
        Ambil dari Studio Sastra
      </button>
      {open ? (
        <ModalShell label="Ambil dari Studio Sastra" onClose={() => setOpen(false)}
          closeOnBack frosted closeDisabled={busy} panelClassName="max-w-lg">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ice-deep dark:text-ice-bright">Studio Sastra</p>
            <h3 className="mt-1 font-reader text-[24px] font-bold leading-tight text-ink dark:text-white">Pilih Karya &amp; Bab</h3>
          </div>
          <button type="button" onClick={() => setOpen(false)} aria-label="Tutup"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink/[0.06] text-lg font-bold text-ink/70 dark:bg-white/[0.08] dark:text-white/70">×</button>
        </div>
        <div className="mt-4 grid gap-3">
          <div>
            <label className="aks-label" htmlFor="kep-pick-karya">Karya</label>
            <select
              id="kep-pick-karya" value={slug} disabled={busy}
              onChange={(e) => void pickNovel(e.target.value)}
              className="aks-input"
            >
              <option value="">
                {novels === null ? "Memuat karya…" : novels.length ? "Pilih karya" : "Belum ada karya"}
              </option>
              {(novels ?? []).map((n) => (
                <option key={n.slug} value={n.slug}>{n.title}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="aks-label" htmlFor="kep-pick-bab">Bab</label>
            <select
              id="kep-pick-bab" value={chapterNumber}
              disabled={busy || !slug}
              onChange={(e) => setChapterNumber(e.target.value)}
              className="aks-input"
            >
              <option value="">{slug ? "Pilih bab" : "Pilih karya dulu"}</option>
              {chapters.map((c) => (
                <option key={c.number} value={c.number}>
                  {`${c.chapterLabel} ${c.number}${c.title ? ` — ${c.title}` : ""}`}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button" disabled={busy || !slug || !chapterNumber}
            onClick={() => void apply()}
            className="aks-btn-primary disabled:opacity-50"
          >
            {busy ? "Memuat…" : pickLabel}
          </button>
          {error ? (
            <p role="alert" className="text-sm font-semibold text-red-700 dark:text-red-300">
              {error}
            </p>
          ) : null}
          <p className="text-[13px] leading-5 text-ink/55 dark:text-white/55">
            Teks bab disalin ke tool buat dianalisis. Naskah aslinya tidak diubah.
          </p>
        </div>
        </ModalShell>
      ) : null}
    </div>
  );
}

/** Tombol pintu Tools Kepenulisan buat Studio Sastra (parent pasang). */
export function StudioKepenulisanButton({ slug = "cek-kemiripan" }: {
  slug?: string;
}) {
  return (
    <Link href={`/tools/${slug}`} className="aks-btn-secondary">
      Tools Kepenulisan
    </Link>
  );
}

/* ---------------- kerangka bersama ---------------- */

interface ToolRun {
  valid: boolean;
  hint: string;
  localSummary: string;
  composedText: string;
  localNode: ReactNode;
}

interface RunResult {
  aiReply: string;
  aiFailed: boolean;
  localOnly: boolean;
  localSummary: string;
  localNode: ReactNode;
}

const SUBMIT_LABEL: Record<AnalysisMode, string> = {
  ai: "Diagnosis AI",
  admin: "Kirim ke Admin",
  both: "Diagnosis AI + Kirim ke Admin",
};

function KepenulisanShell({ toolId, children, preview, buildRun, onPick, pickLabel }: {
  toolId: KepenulisanToolId;
  children: ReactNode;
  preview: ReactNode;
  buildRun: () => ToolRun;
  onPick?: (pick: StudioPick) => void;
  pickLabel?: string;
}) {
  const tool = kepenulisanTool(toolId);
  const { user, loading: authLoading } = useAuth();
  const [mode, setMode] = useState<AnalysisMode>("ai");
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<"ai" | "queue" | null>(null);
  const [result, setResult] = useState<RunResult | null>(null);
  const [popupOpen, setPopupOpen] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [savedItem, setSavedItem] = useState<AnalysisRequestItem | null>(null);
  const [pendingPayload, setPendingPayload] =
    useState<CreateAnalysisPayload | null>(null);
  const [pick, setPick] = useState<StudioPick | null>(null);
  const [savingNote, setSavingNote] = useState(false);
  const [noteSaved, setNoteSaved] = useState("");

  const adminAvailable = tool.adminKind !== null;
  const effectiveMode: AnalysisMode = adminAvailable ? mode : "ai";

  function handlePick(p: StudioPick) {
    setPick(p);
    setNoteSaved("");
    onPick?.(p);
  }

  async function run() {
    if (busy) return;
    const input = buildRun();
    setError(""); setNote(""); setNoteSaved("");
    if (!input.valid) {
      setError(input.hint);
      return;
    }
    // Tamu: hasil lokal saja, jujur tanpa AI/admin.
    if (!user) {
      setResult({
        aiReply: "", aiFailed: false, localOnly: true,
        localSummary: input.localSummary, localNode: input.localNode,
      });
      setNote("Ini hasil hitungan lokal. Masuk buat diagnosis AI/admin.");
      setPopupOpen(true);
      return;
    }
    setBusy(true); setSavedItem(null); setPendingPayload(null);
    let aiReply = "";
    let aiFailed = false;
    let remaining: number | null = null;
    if (effectiveMode !== "admin") {
      setStage("ai");
      try {
        const r = await runAkspenAiTool(
          tool.aiKind, input.composedText.slice(0, 12000),
        );
        if (!r.reply.trim()) throw new Error("empty_reply");
        aiReply = r.reply;
        remaining = r.remaining;
      } catch {
        aiFailed = true;
      }
    }
    const payload: CreateAnalysisPayload = {
      kind: tool.adminKind ?? "bab",
      mode: effectiveMode,
      title: toolRequestTitle(tool, pick?.workTitle ?? "", pick?.chapterTitle ?? ""),
      workTitle: pick?.workTitle ?? "",
      chapterTitle: pick?.chapterTitle ?? "",
      text: input.composedText,
      note: `Tool: ${tool.name}. ${input.localSummary}`.slice(0, 1000),
      aiResult: aiReply,
    };
    const notes: string[] = [];
    if (remaining !== null) notes.push(`Sisa kuota AI hari ini: ${remaining}.`);
    if (effectiveMode === "ai" && aiFailed) {
      notes.unshift(
        "AI belum bisa dipakai (kuota habis / provider gagal), jadi belum tersimpan ke riwayat. Ini hasil lokalnya:",
      );
      setResult({
        aiReply: "", aiFailed, localOnly: true,
        localSummary: input.localSummary, localNode: input.localNode,
      });
      setNote(notes.join(" "));
      setPopupOpen(true);
      setBusy(false); setStage(null);
      return;
    }
    setStage("queue");
    try {
      const item = await createAnalysisRequest(payload);
      setSavedItem(item);
      notes.unshift(
        aiFailed
          ? "AI belum bisa dipakai, tapi kirimanmu tetap masuk antrean admin (status Menunggu). Ini hasil lokalnya:"
          : effectiveMode === "admin"
            ? "Kiriman masuk antrean admin (status Menunggu). Ini hasil lokalnya sambil menunggu:"
            : effectiveMode === "both"
              ? "Hasil AI tersimpan dan kiriman masuk antrean admin (status Menunggu)."
              : "Hasil AI tersimpan di Riwayat Analisis.",
      );
      setResult({
        aiReply, aiFailed, localOnly: !aiReply,
        localSummary: input.localSummary, localNode: input.localNode,
      });
      setNote(notes.join(" "));
      setPopupOpen(true);
    } catch (err) {
      setPendingPayload(payload);
      setResult({
        aiReply, aiFailed, localOnly: !aiReply,
        localSummary: input.localSummary, localNode: input.localNode,
      });
      if (aiReply) setPopupOpen(true);
      setError(
        `${analysisErrorMessage(err)} Hasil dan isianmu tetap di sini, tidak hilang.`,
      );
    } finally {
      setBusy(false); setStage(null);
    }
  }

  async function retrySave() {
    if (busy || !pendingPayload) return;
    setBusy(true); setError(""); setStage("queue");
    try {
      const item = await createAnalysisRequest(pendingPayload);
      setSavedItem(item);
      setPendingPayload(null);
      setNote("Tersimpan. Pantau di Riwayat Analisis.");
      setPopupOpen(true);
    } catch (err) {
      setError(`${analysisErrorMessage(err)} Isianmu tetap di sini.`);
    } finally { setBusy(false); setStage(null); }
  }

  async function saveNote() {
    if (!pick || !result || savingNote) return;
    setSavingNote(true); setError("");
    try {
      await saveRevisionNote({
        slug: pick.slug,
        toolName: tool.name,
        chapterTitle: pick.chapterTitle,
        localSummary: result.localSummary,
        aiReply: result.aiReply,
      });
      setNoteSaved(
        `Tersimpan sebagai catatan revisi di karya "${pick.workTitle}". Naskah tidak diubah.`,
      );
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : "Catatan revisi gagal disimpan. Coba lagi.",
      );
    } finally { setSavingNote(false); }
  }

  const busyLabel = stage === "queue" ? "Mengirim…" : "Menganalisis…";
  const riwayatHref = savedItem
    ? `${RIWAYAT_ANALISIS_HREF}?id=${encodeURIComponent(savedItem.id)}`
    : RIWAYAT_ANALISIS_HREF;

  return (
    <section aria-labelledby={`${tool.slug}-title`}>
      <Title tool={tool} />
      <div className="aks-card aks-card-pad mt-4">
        {onPick ? (
          <StudioPicker onPick={handlePick} pickLabel={pickLabel ?? "Pakai Teks Bab"} />
        ) : null}
        {pick ? (
          <p className="mt-3 text-[13px] font-semibold text-ink/60 dark:text-white/60">
            {`Konteks: ${pick.workTitle}${pick.chapterTitle ? ` · ${pick.chapterTitle}` : ""}`}
          </p>
        ) : null}
        <div className="mt-4 space-y-4">{children}</div>
        {preview}

        {user && adminAvailable ? (
          <div className="mt-5">
            <AnalysisModePicker
              name={`${tool.slug}-mode`} value={mode}
              onChange={setMode} disabled={busy}
            />
          </div>
        ) : null}

        <div className="mt-5 flex flex-wrap gap-2">
          {authLoading ? (
            <button type="button" disabled className="aks-btn-primary disabled:opacity-50">
              Memuat…
            </button>
          ) : (
            <button
              type="button" disabled={busy} onClick={() => void run()}
              className="aks-btn-primary disabled:opacity-50"
            >
              {busy
                ? busyLabel
                : user ? SUBMIT_LABEL[effectiveMode] : "Lihat Hasil Lokal"}
            </button>
          )}
          {pendingPayload && user ? (
            <button
              type="button" disabled={busy} onClick={() => void retrySave()}
              className="aks-btn-secondary disabled:opacity-50"
            >
              {busy ? "Mengirim…" : "Kirim Ulang"}
            </button>
          ) : null}
          {result && !popupOpen ? (
            <button
              type="button" className="aks-btn-secondary"
              onClick={() => setPopupOpen(true)}
            >
              Lihat Hasil
            </button>
          ) : null}
          {user ? (
            <Link href={riwayatHref} className="aks-btn-ghost">
              Riwayat Analisis
            </Link>
          ) : (
            <Link
              href={`/login?next=${encodeURIComponent(`/tools/${tool.slug}`)}`}
              className="aks-btn-secondary"
            >
              Masuk buat Diagnosis AI/Admin
            </Link>
          )}
        </div>
        <p className="mt-2 text-[13px] leading-5 text-ink/55 dark:text-white/55">
          {user
            ? adminAvailable
              ? "Hitungan lokal selalu tampil. AI memakai kuota harian yang sama dengan Tanya AI; admin menilai lewat antrean. Hasil hanya penilaian, teksmu tidak diubah."
              : "Hitungan lokal selalu tampil. Diagnosis AI memakai kuota harian yang sama dengan Tanya AI dan tersimpan di Riwayat Analisis. Teksmu tidak diubah."
            : "Tanpa masuk: hitungan lokal saja."}
        </p>
        {error ? (
          <p role="alert" className="mt-3 rounded-[16px] bg-red-500/10 px-4 py-3 text-sm font-semibold leading-6 text-red-800 dark:text-red-200">
            {error}
          </p>
        ) : null}
        {note && !popupOpen ? (
          <p role="status" aria-live="polite" className="mt-3 text-sm font-semibold leading-6 text-ink/75 dark:text-white/75">
            {note}
          </p>
        ) : null}

        {result && popupOpen ? (
          <AiResultPopup
            eyebrow={result.aiReply ? "Hasil Diagnosis AI" : "Hasil Lokal"}
            title={tool.name}
            note={note}
            onClose={() => setPopupOpen(false)}
          >
            <div className="space-y-4">
              {result.localNode}
              {result.aiReply ? (
                tool.generative ? (
                  <div className="rounded-[16px] bg-ink/[0.035] px-4 py-3.5 text-sm leading-6 text-ink/85 dark:bg-white/[0.05] dark:text-white/85">
                    <CleanAiText text={result.aiReply} />
                  </div>
                ) : (
                  <AiAnalysisCard reply={result.aiReply} />
                )
              ) : null}
              {pick ? (
                <button
                  type="button" disabled={savingNote || Boolean(noteSaved)}
                  onClick={() => void saveNote()}
                  className="aks-btn-primary w-full disabled:opacity-50"
                >
                  {savingNote
                    ? "Menyimpan…"
                    : noteSaved ? "Catatan Revisi Tersimpan" : "Simpan Catatan Revisi"}
                </button>
              ) : user ? (
                <p className="text-[13px] leading-5 text-ink/55 dark:text-white/55">
                  Mau hasil ini disimpan jadi catatan revisi? Ambil teks dari
                  Studio Sastra dulu biar tahu karya tujuannya.
                </p>
              ) : null}
              {noteSaved ? (
                <p role="status" className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                  {noteSaved}
                </p>
              ) : null}
              {savedItem ? (
                <Link href={riwayatHref} className="aks-btn-secondary w-full">
                  Lihat di Riwayat Analisis
                </Link>
              ) : null}
            </div>
          </AiResultPopup>
        ) : null}
      </div>
    </section>
  );
}

function TextField({ id, label, value, onChange, placeholder, rows = 8 }: {
  id: string; label: string; value: string;
  onChange: (v: string) => void; placeholder: string; rows?: number;
}) {
  return (
    <div>
      <label className="aks-label" htmlFor={id}>{label}</label>
      <textarea
        id={id} value={value} rows={rows} maxLength={MAX_TEXT}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="aks-input w-full resize-y leading-7"
      />
      <p className="mt-1 text-[12px] font-semibold tabular-nums text-ink/45 dark:text-white/45">
        {`${countWords(value)} kata`}
      </p>
    </div>
  );
}

function InputField({ id, label, value, onChange, placeholder }: {
  id: string; label: string; value: string;
  onChange: (v: string) => void; placeholder: string;
}) {
  return (
    <div>
      <label className="aks-label" htmlFor={id}>{label}</label>
      <input
        id={id} value={value} maxLength={300}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder} className="aks-input"
      />
    </div>
  );
}

/* ---------------- 1. Cek Kemiripan Teks ---------------- */

export function KemiripanTeksSection() {
  const [textA, setTextA] = useState("");
  const [textB, setTextB] = useState("");
  const result = useMemo(() => textSimilarity(textA, textB), [textA, textB]);
  const tool = kepenulisanTool("kemiripan");

  const localNode = (
    <div className="space-y-3">
      <StatGrid stats={[
        ["Kemiripan (Jaccard)", `${result.jaccardPct}%`],
        ["Frasa teks pendek di teks lain", `${result.containmentPct}%`],
        ["Frasa sama", `${result.sharedShingles}`],
        ["Kata A / B", `${result.wordsA} / ${result.wordsB}`],
      ]} />
      <p className="text-sm font-semibold leading-6 text-ink/80 dark:text-white/80">
        {result.verdict}
      </p>
      {result.phrases.length ? (
        <>
          <div>
            <h4 className="mb-1.5 text-[13px] font-extrabold uppercase tracking-wide text-ink/60 dark:text-white/60">
              Frasa sama terpanjang
            </h4>
            <ul className="max-h-40 space-y-1 overflow-y-auto text-sm leading-6 text-ink/80 dark:text-white/80">
              {result.phrases.slice(0, 12).map((p) => (
                <li key={p.phrase} className="break-words">
                  {`"${p.phrase}" (${p.words} kata)`}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className="mb-1.5 text-[13px] font-extrabold uppercase tracking-wide text-ink/60 dark:text-white/60">
              Sorotan di Teks A
            </h4>
            <Highlighted segments={highlightShared(textA, result.phrases)} />
          </div>
          <div>
            <h4 className="mb-1.5 text-[13px] font-extrabold uppercase tracking-wide text-ink/60 dark:text-white/60">
              Sorotan di Teks B
            </h4>
            <Highlighted segments={highlightShared(textB, result.phrases)} />
          </div>
        </>
      ) : null}
      <p className="text-[13px] leading-5 text-ink/55 dark:text-white/55">
        {`Dihitung lokal dari frasa ${result.shingleSize} kata yang sama persis. Ini alat banding, bukan vonis plagiarisme.`}
      </p>
    </div>
  );

  return (
    <KepenulisanShell
      toolId="kemiripan"
      pickLabel="Pakai sebagai Teks B"
      onPick={(p) => setTextB(p.text)}
      preview={
        result.wordsA >= 5 && result.wordsB >= 5 ? (
          <p className="mt-4 text-sm font-semibold text-ink/70 dark:text-white/70">
            {`Mirip ${result.jaccardPct}% (Jaccard) · ${result.sharedShingles} frasa sama persis.`}
          </p>
        ) : null
      }
      buildRun={() => {
        const localSummary =
          `Jaccard ${result.jaccardPct}%, containment ${result.containmentPct}%, ` +
          `${result.sharedShingles} frasa ${result.shingleSize} kata sama. ${result.verdict} ` +
          (result.phrases.length
            ? `Frasa terpanjang: ${result.phrases.slice(0, 3).map((p) => `"${p.phrase}"`).join("; ")}.`
            : "");
        return {
          valid: result.wordsA >= 10 && result.wordsB >= 10,
          hint: "Isi kedua teks minimal 10 kata buat dibandingkan.",
          localSummary,
          composedText: composeToolText(tool, [
            { label: "Teks A", text: textA.slice(0, 14000) },
            { label: "Teks B", text: textB.slice(0, 14000) },
          ], localSummary),
          localNode,
        };
      }}
    >
      <div className="grid gap-4 min-[760px]:grid-cols-2">
        <TextField
          id="kemiripan-a" label="Teks A" value={textA} onChange={setTextA}
          placeholder="Tempel teks pertama…" rows={9}
        />
        <TextField
          id="kemiripan-b" label="Teks B (bisa dari Studio Sastra)"
          value={textB} onChange={setTextB}
          placeholder="Tempel teks pembanding…" rows={9}
        />
      </div>
    </KepenulisanShell>
  );
}

/* ---------------- 2. Konsistensi Tokoh & Timeline ---------------- */

export function KonsistensiTokohSection() {
  const [text, setText] = useState("");
  const [names, setNames] = useState("");
  const nameList = useMemo(
    () => names.split(",").map((n) => n.trim()).filter(Boolean),
    [names],
  );
  const result = useMemo(
    () => characterConsistency(text, nameList), [text, nameList],
  );
  const tool = kepenulisanTool("konsistensi");

  const localNode = (
    <div className="space-y-3">
      {result.characters.length ? (
        <ul className="space-y-2">
          {result.characters.map((c) => (
            <li key={c.name} className="rounded-[14px] bg-ink/[0.035] px-3.5 py-2.5 text-sm leading-6 text-ink/80 dark:bg-white/[0.05] dark:text-white/80">
              <strong className="text-ink dark:text-white">{c.name}</strong>
              {` · disebut ${c.mentions}x (${c.firstPct}%-${c.lastPct}% teks)`}
              {c.ages.length ? ` · umur disebut: ${c.ages.join(", ")} tahun` : ""}
              {c.dialogueTags ? ` · dialog tag ${c.dialogueTags}x` : ""}
            </li>
          ))}
        </ul>
      ) : null}
      {result.timeline.length ? (
        <p className="break-words text-sm leading-6 text-ink/75 dark:text-white/75">
          <strong className="text-ink dark:text-white">{`Penanda waktu: `}</strong>
          {result.timeline.map((t) => `${t.marker} (${t.atPct}%)`).join(" → ")}
        </p>
      ) : null}
      <Findings items={result.findings} />
    </div>
  );

  return (
    <KepenulisanShell
      toolId="konsistensi"
      onPick={(p) => setText(p.text)}
      preview={
        result.words ? (
          <p className="mt-4 text-sm font-semibold text-ink/70 dark:text-white/70">
            {`${result.words} kata · ${result.characters.length} tokoh terbaca · ${result.timeline.length} penanda waktu.`}
          </p>
        ) : null
      }
      buildRun={() => {
        const localSummary = [
          ...result.characters.map(
            (c) => `${c.name}: ${c.mentions}x (${c.firstPct}%-${c.lastPct}%)` +
              (c.ages.length ? `, umur ${c.ages.join("/")}` : ""),
          ),
          result.timeline.length
            ? `Timeline: ${result.timeline.map((t) => t.marker).join(" -> ")}`
            : "",
          ...result.findings,
        ].filter(Boolean).join(" ");
        return {
          valid: result.words >= 30,
          hint: "Tempel teks minimal 30 kata buat dicek konsistensinya.",
          localSummary,
          composedText: composeToolText(
            tool, [{ label: "Teks", text }], localSummary,
          ),
          localNode,
        };
      }}
    >
      <TextField
        id="konsistensi-teks" label="Teks / bab" value={text}
        onChange={setText} placeholder="Tempel bab atau adeganmu…" rows={9}
      />
      <InputField
        id="konsistensi-nama" label="Nama tokoh (opsional, pisah koma)"
        value={names} onChange={setNames}
        placeholder="Kosongkan buat deteksi otomatis. Mis. Rani, Bimo"
      />
    </KepenulisanShell>
  );
}

/* ---------------- 3. Plot Hole ---------------- */

export function PlotHoleSection() {
  const [text, setText] = useState("");
  const result = useMemo(() => plotHoleSignals(text), [text]);
  const tool = kepenulisanTool("plothole");

  const localNode = (
    <div className="space-y-3">
      <StatGrid stats={[
        ["Kebetulan", `${result.coincidence}x`],
        ["Penanda mendadak", `${result.sudden}x`],
        ["Pertanyaan menggantung", `${result.openQuestions}`],
        ["Lompat waktu besar", `${result.timelineJumps}x`],
      ]} />
      <Findings items={result.findings} />
      <p className="text-[13px] leading-5 text-ink/55 dark:text-white/55">
        Sinyal lokal hanya penanda awal. Lubang sebab-akibat dinilai dari
        bacaan utuh oleh AI/admin.
      </p>
    </div>
  );

  return (
    <KepenulisanShell
      toolId="plothole"
      onPick={(p) => setText(p.text)}
      preview={
        result.words ? (
          <p className="mt-4 text-sm font-semibold text-ink/70 dark:text-white/70">
            {`${result.words} kata · kebetulan ${result.coincidence}x · mendadak ${result.sudden}x.`}
          </p>
        ) : null
      }
      buildRun={() => {
        const localSummary =
          `Kebetulan ${result.coincidence}x, mendadak ${result.sudden}x, ` +
          `pertanyaan menggantung ${result.openQuestions}, lompat waktu ${result.timelineJumps}x. ` +
          result.findings.join(" ");
        return {
          valid: result.words >= 30,
          hint: "Tempel teks minimal 30 kata buat dicek plot hole-nya.",
          localSummary,
          composedText: composeToolText(
            tool, [{ label: "Teks", text }], localSummary,
          ),
          localNode,
        };
      }}
    >
      <TextField
        id="plothole-teks" label="Teks / bab / ringkasan plot" value={text}
        onChange={setText}
        placeholder="Tempel bab, adegan, atau ringkasan plotmu…" rows={9}
      />
    </KepenulisanShell>
  );
}

/* ---------------- 4. Show, Don't Tell ---------------- */

export function ShowDontTellSection() {
  const [text, setText] = useState("");
  const result = useMemo(() => showDontTell(text), [text]);
  const tool = kepenulisanTool("showtell");
  const hitWords = useMemo(
    () => [
      ...result.telling.map((h) => h.word.split(" ").pop() ?? h.word),
      ...result.weak.map((h) => h.word),
      ...result.passive.map((h) => h.word),
    ],
    [result],
  );

  const localNode = (
    <div className="space-y-3">
      <StatGrid stats={[
        ["Label emosi (telling)", `${result.tellingTotal}x`],
        ["Kata lemah", `${result.weakTotal}x`],
        ["Pasif di-", `${result.passiveTotal}x (${result.passivePct}%)`],
        ["Rata-rata kalimat", `${result.avgSentenceWords} kata`],
      ]} />
      <p className="text-sm leading-6 text-ink/80 dark:text-white/80">
        <strong className="text-ink dark:text-white">{`Ritme: `}</strong>
        {`${result.rhythmLabel} ${result.shortSentences} kalimat pendek, ${result.longSentences} kalimat >30 kata.`}
      </p>
      <p className="text-sm leading-6 text-ink/80 dark:text-white/80">
        <strong className="text-ink dark:text-white">{`Keterbacaan: `}</strong>
        {`${result.readabilityLabel} Rata-rata ${result.avgSyllables} suku kata/kata, kata panjang ${result.longWordPct}%.`}
      </p>
      <Findings items={result.findings} />
      {hitWords.length && text.trim() ? (
        <div>
          <h4 className="mb-1.5 text-[13px] font-extrabold uppercase tracking-wide text-ink/60 dark:text-white/60">
            Sorotan kata telling/lemah/pasif
          </h4>
          <Highlighted segments={highlightWords(text, hitWords)} />
        </div>
      ) : null}
    </div>
  );

  return (
    <KepenulisanShell
      toolId="showtell"
      onPick={(p) => setText(p.text)}
      preview={
        result.words ? (
          <p className="mt-4 text-sm font-semibold text-ink/70 dark:text-white/70">
            {`${result.words} kata · telling ${result.tellingTotal}x · kata lemah ${result.weakTotal}x · pasif ${result.passivePct}%.`}
          </p>
        ) : null
      }
      buildRun={() => {
        const localSummary =
          `Telling ${result.tellingTotal}x, kata lemah ${result.weakTotal}x, ` +
          `pasif ${result.passiveTotal}x (${result.passivePct}%), rata-rata ` +
          `${result.avgSentenceWords} kata/kalimat. ${result.rhythmLabel} ` +
          `${result.readabilityLabel} ${result.findings.join(" ")}`;
        return {
          valid: result.words >= 30,
          hint: "Tempel teks minimal 30 kata buat dicek show/tell-nya.",
          localSummary,
          composedText: composeToolText(
            tool, [{ label: "Teks", text }], localSummary,
          ),
          localNode,
        };
      }}
    >
      <TextField
        id="showtell-teks" label="Teks / adegan" value={text}
        onChange={setText} placeholder="Tempel narasi atau adeganmu…" rows={9}
      />
    </KepenulisanShell>
  );
}

/* ---------------- 5. Cek POV ---------------- */

export function CekPovSection() {
  const [text, setText] = useState("");
  const result = useMemo(() => povCheck(text), [text]);
  const tool = kepenulisanTool("pov");

  const localNode = (
    <div className="space-y-3">
      <StatGrid stats={[
        ["POV dominan", result.dominant],
        ["Porsi dominan", `${result.dominantPct}%`],
        ["Aku/saya", `${result.firstPerson}x`],
        ["Dia/ia", `${result.thirdPerson}x`],
      ]} />
      <p className="text-sm leading-6 text-ink/80 dark:text-white/80">
        {`Kamu/kau ${result.secondPerson}x · penanda lampau ${result.tensePast}x · masa depan ${result.tenseFuture}x.`}
        {result.mindReading.length
          ? ` Penanda isi kepala: ${result.mindReading.map((h) => `${h.word} ${h.count}x`).join(", ")}.`
          : ""}
      </p>
      <Findings items={result.findings} />
    </div>
  );

  return (
    <KepenulisanShell
      toolId="pov"
      onPick={(p) => setText(p.text)}
      preview={
        result.words ? (
          <p className="mt-4 text-sm font-semibold text-ink/70 dark:text-white/70">
            {`${result.words} kata · POV terbaca: ${result.dominant} (${result.dominantPct}%).`}
          </p>
        ) : null
      }
      buildRun={() => {
        const localSummary =
          `POV dominan ${result.dominant} (${result.dominantPct}%). ` +
          `Aku/saya ${result.firstPerson}x, kamu/kau ${result.secondPerson}x, ` +
          `dia/ia ${result.thirdPerson}x. ${result.findings.join(" ")}`;
        return {
          valid: result.words >= 30,
          hint: "Tempel teks minimal 30 kata buat dicek POV-nya.",
          localSummary,
          composedText: composeToolText(
            tool, [{ label: "Teks", text }], localSummary,
          ),
          localNode,
        };
      }}
    >
      <TextField
        id="pov-teks" label="Teks / adegan" value={text}
        onChange={setText} placeholder="Tempel narasi atau adeganmu…" rows={9}
      />
    </KepenulisanShell>
  );
}

/* ---------------- 6. Judul, Logline & Blurb ---------------- */

export function JudulBlurbSection() {
  const [judul, setJudul] = useState("");
  const [logline, setLogline] = useState("");
  const [blurb, setBlurb] = useState("");
  const [hook, setHook] = useState("");
  const input = { judul, logline, blurb, hook };
  const result = useMemo(() => blurbCheck(input), [judul, logline, blurb, hook]);
  const tool = kepenulisanTool("blurb");

  const localNode = (
    <div className="space-y-3">
      <StatGrid stats={[
        ["Skor cek lokal", `${result.score}/100`],
        ["Judul", `${result.judulWords} kata`],
        ["Logline", `${result.loglineWords} kata`],
        ["Blurb", `${result.blurbWords} kata`],
      ]} />
      <CheckList checks={result.checks} />
    </div>
  );

  return (
    <KepenulisanShell
      toolId="blurb"
      onPick={(p) => {
        if (!judul) setJudul(p.workTitle);
        setHook((prev) => prev || p.text.split("\n").find((l) => l.trim())?.slice(0, 300) || prev);
      }}
      pickLabel="Ambil Judul & Hook dari Bab"
      preview={
        judul || logline || blurb || hook ? (
          <p className="mt-4 text-sm font-semibold text-ink/70 dark:text-white/70">
            {`Skor cek lokal ${result.score}/100 · blurb ${result.blurbWords} kata.`}
          </p>
        ) : null
      }
      buildRun={() => {
        const localSummary =
          `Skor lokal ${result.score}/100. ` +
          result.checks.map((c) => `${c.label}: ${c.note}`).join(" ");
        return {
          valid: countWords(`${judul} ${logline} ${blurb}`) >= 8,
          hint: "Isi minimal judul + logline/blurb (total 8 kata) dulu.",
          localSummary,
          composedText: composeToolText(tool, [
            { label: "Judul", text: judul },
            { label: "Logline", text: logline },
            { label: "Blurb", text: blurb },
            { label: "Hook kalimat pembuka", text: hook },
          ], localSummary),
          localNode,
        };
      }}
    >
      <div className="grid gap-4 min-[640px]:grid-cols-2">
        <InputField
          id="blurb-judul" label="Judul" value={judul} onChange={setJudul}
          placeholder="Judul karyamu"
        />
        <InputField
          id="blurb-hook" label="Hook (kalimat pembuka)" value={hook}
          onChange={setHook} placeholder="Kalimat pertama bab 1"
        />
      </div>
      <TextField
        id="blurb-logline" label="Logline (1 kalimat)" value={logline}
        onChange={setLogline} rows={2}
        placeholder="Tokoh + keinginan + halangan dalam satu kalimat…"
      />
      <TextField
        id="blurb-blurb" label="Blurb" value={blurb} onChange={setBlurb}
        rows={5} placeholder="Blurb 50-150 kata tanpa spoiler akhir…"
      />
    </KepenulisanShell>
  );
}

/* ---------------- 7. Outline & Beat Sheet ---------------- */

export function OutlineBeatSection() {
  const [premis, setPremis] = useState("");
  const [tokoh, setTokoh] = useState("");
  const [keinginan, setKeinginan] = useState("");
  const [luka, setLuka] = useState("");
  const [akhir, setAkhir] = useState("");
  const [outline, setOutline] = useState("");
  const input = { premis, tokoh, keinginan, luka, akhir, outline };
  const result = useMemo(
    () => outlineCheck(input),
    [premis, tokoh, keinginan, luka, akhir, outline],
  );
  const tool = kepenulisanTool("outline");

  const localNode = (
    <div className="space-y-3">
      <StatGrid stats={[
        ["Skor cek lokal", `${result.score}/100`],
        ["Beat tertulis", `${result.beatCount}`],
        ["Premis", `${countWords(premis)} kata`],
        ["Tokoh", tokoh.trim() || "Belum diisi"],
      ]} />
      <CheckList checks={result.checks} />
    </div>
  );

  return (
    <KepenulisanShell
      toolId="outline"
      onPick={(p) => setOutline((prev) => prev || p.text.slice(0, 6000))}
      pickLabel="Ambil Teks Bab jadi Bahan Outline"
      preview={
        premis || outline ? (
          <p className="mt-4 text-sm font-semibold text-ink/70 dark:text-white/70">
            {`Skor cek lokal ${result.score}/100 · ${result.beatCount} beat tertulis.`}
          </p>
        ) : null
      }
      buildRun={() => {
        const localSummary =
          `Skor lokal ${result.score}/100, ${result.beatCount} beat. ` +
          result.checks.filter((c) => !c.ok)
            .map((c) => `${c.label}: ${c.note}`).join(" ");
        return {
          valid: countWords(premis) >= 8,
          hint: "Isi premis minimal 8 kata: siapa, mau apa, apa halangannya.",
          localSummary,
          composedText: composeToolText(tool, [
            { label: "Premis", text: premis },
            { label: "Tokoh utama", text: tokoh },
            { label: "Keinginan tokoh", text: keinginan },
            { label: "Luka/kebutuhan tokoh", text: luka },
            { label: "Akhir yang terbayang", text: akhir },
            { label: "Outline saat ini", text: outline },
          ], localSummary),
          localNode,
        };
      }}
    >
      <TextField
        id="outline-premis" label="Premis" value={premis}
        onChange={setPremis} rows={3}
        placeholder="Siapa tokohnya, mau apa, apa halangan terbesarnya…"
      />
      <div className="grid gap-4 min-[640px]:grid-cols-2">
        <InputField
          id="outline-tokoh" label="Tokoh utama" value={tokoh}
          onChange={setTokoh} placeholder="Nama + sifat inti"
        />
        <InputField
          id="outline-keinginan" label="Keinginan tokoh" value={keinginan}
          onChange={setKeinginan} placeholder="Yang ia kejar di luar"
        />
        <InputField
          id="outline-luka" label="Luka / kebutuhan batin" value={luka}
          onChange={setLuka} placeholder="Yang sebenarnya ia butuhkan"
        />
        <InputField
          id="outline-akhir" label="Akhir yang terbayang" value={akhir}
          onChange={setAkhir} placeholder="Tokoh berubah jadi apa"
        />
      </div>
      <TextField
        id="outline-outline" label="Outline saat ini (opsional, 1 beat per baris)"
        value={outline} onChange={setOutline} rows={6}
        placeholder={"Pembuka: …\nPemicu: …\nTitik tengah: …\nKlimaks: …\nResolusi: …"}
      />
    </KepenulisanShell>
  );
}
