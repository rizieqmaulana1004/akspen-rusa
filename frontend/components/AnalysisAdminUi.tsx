"use client";

// UI bersama Analisis Admin member: pemilih mode penilaian,
// chip status, tampilan penilaian (AI/admin), perbandingan
// rubrik + dua kolom hasil, dan alur kirim bersama tool
// Analisis + pintu Studio Sastra. Hasil hanya penilaian:
// naskah member tidak pernah diubah dari sini.

import { parseAiAnalysis } from "@/components/AiResultCard";
import { runAkspenAiTool } from "@/lib/akspenAi";
import {
  ANALYSIS_KIND_LABEL,
  ANALYSIS_MODE_LABEL,
  ANALYSIS_STATUS_LABEL,
  createAnalysisRequest,
  type AnalysisKind,
  type AnalysisMode,
  type AnalysisRequestItem,
  type AnalysisStatus,
  type Assessment,
  type CreateAnalysisPayload,
} from "@/lib/akspenAnalysis";

export const RIWAYAT_ANALISIS_HREF = "/tools/riwayat-analisis";

/* ---------------- alur kirim bersama ---------------- */

export interface SubmitAnalysisInput {
  kind: AnalysisKind;
  mode: AnalysisMode;
  title: string;
  workTitle: string;
  chapterTitle: string;
  text: string;
  note: string;
}

export interface SubmitAnalysisResult {
  /** Permintaan tersimpan (null bila mode AI gagal sebelum simpan). */
  item: AnalysisRequestItem | null;
  /** Balasan AI mentah ("" bila tidak jalan/gagal). */
  aiReply: string;
  aiFailed: boolean;
  remaining: number | null;
  /** Payload siap kirim ulang tanpa menjalankan AI lagi. */
  payload: CreateAnalysisPayload;
}

/**
 * Mode ai/both: AI existing jalan dulu (12.000 karakter pertama),
 * hasilnya disimpan sebagai ai_result. Mode admin/both masuk
 * antrean admin. AI gagal pada mode both tidak membatalkan
 * antrean admin; pada mode ai tidak ada yang disimpan (analisis
 * lokal bukan hasil AI). Kegagalan POST dilempar ke pemanggil,
 * yang bisa mengirim ulang payload yang sama.
 */
export async function submitAnalysis(
  input: SubmitAnalysisInput,
  onStage?: (stage: "ai" | "queue") => void,
): Promise<SubmitAnalysisResult> {
  let aiReply = "";
  let aiFailed = false;
  let remaining: number | null = null;
  if (input.mode !== "admin") {
    onStage?.("ai");
    try {
      const r = await runAkspenAiTool(input.kind, input.text.slice(0, 12000));
      if (!r.reply.trim()) throw new Error("empty_reply");
      aiReply = r.reply;
      remaining = r.remaining;
    } catch {
      aiFailed = true;
    }
  }
  const payload: CreateAnalysisPayload = { ...input, aiResult: aiReply };
  if (input.mode === "ai" && aiFailed) {
    return { item: null, aiReply, aiFailed, remaining, payload };
  }
  onStage?.("queue");
  try {
    const item = await createAnalysisRequest(payload);
    return { item, aiReply, aiFailed, remaining, payload };
  } catch (err) {
    // Payload (termasuk ai_result) menempel di error supaya
    // kirim ulang tidak menjalankan AI lagi.
    if (err && typeof err === "object") {
      (err as { analysisPayload?: CreateAnalysisPayload }).analysisPayload =
        payload;
    }
    throw err;
  }
}

/** Judul permintaan: isian member, atau susunan konteksnya. */
export function defaultAnalysisTitle(input: {
  kind: AnalysisKind;
  title: string;
  workTitle: string;
  chapterTitle: string;
}): string {
  const own = input.title.trim();
  if (own) return own;
  const context = [input.chapterTitle.trim(), input.workTitle.trim()]
    .filter(Boolean)
    .join(" · ");
  return context
    ? `${ANALYSIS_KIND_LABEL[input.kind]} — ${context}`
    : ANALYSIS_KIND_LABEL[input.kind];
}

/* ---------------- pemilih mode ---------------- */

const MODE_DESC: Record<AnalysisMode, string> = {
  ai: "Langsung, memakai kuota AI harian.",
  admin: "Masuk antrean, dinilai admin.",
  both: "AI sekarang, admin menyusul. Bisa dibandingkan.",
};

