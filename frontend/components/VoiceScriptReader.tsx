"use client";

// Contracted-chapter script reader for recording: large Newsreader
// type, focus mode (non-active paragraphs dimmed), active-paragraph
// marker (click to set, prev/next to follow), adjustable text size
// (persisted), optional slow auto-scroll, and word search with jump.
// The manuscript itself is fetched by the parent from the
// party-only endpoint; this component only renders what it is given.

import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { vt, vtFill } from "@/lib/voiceText";
import { searchParagraphs, splitParagraphs } from "@/lib/voiceTakes";
import { secondaryButtonClass } from "./MarketplaceUi";

const SIZE_KEY = "novelovia_voice_script_size";
const SIZES = [18, 20, 22, 25, 28, 32];

export function VoiceScriptReader({
  title,
  body,
  pronunciationNotes,
  onSelectText,
  selectionActive = false,
}: {
  title: string;
  body: string;
  pronunciationNotes: string;
  /** Card seleksi sedang terbuka: navigasi paragraf memperbarui
   * isinya, bukan membiarkannya basi. */
  selectionActive?: boolean;
  /** Teks yang dipilih (klik paragraf atau seleksi sebagian)
   * memunculkan card rekam/upload/play/pause di ruang kerja,
   * pola yang sama seperti seleksi teks Editor. */
  onSelectText?: (text: string) => void;
}) {
  const { t } = useI18n();
  const paragraphs = useMemo(() => splitParagraphs(body), [body]);
  const [active, setActive] = useState(0);
  const [focus, setFocus] = useState(false);
  const [follow, setFollow] = useState(true);
  const [autoScroll, setAutoScroll] = useState(false);
  const [sizeIdx, setSizeIdx] = useState(2);
  const [query, setQuery] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const paraRefs = useRef<(HTMLParagraphElement | null)[]>([]);

  useEffect(() => {
    const saved = Number(localStorage.getItem(SIZE_KEY));
    const idx = SIZES.indexOf(saved);
    if (idx >= 0) setSizeIdx(idx);
  }, []);

  useEffect(() => {
    setActive(0);
    scrollRef.current?.scrollTo({ top: 0 });
  }, [body]);

  useEffect(() => {
    if (follow) {
      paraRefs.current[active]?.scrollIntoView({
        block: "center",
        behavior: "smooth",
      });
    }
  }, [active, follow]);

  useEffect(() => {
    if (!autoScroll) return;
    const id = setInterval(() => {
      scrollRef.current?.scrollBy({ top: 24, behavior: "smooth" });
    }, 900);
    return () => clearInterval(id);
  }, [autoScroll]);

  const hits = useMemo(
    () => searchParagraphs(paragraphs, query),
    [paragraphs, query],
  );

  function setSize(next: number) {
    const clamped = Math.min(SIZES.length - 1, Math.max(0, next));
    setSizeIdx(clamped);
    localStorage.setItem(SIZE_KEY, String(SIZES[clamped]));
  }

  // Seleksi sebagian teks (drag/long-press) di dalam naskah.
  useEffect(() => {
    if (!onSelectText) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const handler = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        const sel = window.getSelection();
        const text = sel?.toString().trim() ?? "";
        if (!text || !sel?.anchorNode) return;
        if (!scrollRef.current?.contains(sel.anchorNode)) return;
        onSelectText(text.slice(0, 600));
      }, 250);
    };
    document.addEventListener("selectionchange", handler);
    return () => {
      document.removeEventListener("selectionchange", handler);
      if (timer) clearTimeout(timer);
    };
  }, [onSelectText]);

  function goTo(index: number, select = selectionActive) {
    const clamped = Math.min(paragraphs.length - 1, Math.max(0, index));
    setActive(clamped);
    if (select && paragraphs[clamped]) {
      onSelectText?.(paragraphs[clamped].slice(0, 600));
    }
  }

  function jumpToHit() {
    if (hits.length === 0) return;
    const next = hits.find((h) => h > active) ?? hits[0];
    goTo(next);
  }

  const toggleClass = (on: boolean) =>
    `inline-flex min-h-[44px] items-center rounded-full px-4 text-sm font-semibold ring-1 transition ${
      on
        ? "bg-ice-deep text-white ring-ice-deep dark:bg-ice dark:text-navy dark:ring-ice"
        : "bg-white text-ice-deep ring-ice-deep/25 hover:bg-ice-soft dark:bg-graphite-surface dark:text-ice-bright dark:ring-white/15"
    }`;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-pressed={focus}
          onClick={() => setFocus((v) => !v)}
          className={toggleClass(focus)}
        >
          {vt(t, "vstudio.focusMode")}
        </button>
        <button
          type="button"
          aria-pressed={follow}
          onClick={() => setFollow((v) => !v)}
          className={toggleClass(follow)}
        >
          {vt(t, "vstudio.followMode")}
        </button>
        <button
          type="button"
          aria-pressed={autoScroll}
          onClick={() => setAutoScroll((v) => !v)}
          className={toggleClass(autoScroll)}
        >
          {vt(t, "vstudio.autoScroll")}
        </button>
        <span className="ml-auto flex items-center gap-1">
          <button
            type="button"
            aria-label={vt(t, "vstudio.textSmaller")}
            disabled={sizeIdx === 0}
            onClick={() => setSize(sizeIdx - 1)}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full text-base font-semibold text-ice-deep ring-1 ring-ice-deep/25 transition hover:bg-ice-soft disabled:opacity-40 dark:text-ice-bright dark:ring-white/15"
          >
            A−
          </button>
          <button
            type="button"
            aria-label={vt(t, "vstudio.textLarger")}
            disabled={sizeIdx === SIZES.length - 1}
            onClick={() => setSize(sizeIdx + 1)}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full text-lg font-semibold text-ice-deep ring-1 ring-ice-deep/25 transition hover:bg-ice-soft disabled:opacity-40 dark:text-ice-bright dark:ring-white/15"
          >
            A+
          </button>
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label htmlFor="voice-script-search" className="sr-only">
          {vt(t, "vstudio.searchPlaceholder")}
        </label>
        <input
          id="voice-script-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={vt(t, "vstudio.searchPlaceholder")}
          className="min-h-[48px] min-w-0 flex-1 rounded-xl border border-ice-deep/25 bg-white px-3 font-semibold text-ink dark:border-white/20 dark:bg-graphite dark:text-white sm:max-w-xs"
        />
        <button
          type="button"
          disabled={hits.length === 0}
          onClick={jumpToHit}
          className={secondaryButtonClass}
        >
          {vt(t, "vstudio.searchNext")}
        </button>
        {query.trim() && (
          <span aria-live="polite" className="text-sm font-semibold text-ink/70 dark:text-white/70">
            {vtFill(t, "vstudio.searchResults", { count: hits.length })}
          </span>
        )}
      </div>

      {pronunciationNotes && (
        <p className="mt-3 rounded-xl bg-ice-soft px-4 py-3 text-sm font-semibold leading-relaxed text-ice-deep dark:bg-white/5 dark:text-ice-bright">
          {`${vt(t, "vstudio.pronunciation")}: ${pronunciationNotes}`}
        </p>
      )}

      <h3 className="mt-4 font-reader text-2xl font-bold text-navy dark:text-white">
        {title}
      </h3>
      <div
        ref={scrollRef}
        className="mt-2 max-h-[52vh] overflow-y-auto rounded-lg border border-ice-deep/15 bg-white px-5 py-4 dark:border-white/10 dark:bg-graphite-surface sm:px-7"
      >
        {paragraphs.map((paragraph, i) => (
          <p
            key={i}
            ref={(el) => {
              paraRefs.current[i] = el;
            }}
            tabIndex={0}
            role="button"
            aria-current={i === active ? "true" : undefined}
            aria-label={vtFill(t, "vstudio.paragraphOf", {
              current: i + 1,
              total: paragraphs.length,
            })}
            onClick={() => {
              setActive(i);
              // Klik paragraf = pilih teks itu, kecuali lagi ada
              // seleksi sebagian yang jangan ditimpa.
              if (!window.getSelection()?.toString().trim()) {
                onSelectText?.(paragraph.slice(0, 600));
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                goTo(i, true);
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                goTo(i + 1);
                paraRefs.current[i + 1]?.focus();
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                goTo(i - 1);
                paraRefs.current[i - 1]?.focus();
              }
            }}
            className={`cursor-pointer rounded-lg px-3 py-2 font-reader leading-[1.75] text-ink transition dark:text-white ${
              i === active
                ? "bg-ice-soft ring-1 ring-ice-deep/30 dark:bg-ice/15 dark:ring-ice/40"
                : focus
                  ? "opacity-35"
                  : "opacity-90"
            } ${hits.includes(i) ? "underline decoration-ice-deep decoration-2 underline-offset-4" : ""}`}
            style={{ fontSize: `${SIZES[sizeIdx]}px` }}
          >
            {paragraph}
          </p>
        ))}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={active === 0}
          onClick={() => goTo(active - 1)}
          className={secondaryButtonClass}
        >
          {vt(t, "vstudio.paragraphPrev")}
        </button>
        <span aria-live="polite" className="text-sm font-semibold text-ink/70 dark:text-white/70">
          {vtFill(t, "vstudio.paragraphOf", {
            current: paragraphs.length ? active + 1 : 0,
            total: paragraphs.length,
          })}
        </span>
        <button
          type="button"
          disabled={active >= paragraphs.length - 1}
          onClick={() => goTo(active + 1)}
          className={secondaryButtonClass}
        >
          {vt(t, "vstudio.paragraphNext")}
        </button>
      </div>
    </div>
  );
}
