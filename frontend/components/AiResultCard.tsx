"use client";

import type { ReactNode } from "react";
import { DictionaryPopup } from "@/components/DictionaryPopup";

// Render hasil AI sebagai card rapi. Parser toleran terhadap
// markdown lama (**bold**, ### judul) supaya simbol mentah tidak
// pernah tampil, sekaligus membatasi tiap bagian maks 3 poin.

function cleanInline(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*([^*\n]+)\*/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/[*_`#]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanLines(text: string): string[] {
  return text
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => cleanInline(line.replace(/^\s{0,3}#{1,6}\s*/, "")))
    .filter(Boolean);
}

type SectionKey = "strengths" | "problems" | "suggestions";

const SECTION_ALIASES: Record<string, SectionKey> = {
  kekuatan: "strengths",
  "yang sudah bagus": "strengths",
  kelebihan: "strengths",
  masalah: "problems",
  "masalah utama": "problems",
  kelemahan: "problems",
  "yang perlu diperbaiki": "problems",
  saran: "suggestions",
  "langkah revisi": "suggestions",
  "langkah perbaikan": "suggestions",
  "3 langkah revisi": "suggestions",
  "3 langkah perbaikan": "suggestions",
  langkah: "suggestions",
};

function sectionOf(line: string): SectionKey | null {
  const key = line.replace(/:$/, "").trim().toLowerCase();
  return SECTION_ALIASES[key] ?? null;
}

export type ParsedAiAnalysis = {
  score: number | null;
  summary: string;
  strengths: string[];
  problems: string[];
  suggestions: string[];
  fallback: string[];
};

export function parseAiAnalysis(text: string): ParsedAiAnalysis {
  const out: ParsedAiAnalysis = {
    score: null, summary: "", strengths: [], problems: [],
    suggestions: [], fallback: [],
  };
  let current: SectionKey | null = null;

  for (const rawLine of cleanLines(text)) {
    const score = rawLine.match(/^skor\s*:?\s*(\d{1,3})(?:\s*\/\s*100)?\.?$/i);
    if (score) {
      out.score = Math.max(0, Math.min(100, Number(score[1])));
      continue;
    }
    const summary = rawLine.match(/^(?:ringkas|ringkasan|kesimpulan)\s*:\s*(.+)$/i);
    if (summary) {
      out.summary = summary[1];
      continue;
    }
    const section = sectionOf(rawLine);
    if (section) {
      current = section;
      continue;
    }
    // Judul bagian lama yang tidak dikenal: lewati, isinya tetap
    // masuk fallback bila belum ada bagian yang aktif.
    const bullet = rawLine.match(/^(?:[-•–]|\d+[.)])\s+(.+)$/);
    const point = bullet ? bullet[1] : rawLine;
    if (current) {
      const list = out[current];
      if (bullet || list.length === 0) {
        if (list.length < 3) list.push(point);
      } else if (list.length > 0) {
        list[list.length - 1] = `${list[list.length - 1]} ${point}`;
      }
    } else if (!/^(analisis|hasil analisis)\b/i.test(point)) {
      out.fallback.push(point);
    }
  }
  if (!out.summary && out.fallback.length) {
    out.summary = out.fallback.shift() ?? "";
  }
  out.fallback = out.fallback.slice(0, 3);
  return out;
}

function PointList({ title, points, tone }: {
  title: string; points: string[]; tone: string;
}) {
  if (!points.length) return null;
  return (
    <div className="rounded-[16px] bg-ink/[0.035] px-4 py-3.5 dark:bg-white/[0.05]">
      <h4 className="flex items-center gap-2 text-sm font-extrabold text-ink dark:text-white">
        <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${tone}`} />
        {title}
      </h4>
      <ul className="mt-2 space-y-1.5">
        {points.slice(0, 3).map((point, i) => (
          <li key={i} className="flex gap-2 text-sm leading-6 text-ink/80 dark:text-white/80">
            <span aria-hidden="true" className="mt-[9px] h-1 w-1 shrink-0 rounded-full bg-ink/35 dark:bg-white/35" />
            <span>{point}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AiResultPopup({ eyebrow, title, note, onClose, children }: {
  eyebrow: string; title: string; note?: string;
  onClose: () => void; children: ReactNode;
}) {
  return (
    <DictionaryPopup eyebrow={eyebrow} title={title} onClose={onClose}>
      {note ? (
        <p role="status" className="mb-3 text-sm font-semibold text-ink/70 dark:text-white/70">
          {note}
        </p>
      ) : null}
      {children}
    </DictionaryPopup>
  );
}

export function AiAnalysisCard({ reply, local = false }: {
  reply: string; local?: boolean;
}) {
  const parsed = parseAiAnalysis(reply);
  const hasSections = parsed.strengths.length || parsed.problems.length ||
    parsed.suggestions.length;
  return (
    <div className="overflow-hidden rounded-[20px] border border-ice/25 bg-white/60 dark:border-ice/20 dark:bg-black/20">
      <div className="flex items-center gap-4 border-b border-ink/[0.07] px-4 py-3.5 dark:border-white/[0.08]">
        {parsed.score !== null ? (
          <div className="shrink-0 text-center">
            <p className="text-[28px] font-extrabold leading-none tabular-nums text-ice-deep dark:text-ice-bright">
              {parsed.score}
            </p>
            <p className="mt-1 text-[11px] font-bold uppercase tracking-wide text-ink/50 dark:text-white/50">
              Skor / 100
            </p>
          </div>
        ) : null}
        <div className="min-w-0">
          <p className="text-[12px] font-extrabold uppercase tracking-wide text-ice-deep dark:text-ice-bright">
            {local ? "Analisis Cepat" : "Hasil Analisis AI"}
          </p>
          {parsed.summary ? (
            <p className="mt-1 text-sm font-semibold leading-6 text-ink dark:text-white">
              {parsed.summary}
            </p>
          ) : null}
        </div>
      </div>
      <div className="grid gap-2.5 p-3 sm:grid-cols-3">
        <PointList title="Kekuatan" points={parsed.strengths} tone="bg-emerald-500" />
        <PointList title="Masalah" points={parsed.problems} tone="bg-amber-500" />
        <PointList title="Saran" points={parsed.suggestions} tone="bg-ice" />
        {!hasSections && parsed.fallback.length ? (
          <div className="sm:col-span-3">
            <PointList title="Catatan" points={parsed.fallback} tone="bg-ice" />
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function AiPromptCard({ reply }: { reply: string }) {
  let tema = "";
  let target = "";
  const promptLines: string[] = [];
  for (const line of cleanLines(reply)) {
    const match = line.match(/^(tema|target|prompt)\s*:\s*(.+)$/i);
    if (match?.[1].toLowerCase() === "tema") tema = match[2];
    else if (match?.[1].toLowerCase() === "target") target = match[2];
    else promptLines.push(match ? match[2] : line);
  }
  return (
    <div>
      {(tema || target) ? (
        <p className="flex flex-wrap items-center gap-2">
          {tema ? (
            <span className="rounded-full bg-ice-soft px-3 py-1 text-[12px] font-bold text-ice-deep dark:bg-ice/15 dark:text-ice-bright">
              {`${tema} `}
            </span>
          ) : null}
          {target ? (
            <span className="text-[13px] font-semibold text-ink/55 dark:text-white/55">
              {`Target: ${target}`}
            </span>
          ) : null}
        </p>
      ) : null}
      <p className="mt-3 max-w-3xl font-reader text-[19px] leading-relaxed text-ink dark:text-white">
        {promptLines.join(" ")}
      </p>
    </div>
  );
}

// Teks AI umum (Tanya AI): judul jadi tebal, poin jadi daftar,
// simbol markdown mentah dibersihkan.
export function CleanAiText({ text }: { text: string }) {
  const blocks: { heading?: string; points: string[]; paragraphs: string[] }[] = [];
  let current: { heading?: string; points: string[]; paragraphs: string[] } = { points: [], paragraphs: [] };
  blocks.push(current);
  for (const line of cleanLines(text)) {
    const heading = line.match(/^([^:]{2,40}):\s*(.*)$/);
    const bullet = line.match(/^(?:[-•–]|\d+[.)])\s+(.+)$/);
    if (bullet) {
      current.points.push(bullet[1]);
    } else if (heading && /^(diagnosis|langkah|materi terkait|saran|kesimpulan|catatan)$/i.test(heading[1])) {
      current = { heading: heading[1], points: [], paragraphs: [] };
      blocks.push(current);
      if (heading[2]) current.paragraphs.push(heading[2]);
    } else {
      current.paragraphs.push(line);
    }
  }
  return (
    <div className="space-y-2.5">
      {blocks.map((block, i) => (
        <div key={i}>
          {block.heading ? (
            <p className="font-extrabold text-ink dark:text-white">{block.heading}</p>
          ) : null}
          {block.paragraphs.map((p, j) => <p key={j}>{p}</p>)}
          {block.points.length ? (
            <ul className="mt-1 space-y-1">
              {block.points.slice(0, 5).map((point, j) => (
                <li key={j} className="flex gap-2">
                  <span aria-hidden="true" className="mt-[9px] h-1 w-1 shrink-0 rounded-full bg-current opacity-50" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ))}
    </div>
  );
}