export function AnalysisModePicker({
  value,
  onChange,
  modes = ["ai", "admin", "both"],
  disabled = false,
  name,
}: {
  value: AnalysisMode;
  onChange: (mode: AnalysisMode) => void;
  modes?: AnalysisMode[];
  disabled?: boolean;
  name: string;
}) {
  return (
    <fieldset disabled={disabled}>
      <legend className="aks-label">Dinilai oleh</legend>
      <div
        className={`mt-1.5 grid gap-2 ${
          modes.length === 3
            ? "min-[480px]:grid-cols-3"
            : "min-[480px]:grid-cols-2"
        }`}
        role="radiogroup"
        aria-label="Pilihan penilai"
      >
        {modes.map((mode) => {
          const active = value === mode;
          return (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={active}
              data-mode-name={name}
              onClick={() => onChange(mode)}
              className={`min-h-[44px] rounded-lg border px-3.5 py-2.5 text-left transition active:scale-[0.99] ${
                active
                  ? "border-ice bg-ice-soft dark:border-ice/60 dark:bg-ice/15"
                  : "border-ink/15 bg-white hover:border-ink/30 dark:border-white/15 dark:bg-graphite dark:hover:border-white/30"
              }`}
            >
              <span className="flex items-center gap-2 text-sm font-bold text-ink dark:text-white">
                <span
                  aria-hidden="true"
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${
                    active
                      ? "border-ice-deep dark:border-ice-bright"
                      : "border-ink/30 dark:border-white/30"
                  }`}
                >
                  {active ? (
                    <span className="h-2 w-2 rounded-full bg-ice-deep dark:bg-ice-bright" />
                  ) : null}
                </span>
                {ANALYSIS_MODE_LABEL[mode]}
              </span>
              <span className="mt-1 block text-[13px] leading-5 text-ink/60 dark:text-white/60">
                {MODE_DESC[mode]}
              </span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/* ---------------- chip ---------------- */

const STATUS_CLASS: Record<AnalysisStatus, string> = {
  pending: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  reviewing: "bg-ice-soft text-ice-deep dark:bg-ice/15 dark:text-ice-bright",
  done: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  rejected: "bg-red-500/12 text-red-700 dark:text-red-300",
};

export function AnalysisStatusChip({ status }: { status: AnalysisStatus }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-bold leading-none ${STATUS_CLASS[status]}`}
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
      {ANALYSIS_STATUS_LABEL[status]}
    </span>
  );
}

export function AnalysisMetaChips({ item }: { item: AnalysisRequestItem }) {
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <span className="rounded-full bg-ink/[0.06] px-2.5 py-1 text-[12px] font-bold leading-none text-ink/70 dark:bg-white/[0.08] dark:text-white/70">
        {ANALYSIS_KIND_LABEL[item.kind]}
      </span>
      <span className="rounded-full bg-ink/[0.06] px-2.5 py-1 text-[12px] font-bold leading-none text-ink/70 dark:bg-white/[0.08] dark:text-white/70">
        {ANALYSIS_MODE_LABEL[item.mode]}
      </span>
      <AnalysisStatusChip status={item.status} />
    </span>
  );
}

/* ---------------- tampilan penilaian ---------------- */

/** Penilaian AI item: terstruktur, atau parse balasan mentah. */
export function aiAssessmentOf(item: AnalysisRequestItem): Assessment | null {
  if (item.ai) return item.ai;
  if (!item.aiRaw) return null;
  const parsed = parseAiAnalysis(item.aiRaw);
  const assessment: Assessment = {
    score: parsed.score,
    summary: parsed.summary,
    strengths: parsed.strengths,
    problems: parsed.problems,
    suggestions: [...parsed.suggestions, ...parsed.fallback],
    rubric: [],
    sectionComments: [],
    reviewer: "",
  };
  return assessment.score === null && !assessment.summary &&
      !assessment.strengths.length && !assessment.problems.length &&
      !assessment.suggestions.length
    ? null
    : assessment;
}

function PointList({ title, points, tone }: {
  title: string; points: string[]; tone: string;
}) {
  if (!points.length) return null;
  return (
    <div className="rounded-[16px] bg-ink/[0.035] px-4 py-3.5 dark:bg-white/[0.05]">
      <h5 className="flex items-center gap-2 text-sm font-extrabold text-ink dark:text-white">
        <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${tone}`} />
        {title}
      </h5>
      <ul className="mt-2 space-y-1.5">
        {points.map((point, i) => (
          <li key={i} className="flex gap-2 text-sm leading-6 text-ink/80 dark:text-white/80">
            <span aria-hidden="true" className="mt-[9px] h-1 w-1 shrink-0 rounded-full bg-ink/35 dark:bg-white/35" />
            <span>{point}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ScoreBar({ score, max }: { score: number; max: number }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (score / max) * 100)) : 0;
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      <span className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-ink/10 dark:bg-white/10">
        <span
          className="block h-full rounded-full bg-ice transition-all"
          style={{ width: `${pct}%` }}
        />
      </span>
      <span className="shrink-0 text-[13px] font-bold tabular-nums text-ink dark:text-white">
        {score}
        <span className="font-semibold text-ink/45 dark:text-white/45">
          /{max}
        </span>
      </span>
    </span>
  );
}

export function AssessmentView({
  assessment,
  emptyText,
  hideRubric = false,
}: {
  assessment: Assessment | null;
  emptyText: string;
  /** Rubrik sudah tampil di tabel perbandingan di atasnya. */
  hideRubric?: boolean;
}) {
  if (!assessment) {
    return (
      <p className="rounded-[16px] bg-ink/[0.035] px-4 py-3.5 text-sm leading-6 text-ink/60 dark:bg-white/[0.05] dark:text-white/60">
        {emptyText}
      </p>
    );
  }
  return (
    <div className="space-y-2.5">
      {(assessment.score !== null || assessment.summary) && (
        <div className="flex items-center gap-4 rounded-[16px] bg-ink/[0.035] px-4 py-3.5 dark:bg-white/[0.05]">
          {assessment.score !== null ? (
            <div className="shrink-0 text-center">
              <p className="text-[28px] font-extrabold leading-none tabular-nums text-ice-deep dark:text-ice-bright">
                {assessment.score}
              </p>
              <p className="mt-1 text-[11px] font-bold uppercase tracking-wide text-ink/50 dark:text-white/50">
                Skor / 100
              </p>
            </div>
          ) : null}
          {assessment.summary ? (
            <p className="min-w-0 text-sm font-semibold leading-6 text-ink dark:text-white">
              {assessment.summary}
            </p>
          ) : null}
        </div>
      )}
      {assessment.rubric.length && !hideRubric ? (
        <div className="rounded-[16px] bg-ink/[0.035] px-4 py-3.5 dark:bg-white/[0.05]">
          <h5 className="text-sm font-extrabold text-ink dark:text-white">
            Rubrik Aspek
          </h5>
          <ul className="mt-2.5 space-y-2.5">
            {assessment.rubric.map((aspect) => (
              <li key={aspect.name}>
                <span className="flex items-center gap-3">
                  <span className="w-28 shrink-0 truncate text-[13px] font-semibold text-ink/75 dark:text-white/75" title={aspect.name}>
                    {aspect.name}
                  </span>
                  <ScoreBar score={aspect.score} max={aspect.max} />
                </span>
                {aspect.note ? (
                  <span className="mt-0.5 block pl-28 text-[13px] leading-5 text-ink/55 dark:text-white/55">
                    {aspect.note}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <PointList title="Kekuatan" points={assessment.strengths} tone="bg-emerald-500" />
      <PointList title="Masalah" points={assessment.problems} tone="bg-amber-500" />
      <PointList title="Saran" points={assessment.suggestions} tone="bg-ice" />
      {assessment.sectionComments.length ? (
        <div className="rounded-[16px] bg-ink/[0.035] px-4 py-3.5 dark:bg-white/[0.05]">
          <h5 className="text-sm font-extrabold text-ink dark:text-white">
            Komentar per Bagian
          </h5>
          <ul className="mt-2 space-y-2.5">
            {assessment.sectionComments.map((c, i) => (
              <li key={i} className="text-sm leading-6 text-ink/80 dark:text-white/80">
                {c.section ? (
                  <span className="mb-0.5 block border-l-2 border-ice pl-2.5 font-reader text-[15px] italic text-ink/70 dark:text-white/70">
                    {c.section}
                  </span>
                ) : null}
                {c.comment}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {assessment.reviewer ? (
        <p className="text-[13px] font-semibold text-ink/50 dark:text-white/50">
          Dinilai oleh {assessment.reviewer}
        </p>
      ) : null}
    </div>
  );
}

/* ---------------- perbandingan AI vs Admin ---------------- */

function RubricCompare({
  ai,
  admin,
}: {
  ai: Assessment | null;
  admin: Assessment | null;
}) {
  const names: string[] = [];
  for (const a of [...(ai?.rubric ?? []), ...(admin?.rubric ?? [])]) {
    if (!names.some((n) => n.toLowerCase() === a.name.toLowerCase())) {
      names.push(a.name);
    }
  }
  if (!names.length) return null;
  const find = (assessment: Assessment | null, name: string) =>
    assessment?.rubric.find(
      (a) => a.name.toLowerCase() === name.toLowerCase(),
    ) ?? null;
  return (
    <div className="rounded-[16px] border border-ink/[0.08] px-4 py-3.5 dark:border-white/[0.09]">
      <h4 className="text-sm font-extrabold text-ink dark:text-white">
        Rubrik per Aspek
      </h4>
      <div className="mt-2.5 grid grid-cols-[minmax(84px,1fr)_1.4fr_1.4fr] items-center gap-x-3 gap-y-2.5">
        <span className="text-[12px] font-bold uppercase tracking-wide text-ink/45 dark:text-white/45">
          Aspek
        </span>
        <span className="text-[12px] font-bold uppercase tracking-wide text-ink/45 dark:text-white/45">
          AI
        </span>
        <span className="text-[12px] font-bold uppercase tracking-wide text-ink/45 dark:text-white/45">
          Admin
        </span>
        {names.map((name) => {
          const a = find(ai, name);
          const b = find(admin, name);
          return (
            <span key={name} className="contents">
              <span className="min-w-0 break-words text-[13px] font-semibold text-ink/80 dark:text-white/80">
                {name}
              </span>
              {a ? (
                <ScoreBar score={a.score} max={a.max} />
              ) : (
                <span className="text-[13px] font-semibold text-ink/35 dark:text-white/35">—</span>
              )}
              {b ? (
                <ScoreBar score={b.score} max={b.max} />
              ) : (
                <span className="text-[13px] font-semibold text-ink/35 dark:text-white/35">—</span>
              )}
            </span>
          );
        })}
      </div>
    </div>
  );
}

function adminEmptyText(item: AnalysisRequestItem): string {
  if (item.mode === "ai") return "Penilaian admin tidak dipilih untuk kiriman ini.";
  if (item.status === "pending") return "Menunggu admin menilai. Hasilnya tampil di sini.";
  if (item.status === "reviewing") return "Sedang dinilai admin. Hasilnya tampil di sini.";
  if (item.status === "rejected") {
    return item.rejectReason
      ? `Ditolak admin: ${item.rejectReason}`
      : "Kiriman ini ditolak admin.";
  }
  return "Hasil admin belum tampil.";
}

function aiEmptyText(item: AnalysisRequestItem): string {
  if (item.mode === "admin") return "Penilaian AI tidak dipilih untuk kiriman ini.";
  return "Hasil AI belum ada untuk kiriman ini.";
}

/** Hasil AI vs Admin berdampingan (HP bertumpuk). */
export function AnalysisCompare({ item }: { item: AnalysisRequestItem }) {
  const ai = aiAssessmentOf(item);
  const admin = item.admin;
  const aiScore = ai?.score ?? null;
  const adminScore = admin?.score ?? null;
  const bothScores = aiScore !== null && adminScore !== null;
  const delta = bothScores ? adminScore - aiScore : 0;
  const hasRubric = Boolean(ai?.rubric.length || admin?.rubric.length);
  return (
    <div className="space-y-3">
      {bothScores ? (
        <p className="text-sm font-semibold text-ink/70 dark:text-white/70">
          {`Skor AI ${aiScore} · Skor Admin ${adminScore}`}
          {delta !== 0
            ? ` · admin ${delta > 0 ? `${delta} poin lebih tinggi` : `${Math.abs(delta)} poin lebih rendah`}`
            : " · sama persis"}
        </p>
      ) : null}
      <RubricCompare ai={ai} admin={admin} />
      <div className="grid items-start gap-3 lg:grid-cols-2">
        <section
          aria-label="Hasil analisis AI"
          className="rounded-[20px] border border-ice/25 bg-white/60 p-3.5 dark:border-ice/20 dark:bg-black/20"
        >
          <h4 className="mb-2.5 text-[12px] font-extrabold uppercase tracking-wide text-ice-deep dark:text-ice-bright">
            Hasil AI
          </h4>
          <AssessmentView assessment={ai} emptyText={aiEmptyText(item)} hideRubric={hasRubric} />
        </section>
        <section
          aria-label="Hasil analisis admin"
          className="rounded-[20px] border border-ink/[0.1] bg-white/60 p-3.5 dark:border-white/[0.12] dark:bg-black/20"
        >
          <h4 className="mb-2.5 text-[12px] font-extrabold uppercase tracking-wide text-ink/70 dark:text-white/70">
            Hasil Admin
          </h4>
          <AssessmentView assessment={admin} emptyText={adminEmptyText(item)} hideRubric={hasRubric} />
        </section>
      </div>
    </div>
  );
}
